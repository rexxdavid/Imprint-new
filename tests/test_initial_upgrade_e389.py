import importlib.util,pathlib,unittest,tempfile,json,subprocess,copy
from unittest.mock import patch,Mock
ROOT=pathlib.Path(__file__).resolve().parents[1]
s=importlib.util.spec_from_file_location('initial',ROOT/'deploy/initial-upgrade-e389.py')
m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Offline(unittest.TestCase):
 def test_only_pinned_image(self):
  self.assertEqual(m.TARGET_SHA,'a42801a357025254f4ec743450cc612367676c19');self.assertRegex(m.TARGET_IMAGE,r'^sha256:[a-f0-9]{64}$')
 def test_migration_set(self):
  self.assertEqual(len(m.MIGRATION_BLOBS),16)
  for i,n in enumerate(m.MIGRATION_BLOBS,1):self.assertTrue(n.startswith(f'{i:03d}_'));self.assertRegex(m.MIGRATION_BLOBS[n],r'^[a-f0-9]{40}$')
 def test_valid_ident(self):self.assertEqual(m.ident('imprint_qa'),'"imprint_qa"')
 def test_reject_ident(self):
  for val in ['x;drop table answers','a.b','UPPER','',None,'a'*64]:
   with self.subTest(val=val),self.assertRaises(m.Blocked):m.ident(val)
 def test_literal(self):self.assertEqual(m.literal("O'Brien"),"'O''Brien'")
 def test_blob(self):self.assertEqual(m.blob(b'hello\n'),'ce013625030ba8dba906f756967f9e9ca394464a')
 def test_disabled_absent(self):
  with tempfile.TemporaryDirectory() as d,patch.object(m,'QA_POLICY',pathlib.Path(d)/'qa'),patch.object(m,'CLIENT_POLICY',pathlib.Path(d)/'client'):m.disabled()
 def test_present_policy_blocks(self):
  with tempfile.TemporaryDirectory() as d:
   q=pathlib.Path(d)/'qa';q.write_text('qa-only')
   with patch.object(m,'QA_POLICY',q),self.assertRaises(m.Blocked):m.disabled()
 def test_dangling_policy_blocks(self):
  with tempfile.TemporaryDirectory() as d:
   q=pathlib.Path(d)/'qa';q.symlink_to(pathlib.Path(d)/'missing')
   with patch.object(m,'QA_POLICY',q),self.assertRaises(m.Blocked):m.disabled()
 def test_private_json_no_overwrite(self):
  with tempfile.TemporaryDirectory() as d:
   p=pathlib.Path(d)/'a';m.private_json(p,{'x':'secret'});self.assertEqual(p.stat().st_mode&0o777,0o600)
   with self.assertRaises(FileExistsError):m.private_json(p,{})
 def test_docker_identifier_output_is_trimmed(self):
  with patch.object(subprocess,'run',return_value=Mock(returncode=0,stdout=b'volume-id\n',stderr=b'')):
   self.assertEqual(m.run('docker','volume','create','fixture'),'volume-id')
 def test_redacted_subprocess(self):
  with patch.object(subprocess,'run',return_value=Mock(returncode=1,stdout=b'secret',stderr=b'password')),self.assertRaises(m.Blocked) as c:m.run('false','password')
  self.assertNotIn('password',str(c.exception));self.assertNotIn('secret',str(c.exception))
 def test_redacted_timeout(self):
  with patch.object(subprocess,'run',side_effect=subprocess.TimeoutExpired('secret',1)),self.assertRaises(m.Blocked) as c:m.run('bad')
  self.assertNotIn('secret',str(c.exception))
 def test_space_bound(self):
  u=m.Upgrade()
  with patch.object(m.shutil,'disk_usage',return_value=Mock(free=m.RESERVE+9)):
   u.space(9)
   with self.assertRaises(m.Blocked):u.space(10)
 def test_restore_isolated_only(self):
  u=m.Upgrade();u.pg='imprint-test-db'
  with self.assertRaises(m.Blocked):u.restore(None,'imprint_test')
 def test_restore_live_database_refused(self):
  u=m.Upgrade();u.pg=u.runid+'_pg'
  with self.assertRaises(m.Blocked):u.restore(None,'imprint_test')
 def test_guard_sql_escapes_values(self):
  u=m.Upgrade();self.assertIn("'a''b'",u.guard_sql('SELECT value',"a'b",'E389_CODE'))
 def test_guard_delimiter_cannot_be_closed_by_schema_text(self):
  u=m.Upgrade();text=u.guard_sql('SELECT value',"$e389$ ; secret",'E389_TEST')
  delimiter=text.split(' ')[1];self.assertNotEqual(delimiter,'$e389$');self.assertEqual(text.count(delimiter),2)
 def test_guard_code_is_not_executable_input(self):
  with self.assertRaises(m.Blocked):m.Upgrade().guard_sql('SELECT 1','1',"bad';DROP TABLE answers")
 def test_migration_sql_not_forged_ledger_only(self):
  out=m.migration_sql({'x.sql':'CREATE TABLE x(id int);'},['x.sql'])
  self.assertIn('CREATE TABLE x',out);self.assertIn('INSERT INTO public.schema_migrations',out)
 def test_order_qa_then_client(self):
  u=m.Upgrade();events=[];u.base={'qa':{'Id':'fixed-qa'}};u.client=Mock();u.client.restart_policy.return_value='unless-stopped';u.memory_capacity=lambda *a:None
  for name in ['preflight','read_migrations','create_scratch','cleanup_scratch','final_checks']:setattr(u,name,lambda n=name:events.append(n))
  u.scratch_app=lambda *a:events.append('synthetic');u.emit=lambda *a,**kw:None
  def role(x):events.append(x);u.done.append(x)
  u.role=role
  with patch.object(m.shutil,'disk_usage',return_value=Mock(free=9*m.GIB)),patch.object(m,'run',return_value=''):u.execute()
  self.assertLess(events.index('synthetic'),events.index('qa'));self.assertLess(events.index('qa'),events.index('test'))
 def test_qa_failure_does_not_touch_client(self):
  u=m.Upgrade();calls=[];u.base={'qa':{'Id':'fixed-qa'}};u.client=Mock();u.client.restart_policy.return_value='unless-stopped';u.memory_capacity=lambda *a:None;u.emit=lambda *a,**kw:None
  for name in ['preflight','read_migrations','create_scratch']:setattr(u,name,lambda:None)
  u.scratch_app=lambda *a:None
  def role(x):calls.append(x);raise m.Blocked('qa-failed')
  u.role=role
  with patch.object(m,'run',return_value=''),self.assertRaises(m.Blocked):u.execute()
  self.assertEqual(calls,['qa'])
 def test_unverified_qa_cannot_fallthrough(self):
  u=m.Upgrade();calls=[];u.base={'qa':{'Id':'fixed-qa'}};u.client=Mock();u.client.restart_policy.return_value='unless-stopped';u.memory_capacity=lambda *a:None;u.emit=lambda *a,**kw:None
  for name in ['preflight','read_migrations','create_scratch']:setattr(u,name,lambda:None)
  u.scratch_app=lambda *a:None;u.role=lambda x:calls.append(x)
  with patch.object(m,'run',return_value=''),self.assertRaises(m.Blocked):u.execute()
  self.assertEqual(calls,['qa'])
 def test_existing_swap_permits_small_host_rehearsal(self):
  with patch.object(pathlib.Path,'read_text',return_value='MemAvailable: 240000 kB\nSwapFree: 2500000 kB\n'):
   m.Upgrade().memory_capacity()
 def test_rehearsal_requires_ram_and_swap_capacity(self):
  for info in ['MemAvailable: 100000 kB\nSwapFree: 3000000 kB\n','MemAvailable: 200000 kB\nSwapFree: 0 kB\n','MemAvailable: 1000000 kB\n']:
   with patch.object(pathlib.Path,'read_text',return_value=info),self.assertRaises(m.Blocked):m.Upgrade().memory_capacity()
 def test_ram_without_swap_is_supported_when_sufficient(self):
  with patch.object(pathlib.Path,'read_text',return_value='MemAvailable: 1500000 kB\nSwapFree: 0 kB\n'):m.Upgrade().memory_capacity()
 def test_full_written_runner_is_not_faked_GITHUB_ACTIONS(self):
  self.assertNotIn("process.env.GITHUB_ACTIONS",m.SYNTHETIC_JS)
  self.assertIn('IMPRINT_UPGRADE_SYNTHETIC',m.SYNTHETIC_JS)
  self.assertIn("mainSeen.size,20",m.SYNTHETIC_JS)
 def test_live_restore_command_not_present(self):
  import inspect
  code=inspect.getsource(m.Upgrade.restore)
  self.assertIn("self.pg",code);self.assertNotIn('imprint-test-db',code)
 def test_driver_is_separate_from_application(self):
  import inspect
  s=inspect.getsource(m.Upgrade.scratch_app)
  self.assertIn("'--entrypoint','node'",s);self.assertIn('IMPRINT_SYNTHETIC_BASE=http://',s)
  self.assertNotIn("run('docker','exec','-i',cid,'node'",s)
 def test_no_wildcard_cleanup(self):
  txt=(ROOT/'deploy/initial-upgrade-e389.py').read_text()
  for bad in ["'prune'","'--force'","'--volumes'","'system','prune'"]:self.assertNotIn(bad,txt)
 def test_equivalent_runtime_config(self):
  self.assertEqual(m.CONFIG_MJS,m.CONFIG_TS.replace('import type { NextConfig } from "next";\n\n','').replace('const nextConfig: NextConfig =','const nextConfig ='))
  self.assertEqual(m.blob(m.CONFIG_TS.encode()),'6b16ed37a9655f1e93fb81ac737807a0b90b1efb')
 def test_config_write_requires_stopped(self):
  u=m.Upgrade()
  with patch.object(m,'inspect',return_value={'State':{'Running':True},'Mounts':[]}),self.assertRaises(m.Blocked):u.runtime_config('a'*64)
 def test_config_write_requires_no_mounts(self):
  u=m.Upgrade()
  with patch.object(m,'inspect',return_value={'State':{'Running':False},'Mounts':[{}]}),self.assertRaises(m.Blocked):u.runtime_config('a'*64)
 def test_config_invalid_target_is_refused(self):
  with self.assertRaises(m.Blocked):m.Upgrade().config_read('other','secret.env')
 def test_conflicting_module_config_blocks(self):
  u=m.Upgrade();u.base={'test':{'Image':'old'}}
  with patch.object(m,'inspect',return_value={'State':{'Running':False},'Mounts':[],'Image':m.TARGET_IMAGE}),patch.object(u,'config_read',side_effect=[m.CONFIG_TS.encode(),None,b'bad']),self.assertRaises(m.Blocked):u.runtime_config('a'*64)
 def test_changed_original_typescript_config_blocks(self):
  u=m.Upgrade();u.base={'test':{'Image':'old'}}
  with patch.object(m,'inspect',return_value={'State':{'Running':False},'Mounts':[],'Image':m.TARGET_IMAGE}),patch.object(u,'config_read',return_value=b'changed'),self.assertRaises(m.Blocked):u.runtime_config('a'*64)
 def test_source_syntax(self):compile((ROOT/'deploy/initial-upgrade-e389.py').read_text(),'initial','exec')
if __name__=='__main__':unittest.main()
