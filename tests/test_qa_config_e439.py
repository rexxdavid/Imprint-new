"""Fictional, offline transaction/failure-injection tests. Never contact a provider."""
import base64
import copy
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import time
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('qa_config', ROOT / 'scripts/qa-config-e439.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


def fixture():
    return {'Id': 'a'*64, 'Name': '/imprint-qa-app', 'Image': 'sha256:'+'e'*64,
        'State': {'Running': True, 'StartedAt': 'fictional-start', 'Pid': 123},
        'RestartCount': 0, 'Mounts': [],
        'Config': {'Image': 'imprint-staging:'+'b'*40, 'Hostname': 'fictional-host',
            'Env': ['DATABASE_URL=postgresql://qa:fictional@imprint-qa-db/imprint_qa',
                'DATABASE_URL_UNPOOLED=postgresql://qa:fictional@imprint-qa-db/imprint_qa',
                'IMPRINT_ADMIN_KEY=fictional-test-key-never-real-123',
                'OPENROUTER_API_KEY=fictional-only-secret=preserve',
                'IMPRINT_ENABLE_CLIENT_AI=0', 'CONSENT_REQUIRED=1',
                'IMPRINT_OPENROUTER_RETENTION=zero_retention',
                'IMPRINT_OPENROUTER_MODELS=fictional/old'],
            'User': '1001:1001', 'WorkingDir': '/app', 'Entrypoint': ['python'],
            'Cmd': ['server.py'], 'Labels': {'fictional': 'yes'}, 'Healthcheck': {'Test': ['NONE']}},
        'HostConfig': {'NetworkMode': 'imprint-qa', 'PortBindings':
            {'3000/tcp': [{'HostIp':'127.0.0.1', 'HostPort':'3002'}]},
            'RestartPolicy': {'Name':'unless-stopped', 'MaximumRetryCount':0},
            'Memory': 402653184, 'MemorySwap':805306368, 'PidsLimit':256,
            'ReadonlyRootfs': True, 'CapDrop':['ALL'], 'SecurityOpt':['no-new-privileges'],
            'Privileged':False, 'Binds':None, 'Mounts':None, 'CapAdd':None, 'Devices':[],
            'PidMode':'', 'AutoRemove':False, 'LogConfig': {'Type':'json-file','Config':{'max-size':'10m'}},
            'MaskedPaths': ['/proc/kcore'], 'ReadonlyPaths':['/proc/sys'],
            'Ulimits':[{'Name':'nofile','Hard':2048,'Soft':1024}]},
        'NetworkSettings': {'Networks': {'imprint-qa': {'NetworkID':'q'*64,
            'Aliases':None,'DriverOpts':None,'IPAMConfig':None,'IPAddress':'172.19.0.3'}}}}


class FakeDocker:
    def __init__(self, old):
        self.objects={old['Id']:copy.deepcopy(old)}
        self.actions=[]
        self.fail=None
        self.after=False
        self.created=0
        self.mutations=0

    def inspect(self, name, missing=False):
        found = self.objects.get(name) or next((x for x in self.objects.values() if x['Name']=='/'+name), None)
        if found is None and not missing:
            raise m.Blocked('docker_operation_failed')
        return copy.deepcopy(found)

    def inject(self, when):
        if self.fail==self.mutations and self.after==when:
            self.fail=None
            raise m.Blocked('injected_operation_failure')

    def create(self, name, data):
        self.mutations+=1
        self.inject(False)
        self.created+=1
        result=copy.deepcopy(next(iter(self.objects.values())))
        result.update(Id=f'{self.created+100:064x}', Name='/'+name)
        result['Config']={k:copy.deepcopy(v) for k,v in data.items() if k not in ('HostConfig','NetworkingConfig')}
        result['HostConfig']=copy.deepcopy(data['HostConfig'])
        result['State']['Running']=False
        self.objects[result['Id']]=result
        self.actions.append(('create', result['Id']))
        self.inject(True)
        return result['Id']

    def change(self, target, action, data=None):
        self.mutations+=1
        self.inject(False)
        obj=self.objects[target]
        if action=='update':obj['HostConfig']['RestartPolicy']=copy.deepcopy(data['RestartPolicy'])
        elif action.startswith('stop'):obj['State']['Running']=False
        elif action=='start':obj['State']['Running']=True
        elif action.startswith('rename?name='):
            new='/'+action.split('=',1)[1]
            other=next((x for x in self.objects.values() if x['Name']==new and x['Id']!=target),None)
            if other:raise m.Blocked('name_conflict')
            obj['Name']=new
        self.actions.append((action,target))
        self.inject(True)


class FakeContext:
    def __init__(self, docker):
        self.docker=docker
        self.protected_value=['fictional-client-immutable','fictional-db-1','fictional-db-2']
        self.health_values=[]
        self.idle=True
    def snapshot(self):
        m.require(self.idle, 'paired_policy_not_idle_automatic')
        return [None,self.docker.inspect(m.APP),None,None]
    def protected(self):return copy.deepcopy(self.protected_value)
    def health(self):
        if self.health_values:return self.health_values.pop(0)
        return bool(self.docker.inspect(m.APP,missing=True)['State']['Running'])


class TransactionTests(unittest.TestCase):
    def setUp(self):
        # The production secure-path checks are exercised unchanged. /tmp is not
        # an acceptable ancestor for root-private deployment snapshots.
        self.temp=tempfile.TemporaryDirectory(prefix='e439-unit-',dir='/root')
        self.root=Path(self.temp.name)
        self.patches=[]
        for name in ('PAIR','PLAN','CP','PUBLIC','QA_RECEIPT','QA_ENABLE','STATE'):
            p=patch.object(m,name,self.root/name.lower());p.start();self.patches.append(p)
        paths=(m.PAIR,m.PLAN,m.CP,m.PUBLIC)
        p=patch.object(m,'PROTECTED',paths);p.start();self.patches.append(p)
        for path in paths:
            path.write_bytes(b'fictional-preserve-bytes\n');path.chmod(0o600)
        self.old=fixture()
        self.receipt={'version':1,'scope':'qa-runtime','repository':'rexxdavid/Imprint-new',
            'branch':'feature/integrated-discovery-e229','sha':'b'*40,
            'image_id':self.old['Image'],'qa_container_id':self.old['Id'],
            'verified_at':int(time.time())-30000,'artifact_id':123,
            'artifact_digest':'sha256:'+'f'*64,'required_run_ids':[1,2,3],
            'required_run_attempts':[{'id':i,'attempt':1} for i in (1,2,3)]}
        self.raw=m.encoded(self.receipt)
        m.QA_RECEIPT.write_bytes(self.raw);m.QA_RECEIPT.chmod(0o600)
        self.docker=FakeDocker(self.old);self.context=FakeContext(self.docker)
        self.utility=m.Utility(self.context,self.docker)
        p=patch.object(m.time,'sleep',lambda _:None);p.start();self.patches.append(p)

    def tearDown(self):
        for p in reversed(self.patches):p.stop()
        self.temp.cleanup()

    def assert_original(self):
        active=self.docker.inspect(m.APP)
        self.assertEqual(active['Id'],self.old['Id'])
        self.assertTrue(active['State']['Running'])
        m.equivalent(active,self.old,self.old['Config']['Env'])
        self.assertEqual(m.QA_RECEIPT.read_bytes(),self.raw)
        self.assertEqual(self.context.protected(),['fictional-client-immutable','fictional-db-1','fictional-db-2'])

    def test_dry_run_no_mutation(self):
        self.assertEqual(self.utility.check()['event'],'qa_config_check_passed')
        self.assertEqual(self.docker.actions,[])
        self.assertFalse(m.STATE.exists())
        self.assert_original()

    def test_success_only_two_env_values_change(self):
        out=self.utility.apply();self.assertEqual(out['event'],'qa_config_updated')
        active=self.docker.inspect(m.APP)
        new=m.values(active['Config']['Env']);old=m.values(self.old['Config']['Env'])
        self.assertEqual({k for k in new if new[k]!=old.get(k)},set(m.TARGET))
        for key,val in old.items():
            if key not in m.TARGET:self.assertEqual(new[key],val)
        m.equivalent(active,self.old,m.updated_environment(self.old['Config']['Env']))
        self.assertEqual(m.fingerprint(active['Config']['Env']),out['environment_sha256'])
        self.assertEqual(m.PLAN.read_bytes(),b'fictional-preserve-bytes\n')

    def test_receipt_retains_build_provenance_and_age(self):
        out=self.utility.apply();row=m.read_json(m.QA_RECEIPT)
        for key,value in self.receipt.items():
            if key!='qa_container_id':self.assertEqual(row[key],value)
        self.assertFalse(row['configuration_change']['provenance_refreshed'])
        self.assertEqual(row['configuration_change']['transaction'],out['transaction'])
        # Old provenance is not renewed to make the controller's six-hour gate green.
        self.assertGreater(int(time.time())-row['verified_at'],6*3600)

    def test_idempotent_apply(self):
        self.utility.apply();count=len(self.docker.actions)
        out=self.utility.apply();self.assertEqual(out['event'],'qa_config_already_matches')
        self.assertEqual(len(self.docker.actions),count)

    def test_explicit_rollback_exact_original(self):
        tx=self.utility.apply()['transaction'];out=self.utility.rollback(tx)
        self.assertEqual(out['event'],'qa_config_rolled_back');self.assert_original()
        self.assertEqual(len(self.docker.objects),2)
        self.assertTrue(any('failed-' in x['Name'] for x in self.docker.objects.values()))

    def test_rollback_idempotent(self):
        tx=self.utility.apply()['transaction'];self.utility.rollback(tx)
        self.assertEqual(self.utility.rollback(tx)['event'],'qa_config_already_rolled_back')

    def test_health_failure_restores_original(self):
        self.context.health_values=[False]*30
        with self.assertRaisesRegex(m.Blocked,'original_restored'):self.utility.apply()
        self.assert_original()

    def test_late_health_failure_restores_receipt(self):
        self.context.health_values=[True]+[False]*30
        with self.assertRaisesRegex(m.Blocked,'original_restored'):self.utility.apply()
        self.assert_original()

    def test_preflight_busy_policy(self):
        self.context.idle=False
        with self.assertRaisesRegex(m.Blocked,'idle_automatic'):self.utility.apply()
        self.assertEqual(self.docker.actions,[])

    def test_bad_receipt_id_blocks_before_changes(self):
        r=copy.deepcopy(self.receipt);r['qa_container_id']='9'*64
        m.atomic(m.QA_RECEIPT,m.encoded(r))
        with self.assertRaisesRegex(m.Blocked,'does_not_match'):self.utility.apply()
        self.assertEqual(self.docker.actions,[])

    def test_bad_receipt_provenance(self):
        for field,value in [('verified_at',int(time.time())+9999),('artifact_digest','bad'),
                            ('required_run_attempts',[]),('required_run_ids',[1,2,'3'])]:
            with self.subTest(field=field):
                row=copy.deepcopy(self.receipt);row[field]=value
                with self.assertRaises(m.Blocked):m.receipt_matches(row,self.old)

    def test_duplicate_env_rejected(self):
        for item in ('CONSENT_REQUIRED=1','CONSENT_REQUIRED=0'):
            with self.subTest(item=item),self.assertRaisesRegex(m.Blocked,'duplicate'):
                m.updated_environment(self.old['Config']['Env']+[item])

    def test_malformed_env_rejected(self):
        for item in ('NO_EQUALS','A=bad\nvalue','A=bad\rvalue','A=bad\x00value','=value','bad-key=x'):
            with self.subTest(item=item),self.assertRaises(m.Blocked):m.values([item])

    def test_missing_requested_keys_inserted(self):
        env=['A=fictional=unchanged']
        self.assertEqual(m.values(m.updated_environment(env)),{'A':'fictional=unchanged',**m.TARGET})

    def test_fingerprint_matches_e391_convention(self):
        env=['B=2','A=1']
        expected=m.digest(json.dumps(sorted(env),sort_keys=True,separators=(',',':')).encode())
        self.assertEqual(m.fingerprint(env),expected)
        self.assertEqual(m.fingerprint(env),m.fingerprint(env[::-1]))

    def test_security_baseline_fail_closed(self):
        mutations=[('Privileged',True),('CapAdd',['SYS_ADMIN']),('Devices',[{}]),
                   ('PidMode','host'),('CapDrop',[]),('SecurityOpt',[]),('AutoRemove',True),
                   ('Binds',['/tmp:/tmp']),('NetworkMode','host')]
        for key,val in mutations:
            obj=copy.deepcopy(self.old);obj['HostConfig'][key]=val
            with self.subTest(key=key),self.assertRaises(m.Blocked):m.payload(obj,obj['Config']['Env'])

    def test_static_ip_refused_not_silently_lost(self):
        old=copy.deepcopy(self.old);old['NetworkSettings']['Networks']['imprint-qa']['IPAMConfig']={'IPv4Address':'172.19.0.9'}
        with self.assertRaisesRegex(m.Blocked,'static_network'):m.payload(old,old['Config']['Env'])

    def test_extra_network_refused(self):
        old=copy.deepcopy(self.old);old['NetworkSettings']['Networks']['imprint-test']={}
        with self.assertRaisesRegex(m.Blocked,'unexpected_qa_network'):m.payload(old,old['Config']['Env'])

    def test_unknown_config_or_host_drift_detected(self):
        for field,key in [('Config','User'),('HostConfig','Memory'),('HostConfig','ReadonlyRootfs')]:
            obj=copy.deepcopy(self.old);obj[field][key]='changed'
            with self.subTest(field=field,key=key),self.assertRaises(m.Blocked):m.equivalent(obj,self.old,self.old['Config']['Env'])

    def test_symlink_receipt_rejected(self):
        m.QA_RECEIPT.unlink();m.QA_RECEIPT.symlink_to(m.CP)
        with self.assertRaisesRegex(m.Blocked,'unsafe_root'):self.utility.apply()
        self.assertEqual(self.docker.actions,[])

    def test_unsafe_receipt_permissions_rejected(self):
        m.QA_RECEIPT.chmod(0o644)
        with self.assertRaisesRegex(m.Blocked,'private_permissions'):self.utility.apply()

    def test_symlink_state_rejected(self):
        m.STATE.symlink_to(self.root)
        with self.assertRaisesRegex(m.Blocked,'unsafe_root'):self.utility.apply()

    def test_secret_snapshots_private(self):
        tx=self.utility.apply()['transaction']
        self.assertEqual(m.STATE.stat().st_mode & 0o777,0o700)
        for p in (m.STATE/tx).iterdir():self.assertEqual(p.stat().st_mode & 0o777,0o600)
        out=json.dumps(self.utility.check())
        self.assertNotIn('fictional-only-secret',out)
        self.assertNotIn('DATABASE_URL',out)

    def test_newer_qa_id_blocks_manual_rollback(self):
        tx=self.utility.apply()['transaction'];active=self.docker.inspect(m.APP)
        self.docker.objects[active['Id']]['Name']='/old-newer'
        newer=copy.deepcopy(active);newer['Id']='d'*64;self.docker.objects[newer['Id']]=newer
        n=len(self.docker.actions)
        with self.assertRaisesRegex(m.Blocked,'newer_qa_release'):self.utility.rollback(tx)
        self.assertEqual(len(self.docker.actions),n)

    def test_newer_receipt_blocks_manual_rollback(self):
        tx=self.utility.apply()['transaction'];m.atomic(m.QA_RECEIPT,b'{"other":"fictional"}\n')
        n=len(self.docker.actions)
        with self.assertRaisesRegex(m.Blocked,'newer_qa_receipt'):self.utility.rollback(tx)
        self.assertEqual(len(self.docker.actions),n)

    def test_protected_policy_drift_blocks_rollback(self):
        tx=self.utility.apply()['transaction'];m.atomic(m.PLAN,b'{"mode":"paused"}\n')
        n=len(self.docker.actions)
        with self.assertRaisesRegex(m.Blocked,'controllers_policy'):self.utility.rollback(tx)
        self.assertEqual(len(self.docker.actions),n)
        self.assertEqual(m.PLAN.read_bytes(),b'{"mode":"paused"}\n')

    def test_client_or_database_drift_blocks_rollback(self):
        tx=self.utility.apply()['transaction'];self.context.protected_value[0]='different-client'
        n=len(self.docker.actions)
        with self.assertRaisesRegex(m.Blocked,'client_or_database'):self.utility.rollback(tx)
        self.assertEqual(len(self.docker.actions),n)

    def test_bad_transaction_path_rejected(self):
        for tx in ('../etc/passwd','a'*31,'G'*32,'a'*33):
            with self.subTest(tx=tx),self.assertRaisesRegex(m.Blocked,'invalid_transaction'):self.utility.rollback(tx)

    def test_unfinished_transaction_refuses_second_apply(self):
        tx=self.utility.apply()['transaction'];path=m.STATE/tx/'journal.json'
        j=m.read_json(path);j['status']='switching';m.journal(path,j)
        with self.assertRaisesRegex(m.Blocked,'unfinished_transaction'):self.utility.apply()
        self.utility.rollback(tx);self.assert_original()

    def test_receipt_write_failure_recovers(self):
        actual=m.atomic;failed=[False]
        def write(path,raw):
            if path==m.QA_RECEIPT and raw!=self.raw and not failed[0]:
                failed[0]=True;raise OSError('fictional failure')
            return actual(path,raw)
        with patch.object(m,'atomic',write),self.assertRaisesRegex(m.Blocked,'original_restored'):
            self.utility.apply()
        self.assert_original()

    def test_commit_journal_failure_recovers(self):
        actual=m.journal;failed=[False]
        def write(path,row):
            if row.get('status')=='committed' and not failed[0]:
                failed[0]=True;raise OSError('fictional failure')
            return actual(path,row)
        with patch.object(m,'journal',write),self.assertRaisesRegex(m.Blocked,'original_restored'):
            self.utility.apply()
        self.assert_original()

    def test_rollback_health_failure_not_reported_as_success(self):
        self.context.health_values=[False]*60
        with self.assertRaisesRegex(m.Blocked,'rollback_unverified'):self.utility.apply()
        tx=m.read_json(m.STATE/'current.json')['transaction']
        self.assertEqual(m.read_json(m.STATE/tx/'journal.json')['status'],'rolling_back')
        self.utility.rollback(tx);self.assert_original()

    def test_interruption_after_switch_restores(self):
        original=self.utility.wait_health;count=[0]
        def interrupted():
            count[0]+=1
            if count[0]==1:raise KeyboardInterrupt()
            original()
        with patch.object(self.utility,'wait_health',interrupted),self.assertRaisesRegex(m.Blocked,'original_restored'):
            self.utility.apply()
        self.assert_original()

    def test_no_client_mutation_api_target(self):
        docker=object.__new__(m.Docker)
        for target in ('imprint-test-app','imprint-test-db','imprint-qa-db','anything'):
            with self.subTest(target=target),self.assertRaises(m.Blocked):docker.inspect(target)
        with self.assertRaises(m.Blocked):docker.change('imprint-test-app','stop?t=30')

    def test_qa_inspection_uses_same_engine_api_for_snapshot_and_clone(self):
        # E380's newer CLI can render default/deprecated values differently.
        self.docker.objects[self.old['Id']]['HostConfig']['OomKillDisable']=False
        cli=copy.deepcopy(self.old);cli['HostConfig']['OomKillDisable']=None
        with patch.object(self.context,'snapshot',return_value=[None,cli,None,None]):
            before=self.utility.preflight()
            self.assertIs(before['old']['HostConfig']['OomKillDisable'],False)
            self.assertEqual(self.utility.apply()['event'],'qa_config_updated')

    def test_qa_identity_race_between_controller_and_engine_inspection_refused(self):
        cli=copy.deepcopy(self.old);cli['Id']='9'*64
        with patch.object(self.context,'snapshot',return_value=[None,cli,None,None]):
            with self.assertRaisesRegex(m.Blocked,'identity_changed_between_inspections'):
                self.utility.apply()
        self.assertEqual(self.docker.actions,[])

    def test_only_default_oom_false_normalization_is_equivalent(self):
        old=copy.deepcopy(self.old);old['HostConfig']['OomKillDisable']=None
        new=copy.deepcopy(old);new['HostConfig']['OomKillDisable']=False
        m.equivalent(new,old,old['Config']['Env'])
        new['HostConfig']['OomKillDisable']=True
        with self.assertRaisesRegex(m.Blocked,'security_or_resources'):
            m.equivalent(new,old,old['Config']['Env'])

    def test_unallocated_stopped_network_only(self):
        obj=copy.deepcopy(self.old)
        obj['NetworkSettings']['Networks']['imprint-qa']['NetworkID']=''
        with self.assertRaisesRegex(m.Blocked,'network_identity'):
            m.equivalent(obj,self.old,self.old['Config']['Env'])
        obj['State']['Running']=False
        m.equivalent(obj,self.old,self.old['Config']['Env'])
        obj['NetworkSettings']['Networks']['imprint-qa']['NetworkID']='wrong'
        with self.assertRaisesRegex(m.Blocked,'network_identity'):
            m.equivalent(obj,self.old,self.old['Config']['Env'])

    def test_rejected_candidate_before_switch_preserves_running_original(self):
        original_create=self.docker.create
        def corrupt(name,body):
            cid=original_create(name,body)
            self.docker.objects[cid]['HostConfig']['ReadonlyRootfs']=False
            return cid
        with patch.object(self.docker,'create',corrupt):
            with self.assertRaisesRegex(m.Blocked,'original_restored'):
                self.utility.apply()
        self.assert_original()
        self.assertEqual([a[0] for a in self.docker.actions],['create'])

    def test_before_and_after_failure_at_each_docker_mutation(self):
        # Seven apply mutations: create, update restart, stop, rename old,
        # rename new, start (six), followed by receipt reconciliation.
        for number in range(1,7):
            for after in (False,True):
                with self.subTest(number=number,after=after):
                    self.docker.fail=self.docker.mutations+number;self.docker.after=after
                    with self.assertRaisesRegex(m.Blocked,'original_restored'):self.utility.apply()
                    self.assert_original()


if __name__=='__main__':unittest.main(verbosity=2)
