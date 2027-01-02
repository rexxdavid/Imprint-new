"""Offline safety tests for the E440 launcher. Never inspect a real Docker daemon."""
import base64
from copy import deepcopy
import importlib.util
from pathlib import Path
import subprocess
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('host', Path(__file__).with_name('host.py'))
host = importlib.util.module_from_spec(spec)
spec.loader.exec_module(host)


def fixture():
    rows = []
    for i, (name, network, port) in enumerate((
            (host.APP, 'imprint-qa', '3002'), (host.DB, 'imprint-qa', None),
            (host.CLIENT, 'imprint-test', '3000'), (host.CDB, 'imprint-test', None))):
        rows.append({
            'Id': str(i + 1) * 64, 'Name': '/' + name, 'Image': 'sha256:' + 'a' * 64,
            'Config': {'Image': 'imprint-staging:' + host.SHA, 'User': 'node', 'Env': []},
            'HostConfig': {'NetworkMode': network, 'CapDrop': ['ALL'],
                           'SecurityOpt': ['no-new-privileges'], 'PortBindings': {'3000/tcp': [
                {'HostIp': '127.0.0.1', 'HostPort': port}]} if port else None},
            'State': {'Running': True, 'StartedAt': 'fixture'}, 'RestartCount': 0,
            'NetworkSettings': {'Networks': {network: {}}}})
    qa = rows[0]
    db = 'postgresql://qa:synthetic@imprint-qa-db/imprint_qa'
    qa['Config']['Env'] = [
        'DATABASE_URL=' + db, 'DATABASE_URL_UNPOOLED=' + db,
        'IMPRINT_ADMIN_KEY=' + 'A' * 32,
        'IMPRINT_OPENROUTER_API_KEY=fictional-only',
        'IMPRINT_OPENROUTER_MODELS=openai/gpt-6.2-sol',
        'IMPRINT_OPENROUTER_RETENTION=approved_safety_retention',
        'IMPRINT_ENABLE_CLIENT_AI=1', 'IMPRINT_REALTIME_SEMANTIC=1', 'IMPRINT_REQUIRE_DATABASE=1',
        'IMPRINT_SEMANTIC_PROVIDER_CLEARED=1', 'IMPRINT_ENABLE_FOLLOWUP=1']
    rows[2]['Config']['Env'] = ['IMPRINT_ADMIN_KEY=' + 'B' * 32]
    receipt = {'scope': 'qa-runtime', 'version': 1, 'repository': 'rexxdavid/Imprint-new',
               'branch': 'feature/integrated-discovery-e229', 'sha': host.SHA,
               'qa_container_id': qa['Id'], 'image_id': qa['Image'],
               'configuration_change': {'record': 'E439', 'provenance_refreshed': False,
                                        'environment_sha256': host.digest(host.encoded(sorted(qa['Config']['Env'])))}}
    return rows, receipt, {'mode': 'automatic'}


class HostTest(unittest.TestCase):
    def setUp(self):
        self.rows, self.receipt, self.policy = fixture()
        self.output = {'schema': host.SCHEMA, 'status': 'review_required', 'cases': [{}, {}]}

    def validate(self):
        return host.validate(self.rows, self.receipt, self.policy)

    def test_runtime(self):
        before = deepcopy(self.rows)
        self.assertEqual(self.validate(), '1' * 64)
        self.assertEqual(self.rows, before)

    def test_rejects_drift(self):
        for mutate in [
                lambda: self.receipt.update(sha='b' * 40),
                lambda: self.receipt.update(qa_container_id='f' * 64),
                lambda: self.receipt.pop('configuration_change'),
                lambda: self.rows[0]['Config']['Env'].append('NEW_VALUE=x'),
                lambda: self.rows[0]['Config'].update(User='root'),
                lambda: self.rows[0]['HostConfig'].update(Privileged=True),
                lambda: self.rows[0]['HostConfig'].update(CapDrop=[]),
                lambda: self.rows[0]['HostConfig'].update(SecurityOpt=[]),
                lambda: self.rows[0]['HostConfig'].update(PortBindings={}),
                lambda: self.rows[0]['NetworkSettings']['Networks'].update(extra={}),
                lambda: self.rows[1]['State'].update(Paused=True),
                lambda: self.rows[1]['HostConfig'].update(PortBindings={'db': []}),
                lambda: self.rows[2]['Config']['Env'].append('IMPRINT_ENABLE_CLIENT_AI=1'),
                lambda: self.rows[2]['Config']['Env'].append('IMPRINT_REALTIME_SEMANTIC=1'),
                lambda: self.rows[2]['Config'].update(Env=['IMPRINT_ADMIN_KEY=' + 'A' * 32]),
                lambda: self.rows[3].update(Id='2' * 64),
                lambda: self.policy.update(mode='manual'),
                lambda: self.policy.update(pending={'sha': host.SHA})]:
            self.rows, self.receipt, self.policy = fixture()
            mutate()
            with self.assertRaises(host.Blocked):
                self.validate()

    def test_client_duplicates_follow_existing_policy(self):
        self.rows[2]['Config']['Env'].extend(['IMPRINT_REALTIME_SEMANTIC=0'] * 2)
        self.assertEqual(self.validate(), '1' * 64)
        self.rows[2]['Config']['Env'].append('IMPRINT_REALTIME_SEMANTIC=1')
        with self.assertRaises(host.Blocked):
            self.validate()

    def test_even_receipted_unsafe_configuration_is_blocked(self):
        for item in ['IMPRINT_REALTIME_LOCAL=1', 'DATABASE_URL=postgres://imprint-test-db/imprint_test',
                     'IMPRINT_DATABASE_URL=postgres://imprint-test-db/imprint_test', 'NODE_OPTIONS=--inspect',
                     'IMPRINT_SEMANTIC_PROVIDER_CLEARED=0', 'IMPRINT_OPENROUTER_MODELS=openai/x,google/y',
                     'IMPRINT_OPENROUTER_RETENTION=', 'IMPRINT_ENABLE_FOLLOWUP=0']:
            rows, receipt, policy = fixture()
            env = rows[0]['Config']['Env']
            env[:] = [x for x in env if x.partition('=')[0] != item.partition('=')[0]] + [item]
            receipt['configuration_change']['environment_sha256'] = host.digest(host.encoded(sorted(env)))
            with self.assertRaises(host.Blocked):
                host.validate(rows, receipt, policy)

    def test_private_data_rejected(self):
        for leak in ['Bearer abcdefghijklmnop', 'fictional-only', 'imprint_admin=abc',
                     'postgres://example.invalid', {'linkCode': 'secret'}, {'token': 'secret'}]:
            with self.assertRaises(host.Blocked):
                host.report_from(host.encoded(dict(self.output, leak=leak)), {'fictional-only'})

    def test_console_excludes_answers_and_errors(self):
        case = dict(id='morrow', mode='voice', turns=[{'answer':'private'}], completed=True,
                    assertions=[dict(id='live.vague', **{'pass': False}, detail='private')])
        result = host.summary(dict(status='failed', cases=[case], failure='private value!'))
        self.assertNotIn('private', str(result))
        self.assertEqual(result['cases'][0]['failed'], ['live.vague'])

    def test_modules(self):
        sources = {'live': "import pg from 'pg'; import {run} from './suite.mjs';",
                   'suite': "import {a} from './scenarios.mjs'; import {b} from './evaluate.mjs';",
                   'scenarios': 'export const a=1;', 'evaluate': 'export const b=2;'}
        reader = lambda path, private: sources[path.stem].encode()
        built = host.bundle(Path('.'), reader).decode()
        self.assertIn("import pg from 'pg'", built)
        nested = base64.b64decode(built.split('base64,')[1].split("'")[0]).decode()
        self.assertEqual(nested.count('data:text/javascript;base64,'), 2)
        sources['suite'] = ''
        with self.assertRaises(host.Blocked):
            host.bundle(Path('.'), reader)

    @patch.object(host.subprocess, 'run')
    @patch.object(host, 'read')
    def test_full_launch_in_memory(self, read, run):
        read.side_effect = lambda path, private: host.encoded(
            {host.RECEIPT: self.receipt, host.POLICY: self.policy}.get(path, {}))
        def process(args, **kw):
            self.assertEqual(kw['stderr'], subprocess.DEVNULL)
            self.assertNotIn('fictional-only', str(args))
            if 'exec' in args:
                self.assertEqual(args[2:], ['exec', '-i', '-w', '/app', '--user', 'node', '1' * 64,
                                            'node', '--input-type=module', '-'])
                self.assertEqual(kw['input'], b'fixture')
                return subprocess.CompletedProcess(args, 0, host.encoded(self.output))
            self.assertEqual(args[2:4], ['container', 'inspect'])
            return subprocess.CompletedProcess(args, 0, host.encoded(self.rows))
        run.side_effect = process
        result = host.run(b'fixture')
        self.assertEqual(run.call_count, 3)
        self.assertTrue(result['hostVerification']['runtimeAndPolicyUnchanged'])

    @patch.object(host, 'snapshot')
    @patch.object(host, 'docker')
    def test_drift_preserves_failed_report_and_blocks(self, docker, snapshot):
        snapshot.side_effect = [('1' * 64, 'a', set()), ('1' * 64, 'b', set())]
        docker.return_value = subprocess.CompletedProcess([], 0, host.encoded(self.output))
        result = host.run(b'fixture')
        self.assertEqual(result['status'], 'blocked')
        self.assertEqual(result['cases'], self.output['cases'])

    @patch.object(host, 'snapshot')
    @patch.object(host, 'docker')
    def test_preflight_blocks_before_execution(self, docker, snapshot):
        snapshot.side_effect = host.Blocked('qa_database')
        with self.assertRaises(host.Blocked):
            host.run(b'fixture')
        docker.assert_not_called()


if __name__ == '__main__':
    unittest.main()
