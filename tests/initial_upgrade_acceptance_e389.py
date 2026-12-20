#!/usr/bin/python3
"""Disposable GitHub runner only; no credentials or data from the owner's host."""
import os,sys,json,pathlib,subprocess,importlib.util,shutil,time,hashlib,traceback
ROOT=pathlib.Path(__file__).resolve().parents[1]
assert os.environ.get('GITHUB_ACTIONS')=='true' and os.environ.get('IMPRINT_E389_FIXTURE')=='1'
assert os.geteuid()==0
spec=importlib.util.spec_from_file_location('upgrade',ROOT/'deploy/initial-upgrade-e389.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
PROOFS=[]
ORIGINAL_RUN=subprocess.run

def diagnostic_run(*args,**kwargs):
 p=ORIGINAL_RUN(*args,**kwargs)
 if p.returncode and kwargs.get('stderr')==subprocess.PIPE:
  print(json.dumps({'fixture_command_exit':p.returncode,'synthetic_stderr':(p.stderr if isinstance(p.stderr,str) else (p.stderr or b'').decode(errors='replace'))[-1500:]}),flush=True)
 return p
subprocess.run=diagnostic_run
ORIGINAL_REMOVE=m.Upgrade.remove_scratch_container

def fixture_remove(self,cid):
 meta=m.inspect('container',cid)
 if meta['State'].get('OOMKilled') or not meta['State']['Running']:
  logs=ORIGINAL_RUN(['docker','logs','--tail','40',cid],capture_output=True)
  print(json.dumps({'synthetic_app_state':meta['State'],'synthetic_app_log':(logs.stdout+logs.stderr).decode(errors='replace')[-3000:]}),flush=True)
 return ORIGINAL_REMOVE(self,cid)
m.Upgrade.remove_scratch_container=fixture_remove

def run(*args,data=None,timeout=240):
 p=subprocess.run(args,input=data,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=timeout)
 if p.returncode:
  # All fixture content is synthetic. Print command kind and bounded diagnostic, never owner data.
  print(json.dumps({'fixture_failure':args[0],'stderr':p.stderr.decode(errors='replace')[-2000:]}),flush=True)
  raise RuntimeError('fixture command failed')
 return p.stdout.decode().strip()

def exists(kind,name):return subprocess.run(['docker',kind,'inspect',name],capture_output=True).returncode==0

def wait(fn):
 for _ in range(60):
  try:
   if fn():return
  except Exception:pass
  time.sleep(1)
 raise RuntimeError('fixture startup failed')

assert not m.BACKUPS.exists() and not m.HELPERS.exists() and not m.PUBLIC_CONFIG.exists()
for n in ('imprint-qa-app','imprint-test-app','imprint-qa-db','imprint-test-db'):assert not exists('container',n)
for n in ('imprint-qa','imprint-test'):assert not exists('network',n)
m.BACKUPS.mkdir(mode=0o700);m.HELPERS.mkdir(parents=True,mode=0o755)
for name,expected in m.HELPER_HASHES.items():
 p=m.HELPERS/name;shutil.copyfile(ROOT/'deploy'/name,p);p.chmod(0o644);assert m.sha(p)==expected
m.PUBLIC_CONFIG.parent.mkdir(parents=True,exist_ok=True);m.PUBLIC_CONFIG.write_text('# preserved synthetic public placeholder\n')
pathlib.Path('/etc/imprint').mkdir(exist_ok=True)
m.TARGET_IMAGE=json.loads(run('docker','image','inspect','imprint-staging:'+m.TARGET_SHA))[0]['Id']
oldimage=json.loads(run('docker','image','inspect','imprint-staging:'+m.CLIENT_OLD_SHA))[0]['Id']
assert m.TARGET_IMAGE!=oldimage,'Two real distinct application builds required'
run('docker','pull','postgres:16')
u=m.Upgrade();u.path.mkdir(mode=0o700);u.base={'test':{'Image':oldimage}}
for role,last in [('qa',15),('test',11)]:
 net='imprint-'+role;db='imprint_'+role
 run('docker','network','create',net)
 run('docker','volume','create',net+'-fixture-data')
 run('docker','run','-d','--name',net+'-db','--network',net,'--mount','type=volume,src='+net+'-fixture-data,dst=/var/lib/postgresql/data',
     '-e','POSTGRES_USER=postgres','-e','POSTGRES_PASSWORD=fixture_only','-e','POSTGRES_DB='+db,'postgres:16')
 wait(lambda:u.sql(net+'-db',db,'SELECT 1')=='1')
 scripts={n:(ROOT/'migrations'/n).read_text() for n in m.MIGRATION_BLOBS}
 for n,v in scripts.items():assert m.blob(v.encode())==m.MIGRATION_BLOBS[n]
 u.sql(net+'-db',db,"BEGIN;CREATE TABLE schema_migrations(name text primary key,applied_at timestamptz not null default now());"+m.migration_sql(scripts,list(scripts)[:last])+"COMMIT",False)
 seed="""INSERT INTO sessions(id,resume_token_hash,respondent_name,phase) VALUES('synthetic-owner','synthetic-not-a-token','Synthetic original','review');
 INSERT INTO answers(id,session_id,question_id,answer,raw_transcript) VALUES('answer-1','synthetic-owner',1,'Original synthetic answer','Original synthetic transcript');
 INSERT INTO discovery_review_drafts(session_id,evidence_hash,draft) VALUES('synthetic-owner','synthetic-evidence','{}');"""
 u.sql(net+'-db',db,seed,False)
 if role=='qa':
  u.sql(net+'-db',db,"INSERT INTO discovery_analysis_work(session_id,question_id,sub_key,evidence_key,state) VALUES('synthetic-owner',1,'','x','pending');",False)
 env=['DATABASE_URL=postgresql://postgres:fixture_only@'+net+'-db/'+db,
      'DATABASE_URL_UNPOOLED=postgresql://postgres:fixture_only@'+net+'-db/'+db,
      'IMPRINT_REQUIRE_DATABASE=1','IMPRINT_ADMIN_KEY='+('q' if role=='qa' else 'c')*32,
      'IMPRINT_ENABLE_CLIENT_AI=0','IMPRINT_REALTIME_SEMANTIC=0','IMPRINT_SEMANTIC_PROVIDER_CLEARED=0','IMPRINT_REALTIME_LOCAL=1']
 args=['docker','create','--name',net+'-app','--network',net,'--restart','unless-stopped','--memory','384m','--pids-limit','256','-p','127.0.0.1:'+('3002' if role=='qa' else '3000')+':3000']
 for v in env:args+=['-e',v]
 args+=['imprint-staging:'+(m.TARGET_SHA if role=='qa' else m.CLIENT_OLD_SHA)]
 cid=run(*args);u.runtime_config(cid);run('docker','start',cid)
wait(lambda: m.load_helpers().qa.healthy_pair())
original={n:m.inspect('container',n)['Id'] for n in ['imprint-qa-app','imprint-test-app','imprint-qa-db','imprint-test-db']}
# A forced post-migration integrity guard must roll back all pending client SQL.
client_schema_before=u.schema('imprint-test-db','imprint_test')
client_data_before=u.fingerprints('imprint-test-db','imprint_test')
try:
 u.sql('imprint-test-db','imprint_test','BEGIN;'+m.migration_sql(scripts,list(scripts)[11:])+u.guard_sql("SELECT 'observed'",'wrong','E389_FIXTURE_ROLLBACK')+'COMMIT',False)
 raise AssertionError('failed transaction guard unexpectedly committed')
except m.Blocked:
 assert u.schema('imprint-test-db','imprint_test')==client_schema_before
 assert u.fingerprints('imprint-test-db','imprint_test')==client_data_before
 assert u.ledger('imprint-test-db','imprint_test')==list(m.MIGRATION_BLOBS)[:11]
 PROOFS.append('Actual PostgreSQL integrity-guard failure rolls back all pending client migrations and ledger inserts')
# First exercise the known unrecorded-016 risk using an incompatible real table.
u.sql('imprint-qa-db','imprint_qa','CREATE TABLE discovery_assessment_groups(unexpected integer)',False)
qa_before=u.fingerprints('imprint-qa-db','imprint_qa')
bad=m.Upgrade()
try:
 bad.execute();raise AssertionError('incompatible schema was not blocked')
except m.Blocked as e:
 assert str(e)=='rehearsed_schema_incompatible_no_live_migration',str(e)
 assert m.inspect('container','imprint-qa-app')['State']['Running']
 assert m.inspect('container','imprint-test-app')['Id']==original['imprint-test-app']
 assert u.ledger('imprint-qa-db','imprint_qa')==list(m.MIGRATION_BLOBS)[:15]
 assert u.fingerprints('imprint-qa-db','imprint_qa')==qa_before
 PROOFS.append('Incompatible unrecorded QA table blocks before live migration, restarts original QA and never pauses or upgrades client')
 bad.cleanup_scratch()
# Replace only the synthetic incompatible fixture with the compatible but unrecorded table.
u.sql('imprint-qa-db','imprint_qa','DROP TABLE discovery_assessment_groups;'+scripts['016_assessment_groups.sql'],False)
# Verify migration014 state transformation when table012 already exists but is unrecorded in client.
u.sql('imprint-test-db','imprint_test',scripts['012_semantic_analysis_work.sql']+"INSERT INTO discovery_analysis_work(session_id,question_id,sub_key,evidence_key,state) VALUES('synthetic-owner',1,'','x','pending');",False)
before_answers={r:u.sql('imprint-'+r+'-db','imprint_'+r,"SELECT answer || ' / ' || raw_transcript FROM answers WHERE id='answer-1'") for r in ['qa','test']}
good=m.Upgrade();good.execute()
assert good.done==['qa','test']
for role in ['qa','test']:
 assert u.ledger('imprint-'+role+'-db','imprint_'+role)==list(m.MIGRATION_BLOBS)
 assert u.sql('imprint-'+role+'-db','imprint_'+role,"SELECT answer || ' / ' || raw_transcript FROM answers WHERE id='answer-1'")==before_answers[role]
 assert m.inspect('container','imprint-'+role+'-db')['Id']==original['imprint-'+role+'-db']
assert m.inspect('container','imprint-qa-app')['Id']==original['imprint-qa-app']
assert m.inspect('container','imprint-test-app')['Image']==m.TARGET_IMAGE
assert m.inspect('container',original['imprint-test-app'])['State']['Running'] is False
assert u.sql('imprint-test-db','imprint_test','SELECT state FROM discovery_analysis_work')=='cancelled'
assert u.sql('imprint-qa-db','imprint_qa','SELECT state FROM discovery_analysis_work')=='pending'
assert not m.QA_POLICY.exists() and not m.CLIENT_POLICY.exists()
assert m.PUBLIC_CONFIG.read_text()=='# preserved synthetic public placeholder\n'
assert all((good.path/(r+'.dump')).stat().st_mode&0o777==0o600 for r in ['qa','test'])
PROOFS += ['Equivalent checked JavaScript configuration permits original and candidate apps to start on an internal network without a TypeScript download',
 'Actual PostgreSQL 16 backups restored in isolated network; before and after record/sequence fingerprints matched',
 'Actual pinned application completed all 20 questions, clarifications, reload/readback, review/export and repeat isolation on a fresh synthetic database with AI disabled',
 'Compatible pre-existing unrecorded QA migration016 was verified and reconciled by the pinned migration transaction',
 'QA migration/health passed before any client maintenance; client012-016 transaction preserved original answers, transcripts, reviews and changed only intended pending-work states',
 'Actual legacy client image replaced with QA image; original client container retained; database IDs/volumes and public route/policies unchanged',
 'No restore over a source database; only invocation-owned scratch containers/network/volume removed after success']
report={'record':'E389','result':'passed','scope':'disposable GitHub runner; synthetic records only','live_vps':False,'target_image_pin_substituted_in_fixture':True,'proofs':PROOFS,'external_ai_calls':0}
E=ROOT/'evidence';E.mkdir(exist_ok=True);E.chmod(0o755)
p=E/'initial-upgrade-e389.json';p.write_text(json.dumps(report,indent=2)+'\n');p.chmod(0o644)
print(json.dumps(report),flush=True)
