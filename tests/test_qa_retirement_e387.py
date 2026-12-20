import copy
import contextlib
import hashlib
import tarfile
import importlib.util
import io
import pathlib
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = pathlib.Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('retirement', ROOT / 'deploy/retire-two-qa-e387.py')
m = importlib.util.module_from_spec(spec); sys.modules[spec.name] = m; spec.loader.exec_module(m)


def fixture():
    t=m.TARGETS[0]; cid=t.container_prefix+'0'*(64-len(t.container_prefix)); iid='sha256:'+t.image_prefix+'0'*(64-len(t.image_prefix))
    c={'Name':'/'+t.name,'Id':cid,'Image':iid,'SizeRw':100,
       'Config':{'Image':t.tag,'Env':['DATABASE_URL=postgres://fake:fake@imprint-qa-db/imprint_qa','IMPRINT_REQUIRE_DATABASE=1'], 'Volumes':None},
       'State':{'Status':'exited','Running':False,'Paused':False,'Restarting':False},
       'HostConfig':{'NetworkMode':'imprint-qa','PortBindings':{'3000/tcp':[{'HostIp':'127.0.0.1','HostPort':'3002'}]}},
       'Mounts':[], 'NetworkSettings':{'Networks':{'imprint-qa':{}}}}
    im={'Id':iid,'RepoTags':[t.tag]}
    return t,c,im,{'containers':{t.name:c},'images':{iid:im},'volumes':[]}

class Guards(unittest.TestCase):
    def test_exact_target(self):
        t,c,im,data=fixture(); self.assertEqual(m.validate_target(t,data),(c,im))
    def test_target_guards(self):
        changes=[('Name','/another'),('Id','f'*64),('Image','sha256:'+'f'*64),('SizeRw',-1),('SizeRw',m.MAX_CHANGED_BYTES+1)]
        for k,v in changes:
            with self.subTest(k=k,v=v):
                t,c,im,data=fixture();c[k]=v
                with self.assertRaises(m.Blocked):m.validate_target(t,data)
    def test_state_guards(self):
        for k,v in [('Status','running'),('Running',True),('Paused',True),('Restarting',True)]:
            with self.subTest(k=k):
                t,c,im,data=fixture();c['State'][k]=v
                with self.assertRaises(m.Blocked):m.validate_target(t,data)
    def test_mount_and_privilege_guards(self):
        for k,v in [('Binds',['/x:/x']),('Mounts',[{}]),('VolumesFrom',['x']),('Tmpfs',{'/x':'rw'}),('Privileged',True),('PidMode','host'),('Devices',[{}]),('CapAdd',['ALL']),('NetworkMode','imprint-test')]:
            with self.subTest(k=k):
                t,c,im,data=fixture();c['HostConfig'][k]=v
                with self.assertRaises(m.Blocked):m.validate_target(t,data)
    def test_declared_volumes(self):
        t,c,im,data=fixture();c['Config']['Volumes']={'/data':{}}
        with self.assertRaises(m.Blocked):m.validate_target(t,data)
    def test_actual_mounts(self):
        t,c,im,data=fixture();c['Mounts']=[{'Type':'volume'}]
        with self.assertRaises(m.Blocked):m.validate_target(t,data)
    def test_extra_network(self):
        t,c,im,data=fixture();c['NetworkSettings']['Networks']['imprint-test']={}
        with self.assertRaises(m.Blocked):m.validate_target(t,data)
    def test_public_port_rejected(self):
        t,c,im,data=fixture();c['HostConfig']['PortBindings']['3000/tcp'][0]['HostIp']='0.0.0.0'
        with self.assertRaises(m.Blocked):m.validate_target(t,data)
    def test_additional_image_tag(self):
        t,c,im,data=fixture();im['RepoTags'].append('other:latest')
        with self.assertRaises(m.Blocked):m.validate_target(t,data)
    def test_other_reference(self):
        t,c,im,data=fixture();data['containers']['protected']=dict(c,Id='a'*64)
        with self.assertRaises(m.Blocked):m.validate_target(t,data)
    def test_missing_target(self):
        t,c,im,data=fixture();data['containers']={}
        with self.assertRaises(m.Blocked):m.validate_target(t,data)
    def test_environment_exact_duplicate(self):
        t,c,im,data=fixture();c['Config']['Env']*=2;m.validate_target(t,data)
    def test_environment_wrong_database(self):
        for value in ['postgres://x:y@imprint-test-db/imprint_test','postgres://x:y@imprint-qa-db/imprint_qa?host=evil','postgres://x:y@imprint-qa-db:5555/imprint_qa']:
            with self.subTest(value=value):
                with self.assertRaises(m.Blocked):m.validate_environment(['IMPRINT_REQUIRE_DATABASE=1','DATABASE_URL='+value])
    def test_environment_conflict_redacted(self):
        secret='should_never_be_printed'
        with self.assertRaises(m.Blocked) as cm:m.validate_environment(['KEY='+secret,'KEY=different'])
        self.assertNotIn(secret,str(cm.exception))
    def test_missing_database(self):
        with self.assertRaises(m.Blocked):m.validate_environment(['IMPRINT_REQUIRE_DATABASE=1'])
    def test_bad_environment(self):
        for env in [None,['x'],['x=bad\nsecret']]:
            with self.subTest(env=env),self.assertRaises(m.Blocked):m.validate_environment(env)
    def test_runtime_diff(self):
        self.assertEqual(m.changes(b'C /app\nA /app/history\nD /app/old\n'),{'app':'C','app/history':'A','app/old':'D'})
    def test_root_diff(self):
        self.assertEqual(m.changes(b'C /\n'),{'.':'C'})
    def test_unknown_diff(self):
        for diff in [b'A /etc/passwd\n',b'A /var/lib/postgresql/x\n',b'A /mnt/data\n',b'D /root\n',b'A /home/other\n']:
            with self.subTest(diff=diff),self.assertRaises(m.Blocked):m.changes(diff)
    def test_invalid_diff(self):
        for diff in [b'X /app/x',b'A ../app/x',b'A /app/../secret',b'A /app/x\nC /app/x']:
            with self.subTest(diff=diff),self.assertRaises(m.Blocked):m.changes(diff)
    def test_safe_path_rejects(self):
        for name in ['/etc/passwd','../x','app/../../x','app\nsecret','app\x00x']:
            with self.subTest(name=name),self.assertRaises(m.Blocked):m.safe_path(name)
    def test_add_directory_descendants(self):
        self.assertTrue(m.selection('app/new/a',{'app/new':'A'}))
        self.assertFalse(m.selection('app/newish/a',{'app/new':'A'}))
    def test_modified_parent_not_whole_tree(self):
        self.assertFalse(m.selection('app/base',{'app':'C'}))
        self.assertTrue(m.selection('app',{'app':'C'}))
    def test_deletion_not_copied(self):
        self.assertFalse(m.selection('app/old',{'app/old':'D'}))
    def test_preservation_no_changes(self):
        t,c,im,data=fixture();m.preserved(data,copy.deepcopy(data))
    def test_preservation_removal_only(self):
        t,c,im,data=fixture(); m.preserved(data,{'containers':{},'images':{},'volumes':[]},[t.name],[c['Image']])
    def test_preservation_unknown_addition(self):
        t,c,im,data=fixture();after=copy.deepcopy(data);after['containers']['unknown']=c
        with self.assertRaises(m.Blocked):m.preserved(data,after)
    def test_preservation_config_change(self):
        t,c,im,data=fixture();after=copy.deepcopy(data);after['containers'][t.name]['Config']['Env'].append('EXTRA=secret')
        with self.assertRaises(m.Blocked):m.preserved(data,after)
    def test_preservation_volume_change(self):
        t,c,im,data=fixture();after=copy.deepcopy(data);after['volumes']=['lost']
        with self.assertRaises(m.Blocked):m.preserved(data,after)
    def test_policy_refusal(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=pathlib.Path(tmp)/'policy'
            with patch.object(m,'POLICIES',(p,)):
                m.policies_disabled();p.write_text('disabled')
                with self.assertRaises(m.Blocked):m.policies_disabled()
    def test_image_other_reference_after_removal(self):
        t,c,im,data=fixture();after=copy.deepcopy(data);after['images'][c['Image']]['RepoTags'].append('new:tag')
        with self.assertRaises(m.Blocked):m.preserved(data,after)
    def test_source_forbidden_writes_absent(self):
        text=(ROOT/'deploy/retire-two-qa-e387.py').read_text()
        self.assertNotIn("docker('system', 'prune'",text)
        self.assertNotIn("docker('container', 'stop'",text)
        self.assertNotIn("docker('volume', 'rm'",text)
        self.assertIn("docker('image', 'rm', '--no-prune', c['Image']",text)
        self.assertIn("--apply-approved-e385",text)



def tar_bytes(entries):
    b=io.BytesIO()
    with tarfile.open(fileobj=b,mode='w',format=tarfile.PAX_FORMAT) as out:
        for name,kind,value in entries:
            t=tarfile.TarInfo(name); t.mode=0o640;t.uid=1000;t.gid=1000;t.mtime=123.125
            if kind=='file':t.size=len(value);out.addfile(t,io.BytesIO(value))
            elif kind=='dir':t.type=tarfile.DIRTYPE;out.addfile(t)
            elif kind=='hard':t.type=tarfile.LNKTYPE;t.linkname=value;out.addfile(t)
            elif kind=='sym':t.type=tarfile.SYMTYPE;t.linkname=value;out.addfile(t)
            else:
                t.type={'fifo':tarfile.FIFOTYPE,'char':tarfile.CHRTYPE,'block':tarfile.BLKTYPE,'unknown':b'Z'}[kind]
                out.addfile(t)
    return b.getvalue()

class ArchiveTypes(unittest.TestCase):
    def archive(self,entries,diff,second=None):
        temp=tempfile.TemporaryDirectory();self.addCleanup(temp.cleanup)
        path=pathlib.Path(temp.name)/'changed.tar.gz'
        streams=iter([tar_bytes(entries),tar_bytes(entries if second is None else second)])
        @contextlib.contextmanager
        def stream(_):
            with tarfile.open(fileobj=io.BytesIO(next(streams)),mode='r|') as source:yield source
        with patch.object(m,'export_stream',stream),patch.object(m,'check_reserve'):
            report=m.archive_changes('synthetic',diff,path)
        return path,report
    def assert_block(self,entries,diff,reason,second=None):
        with self.assertRaises(m.Blocked) as cm:self.archive(entries,diff,second)
        self.assertEqual(str(cm.exception),reason)
        self.assertNotIn('private-secret',str(cm.exception))
    def test_regular_directory_symlink_deletion(self):
        p,r=self.archive([('app','dir',None),('app/data','file',b'private-secret'),('app/link','sym','/app/data')],{'app':'C','app/data':'A','app/link':'A','app/old':'D'})
        self.assertEqual(r['deleted_entries_recorded'],1);self.assertEqual(r['hardlinks_preserved'],0)
        with tarfile.open(p) as z:self.assertEqual(z.extractfile('app/data').read(),b'private-secret')
    def test_hardlink_backward(self):
        p,r=self.archive([('app/data','file',b'history'),('app/link','hard','app/data')],{'app/data':'A','app/link':'A'})
        with tarfile.open(p) as z:
            self.assertTrue(z.getmember('app/link').islnk());self.assertEqual(z.extractfile('app/link').read(),b'history')
        self.assertEqual(r['hardlinks_preserved'],1)
    def test_hardlink_forward(self):
        p,r=self.archive([('app/link','hard','app/data'),('app/data','file',b'history')],{'app/data':'A','app/link':'A'})
        with tarfile.open(p) as z:
            self.assertLess(z.getnames().index('app/data'),z.getnames().index('app/link'))
            self.assertEqual(z.extractfile('app/link').read(),b'history')
    def test_unchanged_regular_dependency_is_saved(self):
        p,r=self.archive([('app/base','file',b'old data'),('app/new','hard','app/base')],{'app/new':'A'})
        self.assertEqual(r['supporting_regular_dependencies'],1)
        with tarfile.open(p) as z:self.assertEqual(z.extractfile('app/new').read(),b'old data')
    def test_chain_with_unselected_intermediate(self):
        p,r=self.archive([('app/c','hard','app/b'),('app/b','hard','app/a'),('app/a','file',b'chain')],{'app/c':'A'})
        with tarfile.open(p) as z:
            self.assertEqual(z.getnames(),['app/a','app/c']);self.assertEqual(z.getmember('app/c').linkname,'app/a')
        import json
        links=json.loads(p.with_suffix('.links.json').read_text())
        self.assertEqual(links['links'][0]['original_target'],'app/b')
    def test_multiple_links_share_one_payload(self):
        p,r=self.archive([('app/a','file',b'1234'),('app/b','hard','app/a'),('app/c','hard','app/a')],{'app/b':'A','app/c':'A'})
        self.assertEqual(r['payload_bytes'],4);self.assertEqual(r['hardlinks_preserved'],2)
    def test_dot_prefixed_hardlink_path(self):
        p,r=self.archive([('./app/a','file',b'ok'),('./app/b','hard','./app/a')],{'app/b':'A'})
        with tarfile.open(p) as z:self.assertEqual(z.extractfile('app/b').read(),b'ok')
    def test_empty_hardlinked_file(self):
        p,r=self.archive([('app/a','file',b''),('app/b','hard','app/a')],{'app/b':'A'})
        self.assertEqual(r['payload_bytes'],0)
        with tarfile.open(p) as z:self.assertEqual(z.extractfile('app/b').read(),b'')
    def test_metadata_preserved(self):
        p,r=self.archive([('app/a','file',b'x'),('app/b','hard','app/a')],{'app/b':'A'})
        with tarfile.open(p) as z:
            t=z.getmember('app/b');self.assertEqual((t.mode,t.uid,t.gid,t.mtime),(0o640,1000,1000,123.125))
    def test_fifo_remains_blocked_with_type_not_path(self):
        self.assert_block([('app/private-secret','fifo',None)],{'app/private-secret':'A'},'unsupported_changed_file_type_fifo')
    def test_device_nodes_remain_blocked(self):
        for kind,reason in [('char','character_device'),('block','block_device'),('unknown','unknown')]:
            with self.subTest(kind=kind):self.assert_block([('app/private-secret',kind,None)],{'app/private-secret':'A'},'unsupported_changed_file_type_'+reason)
    def test_unselected_special_node_is_not_archived(self):
        p,r=self.archive([('dev/device','char',None),('app/a','file',b'x')],{'app/a':'A'})
        with tarfile.open(p) as z:self.assertEqual(z.getnames(),['app/a'])
    def test_missing_link_target(self):
        self.assert_block([('app/a','hard','app/missing')],{'app/a':'A'},'missing_changed_hardlink_target')
    def test_cycle_link_target(self):
        self.assert_block([('app/a','hard','app/b'),('app/b','hard','app/a')],{'app/a':'A'},'cyclic_changed_hardlink')
    def test_self_link_target(self):
        self.assert_block([('app/a','hard','app/a')],{'app/a':'A'},'cyclic_changed_hardlink')
    def test_link_to_symlink_is_rejected(self):
        self.assert_block([('app/a','sym','/etc/shadow'),('app/b','hard','app/a')],{'app/b':'A'},'changed_hardlink_target_not_regular')
    def test_link_to_directory_is_rejected(self):
        self.assert_block([('app/a','dir',None),('app/b','hard','app/a')],{'app/b':'A'},'changed_hardlink_target_not_regular')
    def test_link_outside_allowed_runtime_roots_is_rejected(self):
        self.assert_block([('etc/private-secret','file',b'secret'),('app/a','hard','etc/private-secret')],{'app/a':'A'},'changed_hardlink_target_outside_scope')
    def test_link_absolute_and_parent_paths_are_rejected(self):
        for target in ['/app/a','../app/a','app/../private-secret']:
            with self.subTest(target=target):self.assert_block([('app/b','hard',target)],{'app/b':'A'},'unsafe_archive_path')
    def test_duplicate_export_names_are_rejected(self):
        self.assert_block([('app/a','file',b'x'),('app/a','file',b'y')],{'app/a':'A'},'duplicate_export_member')
    def test_change_between_passes_rejected(self):
        self.assert_block([('app/a','file',b'x')],{'app/a':'A'},'filesystem_changed_between_exports',second=[('app/a','file',b'changed')])
    def test_omitted_member_second_pass_rejected(self):
        self.assert_block([('app/a','file',b'x'),('app/b','file',b'y')],{'app/a':'A'},'filesystem_changed_between_exports',second=[('app/a','file',b'x')])
    def test_missing_changed_file_rejected(self):
        self.assert_block([('app/a','file',b'x')],{'app/b':'A'},'changed_file_not_archived')
    def test_total_archive_payload_bound_includes_dependency(self):
        with patch.object(m,'MAX_CHANGED_BYTES',3):
            self.assert_block([('app/a','file',b'1234'),('app/b','hard','app/a')],{'app/b':'A'},'changed_hardlink_target_too_large')
    def test_chain_depth_bound(self):
        with patch.object(m,'MAX_LINK_DEPTH',2):
            self.assert_block([('app/a','hard','app/b'),('app/b','hard','app/c'),('app/c','file',b'x')],{'app/a':'A'},'changed_hardlink_chain_too_deep')
    def test_header_pax_is_copied_not_mutated(self):
        h=tarfile.TarInfo('./app/link');h.type=tarfile.LNKTYPE;h.linkname='./app/data';h.pax_headers={'path':'./app/link','linkpath':'./app/data','SCHILY.xattr.user.note':'private-secret'}
        o=m.saved_header(h,'app/link','app/data')
        self.assertEqual(h.pax_headers['path'],'./app/link');self.assertEqual(h.linkname,'./app/data')
        self.assertEqual(o.pax_headers['linkpath'],'app/data');self.assertEqual(o.pax_headers['SCHILY.xattr.user.note'],'private-secret')
    def test_permission_and_sidecar(self):
        p,r=self.archive([('app/a','file',b'x'),('app/b','hard','app/a')],{'app/b':'A'})
        self.assertEqual(p.stat().st_mode&0o777,0o600)
        self.assertEqual(p.with_suffix('.links.json').stat().st_mode&0o777,0o600)
    def test_root_directory_diff(self):
        p,r=self.archive([('.','dir',None),('app/a','file',b'x')],{'.':'C','app/a':'A'})
        self.assertEqual(r['archived_entries'],2)
    def test_guard_functions_identical_to_reviewed_original(self):
        import ast
        original=ast.parse((ROOT/'deploy/retire-two-qa-e386.py').read_text())
        updated=ast.parse((ROOT/'deploy/retire-two-qa-e387.py').read_text())
        old={n.name:ast.dump(n) for n in original.body if isinstance(n,(ast.FunctionDef,ast.ClassDef))}
        new={n.name:ast.dump(n) for n in updated.body if isinstance(n,(ast.FunctionDef,ast.ClassDef))}
        for name in ['validate_target','validate_environment','policies_disabled','healthy','preserved','changes','selection','main','capture_logs']:
            with self.subTest(name=name):self.assertEqual(old[name],new[name])

if __name__=='__main__':unittest.main()

