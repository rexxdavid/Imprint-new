#!/usr/bin/python3
"""E380 client-only application promotion. Default disabled; never runs migrations.
Reuses the QA broker's artifact/provenance checks, without changing its targets.
The caller supplies an exact SHA and short-lived read-only GitHub token only.
"""
from __future__ import annotations
import fcntl
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import signal
import stat
import subprocess
import sys
import tempfile
import time
import urllib.parse
import uuid

HERE = Path(__file__).resolve().parent
COMMON = HERE / 'qa-release-controller.py'
spec = importlib.util.spec_from_file_location('imprint_qa_shared', COMMON)
qa = importlib.util.module_from_spec(spec)
spec.loader.exec_module(qa)
require, Blocked, run, inspect = qa.require, qa.Blocked, qa.run, qa.inspect
APP, DB, QA_APP, QA_DB = 'imprint-test-app', 'imprint-test-db', 'imprint-qa-app', 'imprint-qa-db'
STATE = Path('/var/lib/imprint-client-automation')
POLICY = Path('/etc/imprint/client-release-policy.json')
QA_RECEIPT = Path('/var/lib/imprint-qa-automation/verified-release.json')
PUBLIC_CONFIG = Path('/etc/nginx/conf.d/imprint-public.conf')
DOMAIN = 'imprintstudio.duckdns.org'
MAX_RECEIPT_AGE = 6 * 3600
IMAGE_ID = re.compile(r'sha256:[a-f0-9]{64}')


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def safe_json(path):
    p = qa.root_file(path, 0o600)
    require(p.stat().st_size <= 16384, 'Oversized policy or receipt')
    value = json.loads(p.read_text())
    require(isinstance(value, dict), 'Invalid policy or receipt')
    return value


def environment(env):
    require(isinstance(env, list) and all(isinstance(x, str) and '=' in x and
            not any(c in x for c in ('\r', '\n', '\x00')) for x in env), 'Unsafe client environment')
    # Equal repeated values are unambiguous. Never choose first/last when they differ.
    # Compare exact strings: whitespace, case and embedded '=' are significant.
    values = {}
    for entry in env:
        key, value = entry.split('=', 1)
        require(key not in values or values[key] == value,
                'Conflicting client environment key')
        values[key] = value
    require(values.get('IMPRINT_REQUIRE_DATABASE') == '1', 'Client must require persistent database')
    require(len(values.get('IMPRINT_ADMIN_KEY', '').strip()) >= 24, 'Client administrator key unavailable')
    for key in ('DATABASE_URL', 'DATABASE_URL_UNPOOLED'):
        value = values.get(key, '')
        if key.endswith('UNPOOLED') and not value:
            continue
        url = urllib.parse.urlsplit(value)
        require(url.scheme in ('postgres', 'postgresql') and url.hostname == DB and
                url.path == '/imprint_test' and url.port in (None, 5432) and
                not url.query and not url.fragment, 'Client database isolation mismatch')
    for key in ('IMPRINT_DATABASE_URL', 'IMPRINT_DATABASE_URL_UNPOOLED'):
        require(not values.get(key) or values[key] == values.get(key.removeprefix('IMPRINT_')),
                'Conflicting client database alias')
    return values


def canonical_environment(env):
    """Unique sorted entries for policy/copying, without mutating running metadata."""
    values = environment(env)
    return [key + '=' + values[key] for key in sorted(values)]


def environment_fingerprint(env):
    # Identical to the E380 fingerprint for unique entries; stable across exact repeats.
    return digest(canonical_environment(env))


def container_snapshot():
    client, test, db, qdb = [inspect(n) for n in (APP, QA_APP, DB, QA_DB)]
    for obj, name, network, port in ((client, APP, 'imprint-test', '3000'),
                                     (test, QA_APP, 'imprint-qa', '3002')):
        qa.validate_container(obj, name, network)
        require(set(obj['NetworkSettings']['Networks']) == {network}, 'Extra application network')
        require(obj['HostConfig']['PortBindings'] == {
            '3000/tcp': [{'HostIp': '127.0.0.1', 'HostPort': port}]}, 'Unexpected application binding')
        require(re.fullmatch(r'imprint-staging:[a-f0-9]{40}', obj['Config']['Image']), 'Unversioned application image')
        require(IMAGE_ID.fullmatch(obj['Image']), 'Invalid runtime image identity')
    for obj, name, network in ((db, DB, 'imprint-test'), (qdb, QA_DB, 'imprint-qa')):
        require(obj['Name'] == '/' + name and obj['State']['Running'] is True and
                obj['HostConfig']['NetworkMode'] == network and
                set(obj['NetworkSettings']['Networks']) == {network}, 'Database isolation mismatch')
        require(not obj['HostConfig'].get('PortBindings'), 'Database ports must remain private')
    require(db['Id'] != qdb['Id'], 'Client and QA database are not separate')
    values = environment(client['Config']['Env'])
    test_values = dict(v.split('=', 1) for v in test['Config']['Env'])
    require(values['IMPRINT_ADMIN_KEY'] != test_values.get('IMPRINT_ADMIN_KEY'), 'Client and QA administrator keys must differ')
    return client, test, db, qdb


def read_policy(client, require_enabled=False):
    p = safe_json(POLICY)
    keys = {'version', 'enabled', 'repository', 'branch', 'target', 'database',
            'public_domain', 'environment_sha256', 'nginx_sha256',
            'semantic_client_processing_approved'}
    require(set(p) == keys and p['version'] == 1 and type(p['enabled']) is bool and
            type(p['semantic_client_processing_approved']) is bool, 'Unexpected client release policy')
    require(p['repository'] == qa.REPO and p['branch'] == qa.BRANCH and
            p['target'] == APP and p['database'] == DB and p['public_domain'] == DOMAIN,
            'Client release policy target mismatch')
    require(re.fullmatch(r'[a-f0-9]{64}', p['environment_sha256']) and
            re.fullmatch(r'[a-f0-9]{64}', p['nginx_sha256']), 'Unpinned client policy')
    require(environment_fingerprint(client['Config']['Env']) == p['environment_sha256'], 'Client settings changed; re-approval required')
    config = qa.root_file(PUBLIC_CONFIG)
    require(hashlib.sha256(config.read_bytes()).hexdigest() == p['nginx_sha256'], 'Public routing changed; re-approval required')
    values = environment(client['Config']['Env'])
    semantic = any(values.get(k) == '1' for k in ('IMPRINT_ENABLE_CLIENT_AI', 'IMPRINT_REALTIME_SEMANTIC'))
    require(not semantic or (p['semantic_client_processing_approved'] and
            values.get('IMPRINT_SEMANTIC_PROVIDER_CLEARED') == '1'), 'Client AI processing not approved')
    if require_enabled:
        require(p['enabled'] is True, 'Client releases are disabled')
    return p


def check_receipt(receipt, sha, active_qa, artifact, runs, now=None):
    now = int(time.time()) if now is None else now
    require(receipt.get('version') == 1 and receipt.get('scope') == 'qa-runtime' and
            receipt.get('repository') == qa.REPO and receipt.get('branch') == qa.BRANCH and
            receipt.get('sha') == sha, 'QA receipt does not authorize this release')
    stamp = receipt.get('verified_at')
    require(type(stamp) is int and 0 <= now - stamp <= MAX_RECEIPT_AGE, 'QA verification is stale or future-dated')
    require(active_qa['Config']['Image'] == 'imprint-staging:' + sha and
            receipt.get('image_id') == active_qa['Image'] and
            receipt.get('qa_container_id') == active_qa['Id'], 'QA runtime differs from verified release')
    require(receipt.get('artifact_id') == artifact['id'] and
            receipt.get('artifact_digest') == artifact['digest'] and
            receipt.get('required_run_ids') == runs and
            receipt.get('required_run_attempts') == artifact['verified_run_attempts'],
            'QA provenance differs from latest successful build')
    return receipt


def http_check(port, path, public=False):
    """E404: anonymous login shell is public; records and files still require authentication."""
    allowed = ('/', '/api/sessions/current', '/admin', '/%61dmin', '/ADMIN',
               '/api/admin/sessions', '/api/admin/links', '/api/admin/config',
               '/api/admin/diagnostic', '/api/admin/files/e404-probe',
               '/api/admin/sessions/e404-probe/export', '/api/%61dmin/sessions',
               '/api/ADMIN/sessions', '/.env')
    require(port in (3000, 3002) and path in allowed, 'Invalid probe target')
    args = ['curl', '--silent', '--show-error', '--max-time', '6', '--noproxy', '*',
            '--output', '-', '--write-out', '\n%{http_code}\n%{content_type}']
    if public:
        args += ['--proto', '=https', '--resolve', DOMAIN + ':443:127.0.0.1', 'https://' + DOMAIN + path]
    else:
        args += ['http://127.0.0.1:' + str(port) + path]
    try:
        data = run(*args, timeout=8)
        body, code, ct = data.rsplit('\n', 2)
        if len(body.encode()) > 262144: return False
        if path == '/':
            return code == '200' and ct.startswith('text/html') and '/_next/' in body and 'Secure connection established' not in body
        if path in ('/admin', '/%61dmin'):
            return code == '200' and ct.startswith('text/html') and 'studio-login' in body and '/_next/' in body
        if path in ('/ADMIN', '/api/ADMIN/sessions', '/.env'):
            return code == '404'
        if path.startswith(('/api/admin/', '/api/%61dmin/')):
            return code == '401' and ct.startswith('application/json') and json.loads(body) == {'error': 'Sign in required.'}
        return code in ('401', '403') and ct.startswith('application/json')
    except (Blocked, subprocess.TimeoutExpired, ValueError):
        return False


def public_health():
    return all(http_check(3000, path, True) for path in (
        '/', '/api/sessions/current', '/admin', '/%61dmin', '/ADMIN',
        '/api/admin/sessions', '/api/admin/links', '/api/admin/config',
        '/api/admin/diagnostic', '/api/admin/files/e404-probe',
        '/api/admin/sessions/e404-probe/export', '/api/%61dmin/sessions',
        '/api/ADMIN/sessions', '/.env'))


def client_health():
    return http_check(3000, '/') and http_check(3000, '/api/sessions/current')


def audit(event, **fields):
    record = {'at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
              'event': event, 'scope': 'client-runtime', **fields}
    encoded = json.dumps(record, sort_keys=True)
    with (STATE / 'events.jsonl').open('a') as out:
        out.write(encoded + '\n'); out.flush(); os.fsync(out.fileno())
    print(encoded, flush=True)


def restart_policy(old):
    rule = old['HostConfig'].get('RestartPolicy', {})
    require(rule.get('Name') in ('no', '', 'unless-stopped', 'always', 'on-failure'), 'Unsupported restart policy')
    value = rule.get('Name') or 'no'
    count = rule.get('MaximumRetryCount', 0)
    require(type(count) is int and count >= 0, 'Invalid restart retry count')
    return value + (':' + str(count) if value == 'on-failure' and count else '')


def client_run_args(old, sha, envfile):
    h = old['HostConfig']
    args = ['docker', 'run', '-d', '--name', APP, '--network', 'imprint-test',
            '--env-file', str(envfile), '--restart', restart_policy(old),
            '--cap-drop=ALL', '--security-opt=no-new-privileges', '-p', '127.0.0.1:3000:3000']
    for key, flag in (('Memory', '--memory'), ('MemorySwap', '--memory-swap'), ('PidsLimit', '--pids-limit')):
        n = h.get(key)
        require(n is None or (type(n) is int and n >= -1), 'Invalid runtime resource setting')
        if n not in (None, 0): args += [flag, str(n)]
    args += ['imprint-staging:' + sha]
    return args



def require_backup_capacity(directory):
    size = run('docker', 'exec', DB, 'sh', '-ec',
        'exec psql -U "$POSTGRES_USER" -d imprint_test -At -v ON_ERROR_STOP=1 '
        '-c "SELECT pg_database_size(current_database())"')
    require(re.fullmatch(r'[0-9]+', size), 'Cannot establish client backup capacity')
    # Estimate is metadata, not client contents. Keep headroom for concurrent growth.
    require(qa.shutil.disk_usage(directory).free >= 4 * qa.GIB + 2 * int(size),
            'Insufficient space for client backup and reserve; administrator required')


def backup_database():
    directory = Path('/opt/imprint-backups')
    st = directory.lstat()
    require(stat.S_ISDIR(st.st_mode) and st.st_uid == 0 and stat.S_IMODE(st.st_mode) == 0o700,
            'Unsafe backup directory')
    require_backup_capacity(directory)
    path = directory / ('client-auto-' + uuid.uuid4().hex + '.dump')
    with path.open('xb') as out:
        p = subprocess.run(['docker', 'exec', DB, 'sh', '-ec',
                            'exec pg_dump -U "$POSTGRES_USER" -d imprint_test -Fc'],
                           stdout=out, stderr=subprocess.PIPE, timeout=180)
        out.flush(); os.fsync(out.fileno())
    require(p.returncode == 0 and path.stat().st_size > 0, 'Client backup failed; partial retained for administrator')
    with path.open('rb') as src:
        p = subprocess.run(['docker', 'exec', '-i', DB, 'pg_restore', '-l'],
                           stdin=src, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=90)
    require(p.returncode == 0, 'Client backup catalogue invalid')
    with path.open('rb') as src: sha = hashlib.file_digest(src, 'sha256').hexdigest()
    qa.atomic_record(path.with_suffix('.json'), {'sha256': sha, 'bytes': path.stat().st_size,
                     'catalogue_verified': True, 'full_restore_tested': False})
    return path.name


def activate_client(sha, image_id, old, test, db, qdb, directory, revalidate=None):
    """No migrations and no database restore. Old/failed application containers retained."""
    envfile = directory / 'client.env'
    # Collapse only byte-identical duplicates in the NEW container's private env file.
    # Existing container configuration and all values remain untouched.
    envfile.write_text('\n'.join(canonical_environment(old['Config']['Env'])) + '\n')
    envfile.chmod(0o600)
    backup = backup_database()
    require(qa.shutil.disk_usage(STATE).free >= 4 * qa.GIB, 'Storage reserve breached after client backup')
    if revalidate is not None: revalidate()
    preserved = 'imprint-client-previous-' + uuid.uuid4().hex[:12]
    restart = restart_policy(old)
    policy_changed = stopped = renamed = False
    audit('client_backup_catalogued', sha=sha, backup=backup, full_restore_tested=False)
    def unchanged():
        return all(inspect(n)['Id'] == obj['Id'] for n, obj in ((QA_APP, test), (DB, db), (QA_DB, qdb)))
    try:
        policy_changed = True
        run('docker', 'update', '--restart=no', APP)
        stopped = True
        run('docker', 'stop', APP, timeout=45)
        run('docker', 'rename', APP, preserved); renamed = True
        run(*client_run_args(old, sha, envfile), timeout=90)
        for _ in range(30):
            if client_health() and public_health():
                current = inspect(APP)
                require(current['Config']['Image'] == 'imprint-staging:' + sha and current['Image'] == image_id,
                        'Client image identity mismatch')
                require(unchanged(), 'QA or database identity changed')
                require(environment(current['Config']['Env']) == environment(old['Config']['Env']), 'Client settings changed during replacement')
                qa.atomic_record(STATE / 'verified-release.json', {'sha': sha, 'image_id': image_id,
                    'previous_container': preserved, 'verified_at': int(time.time()), 'scope': 'client-runtime'})
                audit('client_activated', sha=sha, image_id=image_id, previous_container=preserved)
                return
            time.sleep(2)
        raise Blocked('Client public health checks failed')
    except BaseException:
        try:
            if renamed:
                p = subprocess.run(['docker', 'container', 'inspect', APP], capture_output=True, timeout=15)
                if p.returncode == 0:
                    run('docker', 'update', '--restart=no', APP)
                    run('docker', 'stop', APP, timeout=45)
                    run('docker', 'rename', APP, 'imprint-client-failed-' + uuid.uuid4().hex[:12])
                run('docker', 'rename', preserved, APP)
            if policy_changed: run('docker', 'update', '--restart=' + restart, APP)
            if stopped: run('docker', 'start', APP)
            recovered = False
            for _ in range(30):
                if client_health() and public_health(): recovered = True; break
                time.sleep(2)
            require(recovered and inspect(APP)['Id'] == old['Id'] and unchanged(), 'Client rollback requires administrator')
            audit('client_rolled_back', rejected_sha=sha, previous_image=old['Config']['Image'])
        except BaseException:
            audit('client_rollback_failed', rejected_sha=sha, intervention_required=True)
            raise Blocked('Client rollback could not be verified; administrator required') from None
        raise



def verify_client_ledger(expected_names):
    require(isinstance(expected_names, list) and expected_names and
            all(isinstance(n, str) and re.fullmatch(r'[A-Za-z0-9_-]+\.sql', n) for n in expected_names),
            'Expected migration ledger unavailable')
    # Reads schema version metadata only, never interview or client records.
    output = run('docker', 'exec', DB, 'sh', '-ec',
        'exec psql -U "$POSTGRES_USER" -d imprint_test -At -v ON_ERROR_STOP=1 '
        '-c "SELECT name FROM schema_migrations ORDER BY name"')
    require(output.splitlines() == expected_names, 'Client migration ledger differs; administrator review required')


def release(sha, token):
    require(qa.SHA.fullmatch(sha), 'Invalid release SHA')
    old, test, db, qdb = container_snapshot()
    read_policy(old, True)
    require(client_health() and public_health() and qa.health(3002), 'Client/public/QA health unavailable')
    gh = qa.GitHub(token)
    artifact, runs = qa.verify_release(gh, sha, old['Config']['Image'].split(':')[1])
    verify_client_ledger(artifact['migration_names'])
    receipt = check_receipt(safe_json(QA_RECEIPT), sha, test, artifact, runs)
    require(inspect(QA_APP)['Id'] == test['Id'] and run('docker', 'image', 'inspect', '-f', '{{.Id}}',
            'imprint-staging:' + sha) == receipt['image_id'], 'Verified QA image no longer present')
    # Never download, retag or rebuild the candidate for the client.
    require(qa.shutil.disk_usage(STATE).free >= 4 * qa.GIB, 'Insufficient client release storage; no cleanup permitted')
    if old['Image'] == receipt['image_id'] and old['Config']['Image'] == 'imprint-staging:' + sha:
        audit('client_already_active', sha=sha, image_id=old['Image']); return
    def revalidate():
        newer_artifact, newer_runs = qa.verify_release(gh, sha, old['Config']['Image'].split(':')[1])
        fresh = container_snapshot()
        require(all(a['Id'] == b['Id'] for a, b in zip(fresh, (old, test, db, qdb))), 'Runtime changed before promotion')
        read_policy(fresh[0], True)
        verify_client_ledger(newer_artifact['migration_names'])
        check_receipt(safe_json(QA_RECEIPT), sha, fresh[1], newer_artifact, newer_runs)
        require(newer_artifact['id'] == artifact['id'] and newer_artifact['digest'] == artifact['digest'], 'Build changed before promotion')
        require(client_health() and public_health(), 'Public health changed before promotion')
    with tempfile.TemporaryDirectory(prefix='promote-', dir=STATE) as tmp:
        activate_client(sha, receipt['image_id'], old, test, db, qdb, Path(tmp), revalidate)


def main():
    os.umask(0o077)
    require(os.geteuid() == 0, 'Administrator context required')
    require(len(sys.argv) in (2, 3) and ((sys.argv[1] == 'status' and len(sys.argv) == 2) or
            (sys.argv[1] == 'release' and len(sys.argv) == 3 and qa.SHA.fullmatch(sys.argv[2]))), 'Command not allowed')
    for p in (HERE, STATE):
        s = p.lstat(); require(stat.S_ISDIR(s.st_mode) and s.st_uid == 0 and not s.st_mode & 0o022, 'Unsafe controller directory')
    qa.root_file(COMMON)
    with open('/run/lock/imprint-release.lock', 'a') as lock:
        try: fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError: raise Blocked('Another release operation is active') from None
        if sys.argv[1] == 'status':
            client, _, _, _ = container_snapshot()
            configured = POLICY.exists()
            policy = read_policy(client) if configured else {'enabled': False}
            audit('client_status', broker='E380-CLIENT', enabled=policy['enabled'], policy_configured=configured,
                  active_image=client['Config']['Image'], image_id=client['Image'],
                  public_healthy=public_health(), free_bytes=qa.shutil.disk_usage(STATE).free)
            return
        raw = sys.stdin.buffer.read(8193)
        require(len(raw) <= 8192, 'Token envelope too large')
        data = json.loads(raw)
        require(isinstance(data, dict) and set(data) == {'token'}, 'Invalid token envelope')
        release(sys.argv[2], data['token'])

if __name__ == '__main__':
    signal.signal(signal.SIGTERM, lambda *_: (_ for _ in ()).throw(InterruptedError('Termination requested')))
    try: main()
    except BaseException as error:
        reason = str(error) if isinstance(error, Blocked) else 'Client release failed: ' + type(error).__name__
        print(json.dumps({'event': 'client_blocked_or_failed', 'reason': reason}), file=sys.stderr)
        sys.exit(1)
