import copy
import importlib.util
import io
import pathlib
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = pathlib.Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('retirement', ROOT / 'deploy/retire-two-qa-e386.py')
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
        text=(ROOT/'deploy/retire-two-qa-e386.py').read_text()
        self.assertNotIn("docker('system', 'prune'",text)
        self.assertNotIn("docker('container', 'stop'",text)
        self.assertNotIn("docker('volume', 'rm'",text)
        self.assertIn("docker('image', 'rm', '--no-prune', c['Image']",text)
        self.assertIn("--apply-approved-e385",text)

if __name__=='__main__':unittest.main()
