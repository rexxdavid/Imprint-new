#!/usr/bin/python3
"""E387: retire ONLY the two QA rollback pairs expressly approved in E385.
Default is check-only. Administrator execution; no extension of the SSH gateway.
Private history may contain secrets: never upload its raw files to chat/GitHub.
"""
from __future__ import annotations
import argparse
import contextlib
import copy
import dataclasses
import fcntl
import gzip
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import signal
import stat
import subprocess
import sys
import tarfile
import time
import urllib.parse
import uuid

GIB = 1024**3
MIB = 1024**2
RESERVE = 4 * GIB
MAX_CHANGED_BYTES = 384 * MIB
MAX_LOG_BYTES = 32 * MIB
MAX_JSON_BYTES = 8 * MIB
ARCHIVE_ROOT = Path('/opt/imprint-backups/retired-containers')
DOCKER = '/usr/bin/docker'
CURL = '/usr/bin/curl'
POLICIES = (Path('/etc/imprint/qa-automation-enabled'), Path('/etc/imprint/client-release-policy.json'))
LOCKS = ('/run/lock/imprint-release.lock', '/run/lock/imprint-qa-deploy.lock')

@dataclasses.dataclass(frozen=True)
class Target:
    name: str
    container_prefix: str
    tag: str
    image_prefix: str

TARGETS = (
    Target('imprint-qa-app-e346-backup', 'ea895f146950',
           'imprint-staging:d12a607ca919c3a9e5a81a161e8921edc57e5345', '081ccfedf7dc'),
    Target('imprint-qa-app-e342-backup', '2106814ee48c',
           'imprint-staging:36a40d2f5f4abef2ddcd36aa92b4aab4771a0f30', 'aea187cc482b'),
)
REQUIRED_RUNNING = {'imprint-qa-app', 'imprint-test-app', 'imprint-qa-db', 'imprint-test-db'}
REQUIRED_ROLLBACKS = {'imprint-qa-app-auto-backup-a42801a35702', 'imprint-qa-app-e348-backup',
                      'imprint-qa-app-e338-backup', 'imprint-test-app-e313-backup',
                      'imprint-test-app-e292-backup', 'imprint-test-app-prelocal', 'imprint-test-app-backup'}

class Blocked(RuntimeError):
    pass

def need(condition, code):
    if not condition:
        raise Blocked(code)

def call(*args, limit=MAX_JSON_BYTES, timeout=60):
    # No shell; never return raw Docker errors to the terminal.
    p = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout)
    need(p.returncode == 0, 'command_failed_no_force_used')
    need(len(p.stdout) <= limit, 'command_output_too_large')
    return p.stdout

def docker(*args, **kwargs):
    return call(DOCKER, *args, **kwargs)

def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(',', ':')).encode()).hexdigest()

def sha256_file(path):
    h = hashlib.sha256()
    with path.open('rb') as source:
        while chunk := source.read(MIB):
            h.update(chunk)
    return h.hexdigest()

def inspect_all():
    ids = docker('container', 'ls', '-aq', '--no-trunc').decode().split()
    need(ids and all(re.fullmatch(r'[0-9a-f]{64}', value) for value in ids), 'invalid_container_inventory')
    rows = json.loads(docker('container', 'inspect', '--size', *ids, timeout=120))
    need(isinstance(rows, list) and len(rows) == len(ids), 'incomplete_container_inventory')
    out = {r['Name'].lstrip('/'): r for r in rows}
    need(len(out) == len(rows), 'duplicate_container_name')
    return out

def image_rows():
    ids = sorted(set(docker('image', 'ls', '-aq', '--no-trunc').decode().split()))
    need(ids and all(re.fullmatch(r'sha256:[a-f0-9]{64}', i) for i in ids), 'invalid_image_inventory')
    rows = json.loads(docker('image', 'inspect', *ids, timeout=120))
    need(len(rows) == len(ids), 'incomplete_image_inventory')
    return {r['Id']: r for r in rows}

def snapshot():
    return {'containers': inspect_all(), 'images': image_rows(),
            'volumes': sorted(docker('volume', 'ls', '-q').decode().splitlines())}

def stable_container(c):
    return digest({k: c.get(k) for k in ('Id', 'Name', 'Image', 'Config', 'HostConfig', 'Mounts')} | {
        'networks': c.get('NetworkSettings', {}).get('Networks'),
        'state': {k: c.get('State', {}).get(k) for k in ('Status', 'Running', 'Paused', 'Restarting', 'Pid', 'StartedAt', 'FinishedAt')}
    })

def stable_image(i):
    return digest({k: i.get(k) for k in ('Id', 'RepoTags', 'RepoDigests', 'RootFS', 'Config')})

def policies_disabled():
    # Do not interpret, modify or enable an existing policy. Current reviewed setup has neither file.
    need(all(not p.exists() and not p.is_symlink() for p in POLICIES), 'release_policy_exists_stop_for_review')

def validate_environment(entries):
    need(isinstance(entries, list), 'unexpected_target_environment')
    values = {}
    for entry in entries:
        need(isinstance(entry, str) and '=' in entry and not any(x in entry for x in ('\x00', '\n', '\r')),
             'unexpected_target_environment')
        k, v = entry.split('=', 1)
        need(k not in values or values[k] == v, 'conflicting_target_environment')
        values[k] = v
    need(values.get('IMPRINT_REQUIRE_DATABASE') == '1', 'target_not_database_backed')
    found = False
    for k in ('DATABASE_URL', 'DATABASE_URL_UNPOOLED', 'IMPRINT_DATABASE_URL', 'IMPRINT_DATABASE_URL_UNPOOLED'):
        if values.get(k):
            u = urllib.parse.urlsplit(values[k])
            need(u.scheme in ('postgres', 'postgresql') and u.hostname == 'imprint-qa-db'
                 and u.port in (None, 5432) and u.path == '/imprint_qa' and not u.query and not u.fragment,
                 'target_database_not_qa')
            found = True
    need(found, 'qa_database_identity_missing')

def validate_target(target, data):
    cs, ims = data['containers'], data['images']
    need(target.name in cs, 'approved_target_missing_do_not_substitute')
    c = cs[target.name]
    need(c['Name'] == '/' + target.name and re.fullmatch(r'[a-f0-9]{64}', c['Id'])
         and c['Id'].startswith(target.container_prefix), 'approved_container_identity_changed')
    need(c['State']['Status'] == 'exited' and c['State']['Running'] is False
         and not c['State'].get('Paused') and not c['State'].get('Restarting'), 'target_not_stopped')
    h = c['HostConfig']
    need(h.get('NetworkMode') == 'imprint-qa' and
         set(c.get('NetworkSettings', {}).get('Networks', {})) <= {'imprint-qa'}, 'target_not_qa_isolated')
    need(not c.get('Mounts') and not h.get('Binds') and not h.get('Mounts')
         and not h.get('VolumesFrom') and not h.get('Tmpfs') and not c['Config'].get('Volumes'), 'target_has_storage_mounts')
    need(not h.get('Privileged') and not h.get('PidMode') and not h.get('Devices')
         and not h.get('CapAdd'), 'unexpected_target_privileges')
    need(h.get('PortBindings') in (None, {}, {'3000/tcp': [{'HostIp': '127.0.0.1', 'HostPort': '3002'}]}),
         'unexpected_target_ports')
    need(c['Config']['Image'] == target.tag and c['Image'] in ims and
         c['Image'].startswith('sha256:' + target.image_prefix), 'approved_image_identity_changed')
    im = ims[c['Image']]
    need(im.get('RepoTags') == [target.tag], 'unexpected_additional_image_tags')
    refs = [x['Id'] for x in cs.values() if x['Image'] == c['Image']]
    need(refs == [c['Id']], 'image_has_other_container_references')
    validate_environment(c['Config']['Env'])
    size = c.get('SizeRw')
    need(type(size) is int and 0 <= size <= MAX_CHANGED_BYTES, 'target_writable_layer_exceeds_limit')
    return c, im

def healthy(data):
    for name in REQUIRED_RUNNING:
        c = data['containers'].get(name)
        need(c is not None and c['State']['Running'] is True and not c['State'].get('Restarting')
             and not c['State'].get('Paused'), 'protected_container_unhealthy')
    for port in (3000, 3002):
        call(CURL, '--fail', '--silent', '--show-error', '--noproxy', '*', '--max-time', '8',
             '-o', '/dev/null', 'http://127.0.0.1:' + str(port) + '/', timeout=10)

def preserved(before, after, removed_containers=(), removed_images=()):
    ec = set(before['containers']) - set(removed_containers)
    ei = set(before['images']) - set(removed_images)
    need(set(after['containers']) == ec, 'container_inventory_changed')
    need(set(after['images']) == ei, 'image_inventory_changed')
    need(before['volumes'] == after['volumes'], 'volume_inventory_changed')
    need(all(stable_container(before['containers'][n]) == stable_container(after['containers'][n]) for n in ec),
         'retained_container_changed')
    need(all(stable_image(before['images'][i]) == stable_image(after['images'][i]) for i in ei),
         'retained_image_changed')

def safe_path(name):
    need(isinstance(name, str) and not any(c in name for c in ('\x00', '\n', '\r')),
         'unexpected_changed_path')
    name = name.removeprefix('./').rstrip('/')
    if name in ('', '.'):
        return '.'
    p = PurePosixPath(name)
    need(not p.is_absolute() and '..' not in p.parts and str(p) == name, 'unsafe_archive_path')
    return name

# Only expected application/runtime writable locations; anything else needs review.
CHANGE_ROOTS = ('app', 'tmp', 'var/tmp', 'home/node', 'root/.npm')
CHANGE_ANCESTORS = {'.', 'var', 'home', 'root'}

def changes(raw):
    need(len(raw) <= 8 * MIB, 'too_many_changed_paths')
    out = {}
    for line in raw.decode('utf-8').splitlines():
        need(len(line) >= 3 and line[0] in 'ACD' and line[1:3] == ' /', 'unexpected_diff_format')
        path = safe_path(line[3:])
        allowed = any(path == root or path.startswith(root + '/') for root in CHANGE_ROOTS)
        need(allowed or (line[0] == 'C' and path in CHANGE_ANCESTORS), 'unexpected_writable_changes_review_needed')
        need(path not in out, 'duplicate_diff_path')
        out[path] = line[0]
    need(len(out) <= 30000, 'too_many_changed_paths')
    return out

def selection(path, diff):
    return diff.get(path) in ('A', 'C') or any(diff.get('/'.join(path.split('/')[:i])) == 'A'
                                             for i in range(1, len(path.split('/'))))

def ensure_private_dir(path, create=False):
    if create and not path.exists() and not path.is_symlink():
        path.mkdir(mode=0o700)
    s = path.lstat()
    need(stat.S_ISDIR(s.st_mode) and s.st_uid == 0 and not s.st_mode & 0o077, 'unsafe_private_archive_directory')

def write_json(path, value):
    with path.open('x', encoding='utf-8') as f:
        json.dump(value, f, indent=2, sort_keys=True); f.write('\n'); f.flush(); os.fsync(f.fileno())
    path.chmod(0o600)

def check_reserve(path):
    need(shutil.disk_usage(path).free >= RESERVE, 'archive_capacity_insufficient_nothing_more_removed')

@contextlib.contextmanager
def deadline(seconds):
    def alarm(*_):
        raise Blocked('archive_time_limit')
    prior = signal.signal(signal.SIGALRM, alarm)
    signal.alarm(seconds)
    try:
        yield
    finally:
        signal.alarm(0); signal.signal(signal.SIGALRM, prior)

def capture_logs(container_id, path):
    # Local root-only archive; no log contents or stderr are printed to chat.
    with path.open('xb') as f, gzip.GzipFile(fileobj=f, mode='wb', mtime=0) as out:
        p = subprocess.Popen([DOCKER, 'container', 'logs', '--timestamps', container_id],
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        try:
            total = 0
            with deadline(90):
                while chunk := p.stdout.read(65536):
                    total += len(chunk)
                    need(total <= MAX_LOG_BYTES, 'logs_exceed_private_archive_limit')
                    check_reserve(path.parent); out.write(chunk)
            need(p.wait(timeout=10) == 0, 'log_archive_failed')
        finally:
            if p.poll() is None:
                p.terminate()
                try: p.wait(timeout=5)
                except subprocess.TimeoutExpired: p.kill(); p.wait()
    path.chmod(0o600)
    # Read through to verify gzip CRC; no contents escape this process.
    with gzip.open(path, 'rb') as f:
        while f.read(MIB): pass


MAX_EXPORT_MEMBERS = 250000
MAX_LINK_DEPTH = 64


def member_kind(member):
    if member.isfile(): return 'regular'
    if member.isdir(): return 'directory'
    if member.issym(): return 'symlink'
    if member.islnk(): return 'hardlink'
    if member.isfifo(): return 'fifo'
    if member.ischr(): return 'character_device'
    if member.isblk(): return 'block_device'
    return 'unknown'


def member_signature(member, name):
    # PAX may encode these ordinary fields instead of the ustar header. Compare
    # their parsed meaning, plus all nonstandard metadata (e.g. xattrs).
    standard = {'path', 'linkpath', 'size', 'mtime', 'uid', 'gid', 'uname', 'gname', 'atime', 'ctime'}
    pax = {k: v for k, v in member.pax_headers.items() if k not in standard}
    need(sum(len(str(k)) + len(str(v)) for k, v in pax.items()) <= 65536,
         'excessive_export_metadata')
    return digest({'path': name, 'kind': member_kind(member), 'size': member.size,
                   'linkname': member.linkname, 'mode': member.mode, 'uid': member.uid,
                   'gid': member.gid, 'uname': member.uname, 'gname': member.gname,
                   'mtime': member.mtime, 'devmajor': member.devmajor,
                   'devminor': member.devminor, 'pax': pax})


def exported_members(source):
    total = count = 0
    for member in source:
        count += 1
        need(count <= MAX_EXPORT_MEMBERS and 0 <= member.size <= 8 * GIB,
             'unexpected_export_size')
        total += member.size
        need(total <= 8 * GIB, 'unexpected_export_size')
        need(len(member.name) <= 4096 and len(member.linkname) <= 4096,
             'excessive_export_path')
        name = safe_path(member.name)
        yield name, member
        # No link is resolved using TarFile.extractfile. Retaining the entire
        # filesystem's TarInfo cache would waste memory on a small server.
        source.members.clear()


@contextlib.contextmanager
def export_stream(container_id):
    p = subprocess.Popen([DOCKER, 'container', 'export', container_id],
                         stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    try:
        with deadline(600), tarfile.open(fileobj=p.stdout, mode='r|') as source:
            yield source
            # Consume remaining padding so the exporter cannot block on stdout.
            while p.stdout.read(MIB): pass
        need(p.wait(timeout=20) == 0, 'filesystem_export_failed')
    finally:
        if p.poll() is None:
            p.terminate()
            try: p.wait(timeout=5)
            except subprocess.TimeoutExpired: p.kill(); p.wait()
        p.stdout.close()


def inventory_export(source, diff):
    records, selected = {}, set()
    for name, member in exported_members(source):
        need(name not in records, 'duplicate_export_member')
        kind = member_kind(member)
        records[name] = {'kind': kind, 'size': member.size,
                         'linkname': member.linkname,
                         'signature': member_signature(member, name)}
        if selection(name, diff):
            need(kind in ('regular', 'directory', 'symlink', 'hardlink'),
                 'unsupported_changed_file_type_' + kind)
            need(member.sparse is None, 'sparse_changed_file_needs_review')
            selected.add(name)
    need({k for k, v in diff.items() if v in ('A', 'C')} <= selected,
         'changed_file_not_archived')
    return records, selected


def plan_hardlinks(records, selected):
    resolved = {}
    for name in selected:
        if records[name]['kind'] != 'hardlink': continue
        current, visited = name, set()
        for _ in range(MAX_LINK_DEPTH):
            need(current not in visited, 'cyclic_changed_hardlink')
            visited.add(current)
            need(current in records, 'missing_changed_hardlink_target')
            record = records[current]
            if record['kind'] == 'regular':
                resolved[name] = current
                break
            need(record['kind'] == 'hardlink', 'changed_hardlink_target_not_regular')
            need(record['size'] == 0, 'unexpected_hardlink_payload')
            current = safe_path(record['linkname'])
            need(any(current == root or current.startswith(root + '/') for root in CHANGE_ROOTS),
                 'changed_hardlink_target_outside_scope')
            need(current not in records or records[current].get('size', 0) <= MAX_CHANGED_BYTES,
                 'changed_hardlink_target_too_large')
        else:
            raise Blocked('changed_hardlink_chain_too_deep')
    needed = selected | set(resolved.values())
    need(sum(records[n]['size'] for n in needed if records[n]['kind'] == 'regular') <= MAX_CHANGED_BYTES,
         'changed_files_exceed_archive_limit')
    return needed, resolved


def saved_header(member, name, linkname=None):
    header = copy.copy(member)
    header.pax_headers = dict(member.pax_headers)
    header.name = name
    if 'path' in header.pax_headers: header.pax_headers['path'] = name
    if linkname is not None:
        header.linkname = linkname
        if 'linkpath' in header.pax_headers: header.pax_headers['linkpath'] = linkname
    return header


class HashedReader:
    def __init__(self, source, limit, reserve_path):
        self.source, self.limit, self.reserve_path = source, limit, reserve_path
        self.count, self.hash = 0, hashlib.sha256()

    def read(self, size=-1):
        check_reserve(self.reserve_path)
        data = self.source.read(size)
        self.count += len(data)
        need(self.count <= self.limit, 'changed_file_payload_exceeds_header')
        self.hash.update(data)
        return data


def write_selected_export(source, out, records, selected, needed, resolved, reserve_path):
    seen, included, pending_links, payload = set(), {}, {}, 0
    for name, member in exported_members(source):
        need(name not in seen, 'duplicate_export_member')
        seen.add(name)
        need(name in records and member_signature(member, name) == records[name]['signature'],
             'filesystem_changed_between_exports')
        if name not in needed: continue
        kind = member_kind(member)
        need(kind in ('regular', 'directory', 'symlink', 'hardlink'),
             'unsupported_changed_file_type_' + kind)
        need(member.sparse is None, 'sparse_changed_file_needs_review')
        if kind == 'hardlink':
            pending_links[name] = saved_header(member, name, resolved[name])
            continue
        header = saved_header(member, name)
        check_reserve(reserve_path)
        if kind == 'regular':
            payload += member.size
            need(payload <= MAX_CHANGED_BYTES, 'changed_files_exceed_archive_limit')
            # Only regular data is read. No symlink/hardlink is followed by Python,
            # Docker cp, the host filesystem, or tar extraction.
            with source.extractfile(member) as body:
                reader = HashedReader(body, member.size, reserve_path)
                out.addfile(header, reader)
                need(reader.count == member.size, 'exported_payload_truncated')
                body_hash = reader.hash.hexdigest()
        else:
            out.addfile(header)
            body_hash = None
        included[name] = {'signature': member_signature(header, name), 'sha256': body_hash,
                          'kind': kind, 'size': member.size}
    need(seen == set(records), 'filesystem_changed_between_exports')
    need(set(pending_links) == set(resolved), 'changed_hardlink_not_archived')
    # All link dependencies are present before links are written. Chains are
    # flattened to their regular data member, preserving shared-inode meaning.
    for name in sorted(pending_links):
        target = resolved[name]
        need(target in included and included[target]['kind'] == 'regular',
             'changed_hardlink_target_not_archived')
        header = pending_links[name]
        out.addfile(header)
        included[name] = {'signature': member_signature(header, name),
                          'sha256': included[target]['sha256'], 'kind': 'hardlink',
                          'size': 0, 'target': target}
    need(set(included) == needed, 'changed_file_not_archived')
    return included, payload


def verify_saved_archive(destination, included):
    verified = set()
    with tarfile.open(destination, 'r:gz') as source:
        for member in source:
            name = safe_path(member.name)
            need(name not in verified and name in included, 'unexpected_saved_member')
            expected = included[name]
            need(member_signature(member, name) == expected['signature'], 'archive_readback_mismatch')
            if member.isfile():
                h, count = hashlib.sha256(), 0
                with source.extractfile(member) as body:
                    while chunk := body.read(MIB):
                        count += len(chunk); h.update(chunk)
                need(count == expected['size'] and h.hexdigest() == expected['sha256'],
                     'archived_payload_mismatch')
            elif member.islnk():
                target = safe_path(member.linkname)
                need(target in verified and included[target]['kind'] == 'regular' and
                     included[target]['sha256'] == expected['sha256'],
                     'archived_hardlink_target_not_verified')
            verified.add(name)
            source.members.clear()
    need(verified == set(included), 'archive_readback_mismatch')
    # Tar readers may stop at the tar terminator before consuming the gzip footer.
    with gzip.open(destination, 'rb') as body:
        while body.read(MIB): pass


def archive_changes(container_id, diff, destination):
    """Preserve changed data and hard-link dependencies without filesystem extraction.
    Two bounded streamed exports: inventory first, then exact readback-verified history.
    Other special types still block and report only their type, never a private path.
    This is NOT a full-image backup or restore test.
    """
    with export_stream(container_id) as source:
        records, selected = inventory_export(source, diff)
    needed, resolved = plan_hardlinks(records, selected)
    with destination.open('xb') as dest:
        with export_stream(container_id) as source, \
             tarfile.open(fileobj=dest, mode='w:gz', format=tarfile.PAX_FORMAT) as out:
            included, payload = write_selected_export(source, out, records, selected,
                                                      needed, resolved, destination.parent)
        dest.flush(); os.fsync(dest.fileno())
    destination.chmod(0o600)
    verify_saved_archive(destination, included)
    # Preserve original link relationships privately, including flattened chains.
    if resolved:
        write_json(destination.with_suffix('.links.json'), {
            'version': 1, 'links': [{'path': n, 'original_target': records[n]['linkname'],
                                    'saved_regular_target': resolved[n]} for n in sorted(resolved)],
            'supporting_regular_dependencies': sorted(needed - selected),
            'no_filesystem_extraction': True})
    return {'changed_entries': len(diff), 'archived_entries': len(included), 'payload_bytes': payload,
            'deleted_entries_recorded': sum(v == 'D' for v in diff.values()),
            'hardlinks_preserved': len(resolved), 'supporting_regular_dependencies': len(needed - selected)}


def retire(apply=False):
    policies_disabled()
    before = snapshot()
    need(REQUIRED_RUNNING | REQUIRED_ROLLBACKS <= set(before['containers']), 'required_retention_point_missing')
    healthy(before)
    selected = [validate_target(target, before) for target in TARGETS]
    need(len({c['Image'] for c, _ in selected}) == 2, 'targets_share_image')
    diffs = [changes(docker('container', 'diff', c['Id'], timeout=60)) for c, _ in selected]
    summary = {'event': 'retirement_preflight', 'scope': 'only_two_E385_QA_pairs',
               'apply': apply, 'targets': [t.name for t in TARGETS], 'free_bytes': shutil.disk_usage('/').free}
    print(json.dumps(summary), flush=True)
    if not apply:
        return summary
    # Keep space for private archives, before any Docker removals.
    need(shutil.disk_usage('/opt/imprint-backups').free >= RESERVE + sum(c['SizeRw'] for c, _ in selected)
         + 2 * MAX_LOG_BYTES + 32 * MIB, 'not_enough_space_to_preserve_history')
    ensure_private_dir(Path('/opt/imprint-backups'))
    ensure_private_dir(ARCHIVE_ROOT, create=True)
    folder = ARCHIVE_ROOT / ('E387-' + time.strftime('%Y%m%dT%H%M%SZ', time.gmtime()) + '-' + uuid.uuid4().hex[:8])
    folder.mkdir(mode=0o700)
    results = {'event': 'cleanup_started', 'archive': str(folder), 'free_bytes_before': shutil.disk_usage('/').free,
               'deleted_container_names': [], 'deleted_image_ids': [], 'history': [], 'completed': False}
    write_json(folder / 'before-private.json', {
        'containers': {n: {'id': c['Id'], 'image_id': c['Image'], 'fingerprint': stable_container(c)}
                       for n, c in before['containers'].items()},
        'images': {i: stable_image(im) for i, im in before['images'].items()},
        'volumes': before['volumes'],
    })
    try:
        for target, (c, im), diff in zip(TARGETS, selected, diffs):
            item = folder / target.name; item.mkdir(mode=0o700)
            write_json(item / 'container-private.json', c)
            write_json(item / 'image-private.json', im)
            write_json(item / 'filesystem-diff-private.json', diff)
            capture_logs(c['Id'], item / 'logs-private.gz')
            report = archive_changes(c['Id'], diff, item / 'changed-files-private.tar.gz')
            write_json(item / 'manifest-private.json', {'files': [
                {'name': path.name, 'bytes': path.stat().st_size, 'sha256': sha256_file(path)}
                for path in sorted(item.iterdir()) if path.is_file()], 'coverage': report,
                'full_image_backup': False, 'restore_tested': False})
            results['history'].append({'container': target.name, **report})
        # All targets archived and read back before the first irreversible command.
        check_reserve(folder)
        current = snapshot(); preserved(before, current); policies_disabled(); healthy(current)
        for target, (c, im), diff in zip(TARGETS, selected, diffs):
            current = snapshot()
            preserved(before, current, results['deleted_container_names'], results['deleted_image_ids'])
            validate_target(target, current); policies_disabled(); healthy(current)
            need(changes(docker('container', 'diff', c['Id'])) == diff, 'target_changed_during_archival')
            # Explicit immutable IDs; no force, no volumes and no parent-image pruning.
            docker('container', 'rm', c['Id'], timeout=90)
            results['deleted_container_names'].append(target.name)
            current = snapshot()
            preserved(before, current, results['deleted_container_names'], results['deleted_image_ids'])
            need(not any(x['Image'] == c['Image'] for x in current['containers'].values()), 'new_image_reference_stop')
            need(stable_image(current['images'][c['Image']]) == stable_image(im), 'image_changed_before_removal')
            docker('image', 'rm', '--no-prune', c['Image'], timeout=180)
            results['deleted_image_ids'].append(c['Image'])
        after = snapshot()
        preserved(before, after, results['deleted_container_names'], results['deleted_image_ids'])
        policies_disabled(); healthy(after)
        results.update(event='cleanup_complete', completed=True, retained_containers_unchanged=True,
                       retained_images_unchanged=True, volume_names_unchanged=True,
                       app_health_checks_passed=True, release_policies_unchanged=True,
                       free_bytes_after=shutil.disk_usage('/').free)
        results['free_bytes_change'] = results['free_bytes_after'] - results['free_bytes_before']
        results['deployment_gate_passed'] = 'not_checked_by_cleanup'
        write_json(folder / 'result.json', results)
        print(json.dumps(results, sort_keys=True), flush=True)
        return results
    except BaseException as e:
        # Deletion is not transactional; explicitly retain and report partial progress.
        results.update(event='cleanup_stopped', reason=str(e) if isinstance(e, Blocked) else type(e).__name__,
                       free_bytes_after=shutil.disk_usage('/').free)
        with contextlib.suppress(Exception): write_json(folder / 'stopped.json', results)
        print(json.dumps(results, sort_keys=True), flush=True)
        raise


def main():
    os.umask(0o077)
    need(os.geteuid() == 0, 'administrator_terminal_required')
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply-approved-e385', action='store_true', help='Apply ONLY the two explicitly approved removals')
    args = parser.parse_args()
    os.environ.clear(); os.environ['PATH'] = '/usr/sbin:/usr/bin:/sbin:/bin'
    with contextlib.ExitStack() as stack:
        for name in LOCKS:
            fd = os.open(name, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
            stack.callback(os.close, fd)
            s = os.fstat(fd)
            need(stat.S_ISREG(s.st_mode) and s.st_uid == 0 and not s.st_mode & 0o022, 'unsafe_release_lock')
            try: fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError: raise Blocked('release_in_progress_try_later') from None
        retire(args.apply_approved_e385)

if __name__ == '__main__':
    try:
        main()
    except BaseException as e:
        if isinstance(e, SystemExit): raise
        print(json.dumps({'event': 'blocked_or_stopped',
                          'reason': str(e) if isinstance(e, Blocked) else type(e).__name__,
                          'no_other_targets_authorized': True}), file=sys.stderr)
        sys.exit(1)
