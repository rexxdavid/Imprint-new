#!/usr/bin/python3
"""Read-only E393 diagnostic: fixed targets, no full Docker/env/log/data output.
No release retry, backup execution, policy write, downloads or deletion.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import time

CANDIDATE = '652c817f9625a7730b7f4b37470b1e21eeb00f52'
ARTIFACT_BYTES = 482529940
GIB = 1024 ** 3
BACKUP = Path('/usr/local/sbin/imprint-qa-backup')
POLICY = Path('/etc/imprint/paired-release-policy.json')
STATE = Path('/var/lib/imprint-qa-automation')
EXPECTED_BACKUP_BLOB = 'd5ffeda894af045b4b506996b2e6741c8a3607e1'
CLEAN_ENV = {'PATH': '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'}


def safe_identity(value, kind):
    pattern = r'sha256:[a-f0-9]{64}' if kind == 'image_id' else r'imprint-staging:[a-f0-9]{40}'
    return value if isinstance(value, str) and re.fullmatch(pattern, value) else 'unrecognized'


def inspect_object(kind, name):
    # Request only public engineering metadata. Never request .Config.Env or logs.
    fmt = ('{"image_id":{{json .Id}},"image_size_bytes":{{json .Size}}}' if kind == 'image' else
           '{"image_tag":{{json .Config.Image}},"image_id":{{json .Image}},"running":{{json .State.Running}}}')
    p = subprocess.run(['/usr/bin/docker', kind, 'inspect', '--format', fmt, name],
                       capture_output=True, text=True, timeout=20, env=CLEAN_ENV)
    if p.returncode or len(p.stdout) > 4096:
        return {'inspection': 'unavailable; no raw output printed'}
    row = json.loads(p.stdout)
    if not isinstance(row, dict):
        return {'inspection': 'unexpected_format; no raw output printed'}
    out = {'inspection': 'ok', 'image_id': safe_identity(row.get('image_id'), 'image_id')}
    if kind == 'container':
        out['image_tag'] = safe_identity(row.get('image_tag'), 'image_tag')
        out['running'] = row.get('running') if type(row.get('running')) is bool else 'unknown'
    else:
        n = row.get('image_size_bytes')
        out['image_size_bytes'] = n if type(n) is int and n >= 0 else 'unknown'
    return out


def policy_summary(row):
    mode = row.get('mode')
    trial = row.get('trial_sha')
    last = row.get('last_failure') or {}
    return {'mode': mode if mode in ('supervised', 'running', 'awaiting_confirmation', 'automatic', 'paused') else 'unrecognized',
            'trial_matches_expected': trial == CANDIDATE,
            'last_failure_matches_expected': isinstance(last, dict) and last.get('sha') == CANDIDATE}


def policy_check():
    s = POLICY.lstat()
    if not stat.S_ISREG(s.st_mode) or s.st_uid != 0 or s.st_mode & 0o022 or s.st_size > 32768:
        return {'inspection': 'unsafe_or_oversized; contents not opened'}
    with POLICY.open('rb') as f:
        raw = f.read(32769)
    if len(raw) > 32768:
        return {'inspection': 'oversized; no values printed'}
    row = json.loads(raw)
    if not isinstance(row, dict):
        return {'inspection': 'unexpected_format; no values printed'}
    return policy_summary(row)


def storage_check():
    free = shutil.disk_usage(STATE).free
    full = 6 * GIB + 2 * ARTIFACT_BYTES
    return {'free_bytes_now': free, 'four_GiB_reserve_met': free >= 4 * GIB,
            'current_full_download_required_bytes': full, 'full_download_gate_met': free >= full,
            'note': 'Capacity snapshot only; not the diagnosis of the earlier failure.'}


def backup_helper_check():
    s = BACKUP.lstat()
    regular = stat.S_ISREG(s.st_mode)
    secure = regular and s.st_uid == 0 and not s.st_mode & 0o022
    out = {'regular_file': regular, 'root_owned': s.st_uid == 0,
           'group_or_world_writable': bool(s.st_mode & 0o022),
           'owner_executable': bool(s.st_mode & stat.S_IXUSR)}
    if not secure or s.st_size > 65536:
        out['source_check'] = 'not_read_unsafe_or_oversized'
        return out
    raw = BACKUP.read_bytes()
    if len(raw) > 65536:
        out['source_check'] = 'oversized'
        return out
    blob = hashlib.sha1(b'blob ' + str(len(raw)).encode() + b'\0' + raw).hexdigest()
    out['matches_reviewed_backup_source'] = blob == EXPECTED_BACKUP_BLOB
    # No script is executed. Do not parse unexpected content with another program.
    if out['matches_reviewed_backup_source']:
        p = subprocess.run(['/bin/bash', '--noprofile', '--norc', '-n', str(BACKUP)],
                           capture_output=True, timeout=10, env=CLEAN_ENV)
        out['syntax_valid'] = p.returncode == 0
    out['backup_executed'] = False
    return out


def main():
    if os.geteuid() != 0:
        raise SystemExit('Run only in the existing VPS administrator console.')
    print(json.dumps({'record': 'E393', 'at_utc': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
                      'scope': 'read-only release-state metadata', 'server_changes': False}))
    checks = [('capacity', storage_check),
              ('candidate_image', lambda: inspect_object('image', 'imprint-staging:' + CANDIDATE)),
              ('qa_runtime', lambda: inspect_object('container', 'imprint-qa-app')),
              ('client_runtime', lambda: inspect_object('container', 'imprint-test-app')),
              ('paired_policy', policy_check), ('qa_backup_helper', backup_helper_check)]
    for name, fn in checks:
        try:
            value = fn()
        except (OSError, ValueError, TypeError, subprocess.SubprocessError):
            value = {'inspection': 'unavailable; no raw error or private values printed'}
        print(json.dumps({'check': name, **value}), flush=True)
    print(json.dumps({'event': 'diagnostic_complete', 'release_retried': False, 'policy_changed': False,
                      'backup_executed': False, 'restart_or_cleanup': False}))


if __name__ == '__main__':
    main()
