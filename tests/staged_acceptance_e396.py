#!/usr/bin/python3
"""Disposable Nginx/Docker/PG test. Exact GitHub metadata is synthetic here."""
import contextlib,gzip,hashlib,importlib.util,io,json,os,re,shutil,subprocess,sys,tarfile,tempfile,time,uuid,zipfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
assert os.geteuid()==0 and os.getenv('GITHUB_ACTIONS')=='true' and os.getenv('IMPRINT_E396_FIXTURE')=='1'
os.umask(0o077)  # Match the real administrator handoff, not the runner default umask.
NAMES=('imprint-test-app','imprint-qa-app','imprint-test-db','imprint-qa-db')
for name in NAMES:assert subprocess.run(['docker','container','inspect',name],capture_output=True).returncode!=0
for name in ('/etc/imprint','/opt/imprint-backups','/usr/local/lib/imprint-release-e380','/var/lib/imprint-paired-release','/etc/nginx/conf.d/imprint-public.conf'):
 assert not Path(name).exists(),'Existing IMPRINT installation; refuse test'
A='a'*40;B='b'*40;C='c'*40
result={'scope':'disposable GitHub runner; synthetic only','live_vps':False,'github_provenance':'synthetic API fixture','proofs':[],'external_ai_calls':0}
def run(*args,data=None,timeout=180):
 p=subprocess.run(args,input=data,capture_output=True,timeout=timeout)
 if p.returncode:
  print(json.dumps({'synthetic_failure':args[0],'code':p.returncode,'error':p.stderr.decode(errors='replace')[-1000:]}),flush=True)
  raise RuntimeError('Synthetic command failed')
 return p.stdout.decode().strip()
def wait(fn):
 for _ in range(50):
  try:
   if fn():return
  except Exception:pass
  time.sleep(.4)
 raise RuntimeError('Synthetic startup failed')
def mod(name,path):
 spec=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(spec);sys.modules[name]=m;spec.loader.exec_module(m);return m
s=mod('publication_setup',ROOT/'deploy/publish-setup-e391.py')
work=Path(tempfile.mkdtemp(prefix='e396-fixture-'));evidence=ROOT/'evidence';evidence.mkdir(exist_ok=True)
try:
 runner=Path('/etc/sudoers.d/runner')
 if runner.exists():runner.chmod(0o440)
 run('apt-get','update','-qq',timeout=240);run('apt-get','install','-y','nginx','openssl',timeout=240)
 run('docker','pull','python:3.12-alpine');run('docker','pull','postgres:16')
 server='''import os
from http.server import BaseHTTPRequestHandler,HTTPServer
if __import__('pathlib').Path('/crash-client').exists() and os.getenv('IMPRINT_ROLE')=='client':raise SystemExit(19)
class H(BaseHTTPRequestHandler):
 def do_GET(self):
  if self.path=='/fixture-headers':
   self.send_response(200);self.send_header('Content-Type','application/json');self.end_headers()
   self.wfile.write(__import__('json').dumps(dict(self.headers)).encode());return
  root=self.path=='/'
  self.send_response(200 if root else 401);self.send_header('Content-Type','text/html' if root else 'application/json');self.end_headers()
  self.wfile.write(b'<html><script src="/_next/mock.js"></script>IMPRINT</html>' if root else b'{"error":"Unauthorized"}')
 def log_message(self,*a):pass
HTTPServer(('0.0.0.0',3000),H).serve_forever()
'''
 (work/'server.py').write_text(server)
 for sha in (A,B,C):
  (work/'Dockerfile').write_text('FROM python:3.12-alpine\nLABEL synthetic_release='+sha+'\n'+('RUN touch /crash-client\n' if sha==C else '')+'COPY server.py /server.py\nCMD ["python","/server.py"]\n')
  run('docker','build','-t','imprint-staging:'+sha,str(work))
 for role,port in [('test',3000),('qa',3002)]:
  network='imprint-'+role;run('docker','network','create',network)
  run('docker','run','-d','--name',network+'-db','--network',network,'-e','POSTGRES_USER=imprint_test','-e','POSTGRES_PASSWORD=synthetic_only','-e','POSTGRES_DB=imprint_'+role,'postgres:16')
  wait(lambda:run('docker','exec',network+'-db','pg_isready','-h','127.0.0.1','-U','imprint_test','-d','imprint_'+role))
  sql='CREATE TABLE schema_migrations(name text primary key); INSERT INTO schema_migrations VALUES '+','.join("('"+n+"')" for n in s.MIGRATIONS)+"; CREATE TABLE preserved_answers(id integer primary key,answer text); INSERT INTO preserved_answers VALUES(1,'synthetic-only-original');"
  run('docker','exec',network+'-db','psql','-U','imprint_test','-d','imprint_'+role,'-v','ON_ERROR_STOP=1','-c',sql)
  env={'DATABASE_URL':'postgresql://imprint_test:synthetic_only@'+network+'-db/imprint_'+role,
       'DATABASE_URL_UNPOOLED':'postgresql://imprint_test:synthetic_only@'+network+'-db/imprint_'+role,
       'IMPRINT_ADMIN_KEY':('c' if role=='test' else 'q')*32,'IMPRINT_REQUIRE_DATABASE':'1',
       'IMPRINT_ROLE':'client' if role=='test' else 'qa','IMPRINT_ENABLE_CLIENT_AI':'0',
       'IMPRINT_REALTIME_SEMANTIC':'0','IMPRINT_SEMANTIC_PROVIDER_CLEARED':'0'}
  args=['docker','run','-d','--name',network+'-app','--network',network,'--restart','unless-stopped','-p',f'127.0.0.1:{port}:3000']
  for k,v in env.items():args+=['-e',k+'='+v]
  run(*args,'imprint-staging:'+A)
 run('useradd','--create-home','--shell','/bin/bash','imprint-deploy')
 Path('/etc/imprint').mkdir()
 gate=Path('/usr/local/sbin/imprint-qa-ssh');gate.write_text('#!/bin/bash\nexit 1\n');gate.chmod(0o755)
 backup=Path('/usr/local/sbin/imprint-qa-backup');shutil.copyfile(ROOT/'deploy/qa-backup.sh',backup);backup.chmod(0o755)
 # Set up an actual TLS placeholder with a fixture-only certificate trusted locally.
 certroot=Path('/etc/letsencrypt/live/imprintstudio.duckdns.org');certroot.mkdir(parents=True)
 run('openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=imprintstudio.duckdns.org','-addext','subjectAltName=DNS:imprintstudio.duckdns.org','-keyout',str(certroot/'privkey.pem'),'-out',str(certroot/'fullchain.pem'))
 shutil.copyfile(certroot/'fullchain.pem','/usr/local/share/ca-certificates/e391-fixture.crt');run('update-ca-certificates')
 renewal=Path('/etc/letsencrypt/renewal');renewal.mkdir();(renewal/'imprintstudio.duckdns.org.conf').write_text('authenticator = nginx\n')
 original='''server { listen 80; server_name imprintstudio.duckdns.org; return 301 https://$host$request_uri; }
server { listen 443 ssl; server_name imprintstudio.duckdns.org;
ssl_certificate /etc/letsencrypt/live/imprintstudio.duckdns.org/fullchain.pem;
ssl_certificate_key /etc/letsencrypt/live/imprintstudio.duckdns.org/privkey.pem;
location / { default_type text/plain; return 200 "IMPRINT Studio - Secure connection established\\n"; }
}
'''
 s.PUBLIC.write_text(original);run('nginx','-t')
 # apt may have started it; exact PID presence decides only the disposable server.
 pid=Path('/run/nginx.pid')
 run('nginx','-s','reload') if pid.exists() and pid.read_text().strip() else run('nginx')
 run('bash',str(ROOT/'deploy/install-release-control-e380.sh'))
 p,c=s.helper_module();wait(c.client_health);wait(lambda:c.qa.health(3002))
 s.ACTIVE_SHA=A;s.ACTIVE_IMAGE=run('docker','image','inspect','-f','{{.Id}}','imprint-staging:'+A);s.TARGET_SHA=B
 record=s.BACKUPS/'e389_fixture';record.mkdir(mode=0o700)
 (record/'events.jsonl').write_text(json.dumps({'event':'initial_upgrade_complete','target_sha':A,'qa_passed':True,'client_passed':True,'through_migration':16,'live_data_restored_over':False})+'\n')
 (record/'events.jsonl').chmod(0o600)
 for d in s.BACKUPS.glob('e389_*'):
  f=d/'events.jsonl'
  if f.exists():
   st=f.lstat();print(json.dumps({'fixture_receipt_metadata':{'name':d.name,'uid':st.st_uid,'mode':oct(st.st_mode),'size':st.st_size}}),flush=True)
 before={name:c.inspect(name)['Id'] for name in NAMES};oldgate=gate.read_bytes()
 s.preflight(c)
 # Real Nginx reload followed by injected late failure must restore placeholder/gateway.
 original_run=s.run
 def injected(*args,**kw):
  if args[0]=='runuser':raise s.Blocked('synthetic_restricted_status_failure')
  return original_run(*args,**kw)
 s.run=injected
 try:s.setup();raise AssertionError('Injected setup failure did not stop')
 except s.Blocked as error:
  assert str(error)=='synthetic_restricted_status_failure','Unexpected publication guard: '+str(error)
 finally:s.run=original_run
 assert s.PUBLIC.read_text()==original and gate.read_bytes()==oldgate
 assert all(c.inspect(name)['Id']==before[name] for name in NAMES)
 assert not s.PLAN.exists() and not s.CP.exists() and not s.QE.exists()
 # This directory contains only this disposable fixture's failed setup audit.
 shutil.rmtree(s.STATE)
 result['proofs'].append('Late setup failure after actual Nginx reload restored the exact placeholder and restricted gateway; apps unchanged')
 s.setup();assert c.public_health()
 assert all(c.inspect(name)['Id']==before[name] for name in NAMES)
 status=json.loads(run('runuser','-u','imprint-deploy','--','env','SSH_ORIGINAL_COMMAND=paired-status',str(gate)))
 assert status['mode']=='supervised' and status['automatic_releases_enabled'] is False
 result['proofs'].append('Real publication setup routes only to client with verified TLS; actual restricted paired-status works; no app restart or settings change')
 # Encoded and case-normalized administration paths cannot reach the upstream.
 for path in ['/admin','/api/admin/sessions','/ADMIN','/%61dmin','/api/%61dmin/sessions','//admin','/foo/../admin','/.env']:
  code=run('curl','--silent','--show-error','--noproxy','*','--resolve','imprintstudio.duckdns.org:443:127.0.0.1','--path-as-is','-o','/dev/null','-w','%{http_code}','https://imprintstudio.duckdns.org'+path)
  assert code in ('403','404'),path
 result['proofs'].append('Actual TLS proxy denied encoded/case/double-slash/traversal administrator paths and hidden files')
 header_args=[]
 for name in ('CF-Connecting-IP','Fly-Client-IP','True-Client-IP','Fastly-Client-IP','Forwarded','X-Real-IP','X-Forwarded-For'):
  header_args+=['-H',name+': 203.0.113.99']
 got=json.loads(run('curl','--silent','--show-error','--noproxy','*','--resolve','imprintstudio.duckdns.org:443:127.0.0.1',*header_args,'https://imprintstudio.duckdns.org/fixture-headers'))
 got={k.lower():v for k,v in got.items()}
 assert got['x-real-ip']==got['x-forwarded-for']=='127.0.0.1'
 assert not any(k.lower() in got for k in ('CF-Connecting-IP','Fly-Client-IP','True-Client-IP','Fastly-Client-IP','Forwarded'))
 result['proofs'].append('Actual proxy replaces client-IP headers and strips all supported spoofable alternate forwarding headers')
 p=mod('installed_pair',s.PAIR);c=p.load_helpers();q=c.qa
 # Actual artifact unpack/load/activation; only GitHub network metadata is a fixture.
 artifacts={};runs=[11,12,13]
 for i,sha in enumerate((B,C),1):
  tar=work/(sha+'.tar');run('docker','save','-o',str(tar),'imprint-staging:'+sha)
  packed=work/(sha+'.tar.gz')
  with tar.open('rb') as a,gzip.open(packed,'wb',compresslevel=1) as b:shutil.copyfileobj(a,b)
  out=work/(sha+'.zip')
  with zipfile.ZipFile(out,'w',compression=zipfile.ZIP_STORED) as z:
   z.write(packed,'imprint-image.tar.gz');z.writestr('imprint-image.tar.gz.sha256',hashlib.sha256(packed.read_bytes()).hexdigest()+'  imprint-image.tar.gz\n')
  artifacts[sha]={'id':i,'digest':'sha256:'+hashlib.sha256(out.read_bytes()).hexdigest(),'size_in_bytes':out.stat().st_size,
    'verified_run_attempts':[{'id':n,'attempt':1} for n in runs],'migration_names':s.MIGRATIONS,'archive':out}
 class GH:
  proof=False;rid=123;downloads_allowed=False;downloads=0
  def __init__(self,token):assert token=='synthetic_only_token'
  def get(self,path):
   if '/git/trees/' in path:return {'truncated':False,'tree':[{'path':p.WORKFLOW,'sha':s.WORKFLOW_BLOB}]}
   if '/jobs?' in path:return {'total_count':1,'jobs':[{'name':p.JOB,'run_id':self.rid,'steps':[{'name':p.PUBLIC_STEP,'status':'completed','conclusion':'success' if self.proof else 'failure'}]}]}
   return {'head_repository':{'full_name':p.REPO},'head_branch':'main','head_sha':'d'*40,'path':p.WORKFLOW,'event':'workflow_dispatch','run_attempt':1,'status':'in_progress'}
  def download(self,aid,dest,digest):
   assert self.downloads_allowed,'Cached resume attempted a prohibited download'
   type(self).downloads+=1
   a=next(v for v in artifacts.values() if v['id']==aid);assert a['digest']==digest;shutil.copyfile(a['archive'],dest)
 q.GitHub=GH
 q.verify_release=lambda gh,sha,current:({k:v for k,v in artifacts[sha].items() if k!='archive'},runs)
 e={'token':'synthetic_only_token','run_id':123,'run_attempt':1}
 # Pin enforcement before any mutation.
 try:p.release(c,p.plan(),C,e);raise AssertionError('Unapproved trial accepted')
 except p.Blocked:pass
 # Transition the synthetic server to the same paused-state shape as the live diagnostic.
 paused=p.plan();paused.update(mode='paused',last_failure={'sha':B,'at':int(time.time())});p.atomic(p.PLAN,paused)
 badhelper=b'#!/bin/bash\n# synthetic mismatched helper; must not execute\nexit 91\n'
 Path('/usr/local/sbin/imprint-qa-backup').write_bytes(badhelper)
 oldpair=s.PAIR.read_bytes();oldpolicy=s.PLAN.read_bytes()
 inst=mod('installer396fixture',ROOT/'scripts/install-staged-e396.py')
 rows=inst.sources()
 with tarfile.open(work/(B+'.tar'),'r') as archive:
  manifest=json.load(archive.extractfile('manifest.json'))
  config_hash=hashlib.sha256(archive.extractfile(manifest[0]['Config']).read()).hexdigest()
 imageid=run('docker','image','inspect','-f','{{.Id}}','imprint-staging:'+B)
 fixture_artifact={k:artifacts[B][k] for k in ('id','digest','size_in_bytes')}
 fixture_ci={'run_id':12,'attempt':1,'job_id':1,'source_sha':B}
 # Change trust anchors only in this guarded disposable harness. Production bundle is unchanged.
 substitutions={'CANDIDATE':B,'IMAGE':imageid,'CONFIG':config_hash,'ACTIVE':A,
                'ACTIVE_ID':s.ACTIVE_IMAGE,'ARTIFACT':fixture_artifact,'CI':fixture_ci}
 repair_source=rows['repair']['source']
 for key,value in substitutions.items():
  repair_source,count=re.subn(r'^'+key+r'=.*$',lambda _:key+'='+repr(value),repair_source,count=1,flags=re.M)
  assert count==1,key
 repair_hash=hashlib.sha256(repair_source.encode()).hexdigest()
 resume_source=re.sub(r"^REPAIR_HASH = '[a-f0-9]+'$","REPAIR_HASH = '"+repair_hash+"'",rows['resume']['source'],count=1,flags=re.M)
 resume_hash=hashlib.sha256(resume_source.encode()).hexdigest()
 pair_source=rows['pair']['source'].replace(rows['resume']['sha256'],resume_hash)
 for name,source in [('repair',repair_source),('resume',resume_source),('pair',pair_source)]:
  rows[name]={'source':source,'sha256':hashlib.sha256(source.encode()).hexdigest()}
 inst.sources=lambda:rows
 # An actual post-replacement installer failure must restore the coordinator and paused policy.
 original_load=inst.load
 def late_install_failure(name,source):
  module=original_load(name,source)
  if name=='e396_installed_pair':
   def refuse(*args):raise inst.Blocked('synthetic_late_install_failure')
   module.boundaries=refuse
  return module
 inst.load=late_install_failure
 try:
  try:inst.install();raise AssertionError('Late installer failure ignored')
  except inst.Blocked as error:assert str(error)=='synthetic_late_install_failure'
 finally:inst.load=original_load
 assert s.PAIR.read_bytes()==oldpair and s.PLAN.read_bytes()==oldpolicy and not inst.AUTH.exists()
 assert all(c.inspect(n)['Id']==before[n] for n in NAMES)
 assert list(s.BACKUPS.glob('e396_*/stopped.json'))
 result['proofs'].append('Injected late installation failure restored exact old coordinator and paused policy; original apps and databases stayed unchanged')
 # Remove ONLY the failed fixture installation in this disposable runner, not audit history.
 shutil.rmtree(inst.ROOT)
 install_receipt=inst.install()
 assert install_receipt['paired_mode']=='supervised' and install_receipt['release_executed'] is False
 assert all(c.inspect(n)['Id']==before[n] for n in NAMES)
 assert list(s.BACKUPS.glob('e394_*/qa-backup-before.sh'))[0].read_bytes()==badhelper
 assert not s.QE.exists() and json.loads(s.CP.read_text())['enabled'] is False
 result['proofs'].append('Combined installer reused verified repair proof, preserved original helper, installed pinned resume code and armed only one supervised candidate; no application activated')
 p=mod('installed_pair396',s.PAIR);c=p.load_helpers();q=c.qa
 q.GitHub=GH
 q.verify_release=lambda gh,sha,current:({k:v for k,v in artifacts[sha].items() if k!='archive'},runs)
 # A drifted artifact fails before consuming authorization or stopping either application.
 good_digest=artifacts[B]['digest'];artifacts[B]['digest']='sha256:'+'f'*64
 try:
  try:p.release(c,p.plan(),B,e);raise AssertionError('Changed artifact accepted')
  except Exception as error:assert str(error)=='staged_build_or_artifact_superseded'
 finally:artifacts[B]['digest']=good_digest
 assert not inst.ATTEMPT.exists() and all(c.inspect(n)['Id']==before[n] for n in NAMES)
 result['proofs'].append('Superseded build artifact refused before authorization consumption, backup or application activation')
 p.release(c,p.plan(),B,e)
 assert GH.downloads==0 and inst.ATTEMPT.exists()
 qreceipt=json.loads(q.STATE.joinpath('verified-release.json').read_text())
 assert qreceipt['verification_method']=='E396-fresh-local-config-and-layer-hashes'
 assert qreceipt['original_artifact_zip_rehashed'] is False
 result['proofs'].append('Real cached-image QA-to-client activation succeeded with zero archive downloads; both real backup catalogues and live schema checks retained')
 GH.downloads_allowed=True
 assert p.plan()['mode']=='awaiting_confirmation';assert not s.QE.exists();assert json.loads(s.CP.read_text())['enabled'] is False
 assert c.inspect(c.APP)['Image']==c.inspect(c.QA_APP)['Image']
 result['proofs'].append('Both application runtimes match the verified cached image; individual release policy files stay disabled')
 real_sleep=p.time.sleep;p.time.sleep=lambda _ : None
 try:
  try:p.confirm(c,p.plan(),B,e);raise AssertionError('Missing independent proof unlocked automation')
  except p.Blocked:pass
 finally:p.time.sleep=real_sleep
 assert p.plan()['mode']=='awaiting_confirmation'
 GH.proof=True;p.confirm(c,p.plan(),B,e);assert p.plan()['mode']=='automatic'
 result['proofs'].append('Absent/failed external workflow proof refused confirmation; successful matching synthetic run/attempt proof unlocked automatic mode')
 goodclient=c.inspect(c.APP)['Id'];GH.rid=124;e['run_id']=124
 # A healthy QA candidate crashing only for client must restore client and pause the coordinator.
 real_sleep=q.time.sleep;q.time.sleep=lambda n:real_sleep(min(n,.1))
 try:
  try:p.release(c,p.plan(),C,e);raise AssertionError('Client crash was not blocked')
  except c.Blocked:pass
 finally:q.time.sleep=real_sleep
 assert p.plan()['mode']=='paused' and c.inspect(c.APP)['Id']==goodclient
 assert not s.QE.exists() and json.loads(s.CP.read_text())['enabled'] is False
 assert all(c.inspect(n)['Id']==before[n] for n in ('imprint-test-db','imprint-qa-db'))
 assert run('docker','exec','imprint-test-db','psql','-U','imprint_test','-d','imprint_test','-Atc','SELECT answer FROM preserved_answers WHERE id=1')=='synthetic-only-original'
 result['proofs'].append('Later client-only crash rolled back actual client container and paused paired automation; database identities and original synthetic answer remained unchanged')
 result['result']='passed'
except BaseException as error:
 result.update(result='failed',error_class=type(error).__name__,message=str(error)[:160]);raise
finally:
 evidence.chmod(0o755);f=evidence/'staged-acceptance-e396.json';f.write_text(json.dumps(result,indent=2)+'\n');f.chmod(0o644)
 print(json.dumps(result),flush=True)
 # Disposable runner lifecycle cleans synthetic containers; never target an existing host.
