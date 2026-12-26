#!/usr/bin/python3
"""E440. Verify a pinned Vultr QA runtime, then stream the runner over stdin.

No controller invocation, deployment locks, configuration writes or container
creation. Existing records remain in place. Only the app's normal interview
API writes new fictional data. Run once per fresh root-private directory.
"""
import base64
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
from urllib.parse import urlsplit, unquote

SHA = 'ea5d460d592e4ce2397b8c415b8bf5e5ed9a62a0'
APP, DB = 'imprint-qa-app', 'imprint-qa-db'
CLIENT, CDB = 'imprint-test-app', 'imprint-test-db'
RECEIPT = Path('/var/lib/imprint-qa-automation/verified-release.json')
POLICY = Path('/etc/imprint/paired-release-policy.json')
PROTECTED = (RECEIPT, POLICY, Path('/etc/imprint/client-release-policy.json'),
             Path('/usr/local/lib/imprint-paired-release-e391.py'),
             Path('/usr/local/lib/imprint-release-e380/qa-release-controller.py'),
             Path('/usr/local/lib/imprint-release-e380/client-release-controller.py'))
SCHEMA = 'imprint.ava.qa.v1'
EXIT = {'review_required': 0, 'failed': 1, 'blocked': 2}
MAX = 32 * 1024 * 1024


class Blocked(Exception):
    """Only fixed reason codes are safe to print."""


def check(ok, reason):
    if not ok:
        raise Blocked(reason)


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def encoded(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()


def read(path, private=False):
    for parent in path.parents:
        s = parent.lstat()
        check(stat.S_ISDIR(s.st_mode) and not s.st_mode & 0o022 and s.st_uid == 0, 'unsafe_parent')
    s = path.lstat()
    check(stat.S_ISREG(s.st_mode) and s.st_uid == 0 and not s.st_mode & (0o077 if private else 0o022)
          and s.st_size <= 1024 * 1024, 'unsafe_file')
    return path.read_bytes()


def env(row):
    values = {}
    for entry in row['Config']['Env']:
        k, sep, v = entry.partition('=')
        # E380 permits identical repeated client entries, never conflicting ones.
        unique = k not in values or (row['Name'] == '/' + CLIENT and values[k] == v)
        check(sep and unique and not re.search(r'[\0\r\n]', entry), 'ambiguous_settings')
        values[k] = v
    return values


def validate(rows, receipt, policy):
    check(len(rows) == 4 and len({row['Id'] for row in rows}) == 4, 'runtime_identity')
    by_name = {row['Name']: row for row in rows}
    for name, network, port in ((APP, 'imprint-qa', '3002'), (DB, 'imprint-qa', None),
                                (CLIENT, 'imprint-test', '3000'), (CDB, 'imprint-test', None)):
        row = by_name['/' + name]
        host, state = row['HostConfig'], row['State']
        check(re.fullmatch('[a-f0-9]{64}', row['Id']) and state['Running'] is True and
              not state.get('Paused') and not state.get('Restarting') and
              state.get('Health', {}).get('Status', 'healthy') == 'healthy', 'runtime_unavailable')
        check(host['NetworkMode'] == network and set(row['NetworkSettings']['Networks']) == {network},
              'network_isolation')
        if port:
            check(host.get('PortBindings') == {'3000/tcp': [{'HostIp': '127.0.0.1', 'HostPort': port}]}
                  and not any(host.get(k) for k in ('Privileged', 'Binds', 'CapAdd', 'Devices', 'PidMode'))
                  and not row.get('Mounts'), 'app_isolation')
        else:
            check(not host.get('PortBindings'), 'database_ports')
    qa = by_name['/' + APP]
    config = qa['Config']
    protection = qa['HostConfig']
    check('ALL' in [cap.upper() for cap in (protection.get('CapDrop') or [])] and
          any(opt in ('no-new-privileges', 'no-new-privileges:true')
              for opt in (protection.get('SecurityOpt') or [])), 'qa_security_baseline')
    check(config['Image'] == 'imprint-staging:' + SHA and config['User'] == 'node'
          and re.fullmatch('sha256:[a-f0-9]{64}', qa['Image']), 'qa_image')
    check(receipt.get('scope') == 'qa-runtime' and receipt.get('version') == 1
          and receipt.get('repository') == 'rexxdavid/Imprint-new'
          and receipt.get('branch') == 'feature/integrated-discovery-e229'
          and receipt.get('sha') == SHA and receipt.get('qa_container_id') == qa['Id']
          and receipt.get('image_id') == qa['Image'], 'receipt_mismatch')
    change = receipt.get('configuration_change') or {}
    check(change.get('record') == 'E439' and change.get('provenance_refreshed') is False
          and change.get('environment_sha256') == digest(encoded(sorted(config['Env']))), 'e439_mismatch')
    check(policy.get('mode') == 'automatic' and not policy.get('pending'), 'paired_policy_not_idle')
    q, c = env(qa), env(by_name['/' + CLIENT])
    for key in ('DATABASE_URL', 'DATABASE_URL_UNPOOLED'):
        url = urlsplit(q.get(key, ''))
        check(url.scheme in ('postgres', 'postgresql') and url.hostname == DB and url.path == '/imprint_qa'
              and url.port in (None, 5432) and not url.fragment and not url.query
              and (not q.get('IMPRINT_' + key) or q['IMPRINT_' + key] == q[key]), 'qa_database')
    flags = ('IMPRINT_ENABLE_CLIENT_AI', 'IMPRINT_REALTIME_SEMANTIC')
    check(all(c.get(k, '0') == '0' for k in flags)
          and len(q.get('IMPRINT_ADMIN_KEY', '').strip()) >= 24
          and q['IMPRINT_ADMIN_KEY'].strip() != c.get('IMPRINT_ADMIN_KEY', '').strip(), 'client_isolation')
    check(all(q.get(k) == '1' for k in flags + ('IMPRINT_ENABLE_FOLLOWUP',
              'IMPRINT_SEMANTIC_PROVIDER_CLEARED', 'IMPRINT_REQUIRE_DATABASE'))
          and q.get('IMPRINT_REALTIME_LOCAL', '0') == '0' and q.get('IMPRINT_OPENROUTER_API_KEY', '').strip()
          and q.get('IMPRINT_OPENROUTER_RETENTION') == 'approved_safety_retention'
          and q.get('IMPRINT_OPENROUTER_MODELS') == 'openai/gpt-6.2-sol'
          and not q.get('NODE_OPTIONS') and not q.get('NODE_PATH'), 'qa_provider_policy')
    return qa['Id']


def docker(*args, source=None):
    # No inherited Docker context, remote daemon, shell expansion or secret arguments.
    return subprocess.run(['/usr/bin/docker', '--host=unix:///var/run/docker.sock', *args],
                          input=source, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                          env={'PATH': '/usr/bin:/bin', 'HOME': '/root'}, timeout=2250 if source else 20)


def snapshot():
    files = {p: read(p, p == RECEIPT) for p in PROTECTED}
    result = docker('container', 'inspect', APP, DB, CLIENT, CDB)
    check(result.returncode == 0, 'inspect_failed')
    rows = json.loads(result.stdout)
    identity = validate(rows, json.loads(files[RECEIPT]), json.loads(files[POLICY]))
    stable = [[r['Id'], r['Image'], r['Config'], r['HostConfig'], r.get('Mounts'),
               r['NetworkSettings']['Networks'], r['State']['StartedAt'], r['RestartCount']] for r in rows]
    fingerprint = digest(encoded([stable, [digest(raw) for raw in files.values()]]))
    secrets = set()
    for row in rows:
        for k, v in env(row).items():
            if re.search(r'KEY|PASSWORD|SECRET|TOKEN|DATABASE_URL', k) and len(v.strip()) >= 8:
                secrets.add(v.strip())
            if 'DATABASE_URL' in k and v:
                password = unquote(urlsplit(v).password or '')
                if len(password) >= 8:
                    secrets.add(password)
    return identity, fingerprint, secrets


def inline(source, name, module):
    marker = "from './" + name + ".mjs'"
    check(source.count(marker) == 1, 'unexpected_runner_import')
    return source.replace(marker, "from 'data:text/javascript;base64," +
                          base64.b64encode(module.encode()).decode() + "'")


def bundle(directory, reader=read):
    def get(name):
        return reader(directory / (name + '.mjs'), True).decode()
    suite = inline(inline(get('suite'), 'evaluate', get('evaluate')), 'scenarios', get('scenarios'))
    # A process-local abstract socket also prevents overlapping runs if a host
    # terminal disconnects while a previous docker exec process is still alive.
    guard = r"""import {createServer as makeE440Lock} from 'node:net';
const e440Lock = makeE440Lock(s => s.destroy());
await new Promise((resolve, reject) => {
  e440Lock.once('error', reject);
  e440Lock.listen('\0imprint-ava-e440', resolve);
});
e440Lock.unref();
"""
    return (guard + inline(get('live'), 'suite', suite)).encode()


def report_from(raw, secrets):
    check(0 < len(raw) <= MAX, 'invalid_report_size')
    report = json.loads(raw)
    check(report.get('schema') == SCHEMA and report.get('status') in EXIT
          and isinstance(report.get('cases'), list), 'invalid_report_shape')
    # Never persist unparsed stdout, raw diagnostics or credentials.
    body = json.dumps(report, ensure_ascii=False, allow_nan=False)
    check(not any(secret in body or json.dumps(secret, ensure_ascii=False)[1:-1] in body
                  for secret in secrets), 'credential_in_output')
    check(not re.search(r'(?i)bearer\s+\S{10,}|imprint_(admin|resume)=|sk-or-v1-|postgres(?:ql)?://'
                        r'|"(authorization|cookie|set-cookie|token|linkCode|resumeToken|adminKey|apiKey)"\s*:',
                        body), 'unsafe_output')
    return report


def run(source):
    identity, fingerprint, secrets = snapshot()
    result = docker('exec', '-i', '-w', '/app', '--user', 'node', identity,
                    'node', '--input-type=module', '-', source=source)
    check(result.stdout, 'runner_no_report')
    report = report_from(result.stdout, secrets)
    try:
        unchanged = snapshot()[:2] == (identity, fingerprint)
    except Exception:
        unchanged = False
    report['hostVerification'] = {'sourceSha': SHA, 'runtimeAndPolicyUnchanged': unchanged}
    if not unchanged or (result.returncode and report['status'] == 'review_required'):
        report.update(status='blocked', hostFailure='postflight_mismatch' if not unchanged else 'runner_exit')
    return report


def summary(report):
    # No provider text, environment, prompt, answer, session identifier or free-form error on the console.
    safe = {'status': report['status'], 'cases': []}
    for k in ('hostFailure', 'failure'):
        value = report.get(k)
        if isinstance(value, str) and re.fullmatch('[a-z0-9_/]{1,90}', value):
            safe[k] = value
    for row in report['cases']:
        if row.get('id') not in ('morrow', 'relay') or row.get('mode') not in ('voice', 'write'):
            continue
        failures = [a['id'] for a in row.get('assertions', []) if a.get('pass') is False
                    and re.fullmatch(r'[a-z0-9_.]{1,60}', str(a.get('id', '')))]
        safe['cases'].append(dict(id=row['id'], mode=row['mode'], completed=row.get('completed') is True,
                                  turns=len(row.get('turns', [])), failed=failures))
    delta = report.get('usage', {}).get('observedDeltaUSD')
    if isinstance(delta, (int, float)):
        safe['observedKeyDeltaUSD'] = delta
    return safe


def main():
    os.umask(0o077)
    directory = Path(__file__).absolute().parent
    check(os.geteuid() == 0 and len(sys.argv) == 1 and directory.parent == Path('/root')
          and re.fullmatch(r'imprint-ava-e440\.[a-zA-Z0-9]{8}', directory.name)
          and stat.S_IMODE(directory.lstat().st_mode) == 0o700, 'private_run_directory_required')
    read(directory / 'host.py', True)
    path = directory / 'report.json'
    with path.open('xb') as output:
        try:
            with open('/run/imprint-ava-e440.lock', 'a') as lock:
                try:
                    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                except BlockingIOError:
                    raise Blocked('suite_already_running') from None
                report = run(bundle(directory))
        except Exception as exc:
            report = {'schema': SCHEMA, 'status': 'blocked', 'cases': [],
                      'hostFailure': str(exc) if isinstance(exc, Blocked) else 'host_or_runner_error'}
        raw = encoded(report) + b'\n'
        output.write(raw)
        output.flush()
        os.fsync(output.fileno())
    print(json.dumps(dict(summary(report), report=str(path), sha256=digest(raw))))
    return EXIT[report['status']]


if __name__ == '__main__':
    try:
        code = main()
    except Exception:
        print('{"status":"blocked","hostFailure":"private_host_setup_failed"}')
        code = 2
    sys.exit(code)
