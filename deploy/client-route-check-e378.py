#!/usr/bin/env python3
"""Read-only IMPRINT client-route preflight. No configuration writes or API POSTs.
Prints allowlisted metadata only; never prints environment values, credentials,
raw nginx configuration, response bodies, client records or invitation tokens.
"""
from __future__ import annotations
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import urllib.error
import urllib.parse
import urllib.request

E353 = 'a42801a357025254f4ec743450cc612367676c19'
CONFIG = Path('/etc/nginx/conf.d/imprint-public.conf')
SAFE_ENV = {'PATH': '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin', 'LANG': 'C'}


def run(args: list[str]) -> tuple[int, str, str]:
    try:
        p = subprocess.run(args, capture_output=True, text=True, timeout=20, env=SAFE_ENV)
        return p.returncode, p.stdout, p.stderr
    except (OSError, subprocess.TimeoutExpired):
        return 124, '', ''


def env_map(obj: dict) -> dict[str, str]:
    return dict(s.split('=', 1) for s in obj.get('Config', {}).get('Env', [])
                if isinstance(s, str) and '=' in s)


def db_matches(value: str, host: str, database: str) -> bool:
    try:
        u = urllib.parse.urlsplit(value)
        return u.scheme in ('postgres', 'postgresql') and u.hostname == host and u.path == '/' + database
    except ValueError:
        return False


def summarize_container(obj: dict, role: str) -> dict:
    expected_network = 'imprint-test' if role == 'client' else 'imprint-qa'
    expected_host = expected_network + '-db'
    expected_db = 'imprint_test' if role == 'client' else 'imprint_qa'
    expected_port = '3000' if role == 'client' else '3002'
    e = env_map(obj)
    image = obj.get('Config', {}).get('Image', '')
    match = re.fullmatch(r'imprint-staging:([a-f0-9]{40})', image)
    networks = obj.get('NetworkSettings', {}).get('Networks') or {}
    bindings = obj.get('NetworkSettings', {}).get('Ports') or {}
    published = [b for bs in bindings.values() if isinstance(bs, list) for b in bs]
    app_binding = bindings.get('3000/tcp') or []
    runtime = [e[k] for k in ('DATABASE_URL', 'IMPRINT_DATABASE_URL') if e.get(k)]
    direct = [e[k] for k in ('DATABASE_URL_UNPOOLED', 'IMPRINT_DATABASE_URL_UNPOOLED') if e.get(k)]
    return {
        'found': True,
        'running': obj.get('State', {}).get('Running') is True,
        'release_sha': match.group(1) if match else None,
        'is_tested_e353_release': bool(match and match.group(1) == E353),
        'expected_network_only': set(networks) == {expected_network},
        'runtime_database_matches_role': bool(runtime) and all(db_matches(v, expected_host, expected_db) for v in runtime),
        'runtime_database_aliases_consistent': len(set(runtime)) <= 1,
        'direct_database_absent_or_matches_role': all(db_matches(v, expected_host, expected_db) for v in direct),
        'expected_loopback_binding': bool(app_binding) and all(b.get('HostIp') == '127.0.0.1' and b.get('HostPort') == expected_port for b in app_binding),
        'all_published_bindings_loopback': all(b.get('HostIp') in ('127.0.0.1', '::1') for b in published),
        'mount_count': len(obj.get('Mounts') or []),
        'admin_key_configured': len(e.get('IMPRINT_ADMIN_KEY', '').strip()) >= 24,
        'client_ai_enabled': e.get('IMPRINT_ENABLE_CLIENT_AI') == '1',
        'semantic_followups_enabled': e.get('IMPRINT_REALTIME_SEMANTIC') == '1',
        'provider_clearance_flag': e.get('IMPRINT_SEMANTIC_PROVIDER_CLEARED') == '1',
        'local_followups_enabled': e.get('IMPRINT_REALTIME_LOCAL') == '1',
    }


def inspect(name: str, role: str) -> dict:
    rc, out, _ = run(['docker', 'container', 'inspect', name])
    if rc != 0:
        return {'found': False, 'inspection_failed': True}
    try:
        records = json.loads(out)
        if len(records) != 1 or records[0].get('Name') != '/' + name:
            return {'found': False, 'unexpected_inspection_response': True}
        return summarize_container(records[0], role)
    except (ValueError, TypeError, AttributeError, KeyError):
        return {'found': False, 'invalid_inspection_response': True}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def probe(port: int, path: str) -> dict:
    # Only loopback and fixed, unauthenticated GET endpoints. Ignore proxy variables.
    assert port in (3000, 3002)
    assert path in ('/', '/api/sessions/current', '/api/admin/sessions')
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    req = urllib.request.Request('http://127.0.0.1:' + str(port) + path,
                                 headers={'Host': 'imprintstudio.duckdns.org'})
    try:
        response = opener.open(req, timeout=5)
    except urllib.error.HTTPError as err:
        response = err
    except (OSError, urllib.error.URLError):
        return {'reachable': False}
    with response:
        status = response.code
        ct = response.headers.get_content_type()
        body = response.read(262144) if path == '/' else b''
    result = {'reachable': True, 'status': status, 'json_response': ct == 'application/json'}
    if path == '/':
        result.update({'html_response': ct == 'text/html', 'has_next_app': b'/_next/' in body,
                       'static_placeholder': b'Secure connection established' in body})
    else:
        result['anonymous_access_denied'] = status in (401, 403)
    return result


def nginx_summary() -> dict:
    result = {'public_config_exists': CONFIG.is_file(), 'public_config_symlink': CONFIG.is_symlink()}
    try:
        data = CONFIG.read_bytes()
        text = data.decode('utf8')
        st = CONFIG.stat()
        result.update({'public_config_sha256': hashlib.sha256(data).hexdigest(),
                       'root_owned': st.st_uid == 0,
                       'group_or_world_writable': bool(st.st_mode & 0o022),
                       'contains_placeholder': 'Secure connection established' in text,
                       'targets_client_loopback': bool(re.search(r'proxy_pass\s+http://127\.0\.0\.1:3000\s*;', text)),
                       'targets_qa_loopback': bool(re.search(r'proxy_pass\s+http://127\.0\.0\.1:3002\s*;', text)),
                       'has_other_includes': bool(re.search(r'^\s*include\s', text, re.M))})
    except (OSError, UnicodeError):
        result['public_config_read_failed'] = True
    # nginx -T checks/dumps active configuration but does not reload. Discard raw output.
    rc, config_dump, _ = run(['nginx', '-T'])
    result.update({'configuration_test_passed': rc == 0,
                   'public_file_in_active_include_tree': ('# configuration file ' + str(CONFIG) + ':') in config_dump,
                   'active_tree_contains_placeholder': 'Secure connection established' in config_dump})
    return result


def main() -> int:
    if os.geteuid() != 0:
        print(json.dumps({'record': 'E378', 'status': 'administrator_required', 'server_changes': False}))
        return 2
    if not shutil.which('docker', path=SAFE_ENV['PATH']):
        print(json.dumps({'record': 'E378', 'status': 'docker_unavailable', 'server_changes': False}))
        return 2
    result = {'record': 'E378', 'at_utc': dt.datetime.now(dt.timezone.utc).isoformat(),
              'scope': 'read-only client-route preflight; no API POSTs, database queries, or reloads',
              'client': inspect('imprint-test-app', 'client'), 'qa': inspect('imprint-qa-app', 'qa'),
              'nginx': nginx_summary(),
              'loopback': {'client_home': probe(3000, '/'),
                           'client_session': probe(3000, '/api/sessions/current'),
                           'client_admin': probe(3000, '/api/admin/sessions'),
                           'qa_home': probe(3002, '/')},
              'server_changes': False}
    rc, out, _ = run(['docker', 'image', 'inspect', '--format', '{{.Id}}', 'imprint-staging:' + E353])
    result['tested_e353_image_present'] = rc == 0 and bool(re.fullmatch(r'sha256:[a-f0-9]{64}\s*', out))
    result['free_kib'] = shutil.disk_usage('/').free // 1024
    result['decision'] = 'review metadata before publishing; no route changed'
    print(json.dumps(result, indent=2, sort_keys=True))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
