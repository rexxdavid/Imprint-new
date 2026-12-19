import copy, importlib.util, json, pathlib, unittest
ROOT=pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('routecheck',ROOT/'deploy/client-route-check-e378.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

def fixture(role='client'):
    network='imprint-test' if role=='client' else 'imprint-qa'
    database='imprint_test' if role=='client' else 'imprint_qa'
    port='3000' if role=='client' else '3002'
    return {'Name':'/'+network+'-app','Config':{'Image':'imprint-staging:'+m.E353,'Env':[
        'DATABASE_URL=postgresql://private_user:DO_NOT_PRINT@'+network+'-db/'+database,
        'IMPRINT_ADMIN_KEY='+('DO_NOT_PRINT_SECRET_'*3),'IMPRINT_REALTIME_LOCAL=1',
        'IMPRINT_OPENROUTER_API_KEY=DO_NOT_PRINT_PROVIDER_SECRET']},
        'State':{'Running':True},'NetworkSettings':{'Networks':{network:{}},
        'Ports':{'3000/tcp':[{'HostIp':'127.0.0.1','HostPort':port}]}},'Mounts':[]}

class Tests(unittest.TestCase):
    def test_valid_client_identity(self):
        r=m.summarize_container(fixture(),'client')
        for k in ['running','is_tested_e353_release','expected_network_only','runtime_database_matches_role',
                  'runtime_database_aliases_consistent','expected_loopback_binding','all_published_bindings_loopback']:
            self.assertTrue(r[k],k)
    def test_qa_cannot_masquerade_as_client(self):
        r=m.summarize_container(fixture('qa'),'client')
        self.assertFalse(r['runtime_database_matches_role']);self.assertFalse(r['expected_network_only']);self.assertFalse(r['expected_loopback_binding'])
    def test_output_excludes_secrets(self):
        text=json.dumps(m.summarize_container(fixture(),'client'))
        for value in ['DO_NOT_PRINT','postgresql://','private_user','OPENROUTER']:
            self.assertNotIn(value,text)
    def test_unknown_image_not_echoed(self):
        f=fixture();f['Config']['Image']='https://DO_NOT_PRINT@private.invalid/image'
        self.assertIsNone(m.summarize_container(f,'client')['release_sha'])
        self.assertNotIn('DO_NOT_PRINT',json.dumps(m.summarize_container(f,'client')))
    def test_public_binding_flagged(self):
        f=fixture();f['NetworkSettings']['Ports']['3000/tcp'][0]['HostIp']='0.0.0.0'
        r=m.summarize_container(f,'client');self.assertFalse(r['all_published_bindings_loopback']);self.assertFalse(r['expected_loopback_binding'])
    def test_two_networks_flagged(self):
        f=fixture();f['NetworkSettings']['Networks']['imprint-qa']={}
        self.assertFalse(m.summarize_container(f,'client')['expected_network_only'])
    def test_conflicting_aliases_flagged(self):
        f=fixture();f['Config']['Env'].append('IMPRINT_DATABASE_URL=postgresql://x:y@imprint-qa-db/imprint_qa')
        r=m.summarize_container(f,'client');self.assertFalse(r['runtime_database_aliases_consistent']);self.assertFalse(r['runtime_database_matches_role'])
    def test_missing_database_flagged(self):
        f=fixture();f['Config']['Env']=[]
        self.assertFalse(m.summarize_container(f,'client')['runtime_database_matches_role'])
    def test_direct_database_check(self):
        f=fixture();f['Config']['Env'].append('DATABASE_URL_UNPOOLED=postgresql://x:y@imprint-qa-db/imprint_qa')
        self.assertFalse(m.summarize_container(f,'client')['direct_database_absent_or_matches_role'])
    def test_unparseable_database_fails_closed(self):
        self.assertFalse(m.db_matches('postgresql://[broken','imprint-test-db','imprint_test'))
    def test_flags_do_not_infer_permission(self):
        f=fixture();f['Config']['Env']+=['IMPRINT_ENABLE_CLIENT_AI=1','IMPRINT_REALTIME_SEMANTIC=1','IMPRINT_SEMANTIC_PROVIDER_CLEARED=0']
        r=m.summarize_container(f,'client');self.assertTrue(r['client_ai_enabled']);self.assertTrue(r['semantic_followups_enabled']);self.assertFalse(r['provider_clearance_flag'])
    def test_no_public_network_probe(self):
        with self.assertRaises(AssertionError):m.probe(443,'/')
        with self.assertRaises(AssertionError):m.probe(3000,'/i/secret')

if __name__=='__main__':unittest.main(verbosity=2)
