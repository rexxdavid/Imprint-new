#!/usr/bin/env python3
"""Disposable CI-only Docker/PG acceptance. Never run on the actual QA host.
Uses real containers, backups, restore and rollback; no live client/model calls.
"""
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import uuid

ROOT = Path(__file__).resolve().parents[1]
assert os.environ.get('GITHUB_ACTIONS') == 'true', 'GitHub disposable runner only'
assert os.environ.get('IMPRINT_DISPOSABLE_QA_ACCEPTANCE') == '1', 'Explicit fixture permission required'
assert os.geteuid() == 0, 'Disposable runner root context required'
RUN = uuid.uuid4().hex
LABEL = 'imprint.qa.acceptance=' + RUN
A, B, C = 'a'*40, 'b'*40, 'c'*40
APP, CLIENT, DB = 'imprint-qa-app', 'imprint-test-app', 'imprint-qa-db'
EVIDENCE = ROOT / 'evidence'
EVIDENCE.mkdir(exist_ok=True)
NETWORKS = []
PROOFS = []
RESULT = {'scope':'disposable GitHub runner only', 'fixture':RUN, 'proofs':PROOFS, 'live_host_test':False}

def run(*args, data=None, timeout=180):
    p = subprocess.run(args, input=data, text=True, capture_output=True, timeout=timeout)
    if p.returncode:
        RESULT['failed_command']={'program':args[0], 'exit_code':p.returncode,
                                  'stdout_tail':p.stdout[-4000:], 'stderr_tail':p.stderr[-4000:]}
        # All inputs are synthetic and the installer never outputs environment values.
        raise RuntimeError('Fixture command failed: '+args[0])
    return p.stdout.strip()

def exists(kind, name):
    return subprocess.run(['docker',kind,'inspect',name],capture_output=True).returncode == 0

def wait_for(fn):
    for _ in range(60):
        try:
            if fn():
                RESULT.pop('failed_command',None)
                return
        except (RuntimeError, KeyError): pass
        time.sleep(1)
    raise RuntimeError('Fixture readiness timed out')

# Fail before any writes if the runner resembles an existing IMPRINT host.
for name in (APP,CLIENT,DB,'imprint-test-db'):
    assert not exists('container',name), 'Existing IMPRINT container: refusing fixture'
for name in ('imprint-qa','imprint-test'):
    assert not exists('network',name), 'Existing IMPRINT network: refusing fixture'
for name in ('/etc/imprint','/opt/imprint-backups','/usr/local/sbin/imprint-qa-controller',
             '/usr/local/sbin/imprint-qa-ssh','/usr/local/sbin/imprint-qa-backup',
             '/usr/local/lib/imprint-qa-automation','/etc/sudoers.d/imprint-qa-automation'):
    assert not Path(name).exists(), 'Existing deployment path: refusing fixture'
assert subprocess.run(['id','imprint-deploy'],capture_output=True).returncode != 0, 'Existing deploy user'

spec = importlib.util.spec_from_file_location('qa_controller',ROOT/'deploy/qa-release-controller.py')
broker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(broker)

try:
    # Hosted-runner sudoers permissions differ from the real host. Tighten only
    # this synthetic runner fixture; do not weaken the installer's visudo check.
    runner_sudoers=Path('/etc/sudoers.d/runner')
    if runner_sudoers.exists():
        assert runner_sudoers.is_file() and not runner_sudoers.is_symlink()
        assert runner_sudoers.stat().st_uid==0
        RESULT['fixture_sudoers_mode_before']=oct(runner_sudoers.stat().st_mode & 0o777)
        runner_sudoers.chmod(0o440)
        RESULT['fixture_sudoers_mode_after']='0o440'
    run('docker','pull','python:3.12-alpine')
    run('docker','pull','postgres:16')
    RESULT['fixture_image_ids']={name:run('docker','image','inspect','-f','{{.Id}}',name)
                                for name in ('python:3.12-alpine','postgres:16')}
    with tempfile.TemporaryDirectory() as directory:
        d=Path(directory)
        for sha,cmd in ((A,['python','-m','http.server','3000']),
                        (B,['python','-m','http.server','3000']),
                        (C,['python','-c','raise SystemExit(17)'])):
            (d/'Dockerfile').write_text('FROM python:3.12-alpine\nLABEL imprint.qa.acceptance='+RUN+'\n'
                                       'LABEL release='+sha+'\nCMD '+json.dumps(cmd)+'\n')
            run('docker','build','-t','imprint-staging:'+sha,str(d))
        for network in ('imprint-qa','imprint-test'):
            run('docker','network','create','--label',LABEL,network);NETWORKS.append(network)
        run('docker','run','-d','--name',DB,'--label',LABEL,'--network','imprint-qa',
            '-e','POSTGRES_USER=imprint_test','-e','POSTGRES_PASSWORD=synthetic_ci_only',
            '-e','POSTGRES_DB=imprint_qa','postgres:16')
        # The temporary init server accepts local sockets before restarting. Wait for TCP.
        wait_for(lambda:run('docker','exec',DB,'pg_isready','-h','127.0.0.1','-U','imprint_test','-d','imprint_qa'))
        run('docker','exec',DB,'psql','-U','imprint_test','-d','imprint_qa','-v','ON_ERROR_STOP=1',
            '-c',"CREATE TABLE acceptance_fixture(id integer primary key, message text); INSERT INTO acceptance_fixture VALUES (1,'synthetic-only');")
        env=['DATABASE_URL=postgresql://imprint_test:synthetic_ci_only@imprint-qa-db:5432/imprint_qa',
             'DATABASE_URL_UNPOOLED=postgresql://imprint_test:synthetic_ci_only@imprint-qa-db:5432/imprint_qa']
        args=['docker','run','-d','--name',APP,'--label',LABEL,'--network','imprint-qa','-p','127.0.0.1:3002:3000']
        for item in env: args+=['-e',item]
        run(*args,'imprint-staging:'+A)
        run('docker','run','-d','--name',CLIENT,'--label',LABEL,'--network','imprint-test',
            '-p','127.0.0.1:3000:3000','imprint-staging:'+A)
        wait_for(broker.healthy_pair)
        original_client=broker.inspect(CLIENT)['Id']
        run('useradd','--create-home','--shell','/bin/bash','imprint-deploy')
        Path('/etc/imprint').mkdir(mode=0o755)
        old_gate=Path('/usr/local/sbin/imprint-qa-ssh')
        old_gate.write_text('#!/bin/bash\nexit 1\n');old_gate.chmod(0o755)
        backup=Path('/usr/local/sbin/imprint-qa-backup')
        shutil.copyfile(ROOT/'deploy/qa-backup.sh',backup);backup.chmod(0o755)
        # Prove a failed install can be retried without broad cleanup.
        qa_before=broker.inspect(APP)['Id']
        run('docker','stop',CLIENT)
        rejected=subprocess.run(['bash',str(ROOT/'deploy/install-qa-automation.sh')],capture_output=True)
        assert rejected.returncode!=0 and old_gate.read_text()=='#!/bin/bash\nexit 1\n'
        assert b'Required container is not running' in rejected.stderr, 'First failure must exercise the intended running-state gate'
        assert not Path('/usr/local/sbin/imprint-qa-controller').exists()
        assert not Path('/usr/local/lib/imprint-qa-automation').exists()
        assert not Path('/etc/sudoers.d/imprint-qa-automation').exists()
        assert broker.inspect(APP)['Id']==qa_before
        run('docker','start',CLIENT)
        wait_for(broker.healthy_pair)
        RESULT['installation_directory_modes']={str(p):{'uid':p.lstat().st_uid,'mode':oct(p.lstat().st_mode & 0o7777)} for p in map(Path,('/usr/local/lib','/usr/local/sbin','/etc/imprint'))}
        run('bash',str(ROOT/'deploy/install-qa-automation.sh'))
        PROOFS.append('Failed installer removes only its new program files and preserves old gateway; retry succeeds')
        status=json.loads(run('runuser','-u','imprint-deploy','--','env','SSH_ORIGINAL_COMMAND=status',str(old_gate)))
        assert status['event']=='status' and status['enabled'] is False and status['broker']=='E380-QA'
        assert broker.inspect(APP)['Config']['Image']=='imprint-staging:'+A
        PROOFS.append('Real installer and unprivileged status/sudo route; activation disabled')
        denied=subprocess.run(['runuser','-u','imprint-deploy','--','env','SSH_ORIGINAL_COMMAND=id',str(old_gate)],capture_output=True)
        assert denied.returncode!=0
        PROOFS.append('Arbitrary forced command rejected')
        before=broker.inspect(APP)['Id']
        blocked=subprocess.run(['/usr/local/sbin/imprint-qa-controller','release',A],
                               input=json.dumps({'token':'synthetic_only_token'}),text=True,capture_output=True)
        assert blocked.returncode!=0 and broker.inspect(APP)['Id']==before
        PROOFS.append('Disabled release leaves QA unchanged')
        policy=Path('/etc/imprint/qa-automation-enabled');policy.write_text('qa-only\n');policy.chmod(0o600)
        noop=json.loads(run('/usr/local/sbin/imprint-qa-controller','release',A,
                            data=json.dumps({'token':'synthetic_only_token'})))
        assert noop['event']=='already_active' and broker.inspect(APP)['Id']==before
        PROOFS.append('Already-active healthy release is idempotent')
        policy.unlink()  # This is the disposable fixture's policy only.
        broker.STATE=Path('/var/lib/imprint-qa-automation')
        broker.activate('imprint-staging:'+B,B,broker.inspect(APP),original_client,d)
        good=broker.inspect(APP)
        assert good['Config']['Image']=='imprint-staging:'+B and broker.healthy_pair()
        assert broker.inspect(CLIENT)['Id']==original_client
        PROOFS.append('Real healthy container replacement; previous QA retained; client unchanged')
        dump=sorted(Path('/opt/imprint-backups').glob('*.dump'))[0]
        run('sha256sum','-c',str(dump)+'.sha256')
        run('docker','exec',DB,'createdb','-U','imprint_test','imprint_restore_acceptance')
        with dump.open('rb') as src:
            restore=subprocess.run(['docker','exec','-i',DB,'pg_restore','-U','imprint_test',
                                    '--exit-on-error','-d','imprint_restore_acceptance'],stdin=src,capture_output=True,timeout=90)
        assert restore.returncode==0
        value=run('docker','exec',DB,'psql','-U','imprint_test','-d','imprint_restore_acceptance',
                  '-Atc','SELECT message FROM acceptance_fixture WHERE id=1')
        assert value=='synthetic-only'
        PROOFS.append('Actual pg_dump checksum and restore into separate disposable database; data verified')
        # Shorten only polling delays; Docker operations and HTTP checks remain real.
        real_sleep=broker.time.sleep
        broker.time.sleep=lambda seconds:real_sleep(min(seconds,0.2))
        try:
            broker.activate('imprint-staging:'+C,C,good,original_client,d)
        except broker.Blocked:
            pass
        else:
            raise AssertionError('Crashing candidate must not activate')
        assert broker.inspect(APP)['Id']==good['Id'] and broker.healthy_pair()
        assert broker.inspect(CLIENT)['Id']==original_client
        names=run('docker','ps','-a','--format','{{.Names}}').splitlines()
        assert any(name.startswith('imprint-qa-app-failed-') for name in names)
        events=[json.loads(x)['event'] for x in (broker.STATE/'events.jsonl').read_text().splitlines()]
        assert 'activated' in events and 'rolled_back' in events and 'rollback_failed' not in events
        PROOFS.append('Crashing candidate triggers real rollback; failed image/container retained; client unchanged')
        RESULT['events']=events
        RESULT['result']='passed'
except BaseException as exc:
    RESULT['result']='failed'
    RESULT['failure_class']=type(exc).__name__
    print(json.dumps({'fixture_failure':RESULT.get('failed_command',{'class':type(exc).__name__})}),flush=True)
    raise
finally:
    (EVIDENCE/'container-acceptance.json').write_text(json.dumps(RESULT,indent=2)+'\n')
    (EVIDENCE/'container-acceptance.json').chmod(0o644)
    # New containers inherit the per-fixture label from the built image.
    owned=run('docker','ps','-aq','--filter','label='+LABEL).split()
    for cid in owned:
        subprocess.run(['docker','rm','-fv',cid],capture_output=True,timeout=60)
    for network in reversed(NETWORKS):
        subprocess.run(['docker','network','rm',network],capture_output=True,timeout=30)
print(json.dumps(RESULT,sort_keys=True))
