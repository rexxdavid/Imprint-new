#!/usr/bin/python3
"""Disposable runner fixture. No production server or customer data involved."""
import hashlib,importlib.util,io,json,os,shutil,subprocess,sys,tarfile,tempfile,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
assert os.geteuid()==0 and os.getenv('GITHUB_ACTIONS')=='true' and os.getenv('IMPRINT_E394_FIXTURE')=='1'
os.umask(0o077)
NAMES=('imprint-test-app','imprint-qa-app','imprint-test-db','imprint-qa-db')
for n in NAMES:assert subprocess.run(['docker','container','inspect',n],capture_output=True).returncode!=0
for path in ('/etc/imprint','/opt/imprint-backups','/var/lib/imprint-paired-release','/usr/local/sbin/imprint-qa-backup'):
 assert not Path(path).exists(),'Existing IMPRINT resources; refuse fixture'
spec=importlib.util.spec_from_file_location('repair',ROOT/'scripts/repair-helper-e394.py');r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
result={'scope':'disposable runner; synthetic data and build identity','live_vps':False,'proofs':[],'external_ai_calls':0}
evidence=ROOT/'evidence';evidence.mkdir(exist_ok=True)
work=Path(tempfile.mkdtemp(prefix='e394-fixture-'))
def run(*args,data=None,timeout=180):
 p=subprocess.run(args,input=data,capture_output=True,timeout=timeout)
 if p.returncode:
  print(json.dumps({'fixture_failure':args[0],'returncode':p.returncode,'synthetic_stderr':p.stderr.decode(errors='replace')[-1000:]}),flush=True)
  raise RuntimeError('Synthetic command failed')
 return p.stdout.decode().strip()
def wait(fn):
 for _ in range(80):
  try:
   if fn():return
  except Exception:pass
  time.sleep(.5)
 raise RuntimeError('Synthetic startup not ready')
try:
 run('docker','pull','python:3.12-alpine');run('docker','pull','postgres:16')
 server='''from http.server import BaseHTTPRequestHandler,HTTPServer
class H(BaseHTTPRequestHandler):
 def do_GET(self):
  self.send_response(200);self.end_headers();self.wfile.write(b'<html><script src="/_next/synthetic.js"></script></html>')
 def log_message(self,*args):pass
HTTPServer(('0.0.0.0',3000),H).serve_forever()
'''
 (work/'server.py').write_text(server)
 A='a'*40;B='b'*40
 for sha in (A,B):
  (work/'Dockerfile').write_text('FROM python:3.12-alpine\nLABEL synthetic_release='+sha+'\nCOPY server.py /server.py\nCMD ["python","/server.py"]\n')
  run('docker','build','-t','imprint-staging:'+sha,str(work))
 # Fixture trust anchor comes from this fixture build, not any claim of GitHub artifact proof.
 tar=work/'synthetic-image.tar';run('docker','image','save','-o',str(tar),'imprint-staging:'+B)
 with tarfile.open(tar,'r') as t:
  manifest=json.load(t.extractfile('manifest.json'));raw=t.extractfile(manifest[0]['Config']).read()
 cfg=hashlib.sha256(raw).hexdigest()
 r.CANDIDATE=B;r.ACTIVE=A;r.IMAGE=run('docker','image','inspect','-f','{{.Id}}','imprint-staging:'+B)
 r.ACTIVE_ID=run('docker','image','inspect','-f','{{.Id}}','imprint-staging:'+A);r.CONFIG=cfg
 for role,port in [('test',3000),('qa',3002)]:
  net='imprint-'+role;run('docker','network','create',net)
  run('docker','run','-d','--name',net+'-db','--network',net,'-e','POSTGRES_USER=imprint_test','-e','POSTGRES_PASSWORD=synthetic-only','-e','POSTGRES_DB=imprint_'+role,'postgres:16')
  wait(lambda: run('docker','exec',net+'-db','pg_isready','-h','127.0.0.1','-U','imprint_test','-d','imprint_'+role))
  run('docker','exec',net+'-db','psql','-U','imprint_test','-d','imprint_'+role,'-v','ON_ERROR_STOP=1','-c',"CREATE TABLE preserved_answers(id int primary key,answer text); INSERT INTO preserved_answers VALUES(1,'synthetic-original');")
  run('docker','run','-d','--name',net+'-app','--network',net,'--restart','unless-stopped','-p',f'127.0.0.1:{port}:3000','imprint-staging:'+A)
 # This fixture exercises helper repair/export/backups, not Nginx publication (covered by E391).
 def health():
  for port in (3000,3002):run('curl','-fsS','--max-time','5','-o','/dev/null',f'http://127.0.0.1:{port}/')
  return True
 r.local_health=health;wait(health)
 r.ARCHIVES.mkdir(mode=0o700);r.PROOF.parent.mkdir(mode=0o700);r.PLAN.parent.mkdir(mode=0o700)
 r.PUBLIC.parent.mkdir(exist_ok=True,parents=True);r.PUBLIC.write_text('# synthetic existing route; no Nginx change\n');r.PUBLIC.chmod(0o644)
 routehash=r.digest(r.PUBLIC.read_bytes())
 r.PLAN.write_text(json.dumps({'mode':'paused','trial_sha':B,'last_failure':{'sha':B},'nginx_sha256':routehash}));r.PLAN.chmod(0o600)
 r.CLIENT_POLICY.write_text(json.dumps({'enabled':False,'nginx_sha256':routehash}));r.CLIENT_POLICY.chmod(0o600)
 oldhelper=b'#!/bin/bash\n# previous fixture helper is archived, never executed\nexit 91\n'
 r.BACKUP.write_bytes(oldhelper);r.BACKUP.chmod(0o755)
 before=r.runtime_snapshot();plans=(r.PLAN.read_bytes(),r.CLIENT_POLICY.read_bytes(),r.PUBLIC.read_bytes())
 proof=r.verify_loaded_image();assert proof['layers_verified']>0 and proof['config_sha256']==cfg
 result['proofs'].append('Streamed real Docker save; independently matched built config and every exported layer digest without writing another export')
 correct=r.CONFIG;r.CONFIG='0'*64
 try:
  try:r.repair();raise AssertionError('Wrong candidate config accepted')
  except r.Blocked as error:assert str(error)=='image_config_does_not_match_verified_build'
 finally:r.CONFIG=correct
 assert r.BACKUP.read_bytes()==oldhelper and not list(r.ARCHIVES.iterdir())
 result['proofs'].append('Wrong config proof blocks before helper changes, backup, or new completion records')
 r.repair()
 assert r.BACKUP.read_bytes()==r.BACKUP_SOURCE.encode();assert r.runtime_snapshot()==before
 assert (r.PLAN.read_bytes(),r.CLIENT_POLICY.read_bytes(),r.PUBLIC.read_bytes())==plans
 archive=list(r.ARCHIVES.glob('e394_*'));assert len(archive)==1 and (archive[0]/'qa-backup-before.sh').read_bytes()==oldhelper
 result['proofs'].append('Original helper privately preserved; reviewed helper installed; current apps, database IDs, mounts, policies and routing unchanged')
 dumps=list(r.ARCHIVES.glob('qa-auto-*.dump'));assert len(dumps)==1 and dumps[0].stat().st_size>0
 # Disposable extra verification ONLY: the owner command itself does not restore data.
 run('docker','exec','imprint-qa-db','createdb','-U','imprint_test','e394_restored')
 with dumps[0].open('rb') as f:run('docker','exec','-i','imprint-qa-db','pg_restore','--exit-on-error','-U','imprint_test','-d','e394_restored',data=f.read())
 assert run('docker','exec','imprint-qa-db','psql','-U','imprint_test','-d','e394_restored','-Atc','SELECT answer FROM preserved_answers WHERE id=1')=='synthetic-original'
 assert run('docker','exec','imprint-test-db','psql','-U','imprint_test','-d','imprint_test','-Atc','SELECT answer FROM preserved_answers WHERE id=1')=='synthetic-original'
 result['proofs'].append('Actual reviewed helper dump/catalogue passed; fixture-only restoration recovered the synthetic QA answer; client original unchanged')
 data=json.loads(r.PROOF.read_text());assert data['policy_rearmed'] is False and data['full_restore_tested'] is False
 try:r.repair();raise AssertionError('Repeated repair accepted')
 except r.Blocked as error:assert str(error)=='repair_already_recorded_do_not_repeat'
 result['proofs'].append('Completion is repeat-guarded; receipt stays paused with no deployment or enablement')
 result['result']='passed'
except BaseException as error:
 result.update(result='failed',error_class=type(error).__name__,message=str(error)[:140]);raise
finally:
 evidence.chmod(0o755);f=evidence/'helper-repair-e394.json';f.write_text(json.dumps(result,indent=2)+'\n');f.chmod(0o644);print(json.dumps(result),flush=True)
