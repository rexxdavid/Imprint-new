#!/usr/bin/python3
"""E451 R20 private offline history. Caller holds all three release locks.
Apply only after explicit authorization for the exact three stopped pairs.
Never upload private archives. Uses bounded E387 hardlink preservation.
"""
from __future__ import annotations
import contextlib
import copy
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
import tarfile
import time
import urllib.parse
import uuid
import zlib

GIB = 1024**3
MIB = 1024**2
RESERVE = 4 * GIB
MAX_CHANGED_BYTES = 384 * MIB
MAX_LOG_BYTES = 32 * MIB
MAX_JSON_BYTES = 32 * MIB
ARCHIVE_ROOT = Path('/opt/imprint-backups/retired-containers')
DOCKER = '/usr/bin/docker'
GOAL = 10_000_000_000
MARGIN = 96 * MIB
# E450 R2 and E451 R6 release receipts plus halted rollback pair IDs.
PAIRS = (
    ('3d5352755f7d125053a81993c8e9b3d4c4437534',
     '9f3f3900a231879703c2914c942a6d2ac11818bcc979219d3528fbf8652856c2',
     'bf0b4b165fab067d7a54c48e9489ed56d5813b3f2731312d639212a3299f3396', '68d80408a780bbea9b72b66a545690c83c484f9714e60fe82be644f5f0680c1a'),
    ('4b0577992b9475dc04ed6952907e76d0cfcfc424',
     '5471c1cd81473a3059e9f981e87aed65d24651a371e86b304506a7f65cf9e19e',
     '868809e87c290028f801911e87fc4539740a42945b5b991cbef536d1da5866e4', '82413f9ae338e71629609a007dfa2bfb474f61ffc04e6c69c6fda9b5edd809db'),
    ('7ce364facd35dfc4e0fac8112e615ceaac8da4c3',
     '11b314778aa835cfcf88ca735384ca26784b3695236245b8de1228e1b08046cc',
     'e1f32a233180960f1bb9d3f251992e7f35f14881e84241122df634da29cd794a', 'e86bf57f9ded73102c27a6326c2f34b43a7b06e4a087566313595dcf4e74d2db'),
)
ROLES = (
    ('imprint-client-previous-', 'imprint-test', '3000'),
    ('imprint-qa-app-auto-backup-', 'imprint-qa', '3002'),
)
DOCKER_ENV = {'PATH': '/usr/sbin:/usr/bin:/sbin:/bin', 'DOCKER_HOST': 'unix:///var/run/docker.sock'}


class Blocked(RuntimeError):
    pass

def need(condition, code):
    if not condition:
        raise Blocked(code)

def call(*args, limit=MAX_JSON_BYTES, timeout=60):
    # No shell; never return raw Docker errors to the terminal.
    p = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=DOCKER_ENV, timeout=timeout)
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
    rows = json.loads(docker('container', 'inspect', *ids, timeout=120))
    need(isinstance(rows, list) and len(rows) == len(ids), 'incomplete_container_inventory')
    need(set(ids) == {r['Id'] for r in rows}, 'invalid_container_identity')
    out = {r['Name'].lstrip('/'): r for r in rows}
    need(len(out) == len(rows), 'duplicate_container_name')
    return out

def image_rows():
    ids = sorted(set(docker('image', 'ls', '-aq', '--no-trunc').decode().split()))
    need(ids and all(re.fullmatch(r'sha256:[a-f0-9]{64}', i) for i in ids), 'invalid_image_inventory')
    rows = json.loads(docker('image', 'inspect', *ids, timeout=120))
    need(len(rows) == len(ids), 'incomplete_image_inventory')
    need(set(ids) == {r['Id'] for r in rows}, 'invalid_image_identity')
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


def validate_environment(entries, network):
    need(isinstance(entries, list), 'target_environment_missing')
    values = {}
    for entry in entries:
        need(isinstance(entry, str) and '=' in entry and not any(x in entry for x in ('\x00', '\n', '\r')),
             'unexpected_target_environment')
        key, value = entry.split('=', 1)
        need(key not in values, 'target_duplicate_variable')
        values[key] = value
    if network == 'imprint-test':
        need(values.get('IMPRINT_REQUIRE_DATABASE') == '1', 'client_database_required')
    for key in ('DATABASE_URL', 'DATABASE_URL_UNPOOLED'):
        value = values.get(key)
        need(not values.get('IMPRINT_' + key) or values['IMPRINT_' + key] == value,
             'conflicting_database_alias')
        if not value and key.endswith('_UNPOOLED') and network == 'imprint-test':
            continue
        url = urllib.parse.urlsplit(value or '')
        need(url.scheme in ('postgres', 'postgresql') and url.hostname == network + '-db'
             and url.port in (None, 5432) and url.path == '/' + network.replace('-', '_')
             and not url.query and not url.fragment, 'database_isolation_failed')


def pin(c):
    return hashlib.sha256((c['Name'][-12:-4]+c['Id'][:8]).encode()).hexdigest()

def pair_rows(pair, data, removed=()):
    sha, image_hash, client, qa = pair
    imgid = 'sha256:' + image_hash
    tag = 'imprint-staging:' + sha
    im = data['images'].get(imgid)
    need(im and im.get('RepoTags') == [tag], 'unexpected_image_or_alias')
    need(all(r.startswith(('imprint-staging@', 'docker.io/library/imprint-staging@'))
             for r in im.get('RepoDigests') or ()), 'image_digest_alias')
    refs = [c for c in data['containers'].values() if c['Image'] == imgid]
    expected, selected = set(), []
    for identity, (prefix, network, port) in zip((client, qa), ROLES):
        if identity in removed:
            continue
        found = [c for c in refs if re.fullmatch('/' + prefix + '[a-f0-9]{12}', c['Name'])
                 and re.fullmatch('[a-f0-9]{64}', c['Id']) and pin(c)==identity]
        need(len(found) == 1, 'approved_rollback_identity_mismatch_' + sha[:8] + '_' + port)
        c = found[0]
        expected.add(c['Id'])
        selected.append(c)
        state, host, cfg = c['State'], c['HostConfig'], c['Config']
        need(cfg.get('Image') == tag and state.get('Status') == 'exited'
             and state.get('Running') is False and not any(state.get(k) for k in
             ('Paused', 'Restarting', 'Dead', 'Pid')), 'target_not_stopped_matching_release')
        need(host.get('NetworkMode') == network and
             set(c.get('NetworkSettings', {}).get('Networks', {})) <= {network},
             'target_isolation_failed')
        need(host.get('PortBindings') == {'3000/tcp': [{'HostIp': '127.0.0.1', 'HostPort': port}]},
             'unexpected_target_ports')
        need(not c.get('Mounts') and not cfg.get('Volumes') and
             not any(host.get(k) for k in ('VolumesFrom', 'Binds', 'Tmpfs', 'Mounts', 'Privileged',
                                           'Devices', 'PidMode', 'CapAdd', 'AutoRemove')),
             'unexpected_target_mounts_or_permissions')
        validate_environment(cfg.get('Env'), network)
    need(expected == {x['Id'] for x in refs}, 'image_has_unexpected_container_references')
    return im, selected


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
    need(json.loads(path.read_bytes()) == value, 'private_record_readback_mismatch')

def check_reserve(path):
    need(shutil.disk_usage(path).free  >= RESERVE + MARGIN, 'archive_capacity_insufficient_nothing_more_removed')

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
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=DOCKER_ENV)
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
                         stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=DOCKER_ENV)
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



def save_image(im, dest):
    """Save one tagged image, then reread its bytes and verify content on disk."""
    tag, = im['RepoTags']
    original = hashlib.sha256()
    count = 0
    with dest.open('xb') as sink:
        p = subprocess.Popen([DOCKER, 'image', 'save', tag], stdout=subprocess.PIPE,
                             stderr=subprocess.DEVNULL, env=DOCKER_ENV)
        try:
            with deadline(1200), gzip.GzipFile(fileobj=sink, mode='wb', compresslevel=3, mtime=0) as zipped:
                while buf := p.stdout.read(MIB):
                    count += len(buf)
                    need(count <= 4 * GIB, 'image_archive_limit')
                    original.update(buf)
                    check_reserve(dest.parent)
                    zipped.write(buf)
            need(p.wait(timeout=20) == 0, 'image_save_failed')
            sink.flush()
            os.fsync(sink.fileno())
        finally:
            if p.poll() is None:
                p.terminate()
                try: p.wait(timeout=5)
                except subprocess.TimeoutExpired: p.kill(); p.wait()
            p.stdout.close()
    dest.chmod(0o600)
    check_reserve(dest.parent)
    return verify_image(dest, im, original.hexdigest())


def verify_image(dest, im, source_hash):
    """Read tar members sequentially, never extract. Check all content-addressed
    members, layer diff IDs, image identity, tag, archive CRC and stream hash.
    Supports Docker's single-platform OCI archive with plain or gzip layers.
    """
    files, docs, seen = {}, {}, set()
    size = unpacked = metadata = 0
    with gzip.open(dest, 'rb') as gz:
        raw = HashedReader(gz, 4 * GIB, dest.parent)
        with tarfile.open(fileobj=raw, mode='r|', bufsize=MIB) as stream:
            for member in stream:
                name = safe_path(member.name)
                need(name not in seen and len(seen) < 512 and len(name) < 512,
                     'unexpected_archive_member')
                seen.add(name)
                stream.members.clear()
                if member.isdir():
                    continue
                need(member.isfile() and member.sparse is None and 0 <= member.size <= 4 * GIB,
                     'image_archive_member_unsafe')
                size += member.size
                need(size <= 4 * GIB, 'image_archive_size_limit')
                is_blob = re.fullmatch('blobs/sha256/([a-f0-9]{64})', name)
                need(is_blob or name in ('index.json', 'manifest.json', 'oci-layout', 'repositories'),
                     'unsupported_image_layout')
                encoded, plain = hashlib.sha256(), hashlib.sha256()
                buf = bytearray()
                n = 0
                codec = None
                with stream.extractfile(member) as body:
                    while data := body.read(MIB):
                        if not n and data.startswith(b'\x1f\x8b'):
                            codec = zlib.decompressobj(31)
                        n += len(data)
                        encoded.update(data)
                        if member.size <= MIB:
                            buf.extend(data)
                        if codec is None:
                            plain.update(data)
                            unpacked += len(data)
                        else:
                            while data:
                                block = codec.decompress(data, MIB)
                                unpacked += len(block)
                                need(unpacked <= 5 * GIB and not codec.unused_data, 'bad_layer_compression')
                                plain.update(block)
                                data = codec.unconsumed_tail
                need(n == member.size and (codec is None or codec.eof), 'truncated_image_member')
                if is_blob:
                    need(encoded.hexdigest() == is_blob.group(1), 'image_blob_digest_failed')
                if buf.lstrip().startswith((b'{', b'[')):
                    metadata += len(buf)
                    need(metadata <= 16 * MIB, 'image_document_size_limit')
                    try:
                        docs[name] = json.loads(buf)
                    except (UnicodeError, ValueError):
                        pass  # A layer tar may begin with a brace.
                files[name] = (n, 'sha256:' + encoded.hexdigest(), 'sha256:' + plain.hexdigest())
        while raw.read(MIB):
            pass
        need(raw.hash.hexdigest() == source_hash, 'saved_image_stream_mismatch')
    tag, = im['RepoTags']
    manifest = docs.get('manifest.json')
    need(isinstance(manifest, list) and len(manifest) == 1, 'single_image_required')
    row = manifest[0]
    need(row.get('RepoTags') in ([tag], ['docker.io/library/' + tag]), 'saved_image_tag_mismatch')
    config, layers = row['Config'], row['Layers']
    need(config in docs and isinstance(layers, list) and 0 < len(layers) < 200,
         'invalid_saved_config_or_layers')
    expected = im['RootFS']['Layers']
    need(docs[config]['rootfs']['diff_ids'] == expected and
         [files[l][2] for l in layers] == expected, 'saved_image_layer_mismatch')
    identities = {files[config][1]}
    visited = set()

    def descriptor(ref):
        d = ref['digest']
        need(re.fullmatch('sha256:[0-9a-f]{64}', d), 'bad_descriptor_digest')
        path = 'blobs/sha256/' + d[7:]
        need(path in files and files[path][0:2] == (ref['size'], d), 'unresolved_image_descriptor')
        return path

    def inspect_index(doc, depth):
        refs = doc.get('manifests')
        need(depth < 4 and isinstance(refs, list) and len(refs) == 1, 'unexpected_image_index')
        ref, = refs
        name = descriptor(ref)
        need(name not in visited and name in docs, 'bad_image_manifest')
        visited.add(name)
        identities.add(ref['digest'])
        desc = docs[name]
        if 'manifests' in desc:
            inspect_index(desc, depth + 1)
        else:
            need(descriptor(desc['config']) == config and
                 [descriptor(layer) for layer in desc['layers']] == layers,
                 'saved_oci_and_docker_manifests_differ')

    if 'index.json' in files:
        inspect_index(docs['index.json'], 0)
    need(im['Id'] in identities, 'image_identity_mismatch')
    return {'tar_sha256': source_hash, 'verified_blobs': len([n for n in files if n.startswith('blobs/')]),
            'layers': len(layers), 'compressed_bytes': dest.stat().st_size}


def sync_dir(path):
    fd = os.open(path, os.O_DIRECTORY | os.O_RDONLY | os.O_NOFOLLOW)
    try: os.fsync(fd)
    finally: os.close(fd)


def seal(folder, extra):
    """Read back everything in the pair, including logs and configuration."""
    rows = []
    for path in sorted(folder.rglob('*')):
        if path.is_dir():
            ensure_private_dir(path)
            continue
        st = path.lstat()
        need(stat.S_ISREG(st.st_mode) and st.st_uid == 0 and st.st_nlink == 1
             and not (st.st_mode & 0o077), 'unsafe_archive_file')
        with path.open('rb') as f:
            os.fsync(f.fileno())
        rows.append({'name': str(path.relative_to(folder)), 'bytes': st.st_size, 'sha256': sha256_file(path)})
    write_json(folder / 'manifest-private.json', dict(extra, files=rows, restore_tested=False))
    for r in rows:
        path = folder / r['name']
        need(path.stat().st_size == r['bytes'] and sha256_file(path) == r['sha256'], 'archive_readback_failed')
    sync_dir(folder)
    sync_dir(folder.parent)


def archive_pair(folder, im, selected, diffs):
    folder.mkdir(mode=0o700)
    write_json(folder / 'image-private.json', im)
    coverage = []
    for c in selected:
        check_reserve(folder)
        target = folder / c['Id']
        target.mkdir(mode=0o700)
        diff = diffs[c['Id']]
        write_json(target / 'container-private.json', c)
        write_json(target / 'filesystem-diff-private.json', diff)
        capture_logs(c['Id'], target / 'logs-private.gz')
        if diff:
            coverage.append(archive_changes(c['Id'], diff, target / 'changed-files-private.tar.gz'))
        else:
            coverage.append({'changed_entries': 0})
        sync_dir(target)
    info = save_image(im, folder / 'docker-image.tar.gz')
    seal(folder, dict(image=info, filesystems=coverage))
    check_reserve(folder)
    return info



def free():
    return shutil.disk_usage('/').free


def retire(check, apply=False):
    """Only call under all three exclusive release locks. check() must raise
    on policy, receipt, health or running-identity drift. Never invoke over SSH.
    """
    need(type(apply) is bool and callable(check), 'invalid_retirement_arguments')
    need(os.geteuid() == 0, 'owner_console_required')
    need(check() is not False, 'release_check_failed')
    need(b'io.containerd.snapshotter.v1' in docker('info', '--format', '{{json .DriverStatus}}'),
         'streaming_image_store_required')
    before = snapshot()
    for name in ('imprint-test-app', 'imprint-qa-app', 'imprint-test-db', 'imprint-qa-db'):
        c = before['containers'].get(name)
        need(c and c['State']['Running'] and not c['State'].get('Restarting'), 'running_role_missing')
    start = free()
    report = {'event': 'retention_preflight', 'apply': apply, 'free_before': start, 'free_after': start,
              'retired': [], 'pairs_checked': 0, 'containers_removed': 0, 'images_removed': 0}
    if start >= GOAL:
        report['event'] = 'retention_unnecessary'
        return report
    selected = []
    diffs = {}
    for pair in PAIRS:
        im, rows = pair_rows(pair, before)
        selected.append((pair, im, rows))
        for c in rows:
            diffs[c['Id']] = changes(docker('container', 'diff', c['Id'], timeout=90))
        report['pairs_checked'] += 1
    ensure_private_dir(ARCHIVE_ROOT.parent)
    need(ARCHIVE_ROOT.parent.stat().st_dev == Path('/').stat().st_dev,
         'archive_must_use_verified_filesystem')
    check_reserve(ARCHIVE_ROOT.parent)
    if not apply:
        return report
    os.umask(0o077)
    ensure_private_dir(ARCHIVE_ROOT, create=True)
    need(ARCHIVE_ROOT.stat().st_dev == Path('/').stat().st_dev, 'alternate_mount_prohibited')
    folder = ARCHIVE_ROOT / ('E451-R20-' + time.strftime('%Y%m%dT%H%M%SZ', time.gmtime()) + '-' + uuid.uuid4().hex[:8])
    folder.mkdir(mode=0o700)
    report['archive'] = str(folder)
    sync_dir(ARCHIVE_ROOT)
    removed_containers, removed_images = [], []

    def inspect_again():
        need(check() is not False, 'release_check_failed')
        current = snapshot()
        preserved(before, current, removed_containers, removed_images)
        check_reserve(folder)
        return current

    try:
        write_json(folder / 'before-private.json', {
            'containers': {n: {'id': c['Id'], 'image_id': c['Image'], 'fingerprint': stable_container(c)}
                           for n, c in before['containers'].items()},
            'images': {i: stable_image(im) for i, im in before['images'].items()},
            'volumes': before['volumes']})
        for pair, im, rows in selected:
            if free() >= GOAL:
                break
            pair_rows(pair, inspect_again())
            info = archive_pair(folder / pair[0], im, rows, diffs)
            # Deletion is per pair only after its complete recoverable archive.
            # Revalidate all remaining members before every non-forced operation.
            gone = []
            for c in rows:
                _, remaining = pair_rows(pair, inspect_again(), gone)
                for target in remaining:
                    cid = target['Id']
                    need(changes(docker('container', 'diff', cid, timeout=90)) == diffs[cid],
                         'target_writable_layer_changed')
                need(c['Id'] == remaining[0]['Id'], 'target_order_mismatch')
                docker('container', 'rm', c['Id'], timeout=120)
                removed_containers.append(c['Name'][1:])
                gone.append(pin(c))
                report['containers_removed'] += 1
            _, remaining = pair_rows(pair, inspect_again(), gone)
            need(not remaining, 'image_references_changed')
            docker('image', 'rm', '--no-prune', im['Id'], timeout=180)
            removed_images.append(im['Id'])
            report['images_removed'] += 1
            report['retired'].append({'revision': pair[0], 'image': im['Id'], 'archive_check': info})
            inspect_again()
            report['free_after'] = free()
            write_json(folder / ('progress-' + pair[0] + '.json'), report)
            sync_dir(folder)
        inspect_again()
        report.update(event='retention_complete', retained_unchanged=True,
                      free_after=free(), restore_tested=False)
        write_json(folder / 'result.json', report)
        sync_dir(folder)
        return report
    except BaseException as error:
        reason = str(error) if isinstance(error, Blocked) else type(error).__name__
        report.update(event='retention_stopped', free_after=free(), reason=reason)
        with contextlib.suppress(Exception):
            write_json(folder / 'stopped.json', report)
            sync_dir(folder)
        print(json.dumps(report, sort_keys=True), flush=True)
        raise

