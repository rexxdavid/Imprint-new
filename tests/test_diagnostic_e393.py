import contextlib
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch

p=Path(__file__).with_name('check-release-state-e393.py')
if not p.is_file():p=Path(__file__).resolve().parents[1]/'scripts'/'check-release-state-e393.py'
spec=importlib.util.spec_from_file_location('diagnostic',p)
d=importlib.util.module_from_spec(spec);spec.loader.exec_module(d)
SECRET='SENTINEL_PRIVATE_VALUE_NEVER_DISPLAY'
ID='sha256:'+'b'*64
TAG='imprint-staging:'+'a'*40

class DiagnosticTests(unittest.TestCase):
    def fake(self,data,code=0):return SimpleNamespace(returncode=code,stdout=json.dumps(data),stderr=SECRET)
    def test_candidate_only_allowlisted_metadata(self):
        with patch.object(d.subprocess,'run',return_value=self.fake({'Id':'bad','image_id':ID,'image_size_bytes':123,'Env':[SECRET]})) as run:
            r=d.inspect_object('image','imprint-staging:'+d.CANDIDATE)
        self.assertEqual(r,{'inspection':'ok','image_id':ID,'image_size_bytes':123})
        self.assertNotIn(SECRET,json.dumps(r));self.assertNotIn('.Env',' '.join(run.call_args.args[0]))
    def test_runtime_no_full_inspection(self):
        with patch.object(d.subprocess,'run',return_value=self.fake({'image_tag':TAG,'image_id':ID,'running':True,'Password':SECRET})) as run:
            r=d.inspect_object('container','imprint-test-app')
        self.assertTrue(r['running']);self.assertEqual(r['image_tag'],TAG)
        self.assertIn('--format',run.call_args.args[0]);self.assertEqual(run.call_args.kwargs['env'],d.CLEAN_ENV)
        self.assertNotIn(SECRET,json.dumps(r))
    def test_missing_image_not_misreported_absent(self):
        with patch.object(d.subprocess,'run',return_value=self.fake({},1)):
            r=d.inspect_object('image','imprint-staging:'+d.CANDIDATE)
        self.assertIn('unavailable',r['inspection'])
    def test_unsafe_identity_redacted(self):
        self.assertEqual(d.safe_identity(SECRET,'image_id'),'unrecognized')
        self.assertEqual(d.safe_identity(SECRET,'image_tag'),'unrecognized')
        self.assertEqual(d.safe_identity(None,'image_id'),'unrecognized')
    def test_oversized_docker_output_withheld(self):
        with patch.object(d.subprocess,'run',return_value=SimpleNamespace(returncode=0,stdout=SECRET*500,stderr='')):
            r=d.inspect_object('image','x')
        self.assertNotIn(SECRET,json.dumps(r));self.assertIn('unavailable',r['inspection'])
    def test_policy_outputs_only_known_states_and_booleans(self):
        r=d.policy_summary({'mode':'paused','trial_sha':d.CANDIDATE,'last_failure':{'sha':d.CANDIDATE,'secret':SECRET},'environment':SECRET})
        self.assertEqual(r,{'mode':'paused','trial_matches_expected':True,'last_failure_matches_expected':True})
    def test_policy_unknown_state_is_redacted(self):
        r=d.policy_summary({'mode':SECRET,'trial_sha':SECRET,'last_failure':SECRET})
        self.assertEqual(r['mode'],'unrecognized');self.assertNotIn(SECRET,json.dumps(r))
    def test_exact_capacity_formula(self):
        with patch.object(d.shutil,'disk_usage',return_value=SimpleNamespace(free=5185351680)):
            r=d.storage_check()
        self.assertTrue(r['four_GiB_reserve_met']);self.assertFalse(r['full_download_gate_met'])
        self.assertEqual(r['current_full_download_required_bytes'],7407510824)
    def test_capacity_boundary(self):
        n=6*d.GIB+2*d.ARTIFACT_BYTES
        for free,ok in ((n-1,False),(n,True)):
            with patch.object(d.shutil,'disk_usage',return_value=SimpleNamespace(free=free)):
                self.assertEqual(d.storage_check()['full_download_gate_met'],ok)
    def test_read_only_policy_and_no_raw_fields(self):
        with tempfile.TemporaryDirectory() as t:
            p=Path(t)/'policy.json';p.write_text(json.dumps({'mode':'paused','trial_sha':d.CANDIDATE,'private':SECRET}));p.chmod(0o600)
            before=p.read_bytes()
            with patch.object(d,'POLICY',p):r=d.policy_check()
            self.assertEqual(p.read_bytes(),before);self.assertNotIn(SECRET,json.dumps(r))
    def test_symlink_policy_not_opened(self):
        with tempfile.TemporaryDirectory() as t:
            p=Path(t)/'policy';target=Path(t)/'private';target.write_text(SECRET);p.symlink_to(target)
            with patch.object(d,'POLICY',p):r=d.policy_check()
            self.assertIn('not opened',r['inspection'])
    def test_writable_policy_refused(self):
        with tempfile.TemporaryDirectory() as t:
            p=Path(t)/'policy';p.write_text(SECRET);p.chmod(0o666)
            with patch.object(d,'POLICY',p):r=d.policy_check()
            self.assertIn('not opened',r['inspection'])
    def test_backup_not_executed_unknown_source(self):
        with tempfile.TemporaryDirectory() as t:
            p=Path(t)/'backup';p.write_text('#!/bin/sh\necho '+SECRET+'\n');p.chmod(0o755)
            with patch.object(d,'BACKUP',p),patch.object(d.subprocess,'run') as run:r=d.backup_helper_check()
            run.assert_not_called();self.assertFalse(r['matches_reviewed_backup_source'])
            self.assertFalse(r['backup_executed']);self.assertNotIn(SECRET,json.dumps(r))
    def test_backup_reviewed_source_syntax_only(self):
        with tempfile.TemporaryDirectory() as t:
            p=Path(t)/'backup';raw=b'#!/bin/sh\ntrue\n';p.write_bytes(raw);p.chmod(0o755)
            blob=d.hashlib.sha1(b'blob '+str(len(raw)).encode()+b'\0'+raw).hexdigest()
            with patch.object(d,'BACKUP',p),patch.object(d,'EXPECTED_BACKUP_BLOB',blob),patch.object(d.subprocess,'run',return_value=SimpleNamespace(returncode=0)) as run:
                r=d.backup_helper_check()
            self.assertEqual(run.call_args.args[0],['/bin/bash','--noprofile','--norc','-n',str(p)])
            self.assertTrue(r['syntax_valid']);self.assertFalse(r['backup_executed'])
    def test_one_unavailable_check_does_not_stop_others_or_leak(self):
        out=io.StringIO()
        with patch.object(d.os,'geteuid',return_value=0),patch.object(d,'storage_check',side_effect=OSError(SECRET)),patch.object(d,'inspect_object',return_value={'inspection':'ok'}),patch.object(d,'policy_check',return_value={'mode':'paused'}),patch.object(d,'backup_helper_check',return_value={'backup_executed':False}),contextlib.redirect_stdout(out):
            d.main()
        lines=[json.loads(x) for x in out.getvalue().splitlines()]
        self.assertEqual(len(lines),8);self.assertEqual(lines[-1]['event'],'diagnostic_complete')
        self.assertNotIn(SECRET,out.getvalue());self.assertFalse(lines[-1]['release_retried'])
    def test_non_admin_does_not_run(self):
        with patch.object(d.os,'geteuid',return_value=1000),patch.object(d,'inspect_object') as run:
            with self.assertRaises(SystemExit):d.main()
        run.assert_not_called()

if __name__=='__main__':unittest.main(verbosity=2)
