#!/usr/bin/python3
"""Disposable Docker test only; never point this at the owner's server."""
import dataclasses
import gzip
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile

ROOT=Path(__file__).resolve().parents[1]
assert os.environ.get('GITHUB_ACTIONS')=='true' and os.environ.get('IMPRINT_DISPOSABLE_RETIREMENT_TEST')=='1'
assert os.geteuid()==0
os.umask(0o077)
spec=importlib.util.spec_from_file_location('retirement_fixture',ROOT/'deploy/retire-two-qa-e386.py')
m=importlib.util.module_from_spec(spec);sys.modules[spec.name]=m;spec.loader.exec_module(m)

def run(*args,timeout=120):
    p=subprocess.run(args,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,timeout=timeout)
    if p.returncode:
        raise RuntimeError('Disposable command failed: '+args[0])
    return p.stdout.strip()

def d(*args,**kwargs):return run('/usr/bin/docker',*args,**kwargs)

# An ephemeral hosted runner must not contain anything with these live-like names.
assert not d('container','ls','-aq')
assert not any(p.exists() or p.is_symlink() for p in m.POLICIES)
d('network','create','imprint-qa');d('network','create','imprint-test')
state=Path(tempfile.mkdtemp(prefix='e386-fixture-'))
build=state/'build';build.mkdir()
(build/'Dockerfile').write_text('FROM python:3.12-alpine\nWORKDIR /app\nARG MARKER\nRUN echo "$MARKER" > /app/base.txt\nCMD ["python3","-m","http.server","3000"]\n')
retained='imprint-e386-retained:fixture'
d('build','-q','--build-arg','MARKER=retained','-t',retained,str(build),timeout=300)
for n in ('imprint-qa-db','imprint-test-db'):
    network='imprint-qa' if n=='imprint-qa-db' else 'imprint-test'
    vol='e386-'+n;d('volume','create',vol)
    d('run','-d','--name',n,'--network',network,'--mount','type=volume,src='+vol+',dst=/synthetic-data',retained)
for n,network,port in [('imprint-qa-app','imprint-qa','3002'),('imprint-test-app','imprint-test','3000')]:
    d('run','-d','--name',n,'--network',network,'-p','127.0.0.1:'+port+':3000',retained)
for n in sorted(m.REQUIRED_ROLLBACKS):
    network='imprint-qa' if n.startswith('imprint-qa-') else 'imprint-test'
    d('run','--name',n,'--network',network,retained,'sh','-c','exit 0')
new_targets=[]
for index,t in enumerate(m.TARGETS):
    d('build','-q','--build-arg','MARKER=retired-'+str(index),'-t',t.tag,str(build),timeout=300)
    # Historical writable data and a deletion must be preserved before retirement.
    d('run','--name',t.name,'--network','imprint-qa',
      '-e','DATABASE_URL=postgresql://synthetic:synthetic@imprint-qa-db/imprint_qa',
      '-e','IMPRINT_REQUIRE_DATABASE=1',t.tag,'sh','-c',
      'mkdir -p /app/newdir; printf "unique-fixture-history\\n" > /app/newdir/history.txt; '
      'ln -s /app/newdir/history.txt /app/history-link; rm /app/base.txt; echo preserved-log')
    c=json.loads(d('container','inspect',t.name))[0]
    new_targets.append(dataclasses.replace(t,container_prefix=c['Id'][:12],image_prefix=c['Image'].split(':')[1][:12]))
# Test-only in-process constants: production CLI has no arbitrary-target override.
m.TARGETS=tuple(new_targets)
private=state/'private';private.mkdir(mode=0o700)
# Preserve production path requirement via an isolated ephemeral runner directory.
Path('/opt/imprint-backups').mkdir(mode=0o700,exist_ok=True)
os.chmod('/opt/imprint-backups',0o700)
m.ARCHIVE_ROOT=private
proofs=[]
before=m.snapshot()
for _ in range(40):
    try: m.healthy(before);break
    except m.Blocked: __import__('time').sleep(.2)
m.healthy(before)
check=m.retire(False)
assert check['apply'] is False
m.preserved(before,m.snapshot())
assert not list(private.iterdir())
proofs.append('Check-only run preserved all Docker identities and wrote no private archive')
result=m.retire(True)
assert result['completed'] and len(result['deleted_container_names'])==2 and len(result['deleted_image_ids'])==2
proofs.append('Apply removed exactly two explicitly selected stopped containers and their two images using no-force Docker commands')
after=m.snapshot();m.preserved(before,after,result['deleted_container_names'],result['deleted_image_ids']);m.healthy(after)
proofs.append('Four running roles, seven retained rollback containers, retained images and two mounted synthetic volumes were unchanged')
archive=Path(result['archive'])
for t in m.TARGETS:
    item=archive/t.name
    diff=json.loads((item/'filesystem-diff-private.json').read_text())
    assert diff['app/base.txt']=='D'
    with tarfile.open(item/'changed-files-private.tar.gz','r:gz') as z:
        names=z.getnames();name=next(x for x in names if x.endswith('newdir/history.txt'))
        assert z.extractfile(name).read()==b'unique-fixture-history\n'
        assert any(z.getmember(x).issym() for x in names if x.endswith('history-link'))
    assert b'preserved-log' in gzip.open(item/'logs-private.gz','rb').read()
    manifest=json.loads((item/'manifest-private.json').read_text())
    for f in manifest['files']:
        path=item/f['name'];assert m.sha256_file(path)==f['sha256']
        assert path.stat().st_mode & 0o777 ==0o600
    assert item.stat().st_mode & 0o777 ==0o700
proofs.append('Private archives retained changed file contents, symbolic link, deletion marker, metadata and logs; readback hashes and permissions verified')
try: m.retire(True)
except m.Blocked:pass
else:raise AssertionError('Second run must refuse missing targets')
m.preserved(after,m.snapshot())
proofs.append('Second application refused missing targets without selecting replacements')
report={'record':'E386','scope':'disposable GitHub runner; synthetic data only','live_vps':False,
        'target_ids_replaced_in_test_process_only':True,'result':'passed','proofs':proofs,
        'external_ai_calls':0,'real_database_migration_or_restore':False}
(ROOT/'evidence').mkdir(exist_ok=True)
(ROOT/'evidence/retirement-acceptance-e386.json').write_text(json.dumps(report,indent=2)+'\n')
# Only the synthetic, non-secret summary is readable by the artifact-upload account.
os.chmod(ROOT/'evidence',0o755)
os.chmod(ROOT/'evidence/retirement-acceptance-e386.json',0o644)
print(json.dumps(report))
# Runner lifecycle disposes fixtures. No cleanup command is directed at a real host.
