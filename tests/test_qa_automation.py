import copy
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch
import zipfile

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('broker', ROOT / 'deploy/qa-release-controller.py')
b = importlib.util.module_from_spec(spec)
spec.loader.exec_module(b)
A, B = 'a' * 40, 'b' * 40
ENV = ['DATABASE_URL=postgresql://u:p@imprint-qa-db/imprint_qa',
       'DATABASE_URL_UNPOOLED=postgresql://u:p@imprint-qa-db/imprint_qa']

def valid_run(id=1, **changes):
    r = dict(id=id, run_attempt=1, head_sha=B, head_branch=b.BRANCH,
             head_repository={'full_name': b.REPO}, event='push',
             path='.github/workflows/independent-ci.yml', status='completed', conclusion='success')
    r.update(changes)
    return r

class ValidationTests(unittest.TestCase):
    def test_valid_environment(self):
        self.assertEqual(b.validate_environment(ENV), ENV)
    def test_wrong_database_host(self):
        with self.assertRaises(b.Blocked): b.validate_environment([x.replace('imprint-qa-db', 'imprint-test-db') for x in ENV])
    def test_wrong_database_name(self):
        with self.assertRaises(b.Blocked): b.validate_environment([x.replace('/imprint_qa', '/imprint_test') for x in ENV])
    def test_database_query_host_override(self):
        with self.assertRaises(b.Blocked): b.validate_environment([x + '?host=evil' for x in ENV])
    def test_newline_environment(self):
        with self.assertRaises(b.Blocked): b.validate_environment(ENV + ['EVIL=a\nB=c'])
    def test_duplicate_environment(self):
        with self.assertRaises(b.Blocked): b.validate_environment(ENV + [ENV[0]])
    def test_conflicting_namespace(self):
        with self.assertRaises(b.Blocked): b.validate_environment(ENV + ['IMPRINT_DATABASE_URL=postgresql://bad'])
    def test_invalid_token_envelopes(self):
        for token in ('x', 'valid_length\nheader', 'a'*4097, None):
            with self.subTest(token_type=type(token).__name__), self.assertRaises(b.Blocked): b.GitHub(token)
    def test_successful_trusted_run(self):
        self.assertEqual(b.latest_run({'workflow_runs':[valid_run()]}, B, 'independent-ci.yml')['id'], 1)
    def test_later_failure_overrides_old_success(self):
        with self.assertRaises(b.Blocked): b.latest_run({'workflow_runs':[valid_run(), valid_run(2, conclusion='failure')]}, B, 'independent-ci.yml')
    def test_in_progress_is_not_pass(self):
        with self.assertRaises(b.Blocked): b.latest_run({'workflow_runs':[valid_run(status='in_progress', conclusion=None)]}, B, 'independent-ci.yml')
    def test_fork_rejected(self):
        with self.assertRaises(b.Blocked): b.latest_run({'workflow_runs':[valid_run(head_repository={'full_name':'attacker/Imprint-new'})]}, B, 'independent-ci.yml')
    def test_pr_event_rejected(self):
        with self.assertRaises(b.Blocked): b.latest_run({'workflow_runs':[valid_run(event='pull_request')]}, B, 'independent-ci.yml')
    def test_wrong_workflow_rejected(self):
        with self.assertRaises(b.Blocked): b.latest_run({'workflow_runs':[valid_run(path='.github/workflows/fake.yml')]}, B, 'independent-ci.yml')
    def test_truncated_tree_rejected(self):
        with self.assertRaises(b.Blocked): b.migration_fingerprint({'truncated':True, 'tree':[]})
    def test_migration_fingerprint(self):
        self.assertEqual(b.migration_fingerprint({'truncated':False, 'tree':[
            {'path':'README.md','sha':'x'}, {'path':'migrations/a.sql','sha':'y'},
            {'path':'scripts/migrate.mjs','sha':'z'}]}), [('migrations/a.sql','y'),('scripts/migrate.mjs','z')])
    def test_gate_rejects_untrusted_commands(self):
        commands = ['', 'id', 'preflight; id', 'status extra', 'release main',
                    'release '+B+';id', 'release '+B+'\nstatus', 'stage ../../etc 123 1',
                    'release '+B+' '+A, 'sudo bash', 'activate']
        for command in commands:
            with self.subTest(command=command):
                p = subprocess.run(['bash', str(ROOT/'deploy/qa-ssh-gate-v3.sh')],
                    env={'SSH_ORIGINAL_COMMAND':command, 'PATH':'/usr/bin:/bin'}, capture_output=True)
                self.assertNotEqual(p.returncode, 0)
                self.assertIn(b'allowlist', p.stderr)
    def test_shell_syntax(self):
        for path in (ROOT/'deploy').glob('*.sh'):
            subprocess.run(['bash','-n',str(path)],check=True)

class ArchiveTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
    def tearDown(self): self.tmp.cleanup()
    def zip(self, checksum=None, extra=None):
        payload = b'synthetic image bytes'
        archive = self.root/'input.zip'
        with zipfile.ZipFile(archive,'w') as z:
            z.writestr('imprint-image.tar.gz',payload)
            z.writestr('imprint-image.tar.gz.sha256',checksum or hashlib.sha256(payload).hexdigest()+'  imprint-image.tar.gz\n')
            if extra: z.writestr(extra, b'bad')
        out=self.root/'out';out.mkdir()
        return archive,out
    def test_valid_zip(self):
        a,o=self.zip(); self.assertEqual(b.unpack(a,o).read_bytes(),b'synthetic image bytes')
    def test_bad_checksum(self):
        a,o=self.zip('0'*64+'  imprint-image.tar.gz\n')
        with self.assertRaises(b.Blocked): b.unpack(a,o)
    def test_zip_path_traversal(self):
        a,o=self.zip(extra='../evil')
        with self.assertRaises(b.Blocked): b.unpack(a,o)
        self.assertFalse((self.root/'evil').exists())
    def test_zip_unexpected_files(self):
        a,o=self.zip(extra='script.sh')
        with self.assertRaises(b.Blocked): b.unpack(a,o)
    def tar(self, tags=None, member=None):
        path=self.root/'image.gz'
        with tarfile.open(path,'w:gz') as t:
            payload=json.dumps([{'RepoTags':tags or ['imprint-staging:'+B]}]).encode()
            info=tarfile.TarInfo('manifest.json');info.size=len(payload)
            t.addfile(info,io.BytesIO(payload))
            if member:
                info=tarfile.TarInfo(member);info.size=1;t.addfile(info,io.BytesIO(b'x'))
        return path
    def test_single_expected_image(self): b.validate_image_archive(self.tar(),B)
    def test_other_image_tag_rejected(self):
        with self.assertRaises(b.Blocked): b.validate_image_archive(self.tar(['imprint-client:latest']),B)
    def test_multiple_tags_rejected(self):
        with self.assertRaises(b.Blocked): b.validate_image_archive(self.tar(['imprint-staging:'+B,'imprint-client:latest']),B)
    def test_tar_traversal_rejected(self):
        with self.assertRaises(b.Blocked): b.validate_image_archive(self.tar(member='../escape'),B)

class ReleaseVerificationTests(unittest.TestCase):
    class API:
        def __init__(self):
            self.branch=B;self.comparison='ahead';self.changed_schema=False;self.expired=False;self.digest='sha256:'+'f'*64
        def get(self,path):
            if path.startswith('/branches/'): return {'commit':{'sha':self.branch}}
            if path.startswith('/compare/'): return {'status':self.comparison}
            if path.startswith('/git/trees/'):
                sha='changed' if self.changed_schema and B in path else 'unchanged'
                return {'truncated':False,'tree':[{'path':'migrations/001.sql','sha':sha}]}
            if '/workflows/' in path:
                wf=path.split('/workflows/')[1].split('/')[0]
                rid={'independent-ci.yml':1,'cloud-image.yml':2,'qa-automation-tests.yml':3}[wf]
                return {'workflow_runs':[valid_run(rid,path='.github/workflows/'+wf)]}
            if '/artifacts?' in path:
                return {'artifacts':[{'id':3,'name':'imprint-cloud-image-'+B,'expired':self.expired,
                    'size_in_bytes':100,'digest':self.digest,
                    'workflow_run':{'id':2,'head_sha':B,'head_branch':b.BRANCH}}]}
            raise AssertionError(path)
    def test_exact_release_verified(self):
        a,r=b.verify_release(self.API(),B,A);self.assertEqual((a['id'],r),(3,[1,2,3]))
    def test_stale_head_blocked(self):
        api=self.API();api.branch=A
        with self.assertRaises(b.Blocked): b.verify_release(api,B,A)
    def test_non_fast_forward_blocked(self):
        api=self.API();api.comparison='diverged'
        with self.assertRaises(b.Blocked): b.verify_release(api,B,A)
    def test_schema_change_blocked(self):
        api=self.API();api.changed_schema=True
        with self.assertRaises(b.Blocked): b.verify_release(api,B,A)
    def test_expired_artifact_blocked(self):
        api=self.API();api.expired=True
        with self.assertRaises(b.Blocked): b.verify_release(api,B,A)
    def test_missing_digest_blocked(self):
        api=self.API();api.digest=''
        with self.assertRaises(b.Blocked): b.verify_release(api,B,A)

class ReleaseControlTests(unittest.TestCase):
    def test_invalid_sha_never_reads_server(self):
        with patch.object(b, 'root_file') as check:
            with self.assertRaises(b.Blocked): b.release('main; id', 'synthetic_token')
            check.assert_not_called()

    def test_disabled_policy_never_reads_containers(self):
        with tempfile.TemporaryDirectory() as d:
            policy=Path(d)/'enabled';policy.write_text('disabled')
            with patch.object(b, 'ENABLED', policy), patch.object(b, 'root_file'), \
                 patch.object(b, 'state_snapshot') as snapshot:
                with self.assertRaises(b.Blocked): b.release(B, 'synthetic_token')
                snapshot.assert_not_called()

    def test_already_active_is_idempotent(self):
        with tempfile.TemporaryDirectory() as d:
            policy=Path(d)/'enabled';policy.write_text('qa-only')
            old={'Config':{'Image':'imprint-staging:'+B}}
            with patch.object(b, 'ENABLED', policy), patch.object(b, 'root_file'), \
                 patch.object(b, 'state_snapshot', return_value=(old, {})), \
                 patch.object(b, 'GitHub') as github, patch.object(b, 'audit') as audit:
                b.release(B, 'synthetic_token')
                github.assert_not_called()
                audit.assert_called_once_with('already_active', sha=B)

    def test_low_storage_never_downloads_or_activates(self):
        with tempfile.TemporaryDirectory() as d:
            policy=Path(d)/'enabled';policy.write_text('qa-only')
            old={'Config':{'Image':'imprint-staging:'+A}}
            usage=type('Usage', (), {'free':4*b.GIB})()
            with patch.object(b, 'ENABLED', policy), patch.object(b, 'root_file'), \
                 patch.object(b, 'state_snapshot', return_value=(old, {'Id':'client'})), \
                 patch.object(b, 'GitHub') as github, \
                 patch.object(b, 'verify_release', return_value=({'size_in_bytes':100},[1,2])), \
                 patch.object(b.shutil, 'disk_usage', return_value=usage), \
                 patch.object(b, 'activate') as activate:
                with self.assertRaises(b.Blocked): b.release(B, 'synthetic_token')
                github.return_value.download.assert_not_called()
                activate.assert_not_called()

class ActivationTests(unittest.TestCase):
    """Mocked container transitions, not a live Docker or database rollback test."""
    def simulate(self, failure=None):
        old={'Id':'old-container','Image':'old-image-id','Config':{'Image':'imprint-staging:'+A,'Env':ENV}}
        objects={b.APP:copy.deepcopy(old),b.CLIENT:{'Id':'client-container'}}
        events=[];calls=[]
        def fake_run(*args,**kw):
            calls.append(args)
            if args[0].endswith('imprint-qa-backup'):
                if failure=='backup': raise b.Blocked('Backup failed')
                return 'catalog verified'
            if args[:2]==('docker','stop'): return ''
            if args[:2]==('docker','rename'):
                objects[args[3]]=objects.pop(args[2]);return ''
            if args[:2]==('docker','run'):
                if failure=='create': raise b.Blocked('Create failed')
                objects[b.APP]={'Id':'new-container','Image':'new-image-id','Config':{'Image':'imprint-staging:'+B}}
                return 'new-container'
            if args[:2]==('docker','start'): return ''
            if args[:3]==('docker','image','inspect'): return 'new-image-id'
            raise AssertionError(args)
        def healthy():
            if failure=='health' and objects.get(b.APP,{}).get('Id')=='new-container':return False
            return True
        def probe(*args,**kw):
            return subprocess.CompletedProcess(args,0 if b.APP in objects else 1)
        with tempfile.TemporaryDirectory() as d, patch.object(b,'run',side_effect=fake_run), \
             patch.object(b,'inspect',side_effect=lambda n:copy.deepcopy(objects[n])), \
             patch.object(b,'root_file'), patch.object(b,'healthy_pair',side_effect=healthy), \
             patch.object(b,'audit',side_effect=lambda event,**kw:events.append(event)), \
             patch.object(b.time,'sleep'),patch.object(b.subprocess,'run',side_effect=probe):
            if failure:
                with self.assertRaises(b.Blocked): b.activate('imprint-staging:'+B,B,old,'client-container',Path(d))
            else: b.activate('imprint-staging:'+B,B,old,'client-container',Path(d))
        return objects,events,calls
    def test_successful_activation_preserves_old(self):
        objects,events,calls=self.simulate()
        self.assertEqual(objects[b.APP]['Id'],'new-container')
        self.assertIn('activated',events)
        self.assertTrue(any(x.get('Id')=='old-container' for x in objects.values()))
        self.assertFalse(any(c[:2]==('docker','rm') for c in calls))
    def test_backup_failure_does_not_stop_old(self):
        objects,events,calls=self.simulate('backup')
        self.assertEqual(objects[b.APP]['Id'],'old-container')
        self.assertFalse(any(c[:2]==('docker','stop') for c in calls))
    def test_create_failure_restores_old(self):
        objects,events,calls=self.simulate('create')
        self.assertEqual(objects[b.APP]['Id'],'old-container');self.assertIn('rolled_back',events)
    def test_health_failure_restores_old_and_keeps_failed(self):
        objects,events,calls=self.simulate('health')
        self.assertEqual(objects[b.APP]['Id'],'old-container');self.assertIn('rolled_back',events)
        self.assertTrue(any(k.startswith('imprint-qa-app-failed-') for k in objects))

class PolicyTests(unittest.TestCase):
    def test_absent_policy_is_disabled(self):
        with tempfile.TemporaryDirectory() as d, patch.object(b,'ENABLED',Path(d)/'absent'):
            self.assertFalse(b.policy_enabled())
    def test_file_exists_but_invalid_policy_is_disabled(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'enabled';p.write_text('disabled')
            with patch.object(b,'ENABLED',p), patch.object(b,'root_file'):
                self.assertFalse(b.policy_enabled())
    def test_exact_policy_and_permission_check_required(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'enabled';p.write_text('qa-only\n')
            with patch.object(b,'ENABLED',p), patch.object(b,'root_file') as check:
                self.assertTrue(b.policy_enabled());check.assert_called_once_with(p,0o600)

if __name__=='__main__':unittest.main(verbosity=2)
