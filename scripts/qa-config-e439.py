#!/usr/bin/python3
"""Fixed, administrator-only QA configuration transaction. No client mutations.
Use --check (default), --apply-approved-qa-config, or --rollback TRANSACTION.
Run with python3 -I -B. Credentials/snapshots remain in root-private local files.
"""
from __future__ import annotations
import argparse
import base64
import contextlib
import copy
import fcntl
import hashlib
import http.client
import importlib.util
import json
import os
from pathlib import Path
import re
import signal
import socket
import stat
import sys
import tempfile
import time
import uuid

APP = 'imprint-qa-app'
TARGET = {
    'IMPRINT_OPENROUTER_RETENTION': 'approved_safety_retention',
    'IMPRINT_OPENROUTER_MODELS': 'openai/gpt-6.2-sol',
}
PAIR = Path('/usr/local/lib/imprint-paired-release-e391.py')
HELPERS = Path('/usr/local/lib/imprint-release-e380')
PLAN = Path('/etc/imprint/paired-release-policy.json')
CP = Path('/etc/imprint/client-release-policy.json')
PUBLIC = Path('/etc/nginx/conf.d/imprint-public.conf')
QA_RECEIPT = Path('/var/lib/imprint-qa-automation/verified-release.json')
QA_ENABLE = Path('/etc/imprint/qa-automation-enabled')
STATE = Path('/var/lib/imprint-qa-config-e439')
# Git object hashes pin reviewed bytes, including E404's installed E391 successor.
# No controller is installed, replaced or rewritten by this utility.
PAIR_BLOBS = {
    '55de4f87784cb09ad428c9f11ebdf4b9078ce0ea',  # original E391
    '43cfd40da3db53b1d47351d34ed759538ab56133',  # E391 + E396 staged support
    'a53eeadabcbfb9e8599e8f294b7c80576e41eec5',  # E391 + E396 + E404
}
PROTECTED = (PAIR, HELPERS / 'qa-release-controller.py',
             HELPERS / 'client-release-controller.py', PLAN, CP, PUBLIC)
LOCKS = ('imprint-qa-install.lock', 'imprint-release.lock', 'imprint-qa-deploy.lock')
ID = re.compile(r'[a-f0-9]{64}')
TX = re.compile(r'[a-f0-9]{32}')
SHA = re.compile(r'[a-f0-9]{40}')
HEX = re.compile(r'[a-f0-9]{64}')
TERMINAL = ('committed', 'rolled_back')


class Blocked(RuntimeError):
    """Only fixed, non-secret reason codes may be exposed to the operator."""


def require(condition, code):
    if not condition:
        raise Blocked(code)


def encoded(value):
    return (json.dumps(value, sort_keys=True, separators=(',', ':')) + '\n').encode()


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def fingerprint(env):
    # Exact E391 binding convention: digest(sorted(Config.Env)), no newline.
    values(env)
    return digest(json.dumps(sorted(env), separators=(',', ':')).encode())


def values(env):
    require(isinstance(env, list), 'invalid_environment')
    result = {}
    for item in env:
        require(isinstance(item, str) and '=' in item and
                not any(c in item for c in ('\n', '\r', '\x00')), 'invalid_environment')
        key, value = item.split('=', 1)
        require(re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*', key) is not None,
                'invalid_environment_key')
        require(key not in result, 'duplicate_environment_key')
        result[key] = value
    return result


def updated_environment(env):
    before = values(env)
    result = [k + '=' + TARGET.get(k, v) for k, v in before.items()]
    result += [k + '=' + v for k, v in TARGET.items() if k not in before]
    require({k: v for k, v in values(result).items() if k not in TARGET} ==
            {k: v for k, v in before.items() if k not in TARGET}, 'unauthorized_environment_change')
    return result


def secure(path, directory=False, private=False):
    """Check all parents too; never follow a symlink into a privileged write."""
    path = Path(path)
    for parent in reversed(path.parents):
        s = parent.lstat()
        require(stat.S_ISDIR(s.st_mode) and s.st_uid == 0 and not s.st_mode & 0o022,
                'unsafe_parent_directory')
    s = path.lstat()
    require((stat.S_ISDIR(s.st_mode) if directory else stat.S_ISREG(s.st_mode)) and
            s.st_uid == 0 and not s.st_mode & 0o022, 'unsafe_root_owned_path')
    if private:
        require(stat.S_IMODE(s.st_mode) == (0o700 if directory else 0o600),
                'unsafe_private_permissions')
    return s


def read_bytes(path, limit=1024 * 1024, private=False):
    s = secure(path, private=private)
    require(s.st_size <= limit, 'oversized_private_record')
    with open(path, 'rb') as f:
        raw = f.read(limit + 1)
    require(len(raw) <= limit, 'oversized_private_record')
    return raw


def read_json(path):
    value = json.loads(read_bytes(path, private=True))
    require(isinstance(value, dict), 'invalid_private_record')
    return value


def atomic(path, raw):
    path = Path(path)
    secure(path.parent, directory=True)
    if path.exists() or path.is_symlink():
        secure(path, private=True)
    fd, name = tempfile.mkstemp(prefix='.e439-', dir=path.parent)
    try:
        with os.fdopen(fd, 'wb') as f:
            f.write(raw)
            f.flush()
            os.fsync(f.fileno())
        os.chmod(name, 0o600)
        os.replace(name, path)
        fd = os.open(path.parent, os.O_DIRECTORY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
    finally:
        if os.path.exists(name):
            os.unlink(name)


def journal(path, value):
    atomic(path, encoded(value))


def git_blob(raw):
    return hashlib.sha1(b'blob ' + str(len(raw)).encode() + b'\x00' + raw).hexdigest()


class UnixHTTP(http.client.HTTPConnection):
    def __init__(self):
        super().__init__('localhost', timeout=75)

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect('/var/run/docker.sock')


class Docker:
    """Local socket only. Never pull, exec, remove, migrate, or send credentials remotely."""
    def __init__(self):
        version = self.request('GET', '/version', versioned=False)
        server = tuple(map(int, version['ApiVersion'].split('.')))
        minimum = tuple(map(int, version.get('MinAPIVersion', '1.24').split('.')))
        selected = min(server, (1, 47))
        require(selected >= max(minimum, (1, 41)), 'unsupported_docker_api')
        self.version = '/v' + '.'.join(map(str, selected))

    def request(self, method, path, data=None, versioned=True, missing=False):
        connection = UnixHTTP()
        try:
            payload = encoded(data) if data is not None else None
            connection.request(method, (self.version if versioned else '') + path,
                               body=payload, headers={'Content-Type': 'application/json'})
            response = connection.getresponse()
            raw = response.read(2 * 1024 * 1024 + 1)
            require(len(raw) <= 2 * 1024 * 1024, 'oversized_docker_response')
            if missing and response.status == 404:
                return None
            require(200 <= response.status < 300, 'docker_operation_failed')
            return json.loads(raw) if raw.strip() else None
        except (OSError, http.client.HTTPException, ValueError):
            raise Blocked('docker_unavailable_or_invalid_response') from None
        finally:
            connection.close()

    def inspect(self, target, missing=False):
        require(ID.fullmatch(target) or target == APP or
                re.fullmatch(r'imprint-qa-config-e439-(new|old|failed)-[a-f0-9]{32}', target),
                'invalid_qa_target')
        return self.request('GET', '/containers/' + target + '/json', missing=missing)

    def create(self, name, body):
        result = self.request('POST', '/containers/create?name=' + name, body)
        require(isinstance(result, dict) and ID.fullmatch(result.get('Id', '')),
                'invalid_created_container_id')
        # All Docker warnings are private; any warning is a fail-closed condition.
        require(not result.get('Warnings'), 'docker_create_warning')
        return result['Id']

    def change(self, target, action, data=None):
        require(ID.fullmatch(target), 'immutable_container_id_required')
        require(action in ('stop?t=30', 'start', 'update') or
                re.fullmatch(r'rename\?name=(imprint-qa-app|imprint-qa-config-e439-(old|failed)-[a-f0-9]{32})', action),
                'invalid_qa_operation')
        return self.request('POST', '/containers/' + target + '/' + action, data)


class Context:
    def __init__(self):
        raw = read_bytes(PAIR)
        require(git_blob(raw) in PAIR_BLOBS, 'installed_pair_revision_not_reviewed')
        for path in PROTECTED:
            read_bytes(path)
        spec = importlib.util.spec_from_file_location('e439_installed_pair', PAIR)
        self.pair = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.pair)
        self.client = self.pair.load_helpers()  # independently checks E380 hashes

    def snapshot(self, healthy=True):
        p = self.pair.plan()
        require(p['mode'] == 'automatic' and not p.get('pending'),
                'paired_policy_not_idle_automatic')
        c = self.client
        objects = self.pair.boundaries(c, p) if healthy else c.container_snapshot()
        qa = objects[1]
        c.qa.validate_environment(qa['Config']['Env'])
        env = c.environment(objects[0]['Config']['Env'])
        require(all(env.get(k, '0') != '1' for k in
                    ('IMPRINT_ENABLE_CLIENT_AI', 'IMPRINT_REALTIME_SEMANTIC')),
                'client_ai_already_enabled_requires_separate_review')
        return objects

    def health(self):
        c = self.client
        try:
            for name in (c.DB, c.QA_DB):
                c.run('docker', 'exec', name, 'pg_isready', '-q', timeout=10)
            state = c.inspect(APP)['State']
            return (state['Running'] is True and not state.get('Restarting') and
                    not state.get('Paused') and state.get('Health', {}).get('Status', 'healthy') == 'healthy' and
                    c.qa.health(3002) and c.client_health() and c.public_health())
        except (c.Blocked, OSError):
            return False

    def protected(self):
        c = self.client
        # Does not require QA availability during a recovery operation.
        result = []
        for name in (c.APP, c.DB, c.QA_DB):
            obj = c.inspect(name)
            require(obj['State']['Running'] is True, 'protected_runtime_not_running')
            result.append(stable(obj))
        return result


def stable(obj):
    return {k: copy.deepcopy(obj.get(k)) for k in
            ('Id', 'Image', 'Config', 'HostConfig', 'Mounts', 'RestartCount')} | {
                'networks': copy.deepcopy(obj['NetworkSettings']['Networks']),
                'running': obj['State']['Running'],
                'started_at': obj['State'].get('StartedAt'),
                'pid': obj['State'].get('Pid'),
            }


def network_settings(obj):
    networks = obj['NetworkSettings']['Networks']
    require(set(networks) == {'imprint-qa'}, 'unexpected_qa_network')
    endpoint = networks['imprint-qa']
    require(not endpoint.get('IPAMConfig') and not endpoint.get('Links') and
            not endpoint.get('GwPriority'), 'unsupported_static_network_settings')
    return {k: copy.deepcopy(endpoint.get(k)) for k in ('Aliases', 'DriverOpts')}


def payload(old, env):
    config = copy.deepcopy(old['Config'])
    config['Env'] = env
    host = copy.deepcopy(old['HostConfig'])
    require(not old.get('Mounts') and not host.get('Binds') and not host.get('Mounts') and
            not config.get('Volumes') and not host.get('AutoRemove'), 'unsupported_qa_mount_or_removal')
    require(host.get('NetworkMode') == 'imprint-qa' and not host.get('Privileged') and
            not host.get('CapAdd') and not host.get('Devices') and not host.get('PidMode'),
            'unsafe_qa_security_settings')
    require('ALL' in [x.upper() for x in host.get('CapDrop', [])] and
            any(x in ('no-new-privileges', 'no-new-privileges:true') for x in host.get('SecurityOpt', [])),
            'qa_security_baseline_missing')
    return {**config, 'HostConfig': host,
            'NetworkingConfig': {'EndpointsConfig': {'imprint-qa': network_settings(old)}}}


def host_settings(host):
    # Docker can materialize an omitted/default OOM-killer flag as false on
    # create. Both mean OOM killing remains enabled. No other field is elided.
    result = copy.deepcopy(host)
    if 'OomKillDisable' in result and result['OomKillDisable'] is None:
        result['OomKillDisable'] = False
    return result


def equivalent(actual, old, env):
    require(actual['Image'] == old['Image'], 'qa_image_changed')
    expected = copy.deepcopy(old['Config'])
    expected['Env'] = env
    require(actual['Config'] == expected, 'qa_configuration_not_preserved')
    require(host_settings(actual['HostConfig']) == host_settings(old['HostConfig']),
            'qa_security_or_resources_changed')
    require(actual.get('Mounts') == old.get('Mounts') and
            network_settings(actual) == network_settings(old), 'qa_isolation_changed')
    network_id = actual['NetworkSettings']['Networks']['imprint-qa'].get('NetworkID')
    expected_id = old['NetworkSettings']['Networks']['imprint-qa'].get('NetworkID')
    # Created/stopped containers have no allocated endpoint yet. The requested
    # network name is checked above; require the exact network ID when running.
    require(network_id == expected_id or
            (actual['State']['Running'] is False and network_id == ''),
            'qa_network_identity_changed')


def file_binding():
    return {str(p): {'sha256': digest(read_bytes(p)),
                     'mode': stat.S_IMODE(p.lstat().st_mode)} for p in PROTECTED}


def receipt_matches(row, qa):
    require(row.get('version') == 1 and row.get('scope') == 'qa-runtime' and
            row.get('repository') == 'rexxdavid/Imprint-new' and
            row.get('branch') == 'feature/integrated-discovery-e229' and
            row.get('sha') == qa['Config']['Image'].removeprefix('imprint-staging:') and
            SHA.fullmatch(row.get('sha', '')) and
            row.get('image_id') == qa['Image'] and row.get('qa_container_id') == qa['Id'],
            'qa_release_receipt_does_not_match_runtime')
    require(type(row.get('verified_at')) is int and 0 < row['verified_at'] <= int(time.time()) and
            type(row.get('artifact_id')) is int and row['artifact_id'] > 0 and
            re.fullmatch(r'sha256:[a-f0-9]{64}', row.get('artifact_digest', '')) and
            isinstance(row.get('required_run_ids'), list) and len(row['required_run_ids']) == 3 and
            all(type(x) is int and x > 0 for x in row['required_run_ids']) and
            isinstance(row.get('required_run_attempts'), list) and
            len(row['required_run_attempts']) == 3 and
            all(isinstance(x, dict) and type(x.get('attempt')) is int and x['attempt'] > 0 and
                x.get('id') == rid for x, rid in zip(row['required_run_attempts'], row['required_run_ids'])),
            'qa_release_provenance_missing')
    # A config change does NOT renew the original build verification timestamp.


class Utility:
    def __init__(self, context, docker):
        self.context, self.docker = context, docker

    def preflight(self):
        if STATE.exists() or STATE.is_symlink():
            secure(STATE, directory=True, private=True)
            pointer = STATE / 'current.json'
            if pointer.exists() or pointer.is_symlink():
                current = read_json(pointer)
                require(TX.fullmatch(current.get('transaction', '')), 'invalid_transaction_pointer')
                j = read_json(STATE / current['transaction'] / 'journal.json')
                require(j.get('status') in TERMINAL, 'unfinished_transaction_use_explicit_rollback')
        objects = self.context.snapshot()
        # Compare and clone through ONE negotiated Engine API version. The CLI
        # used by E380 may render newer/deprecated fields differently (e.g.
        # OomKillDisable null versus false); do not mix its representation.
        old = copy.deepcopy(self.docker.inspect(APP))
        require(old['Id'] == objects[1]['Id'] and old['Image'] == objects[1]['Image'],
                'qa_identity_changed_between_inspections')
        require(ID.fullmatch(old['Id']) and old['State']['Running'], 'qa_not_running')
        env = updated_environment(old['Config']['Env'])
        payload(old, env)
        raw = read_bytes(QA_RECEIPT, private=True)
        receipt_matches(json.loads(raw), old)
        return {'old': old, 'new_env': env, 'receipt_before': base64.b64encode(raw).decode(),
                'protected': self.context.protected(), 'files': file_binding()}

    def unchanged(self, before):
        require(self.context.protected() == before['protected'], 'client_or_database_changed')
        require(file_binding() == before['files'], 'controllers_policy_or_route_changed')
        require(not QA_ENABLE.exists() and not QA_ENABLE.is_symlink(), 'individual_qa_policy_changed')

    def wait_health(self):
        for attempt in range(30):
            if self.context.health():
                return
            time.sleep(2)
        raise Blocked('qa_or_protected_health_failed')

    def check(self):
        before = self.preflight()
        return {'event': 'qa_config_check_passed', 'record': 'E439', 'changes_applied': False,
                'configuration_already_matches': before['old']['Config']['Env'] == before['new_env'],
                'paired_policy_mode': 'automatic', 'client_ai_enabled': False,
                'allowed_keys': sorted(TARGET)}

    def apply(self):
        before = self.preflight()
        if before['old']['Config']['Env'] == before['new_env']:
            return {'event': 'qa_config_already_matches', 'changes_applied': False,
                    'health_verified': True, 'paired_policy_unchanged': True}
        if not STATE.exists():
            secure(STATE.parent, directory=True)
            STATE.mkdir(mode=0o700)
        secure(STATE, directory=True, private=True)
        tx = uuid.uuid4().hex
        directory = STATE / tx
        directory.mkdir(mode=0o700)
        journal(directory / 'before.json', before)
        j = {'version': 1, 'record': 'E439', 'transaction': tx, 'status': 'prepared',
             'old_id': before['old']['Id'], 'new_name': 'imprint-qa-config-e439-new-' + tx,
             'backup_name': 'imprint-qa-config-e439-old-' + tx, 'candidate_id': None}
        journal(directory / 'journal.json', j)
        journal(STATE / 'current.json', {'transaction': tx})
        try:
            self.unchanged(before)
            j['candidate_id'] = self.docker.create(j['new_name'], payload(before['old'], before['new_env']))
            journal(directory / 'journal.json', j)
            candidate = self.docker.inspect(j['candidate_id'])
            equivalent(candidate, before['old'], before['new_env'])
            require(not candidate['State']['Running'], 'candidate_started_unexpectedly')
            # Record intent BEFORE any operation; recovery inspects actual immutable IDs.
            j['status'] = 'switching'
            journal(directory / 'journal.json', j)
            self.unchanged(before)
            self.docker.change(j['old_id'], 'update', {'RestartPolicy': {'Name': 'no', 'MaximumRetryCount': 0}})
            self.docker.change(j['old_id'], 'stop?t=30')
            self.docker.change(j['old_id'], 'rename?name=' + j['backup_name'])
            self.docker.change(j['candidate_id'], 'rename?name=' + APP)
            self.docker.change(j['candidate_id'], 'start')
            self.wait_health()
            self.unchanged(before)
            active = self.docker.inspect(APP)
            require(active['Id'] == j['candidate_id'] and active['State']['Running'], 'unexpected_qa_identity')
            equivalent(active, before['old'], before['new_env'])
            require(read_bytes(QA_RECEIPT, private=True) == base64.b64decode(before['receipt_before']),
                    'qa_receipt_changed_during_update')
            receipt = json.loads(base64.b64decode(before['receipt_before']))
            receipt['qa_container_id'] = active['Id']
            receipt['configuration_change'] = {
                'record': 'E439', 'transaction': tx, 'previous_qa_container_id': j['old_id'],
                'environment_sha256': fingerprint(before['new_env']), 'provenance_refreshed': False,
            }
            # Journal the exact permitted receipt before replacing it, including crash recovery.
            j['receipt_after'] = base64.b64encode(encoded(receipt)).decode()
            j['status'] = 'reconciling'
            journal(directory / 'journal.json', j)
            atomic(QA_RECEIPT, encoded(receipt))
            self.unchanged(before)
            receipt_matches(read_json(QA_RECEIPT), self.docker.inspect(APP))
            self.wait_health()
            self.unchanged(before)
            equivalent(self.docker.inspect(APP), before['old'], before['new_env'])
            j.update(status='committed', completed_at=int(time.time()),
                     environment_before_sha256=fingerprint(before['old']['Config']['Env']),
                     environment_after_sha256=fingerprint(before['new_env']))
            journal(directory / 'journal.json', j)
        except BaseException:
            try:
                self.rollback(tx)
            except BaseException:
                # Keep durable evidence. Never claim successful rollback when unverified.
                raise Blocked('rollback_unverified_administrator_required_transaction_' + tx) from None
            raise Blocked('qa_config_failed_original_restored_transaction_' + tx) from None
        return {'event': 'qa_config_updated', 'record': 'E439', 'transaction': tx,
                'changes_applied': True, 'changed_keys': sorted(TARGET),
                'health_verified': True, 'client_unchanged': True, 'databases_unchanged': True,
                'controllers_unchanged': True, 'paired_policy_unchanged': True,
                'paired_policy_mode': 'automatic', 'provenance_refreshed': False,
                'environment_sha256': j['environment_after_sha256'],
                'rollback': '--rollback ' + tx}

    def rollback(self, tx):
        require(TX.fullmatch(tx) is not None, 'invalid_transaction')
        secure(STATE, directory=True, private=True)
        require(read_json(STATE / 'current.json').get('transaction') == tx,
                'not_latest_transaction_do_not_rollback_a_newer_release')
        directory = STATE / tx
        secure(directory, directory=True, private=True)
        j, before = read_json(directory / 'journal.json'), read_json(directory / 'before.json')
        require(j.get('transaction') == tx and j.get('old_id') == before['old']['Id'], 'invalid_journal')
        self.unchanged(before)
        original = self.docker.inspect(j['old_id'])
        # Only the restart policy was temporarily changed on the retained original.
        expected = copy.deepcopy(before['old'])
        expected['HostConfig']['RestartPolicy'] = original['HostConfig']['RestartPolicy']
        require(original['HostConfig']['RestartPolicy'] in (
                    before['old']['HostConfig']['RestartPolicy'], {'Name': 'no', 'MaximumRetryCount': 0}),
                'original_restart_policy_drift')
        equivalent(original, expected, before['old']['Config']['Env'])
        candidate = (self.docker.inspect(j['candidate_id'], missing=True) if j.get('candidate_id')
                     else self.docker.inspect(j['new_name'], missing=True))
        current = self.docker.inspect(APP, missing=True)
        allowed = {j['old_id']} | ({candidate['Id']} if candidate else set())
        require(current is None or current['Id'] in allowed, 'newer_qa_release_refuse_rollback')
        old_raw = base64.b64decode(before['receipt_before'])
        allowed_receipts = [old_raw]
        if j.get('receipt_after'):
            allowed_receipts.append(base64.b64decode(j['receipt_after']))
        require(read_bytes(QA_RECEIPT, private=True) in allowed_receipts,
                'newer_qa_receipt_refuse_rollback')
        if j['status'] == 'rolled_back':
            require(current and current['Id'] == j['old_id'] and current['State']['Running'],
                    'rolled_back_runtime_changed')
            self.wait_health()
            return {'event': 'qa_config_already_rolled_back', 'transaction': tx}
        if j['status'] == 'prepared':
            # Creation/validation failed before a switch. The exact original
            # is still serving. Retain any rejected, never-started candidate;
            # do not mutate an object that failed the clone validation.
            require(current and current['Id'] == j['old_id'] and current['State']['Running']
                    and (candidate is None or candidate['State']['Running'] is False)
                    and read_bytes(QA_RECEIPT, private=True) == old_raw,
                    'pre_switch_abort_runtime_changed')
            equivalent(current, before['old'], before['old']['Config']['Env'])
            self.wait_health()
            self.unchanged(before)
            j.update(status='rolled_back', original_untouched=True,
                     rollback_verified_at=int(time.time()))
            journal(directory / 'journal.json', j)
            return {'event': 'qa_config_rolled_back', 'transaction': tx,
                    'health_verified': True, 'original_container_restored': True,
                    'original_untouched': True, 'paired_policy_unchanged': True}
        # Validate candidate before changing anything. A stopped retained failed candidate
        # may already have restart=no after an interrupted recovery.
        if candidate:
            target = copy.deepcopy(before['old'])
            target['HostConfig']['RestartPolicy'] = candidate['HostConfig']['RestartPolicy']
            require(candidate['HostConfig']['RestartPolicy'] in (
                        before['old']['HostConfig']['RestartPolicy'], {'Name': 'no', 'MaximumRetryCount': 0}),
                    'candidate_restart_policy_drift')
            equivalent(candidate, target, before['new_env'])
        j['status'] = 'rolling_back'
        journal(directory / 'journal.json', j)
        if candidate:
            self.docker.change(candidate['Id'], 'update', {'RestartPolicy': {'Name': 'no', 'MaximumRetryCount': 0}})
            if candidate['State']['Running']:
                self.docker.change(candidate['Id'], 'stop?t=30')
            self.docker.change(candidate['Id'], 'rename?name=imprint-qa-config-e439-failed-' + tx)
        if original['Name'] != '/' + APP:
            self.docker.change(j['old_id'], 'rename?name=' + APP)
        self.docker.change(j['old_id'], 'update', {'RestartPolicy': before['old']['HostConfig']['RestartPolicy']})
        if not self.docker.inspect(j['old_id'])['State']['Running']:
            self.docker.change(j['old_id'], 'start')
        atomic(QA_RECEIPT, old_raw)
        self.wait_health()
        self.unchanged(before)
        active = self.docker.inspect(APP)
        require(active['Id'] == j['old_id'] and active['State']['Running'], 'rollback_identity_failed')
        equivalent(active, before['old'], before['old']['Config']['Env'])
        require(read_bytes(QA_RECEIPT, private=True) == old_raw, 'rollback_receipt_failed')
        j.update(status='rolled_back', rollback_verified_at=int(time.time()))
        journal(directory / 'journal.json', j)
        return {'event': 'qa_config_rolled_back', 'transaction': tx, 'health_verified': True,
                'original_container_restored': True, 'paired_policy_unchanged': True}


@contextlib.contextmanager
def locks():
    # Match the established E380/E391 lock order; never alter their policy to pause work.
    lockdir = Path('/run/lock').lstat()
    require(stat.S_ISDIR(lockdir.st_mode) and lockdir.st_uid == 0 and
            (not lockdir.st_mode & 0o022 or lockdir.st_mode & stat.S_ISVTX), 'unsafe_lock_directory')
    with contextlib.ExitStack() as stack:
        for name in LOCKS:
            path = Path('/run/lock') / name
            # /run/lock can be sticky/world-writable on Linux: O_NOFOLLOW + fstat
            # pin the actual root-owned regular inode before acquiring its lock.
            fd = os.open(path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
            stream = stack.enter_context(os.fdopen(fd, 'a'))
            s = os.fstat(stream.fileno())
            require(stat.S_ISREG(s.st_mode) and s.st_uid == 0 and not s.st_mode & 0o022,
                    'unsafe_release_lock')
            try:
                fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                raise Blocked('another_release_operation_active') from None
        yield


def main(argv=None):
    os.umask(0o077)
    sys.dont_write_bytecode = True
    require(os.geteuid() == 0, 'administrator_context_required')
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group()
    group.add_argument('--check', action='store_true')
    group.add_argument('--apply-approved-qa-config', action='store_true')
    group.add_argument('--rollback', metavar='TRANSACTION')
    args = parser.parse_args(argv)
    with locks():
        utility = Utility(Context(), Docker())
        if args.rollback:
            result = utility.rollback(args.rollback)
        elif args.apply_approved_qa_config:
            result = utility.apply()
        else:
            result = utility.check()
    print(json.dumps(result, sort_keys=True), flush=True)


if __name__ == '__main__':
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: (_ for _ in ()).throw(InterruptedError('interrupted')))
    try:
        main()
    except BaseException as error:
        if isinstance(error, SystemExit):
            raise
        reason = str(error) if isinstance(error, Blocked) else 'unexpected_failure_' + type(error).__name__
        print(json.dumps({'event': 'qa_config_blocked_or_failed', 'reason': reason}), file=sys.stderr)
        sys.exit(1)
