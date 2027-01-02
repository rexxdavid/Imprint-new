#!/usr/bin/python3
"""Root-owned, QA-only release broker. Never install from an unpinned revision.
The SSH caller supplies only a SHA and a short-lived read-only GitHub token.
No arbitrary shell, production target, migration, cleanup, or model call exists.
"""
import contextlib
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import tarfile
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zipfile

REPO = 'rexxdavid/Imprint-new'
BRANCH = 'feature/integrated-discovery-e229'
API = 'https://api.github.com/repos/' + REPO
APP, CLIENT, DB = 'imprint-qa-app', 'imprint-test-app', 'imprint-qa-db'
STATE = Path('/var/lib/imprint-qa-automation')
ENABLED = Path('/etc/imprint/qa-automation-enabled')
MAX_ARCHIVE = 850_000_000
MAX_IMAGE = 800_000_000
GIB = 1024**3
SHA = re.compile(r'[a-f0-9]{40}')

BROKER_VERSION = 'E380-QA'

class Blocked(RuntimeError):
    pass

def require(ok, reason):
    if not ok:
        raise Blocked(reason)

def run(*args, capture=True, timeout=60):
    # No shell and no command arguments or captured output in exceptions.
    p = subprocess.run(args, text=True, stdout=subprocess.PIPE,
                       stderr=subprocess.PIPE, timeout=timeout)
    require(p.returncode == 0, 'Command failed: ' + Path(args[0]).name)
    return p.stdout.strip() if capture else None

def root_file(path, mode=None):
    p = Path(path)
    s = p.lstat()
    require(stat.S_ISREG(s.st_mode) and s.st_uid == 0 and not (s.st_mode & 0o022),
            'Unsafe root-owned file')
    if mode is not None:
        require(stat.S_IMODE(s.st_mode) == mode, 'Unsafe file permissions')
    return p

def policy_enabled():
    """A file's existence alone is not release authorization."""
    if not ENABLED.exists():
        return False
    root_file(ENABLED, 0o600)
    return ENABLED.read_text().strip() == 'qa-only'

def inspect(name):
    return json.loads(run('docker', 'container', 'inspect', name))[0]

def health(port):
    try:
        run('curl', '-fsS', '--max-time', '5', '-o', '/dev/null',
            'http://127.0.0.1:' + str(port) + '/', timeout=8)
        return True
    except (Blocked, subprocess.TimeoutExpired):
        return False

def healthy_pair():
    return health(3002) and health(3000)

def validate_environment(env):
    require(isinstance(env, list) and all(isinstance(x, str) and '=' in x and
            '\n' not in x and '\r' not in x and '\x00' not in x for x in env),
            'Unsafe QA environment')
    pairs = [x.split('=', 1) for x in env]
    require(len({x[0] for x in pairs}) == len(pairs), 'Duplicate environment key')
    values = dict(pairs)
    for k in ('DATABASE_URL', 'DATABASE_URL_UNPOOLED'):
        p = urllib.parse.urlsplit(values.get(k, ''))
        require(p.scheme in ('postgres', 'postgresql') and p.hostname == DB and
                p.path == '/imprint_qa' and not p.query and not p.fragment,
                'QA database isolation check failed')
    # Reject namespace aliases that could silently select a different database.
    for k in ('IMPRINT_DATABASE_URL', 'IMPRINT_DATABASE_URL_UNPOOLED'):
        if k in values:
            require(values[k] == values[k.removeprefix('IMPRINT_')],
                    'Conflicting database alias')
    return env

def validate_container(c, name, network):
    require(c['Name'] == '/' + name and c['State']['Running'] is True,
            'Required container is not running')
    h = c['HostConfig']
    require(h['NetworkMode'] == network and not h.get('Privileged') and
            not h.get('Binds') and not c.get('Mounts'), 'Unsafe application isolation')
    require(not h.get('PidMode') and not h.get('Devices') and not h.get('CapAdd'),
            'Unexpected application privileges')

def state_snapshot():
    qa, client = inspect(APP), inspect(CLIENT)
    validate_container(qa, APP, 'imprint-qa')
    validate_container(client, CLIENT, 'imprint-test')
    db = inspect(DB)
    require(db['State']['Running'] is True and
            db['HostConfig']['NetworkMode'] == 'imprint-qa', 'QA database unavailable')
    image = qa['Config']['Image']
    require(re.fullmatch(r'imprint-staging:[a-f0-9]{40}', image), 'Unknown active image')
    require(qa['HostConfig']['PortBindings'] == {
        '3000/tcp': [{'HostIp': '127.0.0.1', 'HostPort': '3002'}]}, 'Unexpected QA port')
    validate_environment(qa['Config']['Env'])
    require(healthy_pair(), 'Client or QA health check failed')
    return qa, client

def audit(event, **fields):
    record = {'at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
              'event': event, **fields}
    encoded = json.dumps(record, sort_keys=True)
    with (STATE / 'events.jsonl').open('a') as f:
        f.write(encoded + '\n')
        f.flush()
        os.fsync(f.fileno())
    print(encoded, flush=True)

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

class GitHub:
    def __init__(self, token):
        require(isinstance(token, str) and 10 <= len(token) <= 4096 and
                re.fullmatch(r'[A-Za-z0-9_.-]+', token), 'Invalid GitHub token envelope')
        self.token = token

    def request(self, path):
        require(path.startswith('/') and not path.startswith('//'), 'Invalid API path')
        req = urllib.request.Request(API + path, headers={
            'Authorization': 'Bearer ' + self.token,
            'Accept': 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            'User-Agent': 'IMPRINT-QA-release-broker'})
        return urllib.request.build_opener(NoRedirect).open(req, timeout=30)

    def get(self, path):
        with self.request(path) as response:
            raw = response.read(8_000_001)
            require(len(raw) <= 8_000_000, 'Oversized API response')
            return json.loads(raw)

    def download(self, artifact_id, destination, expected):
        # GitHub returns a signed HTTPS download. Never forward its API token.
        try:
            with self.request('/actions/artifacts/' + str(artifact_id) + '/zip'):
                raise Blocked('Expected signed artifact redirect')
        except urllib.error.HTTPError as e:
            require(e.code == 302, 'Artifact download authorization failed')
            url = e.headers['Location']
        parsed = urllib.parse.urlsplit(url)
        require(parsed.scheme == 'https' and parsed.hostname and not parsed.username
                and not parsed.password and parsed.port in (None, 443),
                'Unsafe artifact redirect')
        require(parsed.hostname.endswith(('.blob.core.windows.net',
                '.actions.githubusercontent.com', '.githubusercontent.com')),
                'Unexpected artifact storage host')
        # Disallow further redirects to keep the trust boundary explicit.
        with urllib.request.build_opener(NoRedirect).open(url, timeout=60) as response:
            digest, count = hashlib.sha256(), 0
            with destination.open('xb') as out:
                while chunk := response.read(1024 * 1024):
                    count += len(chunk)
                    require(count <= MAX_ARCHIVE, 'Artifact exceeds size limit')
                    digest.update(chunk)
                    out.write(chunk)
        require('sha256:' + digest.hexdigest() == expected, 'GitHub artifact digest mismatch')


def latest_run(data, sha, workflow):
    candidates = [r for r in data.get('workflow_runs', []) if
        r.get('head_sha') == sha and r.get('head_branch') == BRANCH and
        r.get('head_repository', {}).get('full_name') == REPO and
        r.get('event') in ('push', 'workflow_dispatch') and
        r.get('path', '').split('@')[0] == '.github/workflows/' + workflow]
    require(candidates, 'Required workflow has no trusted run: ' + workflow)
    latest = max(candidates, key=lambda r: (r['id'], r.get('run_attempt', 1)))
    require(latest.get('status') == 'completed' and latest.get('conclusion') == 'success',
            'Latest required workflow is not successful: ' + workflow)
    return latest


def migration_fingerprint(tree):
    require(tree.get('truncated') is False, 'Truncated migration tree')
    return sorted((x['path'], x['sha']) for x in tree['tree'] if
                  x['path'].startswith('migrations/') or x['path'] == 'scripts/migrate.mjs')


def verify_release(gh, sha, current):
    branch = gh.get('/branches/' + urllib.parse.quote(BRANCH, safe=''))
    require(branch['commit']['sha'] == sha, 'Release is not the current trusted branch head')
    comparison = gh.get('/compare/' + current + '...' + sha)
    require(comparison.get('status') in ('ahead', 'identical'), 'Release is not a forward update')
    target_tree = gh.get('/git/trees/' + sha + '?recursive=1')
    require(migration_fingerprint(gh.get('/git/trees/' + current + '?recursive=1')) ==
            migration_fingerprint(target_tree),
            'Schema or migration change requires separate administrator review')
    runs = []
    for wf in ('independent-ci.yml', 'cloud-image.yml', 'qa-automation-tests.yml'):
        q = urllib.parse.urlencode({'head_sha': sha, 'branch': BRANCH, 'per_page': 100})
        runs.append(latest_run(gh.get('/actions/workflows/' + wf + '/runs?' + q), sha, wf))
    items = gh.get('/actions/runs/' + str(runs[1]['id']) + '/artifacts?per_page=100')
    artifacts = [a for a in items.get('artifacts', []) if a.get('name') ==
                 'imprint-cloud-image-' + sha and a.get('expired') is False]
    require(len(artifacts) == 1, 'Expected one unexpired release artifact')
    artifact = artifacts[0]
    require(re.fullmatch(r'sha256:[a-f0-9]{64}', artifact.get('digest', '')),
            'Artifact digest missing')
    require(0 < artifact['size_in_bytes'] <= MAX_ARCHIVE, 'Artifact too large')
    provenance = artifact.get('workflow_run', {})
    require(provenance.get('id') == runs[1]['id'] and provenance.get('head_sha') == sha
            and provenance.get('head_branch') == BRANCH, 'Artifact provenance mismatch')
    artifact = dict(artifact)
    artifact['verified_run_attempts'] = []
    for r in runs:
        attempt = r.get('run_attempt')
        require(type(attempt) is int and attempt > 0, 'Invalid workflow attempt number')
        artifact['verified_run_attempts'].append({'id': r['id'], 'attempt': attempt})
    artifact['migration_names'] = sorted(x['path'].split('/')[-1] for x in target_tree['tree']
        if x.get('type', 'blob') == 'blob' and x['path'].startswith('migrations/') and x['path'].endswith('.sql'))
    return artifact, [r['id'] for r in runs]


def unpack(archive, directory):
    names = {'imprint-image.tar.gz', 'imprint-image.tar.gz.sha256'}
    with zipfile.ZipFile(archive) as z:
        require(len(z.infolist()) == 2 and set(z.namelist()) == names, 'Unexpected ZIP entries')
        for info in z.infolist():
            mode = info.external_attr >> 16
            require(not stat.S_ISLNK(mode) and not info.is_dir(), 'Unsafe ZIP entry')
            limit = MAX_IMAGE if info.filename.endswith('.gz') else 512
            require(0 < info.file_size <= limit, 'ZIP entry exceeds limit')
            with z.open(info) as src, (directory / info.filename).open('xb') as out:
                total = 0
                while chunk := src.read(1024 * 1024):
                    total += len(chunk)
                    require(total <= limit, 'ZIP expansion exceeds limit')
                    out.write(chunk)
    image = directory / 'imprint-image.tar.gz'
    expected = (directory / 'imprint-image.tar.gz.sha256').read_text().strip()
    match = re.fullmatch(r'([a-f0-9]{64})\s+\*?imprint-image\.tar\.gz', expected)
    require(match is not None, 'Invalid image checksum file')
    with image.open('rb') as f:
        require(hashlib.file_digest(f, 'sha256').hexdigest() == match[1], 'Image digest mismatch')
    return image


def validate_image_archive(path, sha):
    """Prevent a multi-image archive from retagging an unrelated client image."""
    manifest = None
    index = None
    total = 0
    with tarfile.open(path, 'r|gz') as archive:
        for member in archive:
            clean = member.name.removeprefix('./')
            require(not clean.startswith('/') and '..' not in clean.split('/') and
                    not member.issym() and not member.islnk() and
                    (member.isfile() or member.isdir()), 'Unsafe Docker archive member')
            total += member.size
            require(total <= 2 * GIB, 'Docker image expansion exceeds safety allowance')
            if clean in ('manifest.json', 'index.json'):
                require(member.size <= 1_000_000, 'Oversized Docker image manifest')
                document = json.load(archive.extractfile(member))
                if clean == 'manifest.json':
                    require(manifest is None, 'Duplicate image manifest')
                    manifest = document
                else:
                    require(index is None, 'Duplicate image index')
                    index = document
    require(isinstance(manifest, list) and len(manifest) == 1 and
            manifest[0].get('RepoTags') == ['imprint-staging:' + sha],
            'Docker archive contains an unexpected image tag')
    if index is not None:
        require(isinstance(index, dict), 'Invalid OCI index')
        for descriptor in index.get('manifests', []):
            annotations = descriptor.get('annotations', {})
            for key in ('org.opencontainers.image.ref.name', 'io.containerd.image.name'):
                if key in annotations:
                    require(annotations[key] in (sha, 'imprint-staging:' + sha,
                            'docker.io/library/imprint-staging:' + sha),
                            'Unexpected OCI image reference')


def activate(image, sha, old, client_id, directory):
    """Application-only replacement; no database migrations or automatic data restore."""
    envfile = directory / 'qa.env'
    envfile.write_text('\n'.join(validate_environment(old['Config']['Env'])) + '\n')
    envfile.chmod(0o600)
    root_file('/usr/local/sbin/imprint-qa-backup')
    run('/usr/local/sbin/imprint-qa-backup', timeout=180)
    backup = 'imprint-qa-app-auto-backup-' + uuid.uuid4().hex[:12]
    stopped = renamed = False
    audit('backup_verified', sha=sha, rollback_container=backup)
    try:
        # Mark before execution: a killed/failed stop may have stopped the process.
        stopped = True
        run('docker', 'stop', APP, timeout=45)
        run('docker', 'rename', APP, backup)
        renamed = True
        run('docker', 'run', '-d', '--name', APP, '--network', 'imprint-qa',
            '--env-file', str(envfile), '--restart=no', '--memory', '384m',
            '--memory-swap', '768m', '--pids-limit', '256', '--cap-drop=ALL',
            '--security-opt=no-new-privileges', '-p', '127.0.0.1:3002:3000', image,
            timeout=90)
        for _ in range(30):
            if healthy_pair():
                active = inspect(APP)
                require(active['Config']['Image'] == image and
                        active['Image'] == run('docker', 'image', 'inspect', '-f', '{{.Id}}', image),
                        'Active image identity mismatch')
                require(inspect(CLIENT)['Id'] == client_id, 'Client container changed')
                audit('activated', sha=sha, image_id=active['Image'], rollback_container=backup)
                return
            time.sleep(2)
        raise Blocked('New QA release failed health checks')
    except BaseException:
        # Preserve failed container and original; never prune or remove either.
        try:
            if renamed:
                probe = subprocess.run(['docker', 'container', 'inspect', APP],
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=15)
                if probe.returncode == 0:
                    run('docker', 'stop', APP, timeout=45)
                    run('docker', 'rename', APP, 'imprint-qa-app-failed-' + uuid.uuid4().hex[:12])
                run('docker', 'rename', backup, APP)
            if stopped:
                run('docker', 'start', APP)
            recovered = False
            for _ in range(30):
                if healthy_pair():
                    recovered = True
                    break
                time.sleep(2)
            require(recovered and inspect(APP)['Id'] == old['Id'], 'Rollback requires administrator')
            audit('rolled_back', sha=sha, previous_image=old['Config']['Image'])
        except BaseException:
            audit('rollback_failed', sha=sha, intervention_required=True)
            raise Blocked('Rollback could not be verified; administrator required') from None
        raise



def atomic_record(path, data):
    """Root-only atomic receipts; never write caller-provided paths."""
    destination = Path(path)
    fd, name = tempfile.mkstemp(prefix='.receipt-', dir=destination.parent)
    try:
        with os.fdopen(fd, 'w') as out:
            json.dump(data, out, sort_keys=True)
            out.write('\n')
            out.flush()
            os.fsync(out.fileno())
        os.replace(name, destination)
        directory = os.open(destination.parent, os.O_DIRECTORY)
        try: os.fsync(directory)
        finally: os.close(directory)
    finally:
        if os.path.exists(name): os.unlink(name)


def record_verified_release(sha, artifact, runs):
    qa, _ = state_snapshot()
    require(qa['Config']['Image'] == 'imprint-staging:' + sha,
            'Verified QA image changed before receipt')
    require(qa['Image'] == run('docker', 'image', 'inspect', '-f', '{{.Id}}',
                               'imprint-staging:' + sha), 'Verified QA image ID changed')
    receipt = {'version': 1, 'scope': 'qa-runtime', 'repository': REPO,
               'branch': BRANCH, 'sha': sha, 'image_id': qa['Image'],
               'qa_container_id': qa['Id'], 'verified_at': int(time.time()),
               'artifact_id': artifact['id'], 'artifact_digest': artifact['digest'],
               'required_run_ids': runs,
               'required_run_attempts': artifact['verified_run_attempts']}
    atomic_record(STATE / 'verified-release.json', receipt)
    audit('qa_release_verified', sha=sha, image_id=qa['Image'],
          artifact_id=artifact['id'], artifact_digest=artifact['digest'])


def release(sha, token):
    require(SHA.fullmatch(sha), 'Invalid release SHA')
    root_file(ENABLED, 0o600)
    require(ENABLED.read_text().strip() == 'qa-only', 'Automatic QA release not enabled')
    old, client = state_snapshot()
    current = old['Config']['Image'].split(':')[1]
    if current == sha:
        existing = STATE / 'verified-release.json'
        if existing.exists():
            root_file(existing, 0o600)
            require(existing.stat().st_size <= 16384, 'Oversized QA receipt')
            previous = json.loads(existing.read_text())
            artifact, runs = verify_release(GitHub(token), sha, current)
            require(previous.get('scope') == 'qa-runtime' and previous.get('repository') == REPO and
                    previous.get('branch') == BRANCH and previous.get('sha') == sha and
                    previous.get('qa_container_id') == old['Id'] and previous.get('image_id') == old['Image'] and
                    previous.get('artifact_id') == artifact['id'] and previous.get('artifact_digest') == artifact['digest'],
                    'Already-active QA lacks matching artifact provenance')
            record_verified_release(sha, artifact, runs)
        # Legacy manually-loaded QA without provenance cannot authorize client promotion.
        audit('already_active', sha=sha)
        return
    gh = GitHub(token)
    artifact, runs = verify_release(gh, sha, current)
    # Keep a conservative 4 GiB reserve plus two archives and image expansion.
    needed = 4 * GIB + 2 * artifact['size_in_bytes'] + 2 * GIB
    require(shutil.disk_usage(STATE).free >= needed, 'Insufficient storage; no automatic cleanup permitted')
    with tempfile.TemporaryDirectory(prefix='release-', dir=STATE) as tmp:
        directory = Path(tmp)
        archive = directory / 'artifact.zip'
        gh.download(artifact['id'], archive, artifact['digest'])
        image_file = unpack(archive, directory)
        audit('artifact_verified', sha=sha, artifact_id=artifact['id'], ci_runs=runs,
              artifact_digest=artifact['digest'])
        validate_image_archive(image_file, sha)
        run('docker', 'load', '-i', str(image_file), timeout=300)
        image = 'imprint-staging:' + sha
        run('docker', 'image', 'inspect', image)
        require(shutil.disk_usage(STATE).free >= 4 * GIB, 'Storage reserve breached before activation')
        # Recheck branch head and trusted runs after slow download/load.
        verify_release(gh, sha, current)
        activate(image, sha, old, client['Id'], directory)
        record_verified_release(sha, artifact, runs)


def main():
    os.umask(0o077)
    require(os.geteuid() == 0, 'Administrator context required')
    require(len(sys.argv) in (2, 3), 'Invalid command')
    command = sys.argv[1]
    require((command == 'status' and len(sys.argv) == 2) or
            (command == 'release' and len(sys.argv) == 3 and SHA.fullmatch(sys.argv[2])),
            'Command is not allowed')
    STATE.mkdir(mode=0o700, exist_ok=True)
    s = STATE.lstat()
    require(stat.S_ISDIR(s.st_mode) and s.st_uid == 0 and
            stat.S_IMODE(s.st_mode) == 0o700, 'Unsafe state directory')
    with open('/run/lock/imprint-release.lock', 'a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise Blocked('Another deployment operation is active') from None
        if command == 'status':
            qa, _ = state_snapshot()
            audit('status', active_image=qa['Config']['Image'],
                  image_id=qa['Image'], free_bytes=shutil.disk_usage(STATE).free,
                  enabled=policy_enabled(), broker=BROKER_VERSION)
            return
        raw = sys.stdin.buffer.read(8193)
        require(len(raw) <= 8192, 'Token envelope too large')
        envelope = json.loads(raw)
        require(isinstance(envelope, dict) and set(envelope) == {'token'}, 'Invalid token envelope')
        release(sys.argv[2], envelope['token'])

if __name__ == '__main__':
    signal.signal(signal.SIGTERM, lambda *_: (_ for _ in ()).throw(InterruptedError('Termination requested')))
    try:
        main()
    except BaseException as e:
        # Fixed classification only: upstream URLs, tokens, env and stderr are private.
        message = str(e) if isinstance(e, Blocked) else 'Release operation failed: ' + type(e).__name__
        print(json.dumps({'event': 'blocked_or_failed', 'reason': message}), file=sys.stderr)
        sys.exit(1)
