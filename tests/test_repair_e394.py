import copy,hashlib,importlib.util,io,json,os,subprocess,tarfile,tempfile,types,unittest,zlib,gzip
from pathlib import Path
from unittest.mock import patch
ROOT=Path(__file__).resolve().parent
source=ROOT/'repair-helper-e394.py'
if not source.exists():source=ROOT.parent/'scripts/repair-helper-e394.py'
s=importlib.util.spec_from_file_location('repair',source);r=importlib.util.module_from_spec(s);s.loader.exec_module(r)
TAG='imprint-staging:'+'a'*40

def tar(entries):
 out=io.BytesIO()
 with tarfile.open(fileobj=out,mode='w') as t:
  for name,raw,kind in entries:
   m=tarfile.TarInfo(name);m.type=kind;m.size=len(raw) if kind==tarfile.REGTYPE else 0
   if kind==tarfile.SYMTYPE:m.linkname='/etc/passwd'
   if kind==tarfile.LNKTYPE:m.linkname='manifest.json'
   t.addfile(m,io.BytesIO(raw) if m.isfile() else None)
 return io.BytesIO(out.getvalue())

def bundle(compressed=False,oci=False,change=None):
 layers=[b'first layer synthetic\0',b'another layer synthetic']
 cfg=json.dumps({'rootfs':{'diff_ids':['sha256:'+hashlib.sha256(x).hexdigest() for x in layers]},'os':'linux','architecture':'amd64'}).encode()
 digest=hashlib.sha256(cfg).hexdigest();cp=('blobs/sha256/'+digest if oci else digest+'.json')
 lp=['blobs/sha256/layer'+str(i) if oci else 'layer'+str(i)+'/layer.tar' for i in range(2)]
 manifest=[{'Config':cp,'RepoTags':[TAG],'Layers':lp}]
 entries=[(cp,cfg,tarfile.REGTYPE)]+[(n,gzip.compress(raw) if compressed else raw,tarfile.REGTYPE) for n,raw in zip(lp,layers)]
 if change:entries,manifest=change(entries,manifest)
 entries.append(('manifest.json',json.dumps(manifest).encode(),tarfile.REGTYPE))
 return tar(entries),digest

class ProofTests(unittest.TestCase):
 def test_classic_export(self):
  stream,h=bundle();self.assertEqual(r.verify_export(stream,TAG,h)['layers_verified'],2)
 def test_oci_paths(self):
  stream,h=bundle(oci=True);self.assertEqual(r.verify_export(stream,TAG,h)['config_sha256'],h)
 def test_gzip_layer_hashes(self):
  stream,h=bundle(compressed=True,oci=True);self.assertEqual(r.verify_export(stream,TAG,h)['layers_verified'],2)
 def test_incorrect_config(self):
  stream,h=bundle()
  with self.assertRaisesRegex(r.Blocked,'config_does_not_match'):r.verify_export(stream,TAG,'0'*64)
 def test_changed_layer(self):
  stream,h=bundle(change=lambda e,m:([e[0],(e[1][0],b'changed',tarfile.REGTYPE),e[2]],m))
  with self.assertRaisesRegex(r.Blocked,'layer_does_not_match'):r.verify_export(stream,TAG,h)
 def test_wrong_tag(self):
  stream,h=bundle()
  with self.assertRaisesRegex(r.Blocked,'tag_changed'):r.verify_export(stream,'other',h)
 def test_wrong_platform(self):
  cfg={'os':'linux','architecture':'arm64','rootfs':{'diff_ids':[]}}
  raw=json.dumps(cfg).encode();h=hashlib.sha256(raw).hexdigest()
  data=tar([(h+'.json',raw,tarfile.REGTYPE),('manifest.json',json.dumps([{'Config':h+'.json','RepoTags':[TAG],'Layers':[]}]).encode(),tarfile.REGTYPE)])
  with self.assertRaises(r.Blocked):r.verify_export(data,TAG,h)
 def test_extra_image(self):
  stream,h=bundle(change=lambda e,m:(e,m+m))
  with self.assertRaisesRegex(r.Blocked,'single_image'):r.verify_export(stream,TAG,h)
 def test_missing_layer(self):
  stream,h=bundle(change=lambda e,m:(e[:-1],m))
  with self.assertRaisesRegex(r.Blocked,'layer_does_not_match'):r.verify_export(stream,TAG,h)
 def test_duplicate_member(self):
  stream,h=bundle(change=lambda e,m:(e+e[:1],m))
  with self.assertRaisesRegex(r.Blocked,'duplicate'):r.verify_export(stream,TAG,h)
 def test_traversal(self):
  stream,h=bundle(change=lambda e,m:(e+[('../bad',b'a',tarfile.REGTYPE)],m))
  with self.assertRaisesRegex(r.Blocked,'unsafe_export'):r.verify_export(stream,TAG,h)
 def test_symlink(self):
  stream,h=bundle(change=lambda e,m:(e+[('bad',b'',tarfile.SYMTYPE)],m))
  with self.assertRaisesRegex(r.Blocked,'unsupported_export'):r.verify_export(stream,TAG,h)
 def test_hardlink(self):
  stream,h=bundle(change=lambda e,m:(e+[('bad',b'',tarfile.LNKTYPE)],m))
  with self.assertRaisesRegex(r.Blocked,'unsupported_export'):r.verify_export(stream,TAG,h)
 def test_gzip_truncation(self):
  raw=gzip.compress(b'abc')[:-5]
  with self.assertRaisesRegex(r.Blocked,'truncated_compressed'):r.hash_member(io.BytesIO(raw),len(raw))
 def test_gzip_concat(self):
  raw=gzip.compress(b'a')+gzip.compress(b'b')
  with self.assertRaisesRegex(r.Blocked,'concatenated'):r.hash_member(io.BytesIO(raw),len(raw))
 def test_member_size(self):
  with self.assertRaisesRegex(r.Blocked,'truncated_export'):r.hash_member(io.BytesIO(b'a'),2)
 def test_backup_exact_source(self):self.assertEqual(r.digest(r.BACKUP_SOURCE.encode()),r.BACKUP_SHA)
 def test_backup_bash_syntax(self):
  q=subprocess.run(['bash','-n'],input=r.BACKUP_SOURCE.encode(),capture_output=True);self.assertEqual(q.returncode,0)
 def test_export_no_extraction_calls(self):
  code=source.read_text();self.assertNotIn('.extractall(',code);self.assertNotIn('.extract(',code)
 def test_no_deployment_or_destructive_commands(self):
  code=source.read_text();self.assertNotIn("'docker','run'",code);self.assertNotIn("'docker','load'",code);self.assertNotIn("'prune'",code)

class TransactionTests(unittest.TestCase):
 def setUp(self):
  self.temp=tempfile.TemporaryDirectory();self.root=Path(self.temp.name);self.stack=[]
  for name,path in [('ARCHIVES','backups'),('PROOF','state/proof.json'),('BACKUP','sbin/backup'),('PLAN','etc/plan'),('CLIENT_POLICY','etc/client'),('PUBLIC','etc/nginx')]:
   p=self.root/path;p.parent.mkdir(exist_ok=True,parents=True)
   if name=='ARCHIVES':p.mkdir()
   self.patch(name,p)
  r.PLAN.write_bytes(b'plan');r.CLIENT_POLICY.write_bytes(b'client');r.PUBLIC.write_bytes(b'public');r.BACKUP.write_bytes(b'old helper');r.BACKUP.chmod(0o755)
  self.before={'runtime':{'synthetic':'unchanged'},'plan':b'plan','client_policy':b'client','public':b'public','helper':b'old helper','helper_mode':0o755}
  self.patch('preflight',lambda:copy.deepcopy(self.before));self.patch('verify_loaded_image',lambda:{'verified':'synthetic'})
  self.patch('runtime_snapshot',lambda:self.before['runtime']);self.patch('local_health',lambda:None)
  self.patch('run',lambda *a,**kw:b'')
  self.patch('subprocess.run',None) if False else None
 def patch(self,name,value):
  p=patch.object(r,name,value);p.start();self.stack.append(p)
 def tearDown(self):
  for p in reversed(self.stack):p.stop()
  self.temp.cleanup()
 def test_success_leaves_pause_and_runtime_unchanged(self):
  with patch.object(r.subprocess,'run',return_value=types.SimpleNamespace(returncode=0,stdout=b'private diagnostic',stderr=b'')),patch.object(r.shutil,'disk_usage',return_value=types.SimpleNamespace(free=5*r.GIB)):
   r.repair()
  self.assertEqual(r.BACKUP.read_bytes(),r.BACKUP_SOURCE.encode());self.assertEqual(r.PLAN.read_bytes(),b'plan')
  self.assertFalse(json.loads(r.PROOF.read_text())['policy_rearmed']);self.assertFalse(json.loads(r.PROOF.read_text())['full_restore_tested'])
  self.assertEqual(next(r.ARCHIVES.glob('e394_*')).joinpath('qa-backup-before.sh').read_bytes(),b'old helper')
 def test_backup_failure_restores_original_helper(self):
  with patch.object(r.subprocess,'run',return_value=types.SimpleNamespace(returncode=1,stdout=b'',stderr=b'private secret')):
   with self.assertRaisesRegex(r.Blocked,'backup_check_failed'):r.repair()
  self.assertEqual(r.BACKUP.read_bytes(),b'old helper');self.assertFalse(r.PROOF.exists());self.assertEqual(r.PLAN.read_bytes(),b'plan')
 def test_capacity_failure_restores_original(self):
  with patch.object(r.subprocess,'run',return_value=types.SimpleNamespace(returncode=0,stdout=b'',stderr=b'')),patch.object(r.shutil,'disk_usage',return_value=types.SimpleNamespace(free=4*r.GIB-1)):
   with self.assertRaisesRegex(r.Blocked,'reserve_breached'):r.repair()
  self.assertEqual(r.BACKUP.read_bytes(),b'old helper');self.assertFalse(r.PROOF.exists())
 def test_bad_image_prevents_any_repair(self):
  self.patch('verify_loaded_image',lambda:(_ for _ in ()).throw(r.Blocked('config_mismatch')))
  with self.assertRaisesRegex(r.Blocked,'config_mismatch'):r.repair()
  self.assertEqual(r.BACKUP.read_bytes(),b'old helper');self.assertEqual(list(r.ARCHIVES.iterdir()),[])
 def test_config_changed_aborts(self):
  self.patch('runtime_snapshot',lambda:{'changed':True})
  with self.assertRaisesRegex(r.Blocked,'state_changed'):r.repair()
  self.assertEqual(r.BACKUP.read_bytes(),b'old helper')
 def test_unsafe_path_is_rejected(self):
  bad=self.root/'link';bad.symlink_to(r.BACKUP)
  with self.assertRaisesRegex(r.Blocked,'unsafe'):r.secure(bad)
 def test_private_failure_not_returned_in_exception(self):
  with patch.object(r.subprocess,'run',return_value=types.SimpleNamespace(returncode=1,stdout=b'',stderr=b'private_secret')):
   with self.assertRaises(r.Blocked) as ctx:r.repair()
  self.assertNotIn('private_secret',str(ctx.exception))

if __name__=='__main__':unittest.main(verbosity=2)
