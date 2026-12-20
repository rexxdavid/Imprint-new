import copy, hashlib, importlib.util, json, os, stat, sys, tempfile, time, unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
ROOT=Path(__file__).resolve().parents[1]
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,path)
    m=importlib.util.module_from_spec(spec);sys.modules[name]=m;spec.loader.exec_module(m);return m
m=load('staged396',ROOT/'deploy/resume-staged-e396.py')
r=load('repair396tests',ROOT/'scripts/repair-helper-e394.py')
p=load('pair396tests',ROOT/'deploy/paired-release-e396.py')
i=load('install396tests',ROOT/'scripts/install-staged-e396.py')

class ProofTests(unittest.TestCase):
    def setUp(self):
        self.r=SimpleNamespace(**{k:getattr(r,k) for k in ('CANDIDATE','IMAGE','CONFIG','CI','ARTIFACT','BACKUP_SHA','BACKUP','PROOF','PLAN')})
        self.artifact={**r.ARTIFACT,'verified_run_attempts':[{'id':r.CI['run_id'],'attempt':1}], 'migration_names':['001_init.sql']}
        self.runs=[r.CI['run_id']]
        self.proof={'record':'E394','candidate_sha':r.CANDIDATE,'image_id':r.IMAGE,'config_sha256':r.CONFIG,
                    'platform':'linux/amd64','layers_verified':3,'build_source':r.CI,'artifact_reference':r.ARTIFACT,
                    'backup_helper_sha256':r.BACKUP_SHA,'qa_backup_catalogue_check_passed':True,'policy_rearmed':False}
        self.plan={'mode':'supervised','staged_resume':'E396','trial_sha':r.CANDIDATE,'last_failure':{'sha':r.CANDIDATE}}
        self.planraw=json.dumps(self.plan).encode();self.raw=json.dumps(self.proof).encode()
        self.binding={'qa_tag':'imprint-staging:'+'a'*40,'client_id':'synthetic'}
        self.auth={'version':1,'scope':'E396-one-use-cached-resume','candidate_sha':r.CANDIDATE,
                   'authorized_at':int(time.time()),'runtime_binding':self.binding,
                   'policy_sha256':hashlib.sha256(self.planraw).hexdigest(),
                   'proof_sha256':hashlib.sha256(self.raw).hexdigest()}
        self.r.read_private=lambda path,*args: self.planraw if path==r.PLAN else self.raw if path==r.PROOF else r.BACKUP_SOURCE.encode()
        self.r.verify_loaded_image=MagicMock(return_value={'candidate_sha':r.CANDIDATE,'image_id':r.IMAGE,'config_sha256':r.CONFIG})
        self.c=MagicMock();self.c.qa.verify_release.return_value=(copy.deepcopy(self.artifact),self.runs)
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.patches=[patch.object(m,'repair_module',return_value=self.r),patch.object(m,'private',side_effect=lambda _:self.auth),
                      patch.object(m,'capacity',return_value=5*1024**3),patch.object(m,'ATTEMPT',Path(self.tmp.name)/'attempt')]
        for x in self.patches:x.start();self.addCleanup(x.stop)
    def prepare(self):
        return m.prepare(self.c,self.plan,r.CANDIDATE,MagicMock(),self.artifact,self.runs,self.binding)
    def rejects(self,reason):
        with self.assertRaisesRegex(m.Blocked,reason):self.prepare()
    def test_valid_proof_rehashes_actual_image(self):
        result=self.prepare();self.r.verify_loaded_image.assert_called_once();self.assertEqual(result['proof_sha256'],self.auth['proof_sha256'])
    def test_modes_must_be_supervised_staged(self):
        for mode in ('paused','running','automatic','awaiting_confirmation'):
            self.plan['mode']=mode;self.rejects('not_the_paused_reviewed_candidate')
    def test_marker_required(self):
        self.plan.pop('staged_resume');self.rejects('not_the_paused_reviewed_candidate')
    def test_wrong_candidate(self):
        self.plan['trial_sha']='f'*40;self.rejects('not_the_paused_reviewed_candidate')
    def test_failure_candidate_must_match(self):
        self.plan['last_failure']['sha']='f'*40;self.rejects('not_the_paused_reviewed_candidate')
    def test_previous_attempt_blocks(self):
        m.ATTEMPT.write_text('{}');self.rejects('already_attempted')
    def test_attempt_symlink_blocks(self):
        m.ATTEMPT.symlink_to(Path(self.tmp.name)/'missing');self.rejects('already_attempted')
    def test_expired_future_and_boolean_authorizations(self):
        for stamp in (int(time.time())-m.MAX_AGE-1,int(time.time())+10,True,None):
            self.auth['authorized_at']=stamp;self.rejects('expired')
    def test_scope_must_match(self):
        self.auth['scope']='anything';self.rejects('expired')
    def test_runtime_binding_required(self):
        self.auth['runtime_binding']={};self.rejects('state_changed')
    def test_policy_hash_required(self):
        self.auth['policy_sha256']='0'*64;self.rejects('state_changed')
    def test_proof_hash_required(self):
        self.auth['proof_sha256']='0'*64;self.rejects('receipt_changed')
    def test_proof_fields_are_pinned(self):
        for field,value in [('candidate_sha','f'*40),('image_id','sha256:'+'f'*64),('config_sha256','f'*64),
                            ('platform','linux/arm64'),('layers_verified',True),('layers_verified',0),('build_source',{}),
                            ('artifact_reference',{}),('backup_helper_sha256','f'*64),('qa_backup_catalogue_check_passed',False),
                            ('policy_rearmed',True),('record','other')]:
            bad={**self.proof,field:value}
            with self.subTest(field=field),self.assertRaisesRegex(m.Blocked,'staged_proof'):
                m.validate_pinned_proof(self.r,bad,self.artifact,self.runs)
    def test_rebuilt_artifact_blocks(self):
        self.artifact['digest']='sha256:'+'f'*64;self.rejects('superseded')
    def test_rerun_build_blocks(self):
        self.artifact['verified_run_attempts'][0]['attempt']=2;self.rejects('superseded')
    def test_newer_provenance_during_hashing_blocks(self):
        self.c.qa.verify_release.return_value[0]['digest']='sha256:'+'f'*64;self.rejects('build_changed')
    def test_helper_mismatch_blocks(self):
        original=self.r.read_private
        self.r.read_private=lambda path,*args:b'bad' if path==r.BACKUP else original(path,*args)
        self.rejects('backup_helper_changed');self.r.verify_loaded_image.assert_not_called()
    def test_actual_hash_failure_blocks(self):
        self.r.verify_loaded_image.side_effect=r.Blocked('hash_failed')
        with self.assertRaisesRegex(r.Blocked,'hash_failed'):self.prepare()
    def test_changed_image_id_after_fresh_proof_blocks(self):
        self.r.verify_loaded_image.return_value['image_id']='sha256:'+'f'*64;self.rejects('fresh_staged')

class CapacityTests(unittest.TestCase):
    def setUp(self):
        self.c=MagicMock();self.c.qa.GIB=1024**3;self.c.run.return_value='100'
        self.c.qa.STATE=Path('/qa');self.c.STATE=Path('/client')
        self.c.qa.shutil.disk_usage.return_value=SimpleNamespace(free=8*1024**3)
    def test_budgets_both_databases_plus_original_reserve(self):
        needed=m.capacity(self.c);self.assertEqual(needed,4*1024**3+400+m.WORKING_MARGIN)
        self.assertEqual(self.c.run.call_count,2);self.assertEqual(self.c.qa.shutil.disk_usage.call_count,4)
    def test_low_capacity_fails_without_cleanup(self):
        self.c.qa.shutil.disk_usage.return_value.free=4*1024**3
        with self.assertRaisesRegex(m.Blocked,'reserve_insufficient'):m.capacity(self.c)
    def test_non_numeric_size_rejected(self):
        for raw in ('-1','100\nsecret','NaN','9'*17):
            self.c.run.return_value=raw
            with self.subTest(raw=raw),self.assertRaises(m.Blocked):m.capacity(self.c)

class AuthorizationTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup);self.root=Path(self.temp.name)
    def test_private_requires_mode600(self):
        f=self.root/'auth';f.write_text('{}');f.chmod(0o644)
        with self.assertRaises(m.Blocked):m.private(f)
        f.chmod(0o600);self.assertEqual(m.private(f),{})
    def test_private_rejects_symlink_and_oversize(self):
        f=self.root/'auth';f.write_text('{}');f.chmod(0o600);link=self.root/'link';link.symlink_to(f)
        with self.assertRaises(m.Blocked):m.private(link)
        f.write_text('x'*32769)
        with self.assertRaises(m.Blocked):m.private(f)
    def test_consume_is_one_use_and_private(self):
        target=self.root/'attempt';auth={'candidate_sha':'a'*40};prepared={'auth':auth,'proof_sha256':'b'*64}
        with patch.object(m,'ATTEMPT',target),patch.object(m,'private',return_value=auth):
            m.consume(prepared,{'run_id':123,'run_attempt':1})
            self.assertEqual(stat.S_IMODE(target.stat().st_mode),0o600)
            with self.assertRaises(FileExistsError):m.consume(prepared,{})
    def test_consume_refuses_changed_auth(self):
        with patch.object(m,'private',return_value={}):
            with self.assertRaises(m.Blocked):m.consume({'auth':{'x':1}}, {})

class PackagingTests(unittest.TestCase):
    def test_payload_exactly_matches_sources(self):
        rows=i.sources()
        for name,path in [('pair','deploy/paired-release-e396.py'),('resume','deploy/resume-staged-e396.py'),('repair','scripts/repair-helper-e394.py')]:
            self.assertEqual(rows[name]['source'].encode(),(ROOT/path).read_bytes())
    def test_old_coordinator_preserved(self):
        self.assertEqual(hashlib.sha256((ROOT/'deploy/paired-release-e391.py').read_bytes()).hexdigest(),i.OLD_PAIR_SHA)
    def test_paused_still_cannot_release(self):
        with self.assertRaisesRegex(p.Blocked,'release_mode_not_ready'):p.release(None,{'mode':'paused'},'a'*40,{})
    def test_other_supervised_candidate_refused(self):
        with self.assertRaisesRegex(p.Blocked,'only_approved_trial'):
            p.release(None,{'mode':'supervised','trial_sha':'a'*40},'b'*40,{})
    def test_installer_does_not_launch_release_or_change_permissions(self):
        source=(ROOT/'scripts/install-staged-e396.template.py').read_text()
        self.assertNotIn('c.release(',source);self.assertNotIn('p.release(',source)
        self.assertNotIn('sudoers',source);self.assertNotIn('SSH_ORIGINAL_COMMAND',source)
    def test_proof_module_pin(self):
        self.assertEqual(hashlib.sha256((ROOT/'scripts/repair-helper-e394.py').read_bytes()).hexdigest(),m.REPAIR_HASH)

if __name__=='__main__':unittest.main()
