import copy, hashlib, importlib.util, json, sys, tempfile, unittest
from pathlib import Path
from unittest.mock import patch, MagicMock
ROOT=Path(__file__).resolve().parents[1]
def module(name,path):
 s=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(s);sys.modules[name]=m;s.loader.exec_module(m);return m
n=module('nginx391',ROOT/'deploy/publication-nginx-e391.py')
p=module('pair391',ROOT/'deploy/paired-release-e391.py')
s=module('setup391',ROOT/'deploy/publish-setup-e391.py')
A='a'*40;B='b'*40
SAMPLE='''server { listen 80; server_name imprintstudio.duckdns.org; return 301 https://$host$request_uri; }
server { listen 443 ssl; server_name imprintstudio.duckdns.org;
 ssl_certificate /etc/letsencrypt/live/imprintstudio.duckdns.org/fullchain.pem;
 ssl_certificate_key /etc/letsencrypt/live/imprintstudio.duckdns.org/privkey.pem;
 ssl_protocols TLSv1.2 TLSv1.3;
 location / { default_type text/plain; return 200 "IMPRINT Studio - Secure connection established\\n"; }
}
'''
class NginxTests(unittest.TestCase):
 def test_preserves_tls_and_http(self):
  result=n.rewrite(SAMPLE);self.assertIn('proxy_pass http://127.0.0.1:3000;',result)
  for line in ['ssl_protocols TLSv1.2 TLSv1.3;','return 301 https://$host$request_uri;']:self.assertIn(line,result)
  self.assertNotIn('3002',result);self.assertNotIn('Secure connection established',result)
 def test_admin_block_and_headers(self):
  result=n.rewrite(SAMPLE)
  for word in ['^/(admin|api/admin)(/|$)','X-Real-IP $remote_addr','CF-Connecting-IP ""','proxy_cache off','Referrer-Policy "no-referrer"']:self.assertIn(word,result)
 def test_comments_and_quoted_braces(self):
  self.assertIn('proxy_pass',n.rewrite('# {\n'+SAMPLE.replace('established\\n','established { \\n')))
 def test_logs_suppressed_without_duplicates(self):
  out=n.rewrite(SAMPLE.replace('listen 443 ssl;','listen 443 ssl; access_log /var/log/example.log;'))
  self.assertNotIn('/var/log/example.log',out);self.assertIn('access_log off;',out)
 def test_refuses_other_domain(self):
  with self.assertRaises(n.Invalid):n.rewrite(SAMPLE.replace(n.DOMAIN,'evil.example'))
 def test_refuses_other_certificate(self):
  with self.assertRaises(n.Invalid):n.rewrite(SAMPLE.replace('fullchain.pem','different.pem'))
 def test_refuses_extra_location(self):
  with self.assertRaises(n.Invalid):n.rewrite(SAMPLE.replace('location /','location /hidden {proxy_pass http://127.0.0.1:3002;} location /'))
 def test_refuses_server_return(self):
  with self.assertRaises(n.Invalid):n.rewrite(SAMPLE.replace('ssl_protocols','return 200 "other"; ssl_protocols'))
 def test_refuses_live_proxy(self):
  with self.assertRaises(n.Invalid):n.rewrite(SAMPLE.replace('return 200 "IMPRINT Studio - Secure connection established\\n";','proxy_pass http://127.0.0.1:3000;'))
 def test_refuses_arbitrary_include(self):
  with self.assertRaises(n.Invalid):n.rewrite(SAMPLE.replace('ssl_protocols','include /etc/secret; ssl_protocols'))
 def test_refuses_unbalanced(self):
  for bad in [SAMPLE[:-3],SAMPLE+'}', '"unterminated', 'server {']:
   with self.subTest(bad=bad[:10]),self.assertRaises(n.Invalid):n.rewrite(bad)
 def test_refuses_oversize(self):
  with self.assertRaises(n.Invalid):n.rewrite(' '*32769+SAMPLE)
 def test_renewal_include_preserved(self):
  inc='include /etc/letsencrypt/options-ssl-nginx.conf;'
  self.assertIn(inc,n.rewrite(SAMPLE.replace('ssl_protocols',inc+'ssl_protocols')))
 def test_encoded_no_interpretation(self):
  self.assertNotIn('location ^~ /',n.SNIPPET)
class ContextTests(unittest.TestCase):
 def setUp(self):
  self.policy={'workflow_blob':B}
  self.env={'token':'synthetic_only_token','run_id':123,'run_attempt':2}
  self.run={'head_repository':{'full_name':p.REPO},'head_branch':'main','path':p.WORKFLOW,
    'event':'workflow_run','run_attempt':2,'status':'in_progress','head_sha':A}
  self.tree={'truncated':False,'tree':[{'path':p.WORKFLOW,'sha':B}]}
  self.jobs={'total_count':1,'jobs':[{'name':'release','run_id':123,'steps':[{'name':p.PUBLIC_STEP,'status':'completed','conclusion':'success'}]}]}
  self.gh=MagicMock();self.gh.get.side_effect=lambda x:self.jobs if '/jobs?' in x else self.tree if '/git/trees/' in x else self.run
 def test_valid_context_and_proof(self):self.assertEqual(p.workflow_context(self.gh,self.policy,self.env,True)['run_attempt'],2)
 def test_rejects_other_repo(self):
  self.run['head_repository']['full_name']='attacker/repo'
  with self.assertRaises(p.Blocked):p.workflow_context(self.gh,self.policy,self.env)
 def test_rejects_branch(self):
  self.run['head_branch']='untrusted'
  with self.assertRaises(p.Blocked):p.workflow_context(self.gh,self.policy,self.env)
 def test_rejects_attempt(self):
  self.run['run_attempt']=3
  with self.assertRaises(p.Blocked):p.workflow_context(self.gh,self.policy,self.env)
 def test_rejects_different_workflow_blob(self):
  self.tree['tree'][0]['sha']=A
  with self.assertRaises(p.Blocked):p.workflow_context(self.gh,self.policy,self.env)
 def test_rejects_truncated_tree(self):
  self.tree['truncated']=True
  with self.assertRaises(p.Blocked):p.workflow_context(self.gh,self.policy,self.env)
 def test_rejects_missing_failed_skipped_proof(self):
  for state in ('failure','skipped',None):
   self.jobs['jobs'][0]['steps'][0]['conclusion']=state
   with self.subTest(state=state),self.assertRaises(p.Blocked):p.workflow_context(self.gh,self.policy,self.env,True)
 def test_rejects_other_job(self):
  self.jobs['jobs'][0]['name']='untrusted'
  with self.assertRaises(p.Blocked):p.workflow_context(self.gh,self.policy,self.env,True)
 def test_rejects_other_run(self):
  self.jobs['jobs'][0]['run_id']=124
  with self.assertRaises(p.Blocked):p.workflow_context(self.gh,self.policy,self.env,True)
 def test_rejects_overflow_jobs(self):
  self.jobs['total_count']=101
  with self.assertRaises(p.Blocked):p.workflow_context(self.gh,self.policy,self.env,True)
 def test_rejects_replayed_completed_run(self):
  self.run['status']='completed'
  with self.assertRaises(p.Blocked):p.workflow_context(self.gh,self.policy,self.env)
class GateTests(unittest.TestCase):
 def test_envelope_shape(self):self.assertEqual(p.envelope(b'{"token":"synthetic","run_id":1,"run_attempt":1}')['run_id'],1)
 def test_envelope_rejects_extra_boolean_or_missing(self):
  for e in [{}, {'token':'x','run_id':True,'run_attempt':1},{'token':'x','run_id':1,'run_attempt':1,'cmd':'evil'}]:
   with self.subTest(e=e),self.assertRaises(p.Blocked):p.envelope(json.dumps(e).encode())
 def test_envelope_bounded(self):
  with self.assertRaises(p.Blocked):p.envelope(b' '*8193)
 def test_trial_pinned(self):
  with self.assertRaisesRegex(p.Blocked,'only_approved_trial'):p.release(None,{'mode':'supervised','trial_sha':A},B,{})
 def test_paused_no_release(self):
  with self.assertRaisesRegex(p.Blocked,'release_mode_not_ready'):p.release(None,{'mode':'paused'},A,{})
 def test_confirmation_requires_pending(self):
  with self.assertRaises(p.Blocked):p.confirm(None,{'mode':'supervised'},A,{})
 def test_embedded_source_and_workflow_hash(self):
  self.assertEqual(s.PAIR_SOURCE,(ROOT/'deploy/paired-release-e391.py').read_text())
  b=(ROOT/'.github/workflows/paired-release-e391.yml').read_bytes()
  self.assertEqual(s.WORKFLOW_BLOB,hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest())
 def test_gateway_preserves_existing(self):
  old=(ROOT/'deploy/release-ssh-gate-e380.sh').read_text()
  out=s.gateway(old);self.assertIn('paired-confirm',out)
  for v in ['client-release','client-status','preflight','stage']:self.assertIn(v,out)
 def test_no_candidate_checkout_or_secret_outputs(self):
  text=(ROOT/'.github/workflows/paired-release-e391.yml').read_text()
  self.assertNotIn('actions/checkout@',text);self.assertNotIn('curl -k',text)
  self.assertIn('StrictHostKeyChecking=yes',text);self.assertIn('contents: read',text)
 def test_exact_public_step_name(self):
  self.assertIn('- name: '+p.PUBLIC_STEP,(ROOT/'.github/workflows/paired-release-e391.yml').read_text())
 def test_no_policy_enablement_at_setup(self):
  self.assertIn("'mode':'supervised'",(ROOT/'deploy/publish-setup-e391.py').read_text())
  self.assertIn("'enabled':False",(ROOT/'deploy/publish-setup-e391.py').read_text())
 def test_delegation_does_not_modify_disk_policies(self):
  with tempfile.TemporaryDirectory() as d:
   root=Path(d);f=root/'client';f.write_text('{"enabled":false}');c=MagicMock();c.qa.ENABLED=root/'absent';c.POLICY=f
   original=f.read_bytes();stateq=c.qa.ENABLED
   with patch.object(p,'STATE',root),patch.object(p,'CLIENT_POLICY',f),patch.object(p,'read',return_value={'enabled':False}):
    with p.delegated_policies(c):
     self.assertNotEqual(c.POLICY,f);self.assertTrue(json.loads(c.POLICY.read_text())['enabled']);self.assertEqual(f.read_bytes(),original)
    self.assertEqual(c.POLICY,f);self.assertEqual(c.qa.ENABLED,stateq);self.assertFalse(stateq.exists())
 def test_delegation_restores_pointers_on_failure(self):
  with tempfile.TemporaryDirectory() as d:
   root=Path(d);c=MagicMock();c.qa.ENABLED=root/'q';c.POLICY=root/'c'
   with patch.object(p,'STATE',root),patch.object(p,'read',return_value={'enabled':False}):
    with self.assertRaises(RuntimeError):
     with p.delegated_policies(c):raise RuntimeError('synthetic failure')
   self.assertEqual(c.POLICY,root/'c');self.assertEqual(c.qa.ENABLED,root/'q')
if __name__=='__main__':unittest.main()
