import contextlib,copy,hashlib,importlib.util,io,json,os,sys,tempfile,unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[1]
def load(name,path):
 s=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(s);sys.modules[name]=m;s.loader.exec_module(m);return m
n=load('e404_parser',ROOT/'deploy/admin-nginx-e404.py')
c=load('e404_client',ROOT/'deploy/client-release-controller-e404.py')
p=load('e404_pair',ROOT/'deploy/paired-release-e404.py')
s=load('e404_setup',ROOT/'scripts/repair-public-admin-e405.py')
SAMPLE='''server { listen 80; server_name imprintstudio.duckdns.org; return 301 https://$host$request_uri; }
server { listen 443 ssl; server_name imprintstudio.duckdns.org;
 ssl_certificate /etc/letsencrypt/live/imprintstudio.duckdns.org/fullchain.pem;
 ssl_certificate_key /etc/letsencrypt/live/imprintstudio.duckdns.org/privkey.pem;
 ssl_protocols TLSv1.2 TLSv1.3;
 %s
}
'''%n.OLD_SNIPPET
class Routing(unittest.TestCase):
 def test_route_keeps_tls_private_target_and_hidden_denial(self):
  out=n.rewrite(SAMPLE);self.assertIn('location = /admin {',out);self.assertIn('location ~ ^/api/admin/',out)
  self.assertIn('ssl_protocols TLSv1.2 TLSv1.3;',out);self.assertIn('return 301 https://$host$request_uri;',out)
  self.assertNotIn('3002',out);self.assertNotIn('auth_basic off',out);self.assertIn('location ~ /\\.',out)
 def test_no_separate_admin_password_or_key_in_route(self):
  self.assertNotIn('IMPRINT_ADMIN_KEY',n.NEW_SNIPPET);self.assertNotIn('Authorization',n.NEW_SNIPPET)
 def test_rate_limit_and_secure_headers(self):
  out=n.rewrite(SAMPLE)
  for v in ['limit_req_zone','rate=5r/m','burst=5 nodelay','limit_req_status 429','X-Real-IP $remote_addr','CF-Connecting-IP ""','X-Forwarded-For $remote_addr','X-Frame-Options "DENY"','client_max_body_size 4k;','Referrer-Policy "no-referrer"']:self.assertIn(v,out)
 def test_unknown_config_fails_closed(self):
  for text in [SAMPLE.replace('imprintstudio.duckdns.org','other.invalid'),SAMPLE.replace('fullchain.pem','bad.pem'),SAMPLE.replace('3000','3002'),SAMPLE.replace(n.OLD_SNIPPET,n.OLD_SNIPPET+' location /extra {}'),SAMPLE+'server {}',SAMPLE+' '*33000,SAMPLE.replace('ssl_protocols','include /tmp/evil; ssl_protocols'),SAMPLE.replace('ssl_protocols','return 200 "wrong"; ssl_protocols')]:
   with self.subTest(value=text[-20:]),self.assertRaises(n.Invalid):n.rewrite(text)
 def test_cannot_double_apply(self):
  with self.assertRaises(n.Invalid):n.rewrite(n.rewrite(SAMPLE))
class Guard(unittest.TestCase):
 def test_login_shell_allowed_not_dashboard(self):
  with patch.object(c,'run',return_value='<main class="studio-login">/_next/x</main>\n200\ntext/html'):self.assertTrue(c.http_check(3000,'/admin',True))
  with patch.object(c,'run',return_value='<main>private dashboard</main>\n200\ntext/html'):self.assertFalse(c.http_check(3000,'/admin',True))
 def test_api_rejects_anonymous_data(self):
  with patch.object(c,'run',return_value='{"error":"Sign in required."}\n401\napplication/json'):self.assertTrue(c.http_check(3000,'/api/admin/links',True))
  for output in ['{"sessions":[]}\n200\napplication/json','{"data":"private"}\n401\napplication/json','Not found\n404\ntext/html']:
   with patch.object(c,'run',return_value=output):self.assertFalse(c.http_check(3000,'/api/admin/links',True))
 def test_oversize_and_unlisted_probe_rejected(self):
  with patch.object(c,'run',return_value='a'*262145+'\n200\ntext/html'):self.assertFalse(c.http_check(3000,'/admin',True))
  with self.assertRaises(c.Blocked):c.http_check(3000,'http://evil.invalid',True)
 def test_public_health_requires_every_probe(self):
  with patch.object(c,'http_check',return_value=True) as probe:self.assertTrue(c.public_health());self.assertEqual(probe.call_count,14)
  with patch.object(c,'http_check',side_effect=lambda port,path,pub:path!='/api/admin/files/e404-probe'):self.assertFalse(c.public_health())
 def test_payload_pins_unchanged_qa_and_reviewed_new_client(self):
  self.assertEqual(p.HASHES['qa-release-controller.py'],s.digest((ROOT/'deploy/qa-release-controller.py').read_bytes()))
  self.assertEqual(p.HASHES['client-release-controller.py'],s.digest((ROOT/'deploy/client-release-controller-e404.py').read_bytes()))
  self.assertEqual(s.NEW_WORKFLOW,s.gitblob((ROOT/'.github/workflows/paired-release-e391.yml').read_bytes()))
 def test_external_confirmation_and_trusted_source_still_required(self):
  text=(ROOT/'deploy/paired-release-e404.py').read_text()
  for code in ['external_public_checks_not_verified','trusted_workflow_changed','only_approved_trial_sha_permitted','Schema','protected_identity_or_settings_changed']:
   if code=='Schema':continue
   self.assertIn(code,text)
class Payload(unittest.TestCase):
 def test_bundle_matches_the_reviewed_source_files(self):
  rows=s.sources()
  for key,path in [('nginx','deploy/admin-nginx-e404.py'),('client','deploy/client-release-controller-e404.py'),('pair','deploy/paired-release-e404.py')]:
   self.assertEqual(rows[key]['source'],(ROOT/path).read_text())
 def test_only_exact_login_upstream_has_explicit_uri(self):
  self.assertEqual(n.NEW_SNIPPET.count('proxy_pass http://127.0.0.1:3000/admin;'),1)
  self.assertIn('location ~ ^/api/admin/',n.NEW_SNIPPET)
  self.assertEqual(len(s.PROBE_PATHS),14)

class Installer(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.root=Path(self.tmp.name);self.stack=contextlib.ExitStack();self.old={}
  self.paths={name:self.root/name for name in ['PUBLIC','CP','PLAN','CLIENT','PAIR','RECORD','BACKUPS','HELPERS','PREVIOUS_RECORD']}
  for name in ['BACKUPS','HELPERS']:self.paths[name].mkdir(mode=0o700)
  self.policy={'mode':'automatic','workflow_blob':s.OLD_WORKFLOW,'trial_sha':s.EXPECTED_APP,'staged_resume':'E396','confirmed':{'historical':True}}
  client={'enabled':False,'nginx_sha256':s.digest(SAMPLE.encode()),'environment_sha256':'e'*64}
  values={'PUBLIC':SAMPLE.encode(),'CP':s.encoded(client),'PLAN':s.encoded(self.policy),'CLIENT':b'old-client','PAIR':b'old-pair'}
  for name,b in values.items():self.paths[name].write_bytes(b);self.paths[name].chmod(0o600);self.old[self.paths[name]]=b
  for name,value in self.paths.items():self.stack.enter_context(patch.object(s,name,value))
  self.stack.enter_context(patch.object(s,'FILES',tuple(self.paths[x] for x in ['PUBLIC','CP','PLAN','CLIENT','PAIR'])))
  self.stack.enter_context(patch.object(s,'OLD_CLIENT',s.digest(b'old-client')));self.stack.enter_context(patch.object(s,'OLD_PAIR',s.digest(b'old-pair')))
  self.paths['PREVIOUS_RECORD'].mkdir(mode=0o700)
  failed={'event':'public_admin_setup_stopped','previous_configuration_restored':True,'retry_requires_review':True}
  s.write(self.paths['PREVIOUS_RECORD']/'failed.json',s.encoded(failed),0o600)
  self.previous_backup=self.paths['BACKUPS']/'admin-e404-abcdef012345';self.previous_backup.mkdir(mode=0o700)
  prior_manifest={'files':[{'path':str(p),'sha256':s.digest(b),'mode':0o600} for p,b in self.old.items()]}
  s.write(self.previous_backup/'manifest.json',s.encoded(prior_manifest),0o600)
  for i,(p,b) in enumerate(self.old.items()):s.write(self.previous_backup/f'{i:02d}-{p.name}',b,0o600)
  self.obj=[{'Config':{'Image':'imprint-staging:'+s.EXPECTED_APP},'Image':'sha256:'+'1'*64} for _ in range(4)]
  self.binding={'runtime':'unchanged'};self.fail_reload=False;self.new_healthy=True
  def command(*args,**kwargs):
   if self.fail_reload and args==('nginx','-s','reload'):
    self.fail_reload=False;raise RuntimeError('synthetic reload failure')
   return ''
  self.client=SimpleNamespace(run=command,qa=SimpleNamespace(shutil=SimpleNamespace(disk_usage=lambda p:SimpleNamespace(free=10*1024**3))),public_health=lambda:True,container_snapshot=lambda:self.obj)
  self.newclient=SimpleNamespace(**vars(self.client));self.newclient.public_health=lambda:self.new_healthy;self.newclient.http_check=lambda *args:self.new_healthy
  self.oldpair=SimpleNamespace(load_helpers=lambda:self.client,plan=lambda:json.loads(s.PLAN.read_bytes()),boundaries=lambda c,p:self.obj,binding=lambda c,o:dict(self.binding))
  self.newpair=SimpleNamespace(load_helpers=lambda:self.newclient,plan=lambda:json.loads(s.PLAN.read_bytes()),boundaries=lambda c,p:self.obj,binding=lambda c,o:dict(self.binding))
  orig=s.module
  self.stack.enter_context(patch.object(s,'module',side_effect=lambda name,source:self.oldpair if name=='e404_original_pair' else self.newpair if name=='e404_public_pair' else orig(name,source)))
  self.stack.enter_context(patch.object(s,'check_direct_admin'));self.stack.enter_context(patch.object(s,'check_encoded_static_route'));self.stack.enter_context(patch.object(s,'verify_workflow'));self.stack.enter_context(patch.object(s.time,'sleep'))
 def tearDown(self):self.stack.close();self.tmp.cleanup()
 def test_success_preserves_credentials_and_arms_supervision(self):
  with contextlib.redirect_stdout(io.StringIO()):r=s.install()
  self.assertFalse(r['automatic_releases_enabled']);self.assertTrue(r['anonymous_admin_data_denied'])
  pol=json.loads(s.PLAN.read_text());self.assertEqual(pol['mode'],'supervised');self.assertNotIn('staged_resume',pol);self.assertEqual(pol['confirmed'],self.policy['confirmed'])
  cp=json.loads(s.CP.read_text());self.assertFalse(cp['enabled']);self.assertEqual(cp['environment_sha256'],'e'*64)
  self.assertEqual(cp['nginx_sha256'],s.digest(s.PUBLIC.read_bytes()));self.assertTrue((s.RECORD/'receipt.json').exists())
  self.assertTrue(list(s.BACKUPS.glob('admin-e405-*/00-PUBLIC')))
  self.assertTrue((s.PREVIOUS_RECORD/'failed.json').exists());self.assertTrue((self.previous_backup/'manifest.json').exists())
  self.assertIn('proxy_pass http://127.0.0.1:3000/admin;',s.PUBLIC.read_text())
  self.assertTrue(r['previous_E404_failure_preserved'])
  report=json.loads((s.RECORD/'health-checks.json').read_text());self.assertTrue(report['passed']);self.assertEqual(len(report['checks']),14)
 def test_reload_failure_restores_all_original_files(self):
  self.fail_reload=True
  with self.assertRaises(RuntimeError),contextlib.redirect_stderr(io.StringIO()):s.install()
  for p,b in self.old.items():self.assertEqual(p.read_bytes(),b)
  self.assertTrue(json.loads((s.RECORD/'failed.json').read_text())['previous_configuration_restored'])
 def test_failed_public_boundary_restores_all_original_files(self):
  self.new_healthy=False
  with self.assertRaises(s.Blocked),contextlib.redirect_stderr(io.StringIO()),contextlib.redirect_stdout(io.StringIO()):s.install()
  for p,b in self.old.items():self.assertEqual(p.read_bytes(),b)
 def test_wrong_application_never_changes_config(self):
  self.obj[0]['Config']['Image']='imprint-staging:'+'0'*40
  with self.assertRaises(s.Blocked):s.install()
  for p,b in self.old.items():self.assertEqual(p.read_bytes(),b)
  self.assertFalse(s.RECORD.exists())
 def test_unknown_controller_never_changes_config(self):
  s.CLIENT.write_bytes(b'unexpected')
  with self.assertRaises(s.Blocked):s.install()
  self.assertFalse(s.RECORD.exists())
 def test_second_install_refused(self):
  with contextlib.redirect_stdout(io.StringIO()):s.install()
  with self.assertRaisesRegex(s.Blocked,'already_attempted'):s.install()

 def test_failed_restore_receipt_prevents_new_write(self):
  f=s.PREVIOUS_RECORD/'failed.json';r=json.loads(f.read_text());r['previous_configuration_restored']=False;f.write_text(json.dumps(r))
  with self.assertRaisesRegex(s.Blocked,'reviewed_rollback'):s.install()
  self.assertFalse(s.RECORD.exists())
 def test_successful_previous_attempt_refused(self):
  s.write(s.PREVIOUS_RECORD/'receipt.json',b'{}',0o600)
  with self.assertRaisesRegex(s.Blocked,'already_succeeded'):s.install()
  self.assertFalse(s.RECORD.exists())
 def test_missing_failed_history_refused(self):
  (s.PREVIOUS_RECORD/'failed.json').unlink()
  with self.assertRaises(FileNotFoundError):s.install()
  self.assertFalse(s.RECORD.exists())
 def test_modified_configuration_refused(self):
  s.PUBLIC.write_bytes(s.PUBLIC.read_bytes()+b'\n')
  with self.assertRaisesRegex(s.Blocked,'not_restored'):s.install()
  self.assertFalse(s.RECORD.exists())
 def test_changed_private_backup_refused(self):
  (self.previous_backup/'00-PUBLIC').write_bytes(b'wrong')
  with self.assertRaisesRegex(s.Blocked,'backup_differs'):s.install()
  self.assertFalse(s.RECORD.exists())
 def test_ambiguous_history_refused(self):
  (s.BACKUPS/'admin-e404-012345abcdef').mkdir(mode=0o700)
  with self.assertRaisesRegex(s.Blocked,'ambiguous_previous'):s.install()
  self.assertFalse(s.RECORD.exists())
 def test_symbolic_previous_backup_refused(self):
  target=s.BACKUPS/'admin-e404-012345abcdef';target.symlink_to(self.previous_backup,target_is_directory=True)
  with self.assertRaises(s.Blocked):s.install()
  self.assertFalse(s.RECORD.exists())
 def test_no_relaxation_of_external_workflow_pin(self):
  self.assertEqual(s.NEW_WORKFLOW,'5ce05400a12a7c9435aa661e4883720f07f2bf3a')
 def test_explicit_get_probe_diagnosis_before_mutation(self):
  with patch.object(s,'check_encoded_static_route',side_effect=s.Blocked('encoded_static_route_differs_from_reproduced_case')):
   with self.assertRaisesRegex(s.Blocked,'encoded_static_route'):s.install()
  self.assertFalse(s.RECORD.exists())
 def test_no_failed_probe_is_ignored(self):
  self.newclient.http_check=lambda port,path,pub:path!='/api/admin/links'
  with self.assertRaises(s.Blocked),contextlib.redirect_stdout(io.StringIO()),contextlib.redirect_stderr(io.StringIO()):s.install()
  self.assertTrue(json.loads((s.RECORD/'failed.json').read_text())['previous_configuration_restored'])
  report=json.loads((s.RECORD/'health-checks.json').read_text())
  self.assertFalse(report['passed']);self.assertEqual([x['path'] for x in report['checks'] if not x['passed']],['/api/admin/links'])
  for p,b in self.old.items():self.assertEqual(p.read_bytes(),b)

if __name__=='__main__':unittest.main()
