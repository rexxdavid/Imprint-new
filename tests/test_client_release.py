import copy
import importlib.util
import json
import hashlib
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('client_broker',ROOT/'deploy/client-release-controller.py')
b=importlib.util.module_from_spec(spec);spec.loader.exec_module(b)
A,B='a'*40,'b'*40
IMAGE_A,IMAGE_B='sha256:'+'1'*64,'sha256:'+'2'*64
ENV=['DATABASE_URL=postgresql://u:p@imprint-test-db:5432/imprint_test',
     'IMPRINT_REQUIRE_DATABASE=1','IMPRINT_ADMIN_KEY='+'x'*30,
     'IMPRINT_REALTIME_LOCAL=1','IMPRINT_ENABLE_CLIENT_AI=0','IMPRINT_REALTIME_SEMANTIC=0',
     'IMPRINT_SEMANTIC_PROVIDER_CLEARED=0']
ART={'id':101,'digest':'sha256:'+'d'*64,'size_in_bytes':500,
     'verified_run_attempts':[{'id':n,'attempt':1} for n in [11,12,13]]}
RUNS=[11,12,13]

def container(name,network,sha=A,image=IMAGE_A,env=None,port=None):
 h={'NetworkMode':network,'Privileged':False,'Binds':None,'PidMode':'','Devices':[],
    'CapAdd':None,'RestartPolicy':{'Name':'unless-stopped','MaximumRetryCount':0},
    'Memory':402653184,'MemorySwap':805306368,'PidsLimit':256,'PortBindings':{}}
 if port: h['PortBindings']={'3000/tcp':[{'HostIp':'127.0.0.1','HostPort':port}]}
 return {'Name':'/'+name,'Id':name+'-id','State':{'Running':True},'Image':image,
         'Config':{'Image':'imprint-staging:'+sha,'Env':list(env or [])},'HostConfig':h,
         'NetworkSettings':{'Networks':{network:{}}},'Mounts':[]}

def objects():
 return {b.APP:container(b.APP,'imprint-test',env=ENV,port='3000'),
 b.QA_APP:container(b.QA_APP,'imprint-qa',B,IMAGE_B,['IMPRINT_ADMIN_KEY='+'y'*30],port='3002'),
 b.DB:container(b.DB,'imprint-test'),b.QA_DB:container(b.QA_DB,'imprint-qa')}

def receipt():
 return {'version':1,'scope':'qa-runtime','repository':b.qa.REPO,'branch':b.qa.BRANCH,
         'sha':B,'image_id':IMAGE_B,'qa_container_id':b.QA_APP+'-id','verified_at':1000,
         'artifact_id':ART['id'],'artifact_digest':ART['digest'],'required_run_ids':RUNS,
         'required_run_attempts':ART['verified_run_attempts']}

class ClientValidation(unittest.TestCase):
 def test_client_environment_accepts_runtime_only(self):self.assertEqual(b.environment(ENV)['IMPRINT_REQUIRE_DATABASE'],'1')
 def test_client_database_not_qa(self):
  with self.assertRaises(b.Blocked):b.environment([x.replace('imprint-test-db','imprint-qa-db') for x in ENV])
 def test_wrong_database_name(self):
  with self.assertRaises(b.Blocked):b.environment([x.replace('/imprint_test','/other') for x in ENV])
 def test_query_override_rejected(self):
  with self.assertRaises(b.Blocked):b.environment([ENV[0]+'?host=attacker']+ENV[1:])
 def test_identical_database_duplicate_accepted(self):
  self.assertEqual(b.environment(ENV+[ENV[0]]),b.environment(ENV))
 def test_conflicting_database_duplicate_rejected(self):
  with self.assertRaises(b.Blocked):b.environment(ENV+[ENV[0].replace('imprint-test-db','imprint-qa-db')])
 def test_newline_env(self):
  with self.assertRaises(b.Blocked):b.environment(ENV+['INJECT=x\nDATABASE_URL=x'])
 def test_unpooled_must_not_target_qa(self):
  with self.assertRaises(b.Blocked):b.environment(ENV+['DATABASE_URL_UNPOOLED=postgresql://u:p@imprint-qa-db/imprint_qa'])
 def test_db_alias_must_match(self):
  with self.assertRaises(b.Blocked):b.environment(ENV+['IMPRINT_DATABASE_URL=postgresql://u:p@other/imprint_test'])
 def test_persistent_db_required(self):
  with self.assertRaises(b.Blocked):b.environment([x for x in ENV if not x.startswith('IMPRINT_REQUIRE_DATABASE=')])
 def test_long_admin_key_required(self):
  with self.assertRaises(b.Blocked):b.environment([x if not x.startswith('IMPRINT_ADMIN_KEY=') else 'IMPRINT_ADMIN_KEY=short' for x in ENV])
 def test_snapshot_isolation(self):
  data=objects()
  with patch.object(b,'inspect',side_effect=lambda n:data[n]):self.assertEqual(b.container_snapshot()[0]['Name'],'/'+b.APP)
 def test_extra_network_blocked(self):
  data=objects();data[b.APP]['NetworkSettings']['Networks']['imprint-qa']={}
  with patch.object(b,'inspect',side_effect=lambda n:data[n]),self.assertRaises(b.Blocked):b.container_snapshot()
 def test_public_database_port_blocked(self):
  data=objects();data[b.DB]['HostConfig']['PortBindings']={'5432/tcp':[{'HostIp':'0.0.0.0','HostPort':'5432'}]}
  with patch.object(b,'inspect',side_effect=lambda n:data[n]),self.assertRaises(b.Blocked):b.container_snapshot()
 def test_public_application_port_blocked(self):
  data=objects();data[b.APP]['HostConfig']['PortBindings']['3000/tcp'][0]['HostIp']='0.0.0.0'
  with patch.object(b,'inspect',side_effect=lambda n:data[n]),self.assertRaises(b.Blocked):b.container_snapshot()
 def test_shared_admin_key_blocked(self):
  data=objects();data[b.QA_APP]['Config']['Env']=['IMPRINT_ADMIN_KEY='+'x'*30]
  with patch.object(b,'inspect',side_effect=lambda n:data[n]),self.assertRaises(b.Blocked):b.container_snapshot()
 def test_restart_memory_settings_preserved(self):
  args=b.client_run_args(objects()[b.APP],B,Path('/private/client.env'))
  self.assertEqual(args[args.index('--restart')+1],'unless-stopped')
  self.assertEqual(args[args.index('--memory')+1],'402653184')
  self.assertIn('127.0.0.1:3000:3000',args);self.assertNotIn('imprint-qa',args)
 def test_unknown_restart_policy(self):
  c=objects()[b.APP];c['HostConfig']['RestartPolicy']['Name']='bad'
  with self.assertRaises(b.Blocked):b.restart_policy(c)
 def test_shell_metacharacters_denied(self):
  for command in ['client-release main','client-release '+B+'; id','client-status x','enable-client','sudo bash','client-release '+B+'\nstatus']:
   with self.subTest(command=command):
    p=subprocess.run(['bash',str(ROOT/'deploy/release-ssh-gate-e380.sh')],env={'SSH_ORIGINAL_COMMAND':command},capture_output=True)
    self.assertNotEqual(p.returncode,0);self.assertIn(b'allowlist',p.stderr)

class ProvenanceTests(unittest.TestCase):
 def check(self,r):return b.check_receipt(r,B,objects()[b.QA_APP],ART,RUNS,1001)
 def test_exact_receipt(self):self.assertEqual(self.check(receipt())['sha'],B)
 def test_reject_wrong_scope(self):
  r=receipt();r['scope']='disposable'
  with self.assertRaises(b.Blocked):self.check(r)
 def test_wrong_sha(self):
  r=receipt();r['sha']=A
  with self.assertRaises(b.Blocked):self.check(r)
 def test_different_image(self):
  r=receipt();r['image_id']=IMAGE_A
  with self.assertRaises(b.Blocked):self.check(r)
 def test_different_container(self):
  r=receipt();r['qa_container_id']='other'
  with self.assertRaises(b.Blocked):self.check(r)
 def test_stale_receipt(self):
  with self.assertRaises(b.Blocked):b.check_receipt(receipt(),B,objects()[b.QA_APP],ART,RUNS,1000+b.MAX_RECEIPT_AGE+1)
 def test_future_receipt(self):
  with self.assertRaises(b.Blocked):b.check_receipt(receipt(),B,objects()[b.QA_APP],ART,RUNS,999)
 def test_rebuilt_artifact(self):
  r=receipt();r['artifact_digest']='sha256:'+'e'*64
  with self.assertRaises(b.Blocked):self.check(r)
 def test_rerun_overrides_old_receipt(self):
  r=receipt();r['required_run_ids']=[11,12,99]
  with self.assertRaises(b.Blocked):self.check(r)
 def test_different_attempt_same_run_blocked(self):
  r=copy.deepcopy(receipt());r['required_run_attempts'][0]['attempt']=2
  with self.assertRaises(b.Blocked):self.check(r)
 def test_missing_attempts_blocked(self):
  r=receipt();r.pop('required_run_attempts')
  with self.assertRaises(b.Blocked):self.check(r)
 def test_unsigned_time_rejected(self):
  r=receipt();r['verified_at']='1000'
  with self.assertRaises(b.Blocked):self.check(r)

class PolicyTests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.root=Path(self.tmp.name)
  self.config=self.root/'nginx.conf';self.config.write_text('synthetic configuration')
  self.policy=self.root/'policy.json';self.client=objects()[b.APP]
  self.data={'version':1,'enabled':False,'repository':b.qa.REPO,'branch':b.qa.BRANCH,
   'target':b.APP,'database':b.DB,'public_domain':b.DOMAIN,
   'environment_sha256':b.digest(sorted(self.client['Config']['Env'])),
   'nginx_sha256':hashlib.sha256(self.config.read_bytes()).hexdigest(),
   'semantic_client_processing_approved':False}
 def tearDown(self):self.tmp.cleanup()
 def read(self,enable=False):
  self.policy.write_text(json.dumps(self.data));self.policy.chmod(0o600)
  with patch.object(b,'POLICY',self.policy),patch.object(b,'PUBLIC_CONFIG',self.config),patch.object(b.qa,'root_file',side_effect=lambda p,mode=None:Path(p)):
   return b.read_policy(self.client,enable)
 def test_disabled_default(self):self.assertFalse(self.read()['enabled'])
 def test_disabled_cannot_release(self):
  with self.assertRaises(b.Blocked):self.read(True)
 def test_exact_enabled_policy(self):self.data['enabled']=True;self.assertTrue(self.read(True)['enabled'])
 def test_settings_change_blocks(self):
  self.client['Config']['Env'].append('OTHER=1')
  with self.assertRaises(b.Blocked):self.read()
 def test_route_change_blocks(self):
  self.config.write_text('changed')
  with self.assertRaises(b.Blocked):self.read()
 def test_identical_repeats_do_not_invalidate_unique_policy(self):
  self.client['Config']['Env']+=['IMPRINT_ENABLE_CLIENT_AI=0','IMPRINT_REALTIME_SEMANTIC=0']
  self.assertFalse(self.read()['enabled'])
 def test_conflicting_repeats_fail_before_hash_can_authorize(self):
  self.client['Config']['Env']+=['IMPRINT_ENABLE_CLIENT_AI=1']
  with self.assertRaises(b.Blocked):self.read()
 def test_identical_ai_enabled_repeats_do_not_grant_permission(self):
  self.client['Config']['Env']=[v.replace('IMPRINT_ENABLE_CLIENT_AI=0','IMPRINT_ENABLE_CLIENT_AI=1') for v in ENV]+['IMPRINT_ENABLE_CLIENT_AI=1']
  self.data['environment_sha256']=b.environment_fingerprint(self.client['Config']['Env'])
  with self.assertRaises(b.Blocked):self.read()
 def test_wrong_target_rejected(self):
  self.data['target']='imprint-qa-app'
  with self.assertRaises(b.Blocked):self.read()
 def test_implicit_ai_approval_rejected(self):
  self.client['Config']['Env']=[x.replace('IMPRINT_ENABLE_CLIENT_AI=0','IMPRINT_ENABLE_CLIENT_AI=1') for x in ENV]
  self.data['environment_sha256']=b.digest(sorted(self.client['Config']['Env']))
  with self.assertRaises(b.Blocked):self.read()
 def test_approval_requires_provider_flag(self):
  self.client['Config']['Env']=[x.replace('IMPRINT_ENABLE_CLIENT_AI=0','IMPRINT_ENABLE_CLIENT_AI=1') for x in ENV]
  self.data['environment_sha256']=b.digest(sorted(self.client['Config']['Env']));self.data['semantic_client_processing_approved']=True
  with self.assertRaises(b.Blocked):self.read()
 def test_boolean_type_strict(self):
  self.data['enabled']='yes'
  with self.assertRaises(b.Blocked):self.read()

class ProbeTests(unittest.TestCase):
 def test_public_probe_validates_tls(self):
  with patch.object(b,'run',return_value='<!doctype html><script src="/_next/a"></script>\n200\ntext/html') as call:
   self.assertTrue(b.http_check(3000,'/',True))
   args=call.call_args.args;self.assertNotIn('-k',args);self.assertIn('--resolve',args);self.assertIn('--noproxy',args)
 def test_placeholder_is_not_healthy(self):
  with patch.object(b,'run',return_value='Secure connection established\n200\ntext/plain'):
   self.assertFalse(b.http_check(3000,'/',True))
 def test_public_admin_page_must_be_blocked(self):
  with patch.object(b,'run',return_value='admin page\n200\ntext/html'):
   self.assertFalse(b.http_check(3000,'/admin',True))
 def test_json_auth_denial_required(self):
  with patch.object(b,'run',return_value='placeholder\n401\ntext/plain'):
   self.assertFalse(b.http_check(3000,'/api/sessions/current'))
 def test_unapproved_path_rejected(self):
  with self.assertRaises(b.Blocked):b.http_check(3000,'/private')



class BackupCapacityTests(unittest.TestCase):
 def test_sufficient_headroom(self):
  with patch.object(b,'run',return_value='1000'),patch.object(b.qa.shutil,'disk_usage',return_value=type('U',(),{'free':5*b.qa.GIB})()):
   b.require_backup_capacity(Path('/synthetic'))
 def test_large_backup_stops_before_writing(self):
  with patch.object(b,'run',return_value=str(3*b.qa.GIB)),patch.object(b.qa.shutil,'disk_usage',return_value=type('U',(),{'free':5*b.qa.GIB})()),self.assertRaises(b.Blocked):
   b.require_backup_capacity(Path('/synthetic'))
 def test_missing_estimate_stops(self):
  with patch.object(b,'run',return_value=''),self.assertRaises(b.Blocked):b.require_backup_capacity(Path('/synthetic'))
 def test_invalid_estimate_stops(self):
  with patch.object(b,'run',return_value='-1'),self.assertRaises(b.Blocked):b.require_backup_capacity(Path('/synthetic'))

class LedgerTests(unittest.TestCase):
 def test_exact_ledger_passes(self):
  with patch.object(b,'run',return_value='001_initial.sql\n002_followups.sql'):
   b.verify_client_ledger(['001_initial.sql','002_followups.sql'])
 def test_missing_migration_blocks(self):
  with patch.object(b,'run',return_value='001_initial.sql'),self.assertRaises(b.Blocked):
   b.verify_client_ledger(['001_initial.sql','002_followups.sql'])
 def test_empty_ledger_blocks(self):
  with patch.object(b,'run') as call,self.assertRaises(b.Blocked):b.verify_client_ledger([])
  call.assert_not_called()
 def test_ledger_read_is_not_migration(self):
  with patch.object(b,'run',return_value='001_initial.sql') as call:
   b.verify_client_ledger(['001_initial.sql'])
   self.assertIn('SELECT name FROM schema_migrations',call.call_args.args[-1])
   self.assertNotIn('INSERT',call.call_args.args[-1])

class ActivationTests(unittest.TestCase):
 def simulate(self,failure=None,entries=None):
  data=objects()
  if entries is not None:data[b.APP]['Config']['Env']=list(entries)
  old=copy.deepcopy(data[b.APP]);events=[];calls=[]
  def run(*args,**kw):
   calls.append(args)
   if args[:2]==('docker','update'):return ''
   if args[:2]==('docker','stop'):return ''
   if args[:2]==('docker','rename'):data[args[3]]=data.pop(args[2]);return ''
   if args[:2]==('docker','run'):
    if failure=='create':raise b.Blocked('Create failed')
    new=copy.deepcopy(old);new['Id']='new-client';new['Image']=IMAGE_B;new['Config']['Image']='imprint-staging:'+B
    envfile=Path(args[args.index('--env-file')+1])
    self.assertEqual(envfile.stat().st_mode & 0o777,0o600)
    new['Config']['Env']=envfile.read_text().splitlines()
    data[b.APP]=new;return 'new-client'
   if args[:2]==('docker','start'):return ''
   raise AssertionError(args)
  def health():return not(failure=='health' and data[b.APP]['Id']=='new-client')
  def backup():
   if failure=='backup':raise b.Blocked('Backup failed')
   return 'synthetic.dump'
  def validation():
   if failure=='changed':raise b.Blocked('Candidate changed')
  def probe(*a,**kw):return subprocess.CompletedProcess(a,0 if b.APP in data else 1)
  with tempfile.TemporaryDirectory() as d,patch.object(b,'run',side_effect=run),patch.object(b,'inspect',side_effect=lambda n:copy.deepcopy(data[n])),\
       patch.object(b,'backup_database',side_effect=backup),patch.object(b,'client_health',side_effect=health),patch.object(b,'public_health',side_effect=health),\
       patch.object(b.qa.shutil,'disk_usage',return_value=type('Usage',(),{'free':10*b.qa.GIB})()),\
       patch.object(b.qa,'atomic_record'),patch.object(b,'audit',side_effect=lambda event,**k:events.append(event)),\
       patch.object(b.time,'sleep'),patch.object(b.subprocess,'run',side_effect=probe):
   if failure:
    with self.assertRaises(b.Blocked):b.activate_client(B,IMAGE_B,old,data[b.QA_APP],data[b.DB],data[b.QA_DB],Path(d),validation)
   else:b.activate_client(B,IMAGE_B,old,data[b.QA_APP],data[b.DB],data[b.QA_DB],Path(d),validation)
  return data,events,calls
 def test_success_preserves_databases_and_qa(self):
  data,events,calls=self.simulate();self.assertIn('client_activated',events)
  for n in (b.QA_APP,b.DB,b.QA_DB):self.assertEqual(data[n]['Id'],n+'-id')
  self.assertEqual(b.environment(data[b.APP]['Config']['Env']),b.environment(ENV))
 def test_duplicate_flags_copied_once_without_value_change(self):
  entries=ENV+['IMPRINT_ENABLE_CLIENT_AI=0','IMPRINT_REALTIME_SEMANTIC=0']
  before=list(entries)
  data,events,calls=self.simulate(entries=entries)
  self.assertIn('client_activated',events)
  self.assertEqual(entries,before)
  self.assertEqual(data[b.APP]['Config']['Env'],b.canonical_environment(ENV))
  self.assertEqual(b.environment_fingerprint(data[b.APP]['Config']['Env']),b.environment_fingerprint(entries))
 def test_rollback_preserves_original_duplicate_metadata(self):
  entries=ENV+['IMPRINT_ENABLE_CLIENT_AI=0','IMPRINT_REALTIME_SEMANTIC=0']
  data,events,calls=self.simulate('health',entries=entries)
  self.assertIn('client_rolled_back',events)
  self.assertEqual(data[b.APP]['Config']['Env'],entries)
 def test_crashing_candidate_restores_previous(self):
  data,events,calls=self.simulate('health');self.assertIn('client_rolled_back',events);self.assertEqual(data[b.APP]['Id'],b.APP+'-id')
 def test_failed_container_creation_restores_previous(self):
  data,events,calls=self.simulate('create');self.assertIn('client_rolled_back',events);self.assertEqual(data[b.APP]['Id'],b.APP+'-id')
 def test_failed_backup_does_not_stop_app(self):
  data,events,calls=self.simulate('backup');self.assertFalse(any(c[:2]==('docker','stop') for c in calls))
 def test_changed_candidate_does_not_stop_app(self):
  data,events,calls=self.simulate('changed');self.assertFalse(any(c[:2]==('docker','stop') for c in calls))
 def test_no_migration_or_database_restore_commands(self):
  data,events,calls=self.simulate();self.assertFalse(any('db:migrate' in c or 'pg_restore' in c for c in calls))


class DuplicateEnvironmentTests(unittest.TestCase):
 def test_observed_duplicate_flag_names(self):
  entries=ENV+['IMPRINT_ENABLE_CLIENT_AI=0','IMPRINT_REALTIME_SEMANTIC=0']
  original=list(entries)
  self.assertEqual(b.environment(entries),b.environment(ENV));self.assertEqual(entries,original)
 def test_triple_identical_duplicate(self):
  self.assertEqual(b.environment(ENV+['IMPRINT_ENABLE_CLIENT_AI=0']*3),b.environment(ENV))
 def test_conflicting_feature_flag_blocked(self):
  with self.assertRaises(b.Blocked):b.environment(ENV+['IMPRINT_ENABLE_CLIENT_AI=1'])
 def test_conflict_in_middle_never_hidden_by_equal_last(self):
  with self.assertRaises(b.Blocked):b.environment(ENV+['IMPRINT_ENABLE_CLIENT_AI=1','IMPRINT_ENABLE_CLIENT_AI=0'])
 def test_exact_whitespace_not_normalized(self):
  with self.assertRaises(b.Blocked):b.environment(ENV+['OTHER=value','OTHER=value '])
 def test_exact_case_not_normalized(self):
  with self.assertRaises(b.Blocked):b.environment(ENV+['OTHER=value','OTHER=VALUE'])
 def test_identical_empty_optional_values(self):
  self.assertEqual(b.environment(ENV+['OPTIONAL=','OPTIONAL='])['OPTIONAL'],'')
 def test_empty_versus_nonempty_conflict(self):
  with self.assertRaises(b.Blocked):b.environment(ENV+['OPTIONAL=','OPTIONAL=x'])
 def test_embedded_equals_preserved(self):
  self.assertEqual(b.environment(ENV+['OPTIONAL=a=b=c','OPTIONAL=a=b=c'])['OPTIONAL'],'a=b=c')
 def test_conflicting_secret_never_in_error(self):
  with self.assertRaises(b.Blocked) as e:b.environment(ENV+['IMPRINT_ADMIN_KEY=private_fixture_do_not_print'])
  self.assertEqual(str(e.exception),'Conflicting client environment key')
 def test_canonical_input_unchanged(self):
  entries=list(reversed(ENV))+[ENV[4]];before=list(entries)
  self.assertEqual(b.canonical_environment(entries),sorted(ENV));self.assertEqual(entries,before)
 def test_unique_policy_hash_backward_compatible(self):
  self.assertEqual(b.environment_fingerprint(ENV),b.digest(sorted(ENV)))
 def test_duplicate_policy_hash_stable(self):
  self.assertEqual(b.environment_fingerprint(ENV+[ENV[4],ENV[5]]),b.environment_fingerprint(ENV))
 def test_changed_value_changes_policy_hash(self):
  changed=[v.replace('IMPRINT_REALTIME_LOCAL=1','IMPRINT_REALTIME_LOCAL=0') for v in ENV]
  self.assertNotEqual(b.environment_fingerprint(changed),b.environment_fingerprint(ENV))
 def test_conflicts_rejected_even_for_fingerprint(self):
  with self.assertRaises(b.Blocked):b.environment_fingerprint(ENV+['IMPRINT_REALTIME_SEMANTIC=1'])
 def test_bad_entries_still_rejected(self):
  for invalid in [None,'MALFORMED','A=x\nB=y','A=x\rB=y','A=x\x00']:
   with self.subTest(invalid_type=type(invalid).__name__),self.assertRaises(b.Blocked):b.environment(ENV+[invalid])

if __name__=='__main__':unittest.main()
