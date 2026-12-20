#!/usr/bin/python3
"""One-use, fixed-candidate cached QA activation for the E391 coordinator.

Only the administrator installer writes AUTH. The trusted release workflow still
supplies live CI/artifact/schema evidence. Nothing here downloads, loads, migrates,
prunes, changes the client policy, or authorizes a different candidate.
"""
from __future__ import annotations
import contextlib
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import stat
import tempfile
import time

ROOT = Path('/usr/local/lib/imprint-staged-e396')
AUTH = Path('/var/lib/imprint-paired-release/e396-authorization.json')
ATTEMPT = Path('/var/lib/imprint-paired-release/e396-attempt.json')
REPAIR = ROOT / 'repair-helper-e394.py'
REPAIR_HASH = '22e3c805e8746f71780c8e558146be497460b126a0056f29a60ed1eeb51b6201'
MAX_AGE = 24 * 3600
WORKING_MARGIN = 128 * 1024**2

class Blocked(RuntimeError):
    pass


def require(ok, reason):
    if not ok:
        raise Blocked(reason)


def private(path, limit=32768):
    path = Path(path)
    s = path.lstat()
    require(stat.S_ISREG(s.st_mode) and s.st_uid == 0 and
            stat.S_IMODE(s.st_mode) == 0o600 and s.st_size <= limit,
            'unsafe_staged_authorization')
    raw = path.read_bytes()
    require(len(raw) <= limit, 'staged_authorization_too_large')
    value = json.loads(raw)
    require(isinstance(value, dict), 'invalid_staged_authorization')
    return value


def repair_module():
    for path, directory in ((ROOT, True), (REPAIR, False)):
        s = path.lstat()
        require((stat.S_ISDIR(s.st_mode) if directory else stat.S_ISREG(s.st_mode))
                and s.st_uid == 0 and not s.st_mode & 0o022,
                'unsafe_staged_proof_module')
    require(hashlib.sha256(REPAIR.read_bytes()).hexdigest() == REPAIR_HASH,
            'staged_proof_module_changed')
    spec = importlib.util.spec_from_file_location('e396_repair', REPAIR)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def artifact_binding(artifact, runs):
    return {'id': artifact['id'], 'digest': artifact['digest'],
            'size_in_bytes': artifact['size_in_bytes'],
            'required_run_ids': runs,
            'required_run_attempts': artifact['verified_run_attempts'],
            'migration_names': artifact['migration_names']}


def validate_pinned_proof(r, proof, artifact, runs):
    require(proof.get('record') == 'E394' and
            proof.get('candidate_sha') == r.CANDIDATE and
            proof.get('image_id') == r.IMAGE and
            proof.get('config_sha256') == r.CONFIG and
            proof.get('platform') == 'linux/amd64' and
            type(proof.get('layers_verified')) is int and proof['layers_verified'] > 0 and
            proof.get('build_source') == r.CI and
            proof.get('artifact_reference') == r.ARTIFACT and
            proof.get('backup_helper_sha256') == r.BACKUP_SHA and
            proof.get('qa_backup_catalogue_check_passed') is True and
            proof.get('policy_rearmed') is False,
            'staged_proof_not_for_reviewed_build')
    require(all(artifact.get(k) == v for k, v in r.ARTIFACT.items()) and
            r.CI['run_id'] in runs and
            {'id': r.CI['run_id'], 'attempt': r.CI['attempt']} in
            artifact.get('verified_run_attempts', []),
            'staged_build_or_artifact_superseded')


def capacity(c):
    """Read database sizes only. Budget both dumps before touching either runtime."""
    total = 0
    for name, database in (('imprint-qa-db', 'imprint_qa'),
                           ('imprint-test-db', 'imprint_test')):
        raw = c.run('docker', 'exec', name, 'sh', '-ec',
                    'exec psql -X -w -U "$POSTGRES_USER" -d ' + database +
                    ' -At -v ON_ERROR_STOP=1 -c "SELECT pg_database_size(current_database())"')
        require(re.fullmatch(r'[0-9]{1,16}', raw) is not None,
                'staged_backup_size_unavailable')
        total += int(raw)
    needed = 4 * c.qa.GIB + 2 * total + WORKING_MARGIN
    # Check each potentially distinct filesystem; never substitute a smaller reserve.
    for directory in (c.qa.STATE, c.STATE, Path('/opt/imprint-backups'), Path('/var/lib/docker')):
        require(c.qa.shutil.disk_usage(directory).free >= needed,
                'staged_backup_and_runtime_reserve_insufficient')
    return needed


def prepare(c, p, sha, gh, artifact, runs, binding):
    """Read-only validation. A failed preflight does not spend authorization."""
    r = repair_module()
    require(p.get('mode') == 'supervised' and p.get('staged_resume') == 'E396' and sha == p.get('trial_sha') == r.CANDIDATE and
            p.get('last_failure', {}).get('sha') == sha,
            'not_the_paused_reviewed_candidate')
    require(not ATTEMPT.exists() and not ATTEMPT.is_symlink(),
            'staged_resume_already_attempted_review_required')
    auth = private(AUTH)
    stamp = auth.get('authorized_at')
    require(auth.get('version') == 1 and auth.get('scope') == 'E396-one-use-cached-resume' and
            auth.get('candidate_sha') == sha and type(stamp) is int and
            0 <= int(time.time()) - stamp <= MAX_AGE,
            'staged_authorization_missing_or_expired')
    require(auth.get('runtime_binding') == binding and
            auth.get('policy_sha256') == hashlib.sha256(r.read_private(r.PLAN)).hexdigest(),
            'state_changed_since_staged_authorization')
    raw = r.read_private(r.PROOF)
    require(hashlib.sha256(raw).hexdigest() == auth.get('proof_sha256'),
            'staged_receipt_changed')
    proof = json.loads(raw)
    validate_pinned_proof(r, proof, artifact, runs)
    require(hashlib.sha256(r.read_private(r.BACKUP, 65536)).hexdigest() == r.BACKUP_SHA,
            'reviewed_backup_helper_changed')
    capacity(c)
    fresh_proof = r.verify_loaded_image()  # Rehash actual local content, not just its tag.
    require(fresh_proof.get('candidate_sha') == sha and fresh_proof.get('image_id') == r.IMAGE and
            fresh_proof.get('config_sha256') == r.CONFIG,
            'fresh_staged_image_proof_failed')
    newer, newer_runs = c.qa.verify_release(gh, sha, binding['qa_tag'].split(':')[1])
    require(artifact_binding(newer, newer_runs) == artifact_binding(artifact, runs),
            'build_changed_during_staged_verification')
    require(r.read_private(r.PLAN) and
            hashlib.sha256(r.read_private(r.PLAN)).hexdigest() == auth['policy_sha256'] and
            private(AUTH) == auth, 'authorization_changed_during_verification')
    capacity(c)
    return {'repair': r, 'auth': auth, 'artifact': artifact_binding(artifact, runs),
            'runtime_binding': binding, 'proof_sha256': auth['proof_sha256']}


def consume(prepared, context):
    """Durable O_EXCL marker: no blind retries after interruption or failure."""
    require(private(AUTH) == prepared['auth'], 'staged_authorization_changed_before_use')
    record = {'version': 1, 'candidate_sha': prepared['auth']['candidate_sha'],
              'started_at': int(time.time()), 'workflow': context,
              'proof_sha256': prepared['proof_sha256'], 'retry_requires_review': True}
    fd = os.open(ATTEMPT, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, 'w') as out:
        json.dump(record, out, sort_keys=True)
        out.write('\n'); out.flush(); os.fsync(out.fileno())
    fd = os.open(ATTEMPT.parent, os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def release_qa(c, sha, gh, prepared, current_binding):
    """Reuse existing QA activation and its rollback; retain all live provenance gates."""
    q, r = c.qa, prepared['repair']
    q.root_file(q.ENABLED, 0o600)
    require(q.ENABLED.read_text().strip() == 'qa-only', 'delegated_qa_policy_missing')
    old, client = q.state_snapshot()
    require(current_binding() == prepared['runtime_binding'], 'runtime_changed_before_cached_qa')

    def revalidate():
        artifact, runs = q.verify_release(gh, sha, old['Config']['Image'].split(':')[1])
        require(artifact_binding(artifact, runs) == prepared['artifact'],
                'cached_provenance_changed_before_activation')
        require(current_binding() == prepared['runtime_binding'], 'runtime_changed_before_cached_activation')
        require(r.inspect('image', 'imprint-staging:' + sha) == r.IMAGE,
                'cached_image_changed_before_activation')
        require(hashlib.sha256(r.read_private(r.BACKUP, 65536)).hexdigest() == r.BACKUP_SHA,
                'backup_helper_changed_before_activation')
        capacity(c)
        return artifact, runs

    artifact, runs = revalidate()
    original_run = q.run

    def guarded_run(*args, **kwargs):
        # Existing activate() makes this exact backup call before stopping QA.
        # Check reserve/provenance again AFTER the real dump and before docker stop.
        result = original_run(*args, **kwargs)
        if args == ('/usr/local/sbin/imprint-qa-backup',):
            revalidate()
        return result

    q.audit('cached_candidate_verified', sha=sha, image_id=r.IMAGE,
            artifact_id=artifact['id'], config_sha256=r.CONFIG,
            original_artifact_zip_rehashed=False, downloads=False)
    with tempfile.TemporaryDirectory(prefix='e396-cached-', dir=q.STATE) as temp:
        q.run = guarded_run
        try:
            q.activate('imprint-staging:' + sha, sha, old, client['Id'], Path(temp))
        finally:
            q.run = original_run
    q.record_verified_release(sha, artifact, runs)
    receipt_path = q.STATE / 'verified-release.json'
    receipt = private(receipt_path)
    receipt.update(verification_method='E396-fresh-local-config-and-layer-hashes',
                   original_artifact_zip_rehashed=False,
                   staged_proof_sha256=prepared['proof_sha256'], config_sha256=r.CONFIG)
    q.atomic_record(receipt_path, receipt)
