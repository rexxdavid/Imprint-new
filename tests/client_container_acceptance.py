#!/usr/bin/env python3
"""Actual Docker/PG/TLS client promotion on an empty disposable GitHub runner.
GitHub metadata is supplied by a deterministic fixture; no provider or live host.
"""
import hashlib
import importlib.util
import json
import os
import re
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
import uuid

ROOT=Path(__file__).resolve().parents[1]
assert os.environ.get('GITHUB_ACTIONS')=='true'
assert os.environ.get('IMPRINT_DISPOSABLE_CLIENT_ACCEPTANCE')=='1'
assert os.geteuid()==0
A,B,C='a'*40,'b'*40,'c'*40
RUN=uuid.uuid4().hex
LABEL='imprint.client.acceptance='+RUN
NAMES=('imprint-test-app','imprint-test-db','imprint-qa-app','imprint-qa-db')
NETWORKS=[]
RESULT={'scope':'disposable GitHub runner only','live_host_test':False,
        'github_metadata_fixture':True,'external_model_calls':0,'fixture':RUN,'identical_duplicate_environment_fixture':True,'proofs':[]}
PROOFS=RESULT['proofs']
EVIDENCE=ROOT/'evidence';EVIDENCE.mkdir(exist_ok=True)


def run(*args,timeout=180,data=None):
 p=subprocess.run(args,input=data,text=True,capture_output=True,timeout=timeout)
 if p.returncode:
  RESULT['failed_command']={'program':args[0],'exit_code':p.returncode,
                           'stdout_tail':p.stdout[-2000:],'stderr_tail':p.stderr[-2000:]}
  raise RuntimeError('Synthetic fixture command failed: '+args[0])
 return p.stdout.strip()


def exists(kind,name):
 return subprocess.run(['docker',kind,'inspect',name],capture_output=True).returncode==0


def wait_for(fn):
 for _ in range(60):
  try:
   if fn():RESULT.pop('failed_command',None);return
  except (RuntimeError,KeyError):pass
  time.sleep(1)
 raise RuntimeError('Synthetic fixture startup timeout')

for n in NAMES:assert not exists('container',n),'Existing IMPRINT container; refusing fixture'
for n in ('imprint-test','imprint-qa'):assert not exists('network',n),'Existing network; refusing fixture'
for n in ('/etc/imprint','/opt/imprint-backups','/usr/local/lib/imprint-release-e380',
          '/usr/local/sbin/imprint-qa-controller','/usr/local/sbin/imprint-client-controller',
          '/usr/local/sbin/imprint-qa-ssh','/etc/nginx/conf.d/imprint-public.conf',
          '/usr/local/share/ca-certificates/imprint-e380-fixture.crt'):
 assert not Path(n).exists() and not Path(n).is_symlink(),'Existing IMPRINT installation; refusing fixture'
assert subprocess.run(['id','imprint-deploy'],capture_output=True).returncode!=0
s=importlib.util.spec_from_file_location('client_fixture_broker',ROOT/'deploy/client-release-controller.py')
b=importlib.util.module_from_spec(s);s.loader.exec_module(b)
nginx_pid=None
try:
 runner=Path('/etc/sudoers.d/runner')
 if runner.exists():
  assert not runner.is_symlink() and runner.stat().st_uid==0
  runner.chmod(0o440)
 run('apt-get','update','-qq',timeout=240)
 run('apt-get','install','-y','nginx','openssl',timeout=240)
 run('docker','pull','python:3.12-alpine');run('docker','pull','postgres:16')
 with tempfile.TemporaryDirectory() as tmp:
  d=Path(tmp)
  program='''import os
from http.server import BaseHTTPRequestHandler,HTTPServer
if __import__("pathlib").Path("/crash-client").exists() and os.getenv("IMPRINT_ROLE")=="client": raise SystemExit(17)
class Handler(BaseHTTPRequestHandler):
 def do_GET(self):
  root=self.path=="/"
  self.send_response(200 if root else 401)
  self.send_header("Content-Type","text/html" if root else "application/json")
  self.end_headers()
  self.wfile.write(b'<html><script src="/_next/mock.js"></script>IMPRINT synthetic</html>' if root else b'{"error":"Unauthorized"}')
 def log_message(self,*args): pass
HTTPServer(("0.0.0.0",3000),Handler).serve_forever()
'''
  (d/'server.py').write_text(program)
  for sha in (A,B,C):
   (d/'Dockerfile').write_text('FROM python:3.12-alpine\nLABEL '+LABEL+'\nLABEL release='+sha+
       '\n'+('RUN touch /crash-client\n' if sha==C else '')+'COPY server.py /server.py\nCMD ["python","/server.py"]\n')
   run('docker','build','-t','imprint-staging:'+sha,str(d))
  for n in ('imprint-test','imprint-qa'):
   run('docker','network','create','--label',LABEL,n);NETWORKS.append(n)
  for role,network,db in (('client','imprint-test','imprint_test'),('qa','imprint-qa','imprint_qa')):
   name=network+'-db'
   run('docker','run','-d','--name',name,'--label',LABEL,'--network',network,
       '-e','POSTGRES_USER=imprint_test','-e','POSTGRES_PASSWORD=synthetic_only',
       '-e','POSTGRES_DB='+db,'postgres:16')
   # The temporary init server accepts local sockets before restarting. Wait for TCP.
   wait_for(lambda:run('docker','exec',name,'pg_isready','-h','127.0.0.1','-U','imprint_test','-d',db))
  run('docker','exec',b.DB,'psql','-U','imprint_test','-d','imprint_test','-v','ON_ERROR_STOP=1',
      '-c',"CREATE TABLE preserved_answers(id integer primary key, answer text); INSERT INTO preserved_answers VALUES(1,'synthetic-client-evidence'); CREATE TABLE schema_migrations(name text primary key); INSERT INTO schema_migrations VALUES ('001_fixture.sql');")
  client_env=['DATABASE_URL=postgresql://imprint_test:synthetic_only@imprint-test-db/imprint_test',
              'IMPRINT_REQUIRE_DATABASE=1','IMPRINT_ADMIN_KEY='+'c'*32,'IMPRINT_ROLE=client',
              'IMPRINT_ENABLE_CLIENT_AI=0','IMPRINT_REALTIME_SEMANTIC=0','IMPRINT_SEMANTIC_PROVIDER_CLEARED=0','IMPRINT_REALTIME_LOCAL=1']
  qa_env=['DATABASE_URL=postgresql://imprint_test:synthetic_only@imprint-qa-db/imprint_qa',
          'DATABASE_URL_UNPOOLED=postgresql://imprint_test:synthetic_only@imprint-qa-db/imprint_qa',
          'IMPRINT_REQUIRE_DATABASE=1','IMPRINT_ADMIN_KEY='+'q'*32,'IMPRINT_ROLE=qa']
  # Create exact repeated Env entries through the local Engine API, rather than
  # relying on docker CLI flag normalization. Synthetic data and guarded runner only.
  client_env += ['IMPRINT_ENABLE_CLIENT_AI=0','IMPRINT_REALTIME_SEMANTIC=0']
  def start(name,network,port,sha,env):
   if name == b.APP:
    version=run('docker','version','--format','{{.Server.APIVersion}}')
    assert re.fullmatch(r'[0-9]+\.[0-9]+',version),'Unexpected Engine API version'
    payload={'Image':'imprint-staging:'+sha,'Env':env,'Labels':dict([LABEL.split('=',1)]),
       'ExposedPorts':{'3000/tcp':{}},
       'HostConfig':{'NetworkMode':network,'RestartPolicy':{'Name':'unless-stopped'},
          'Memory':384*1024*1024,'MemorySwap':768*1024*1024,'PidsLimit':256,
          'PortBindings':{'3000/tcp':[{'HostIp':'127.0.0.1','HostPort':str(port)}]}}}
    result=json.loads(run('curl','--fail','--silent','--show-error','--unix-socket','/var/run/docker.sock',
       '-H','Content-Type: application/json','--data-binary','@-',
       'http://localhost/v'+version+'/containers/create?name='+name,data=json.dumps(payload)))
    assert re.fullmatch(r'[a-f0-9]{64}',result.get('Id','')),'Missing synthetic container ID'
    run('docker','start',result['Id'])
    return
   args=['docker','run','-d','--name',name,'--label',LABEL,'--network',network,
         '--restart','unless-stopped','--memory','384m','--memory-swap','768m','--pids-limit','256',
         '-p','127.0.0.1:'+str(port)+':3000']
   for value in env:args+=['-e',value]
   run(*args,'imprint-staging:'+sha)
  start(b.APP,'imprint-test',3000,A,client_env)
  start(b.QA_APP,'imprint-qa',3002,B,qa_env)
  wait_for(b.client_health);wait_for(lambda:b.qa.health(3002))
  original_client_env=list(b.inspect(b.APP)['Config']['Env'])
  for setting in ('IMPRINT_ENABLE_CLIENT_AI=0','IMPRINT_REALTIME_SEMANTIC=0'):
   assert original_client_env.count(setting)==2,'Fixture did not retain exact duplicates'
  assert b.environment(original_client_env)['IMPRINT_ENABLE_CLIENT_AI']=='0'
  PROOFS.append('Actual Docker client configuration contains both observed flag names twice with identical synthetic values')
  # Real localhost TLS proxy with a fixture-only trusted certificate.
  cert=d/'fixture.crt';key=d/'fixture.key'
  run('openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1',
      '-subj','/CN='+b.DOMAIN,'-addext','subjectAltName=DNS:'+b.DOMAIN,
      '-keyout',str(key),'-out',str(cert))
  shutil.copyfile(cert,'/usr/local/share/ca-certificates/imprint-e380-fixture.crt')
  run('update-ca-certificates',timeout=120)
  Path('/etc/nginx/conf.d').mkdir(parents=True,exist_ok=True)
  b.PUBLIC_CONFIG.write_text('server { listen 127.0.0.1:443 ssl; server_name '+b.DOMAIN+';\n'
      'ssl_certificate '+str(cert)+'; ssl_certificate_key '+str(key)+';\n'+
      (ROOT/'deploy/client-locations-e378.conf').read_text()+'\n}\n')
  nginx_pid=d/'nginx.pid'
  conf=d/'nginx.conf';conf.write_text('pid '+str(nginx_pid)+'; error_log '+str(d/'nginx-error.log')+'; events {} http { include /etc/nginx/conf.d/imprint-public.conf; }')
  run('nginx','-t','-c',str(conf));run('nginx','-c',str(conf))
  wait_for(b.public_health)
  PROOFS.append('Actual loopback HTTPS with verified fixture certificate, client proxy and blocked public administrator paths')
  run('useradd','--create-home','--shell','/bin/bash','imprint-deploy')
  Path('/etc/imprint').mkdir(mode=0o755)
  gate=Path('/usr/local/sbin/imprint-qa-ssh');gate.write_text('#!/bin/bash\nexit 1\n');gate.chmod(0o755)
  backup=Path('/usr/local/sbin/imprint-qa-backup');shutil.copyfile(ROOT/'deploy/qa-backup.sh',backup);backup.chmod(0o755)
  before={n:b.inspect(n)['Id'] for n in NAMES}
  run('bash',str(ROOT/'deploy/install-release-control-e380.sh'))
  status=json.loads(run('runuser','-u','imprint-deploy','--','env','SSH_ORIGINAL_COMMAND=client-status',str(gate)))
  assert status['broker']=='E380-CLIENT' and status['enabled'] is False and status['public_healthy'] is True
  assert all(b.inspect(n)['Id']==before[n] for n in NAMES)
  assert b.inspect(b.APP)['Config']['Env']==original_client_env,'Installer changed running client environment'
  PROOFS.append('Real consolidated installer and unprivileged client-status route; both policies remain disabled; containers unchanged')
  blocked=subprocess.run(['runuser','-u','imprint-deploy','--','env','SSH_ORIGINAL_COMMAND=client-release '+B,str(gate)],
    input=json.dumps({'token':'synthetic_only_token'}),capture_output=True,text=True)
  assert blocked.returncode!=0 and b.inspect(b.APP)['Id']==before[b.APP]
  denied=subprocess.run(['runuser','-u','imprint-deploy','--','env','SSH_ORIGINAL_COMMAND=id',str(gate)],capture_output=True)
  assert denied.returncode!=0
  PROOFS.append('Disabled client release and arbitrary forced command rejected without changes')
  policy={'version':1,'enabled':True,'repository':b.qa.REPO,'branch':b.qa.BRANCH,'target':b.APP,'database':b.DB,
          'public_domain':b.DOMAIN,'environment_sha256':b.environment_fingerprint(b.inspect(b.APP)['Config']['Env']),
          'nginx_sha256':hashlib.sha256(b.PUBLIC_CONFIG.read_bytes()).hexdigest(),'semantic_client_processing_approved':False}
  b.qa.atomic_record(b.POLICY,policy)
  artifact={'id':123,'digest':'sha256:'+'d'*64,'size_in_bytes':100,
            'verified_run_attempts':[{'id':n,'attempt':1} for n in [1,2,3]],'migration_names':['001_fixture.sql']}
  runs=[1,2,3]
  b.qa.verify_release=lambda gh,sha,current:(artifact,runs) # Metadata-only fixture; runtime operations remain real.
  b.qa.record_verified_release(B,artifact,runs)
  b.release(B,'synthetic_only_token')
  good=b.inspect(b.APP)
  assert good['Config']['Image']=='imprint-staging:'+B and b.public_health()
  assert b.inspect(b.QA_APP)['Id']==before[b.QA_APP]
  assert all(b.inspect(n)['Id']==before[n] for n in (b.DB,b.QA_DB))
  PROOFS.append('Actual client promotion to exact QA image with real TLS checks; QA and both database containers unchanged')
  for setting in ('IMPRINT_ENABLE_CLIENT_AI=0','IMPRINT_REALTIME_SEMANTIC=0'):
   assert good['Config']['Env'].count(setting)==1,'New client must not repeat identical flags'
  assert b.environment(good['Config']['Env'])==b.environment(original_client_env)
  assert b.inspect(before[b.APP])['Config']['Env']==original_client_env
  assert b.read_policy(good,True)['enabled'] is True
  PROOFS.append('Promotion collapses only identical repeats; exact settings and policy fingerprint remain stable; original container metadata retained')
  b.release(B,'synthetic_only_token');assert b.inspect(b.APP)['Id']==good['Id']
  PROOFS.append('Exact already-active client promotion is idempotent after provenance checks')
  dump=next(Path('/opt/imprint-backups').glob('client-auto-*.dump'))
  manifest=json.loads(dump.with_suffix('.json').read_text())
  assert hashlib.sha256(dump.read_bytes()).hexdigest()==manifest['sha256']
  run('docker','exec',b.DB,'createdb','-U','imprint_test','client_restore_fixture')
  with dump.open('rb') as src:
   r=subprocess.run(['docker','exec','-i',b.DB,'pg_restore','--exit-on-error','-U','imprint_test','-d','client_restore_fixture'],stdin=src,capture_output=True,timeout=90)
  assert r.returncode==0
  assert run('docker','exec',b.DB,'psql','-U','imprint_test','-d','client_restore_fixture','-Atc','SELECT answer FROM preserved_answers WHERE id=1')=='synthetic-client-evidence'
  PROOFS.append('Actual client pg_dump checksum verified and data restored into a separate disposable database')
  # C is healthy with QA settings but crashes with CLIENT settings: same bytes, contextual failure.
  run('docker','stop',b.QA_APP);run('docker','rename',b.QA_APP,'qa-before-context-failure-'+RUN[:8])
  start(b.QA_APP,'imprint-qa',3002,C,qa_env)
  wait_for(lambda:b.qa.health(3002));b.qa.record_verified_release(C,artifact,runs)
  qa_c=b.inspect(b.QA_APP)['Id']
  real_sleep=b.time.sleep;b.time.sleep=lambda n:real_sleep(min(n,0.2))
  try:b.release(C,'synthetic_only_token')
  except b.Blocked:pass
  else:raise AssertionError('Contextually crashing candidate must roll back')
  assert b.inspect(b.APP)['Id']==good['Id'] and b.public_health()
  assert b.inspect(b.QA_APP)['Id']==qa_c
  assert all(b.inspect(n)['Id']==before[n] for n in (b.DB,b.QA_DB))
  assert run('docker','exec',b.DB,'psql','-U','imprint_test','-d','imprint_test','-Atc','SELECT answer FROM preserved_answers WHERE id=1')=='synthetic-client-evidence'
  PROOFS.append('Client-specific crash after healthy QA triggers actual rollback; original answers and database identities preserved')
  events=[json.loads(x)['event'] for x in (b.STATE/'events.jsonl').read_text().splitlines()]
  assert 'client_activated' in events and 'client_rolled_back' in events and 'client_rollback_failed' not in events
  RESULT['events']=events;RESULT['result']='passed'
except BaseException as error:
 RESULT['result']='failed';RESULT['failure_class']=type(error).__name__
 print(json.dumps({'fixture_failure':RESULT.get('failed_command',{'class':type(error).__name__,'message':str(error)[:300]})}),flush=True)
 raise
finally:
 (EVIDENCE/'client-container-acceptance.json').write_text(json.dumps(RESULT,indent=2)+'\n')
 (EVIDENCE/'client-container-acceptance.json').chmod(0o644)
 if nginx_pid is not None and nginx_pid.exists():
  try:os.kill(int(nginx_pid.read_text()),15)
  except (ValueError,ProcessLookupError):pass
 p=subprocess.run(['docker','ps','-aq','--filter','label='+LABEL],capture_output=True,text=True)
 for cid in p.stdout.split():subprocess.run(['docker','rm','-fv',cid],capture_output=True,timeout=60)
 for network in reversed(NETWORKS):subprocess.run(['docker','network','rm',network],capture_output=True,timeout=30)
print(json.dumps(RESULT,sort_keys=True))
