#!/usr/bin/env python3
"""Real Docker/PostgreSQL/Nginx acceptance, isolated GitHub-hosted runner ONLY.
All credentials, policy provenance and rows are fictional. No provider calls.
"""
import copy
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
assert os.environ.get('GITHUB_ACTIONS')=='true'
assert os.environ.get('IMPRINT_DISPOSABLE_CONFIG_E439')=='1'
assert os.geteuid()==0
EVIDENCE=ROOT/'evidence';EVIDENCE.mkdir(exist_ok=True)
result={'record':'E439','scope':'disposable Docker/PostgreSQL/Nginx only',
        'live_vultr_activation':False,'provider_calls':0,'fictional_data_only':True,'proofs':[]}


def run(*args,timeout=180):
    p=subprocess.run(args,text=True,capture_output=True,timeout=timeout)
    if p.returncode:
        result['fixture_failure']={'program':args[0],'code':p.returncode,
            'stderr':p.stderr[-1500:],'stdout':p.stdout[-1500:]}
        raise RuntimeError('Fictional fixture command failed')
    return p.stdout.strip()


def wait(fn):
    for _ in range(60):
        try:
            if fn():
                result.pop('fixture_failure',None)
                return
        except (RuntimeError,Exception):pass
        time.sleep(1)
    raise RuntimeError('Fictional fixture readiness failed')


def write(path,data,mode=0o600):
    p=Path(path);p.parent.mkdir(parents=True,exist_ok=True)
    p.write_bytes(data.encode() if isinstance(data,str) else data);p.chmod(mode)


def inspect(name):return json.loads(run('docker','inspect',name))[0]


# Refuse a runner containing any pre-existing IMPRINT deployment, before mutation.
for n in ('imprint-qa-app','imprint-test-app','imprint-qa-db','imprint-test-db'):
    assert subprocess.run(['docker','inspect',n],capture_output=True).returncode!=0
for n in ('imprint-qa','imprint-test'):
    assert subprocess.run(['docker','network','inspect',n],capture_output=True).returncode!=0
for path in ('/etc/imprint','/var/lib/imprint-qa-automation','/var/lib/imprint-client-automation',
             '/var/lib/imprint-paired-release','/var/lib/imprint-qa-config-e439',
             '/usr/local/lib/imprint-release-e380','/usr/local/lib/imprint-paired-release-e391.py'):
    assert not Path(path).exists() and not Path(path).is_symlink()

spec=importlib.util.spec_from_file_location('config',ROOT/'scripts/qa-config-e439.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
# Capture bounded Docker daemon error bodies in this FICTIONAL fixture only.
# Production diagnostics remain redacted and production validation is unchanged.
OriginalHTTP=m.UnixHTTP
class FixtureHTTP(OriginalHTTP):
    def request(self,method,url,*args,**kwargs):
        self.fixture_request=(method,url)
        return super().request(method,url,*args,**kwargs)
    def getresponse(self):
        response=super().getresponse()
        if response.status>=400:
            original_read=response.read
            def read(*args,**kwargs):
                raw=original_read(*args,**kwargs)
                result.setdefault('fixture_docker_errors',[]).append({
                    'request':self.fixture_request,'status':response.status,
                    'body':raw.decode(errors='replace')[:1500]})
                return raw
            response.read=read
        return response
m.UnixHTTP=FixtureHTTP

try:
    # Install unmodified reviewed controllers into the disposable runner, not a VPS.
    for name in ('qa-release-controller.py','client-release-controller.py'):
        write('/usr/local/lib/imprint-release-e380/'+name,(ROOT/'deploy'/name).read_bytes(),0o644)
    write(m.PAIR,(ROOT/'tests/fixtures/e439/paired-release-e391.py').read_bytes(),0o644)
    for path in ('/etc/imprint','/var/lib/imprint-qa-automation','/var/lib/imprint-client-automation',
                 '/var/lib/imprint-paired-release'):
        Path(path).mkdir(exist_ok=True);Path(path).chmod(0o700)
    for img in ('python:3.12-alpine','postgres:16-alpine','nginx:alpine'):run('docker','pull',img)
    sha='b'*40
    with tempfile.TemporaryDirectory(dir='/root') as temporary:
        d=Path(temporary)
        server='''from http.server import BaseHTTPRequestHandler, HTTPServer
class H(BaseHTTPRequestHandler):
 def do_GET(self):
  root=self.path=='/'
  self.send_response(200 if root else 401)
  self.send_header('Content-Type','text/html' if root else 'application/json')
  self.end_headers()
  self.wfile.write(b'<html>Fictional IMPRINT QA /_next/</html>' if root else b'{"error":"unauthorized"}')
 def log_message(self,*args):pass
HTTPServer(('0.0.0.0',3000),H).serve_forever()
'''
        (d/'server.py').write_text(server)
        (d/'Dockerfile').write_text('FROM python:3.12-alpine\nCOPY server.py /app/server.py\nUSER 1001:1001\nWORKDIR /app\nCMD ["python", "-B", "server.py"]\n')
        run('docker','build','-t','imprint-staging:'+sha,str(d))
        for role,port in (('qa','3002'),('test','3000')):
            run('docker','network','create','imprint-'+role)
            db='imprint-'+role+'-db'
            run('docker','run','-d','--name',db,'--network','imprint-'+role,
                '-e','POSTGRES_USER=fictional','-e','POSTGRES_PASSWORD=fictional-only',
                '-e','POSTGRES_DB=imprint_'+role,'postgres:16-alpine')
            # TCP starts only after the image's temporary initialization server exits.
            # Also require the actual fictional database, not just pg_isready.
            wait(lambda db=db,role=role:run('docker','exec','-e','PGPASSWORD=fictional-only',
                db,'psql','-h','127.0.0.1','-U','fictional','-d','imprint_'+role,
                '-Atqc','SELECT 1')=='1')
            run('docker','exec',db,'psql','-U','fictional','-d','imprint_'+role,'-v','ON_ERROR_STOP=1',
                '-c',"CREATE TABLE e439_fixture(id integer PRIMARY KEY, answer text); INSERT INTO e439_fixture VALUES(1,'Fictional Cedar Cafe');")
            uri='postgresql://fictional:fictional-only@'+db+':5432/imprint_'+role
            env=['DATABASE_URL='+uri,'DATABASE_URL_UNPOOLED='+uri,'IMPRINT_REQUIRE_DATABASE=1',
                'IMPRINT_ADMIN_KEY=fictional-'+role+'-admin-0123456789abcdef',
                'IMPRINT_ENABLE_CLIENT_AI=0','IMPRINT_REALTIME_SEMANTIC=0',
                'IMPRINT_SEMANTIC_PROVIDER_CLEARED=0','OPENROUTER_API_KEY=fictional-only-no-provider',
                'IMPRINT_OPENROUTER_RETENTION=zero_retention','IMPRINT_OPENROUTER_MODELS=fictional/old',
                'CONSENT_REQUIRED=1']
            args=['docker','run','-d','--name','imprint-'+role+'-app','--network','imprint-'+role,
                '--restart=unless-stopped','--memory=384m','--memory-swap=768m','--pids-limit=256',
                '--cap-drop=ALL','--security-opt=no-new-privileges','--read-only',
                '--log-opt','max-size=10m','--ulimit','nofile=1024:2048',
                '-p','127.0.0.1:'+port+':3000']
            for item in env:args+=['-e',item]
            run(*args,'imprint-staging:'+sha)
        # Real local TLS health through Nginx, using a synthetic CA, never a public domain connection.
        domain='imprintstudio.duckdns.org'
        certdir=Path('/root/e439-tls');certdir.mkdir(mode=0o700)
        run('openssl','req','-x509','-newkey','rsa:2048','-nodes','-keyout',str(certdir/'key.pem'),
            '-out',str(certdir/'cert.pem'),'-days','1','-subj','/CN='+domain,
            '-addext','subjectAltName=DNS:'+domain)
        shutil.copyfile(certdir/'cert.pem','/usr/local/share/ca-certificates/e439-fictional.crt')
        run('update-ca-certificates')
        route='''server { listen 443 ssl; server_name imprintstudio.duckdns.org;
 ssl_certificate /tls/cert.pem; ssl_certificate_key /tls/key.pem;
 access_log off;
 location ~ ^/(admin|api/admin)(/|$) { return 404; }
 location / { proxy_pass http://127.0.0.1:3000; }
}
'''
        write(m.PUBLIC,route,0o644)
        run('docker','run','-d','--name','e439-fictional-proxy','--network','host',
            '-v',str(certdir)+':/tls:ro','-v',str(m.PUBLIC)+':/etc/nginx/conf.d/default.conf:ro','nginx:alpine')
    c_spec=importlib.util.spec_from_file_location('fixture_client',m.HELPERS/'client-release-controller.py')
    c=importlib.util.module_from_spec(c_spec);c_spec.loader.exec_module(c)
    # The hosted runner's curl may use a separately installed CA bundle.
    # Preserve normal TLS verification; explicitly trust ONLY this fixture's CA.
    result['health_before_fixture_ca'] = {'client':c.client_health(),
        'public':c.public_health(),'qa':c.qa.health(3002)}
    os.environ['CURL_CA_BUNDLE']='/root/e439-tls/cert.pem'
    wait(lambda:c.client_health() and c.public_health() and c.qa.health(3002))
    client,qa,db,qdb=c.container_snapshot()
    cp={'version':1,'enabled':False,'repository':c.qa.REPO,'branch':c.qa.BRANCH,
        'target':c.APP,'database':c.DB,'public_domain':c.DOMAIN,
        'environment_sha256':c.environment_fingerprint(client['Config']['Env']),
        'nginx_sha256':m.digest(m.PUBLIC.read_bytes()),'semantic_client_processing_approved':False}
    m.atomic(m.CP,m.encoded(cp))
    plan={'version':1,'repository':c.qa.REPO,'branch':c.qa.BRANCH,'mode':'automatic','trial_sha':sha,
          'workflow_blob':'a'*40,'environment_sha256':cp['environment_sha256'],
          'nginx_sha256':cp['nginx_sha256'],'confirmed':{'fictional':True,'confirmed_at':123}}
    m.atomic(m.PLAN,m.encoded(plan))
    receipt={'version':1,'scope':'qa-runtime','repository':c.qa.REPO,'branch':c.qa.BRANCH,
        'sha':sha,'image_id':qa['Image'],'qa_container_id':qa['Id'],'verified_at':int(time.time()),
        'artifact_id':101,'artifact_digest':'sha256:'+'f'*64,'required_run_ids':[1,2,3],
        'required_run_attempts':[{'id':i,'attempt':1} for i in (1,2,3)]}
    m.atomic(m.QA_RECEIPT,m.encoded(receipt))
    original_receipt=m.QA_RECEIPT.read_bytes()
    utility=m.Utility(m.Context(),m.Docker())
    original_rollback=utility.rollback
    def trace_rollback(tx):
        cause=sys.exception()
        if cause is not None:
            result['fixture_apply_exception']={'type':type(cause).__name__,'reason':str(cause)}
        try:return original_rollback(tx)
        except BaseException as error:
            result['fixture_rollback_exception']={'type':type(error).__name__,'reason':str(error)}
            raise
    utility.rollback=trace_rollback
    before=utility.preflight()
    qa=before['old']  # same negotiated Docker API representation as the utility
    result['proofs'].append(utility.check())
    out=utility.apply();result['proofs'].append(out)
    tx=out['transaction']
    new=utility.docker.inspect(m.APP)
    m.equivalent(new,qa,m.updated_environment(qa['Config']['Env']))
    assert m.fingerprint(new['Config']['Env'])==c.digest(sorted(new['Config']['Env']))
    assert json.loads(m.QA_RECEIPT.read_bytes())['verified_at']==receipt['verified_at']
    utility.unchanged(before)
    assert utility.context.pair.plan()['mode']=='automatic'
    assert utility.context.pair.boundaries(utility.context.client,plan)
    result['proofs'].append({'event':'existing_e391_boundaries_accept_configuration','provenance':'fictional metadata only'})
    count=len(json.loads(run('docker','ps','-aq','--format','json')) if False else [])
    result['proofs'].append(utility.apply())
    result['proofs'].append(utility.rollback(tx))
    assert inspect(m.APP)['Id']==qa['Id']
    assert m.QA_RECEIPT.read_bytes()==original_receipt
    utility.unchanged(before)
    # Inject post-switch failure in fixture code only, not a production backdoor.
    original_wait=utility.wait_health
    times=[0]
    def injected_health_failure():
        times[0]+=1
        if times[0]==1:raise m.Blocked('fictional_post_switch_health_failure')
        original_wait()
    try:
        with patch.object(utility,'wait_health',injected_health_failure):utility.apply()
        raise AssertionError('expected synthetic health failure')
    except m.Blocked as e:
        assert 'original_restored' in str(e),str(e)
    assert inspect(m.APP)['Id']==qa['Id'] and m.QA_RECEIPT.read_bytes()==original_receipt
    utility.unchanged(before)
    result['proofs'].append({'event':'post_switch_failure_automatically_rolled_back','old_id_restored':True})
    for role in ('qa','test'):
        assert run('docker','exec','imprint-'+role+'-db','psql','-U','fictional','-d','imprint_'+role,
                   '-At','-c','SELECT answer FROM e439_fixture WHERE id=1')=='Fictional Cedar Cafe'
    result['proofs'].append({'event':'fictional_rows_preserved_in_both_databases','rows':2})
    # Successful final apply; ensure unchanged client & DB IDs/config, same exact QA image.
    result['proofs'].append(utility.apply())
    utility.unchanged(before)
    assert utility.context.health()
    result['success']=True
except BaseException as e:
    result['success']=False
    result['failure_type']=type(e).__name__
    result['failure_reason']=str(e) if isinstance(e,m.Blocked) else 'fixture_failure'
    # Isolated synthetic diagnostics only; never run these on the real host.
    result['fixture_health_diagnostics'] = {}
    for name in ('imprint-qa-app','imprint-test-app','e439-fictional-proxy'):
        probe=subprocess.run(['docker','logs','--tail','12',name],capture_output=True,text=True,timeout=10)
        result['fixture_health_diagnostics'][name]={'stdout':probe.stdout[-2000:],'stderr':probe.stderr[-2000:]}
    for label,url,extra in [('client','http://127.0.0.1:3000/',[]),
                           ('qa','http://127.0.0.1:3002/',[]),
                           ('tls','https://imprintstudio.duckdns.org/',
                            ['--resolve','imprintstudio.duckdns.org:443:127.0.0.1'])]:
        probe=subprocess.run(['curl','--silent','--show-error','--noproxy','*','--max-time','5',
                             '-D','-',*extra,url],capture_output=True,text=True,timeout=8)
        result['fixture_health_diagnostics'][label]={'code':probe.returncode,
            'stdout':probe.stdout[-2000:],'stderr':probe.stderr[-2000:]}
    # Only fictional metadata: useful for diagnosing clone round-trip mismatches.
    try:
        old=qa
        objs=json.loads(run('docker','ps','-aq','--filter','name=imprint-qa-config-e439','--format','{{json .}}')) if False else []
        ids=run('docker','ps','-aq','--no-trunc','--filter','name=imprint-qa-config-e439').splitlines()
        result['clone_diagnostics']=[]
        for cid in ids:
            obj=m.Docker().inspect(cid)
            result['clone_diagnostics'].append({'name':obj['Name'],
                'network_settings':obj['NetworkSettings']['Networks'],
                'old_network_settings':old['NetworkSettings']['Networks'],
                'config_differing_keys':[k for k in set(obj['Config'])|set(old['Config']) if obj['Config'].get(k)!=old['Config'].get(k) and k!='Env'],
                'host_differences':{k:{'old':old['HostConfig'].get(k),'new':obj['HostConfig'].get(k)} for k in set(obj['HostConfig'])|set(old['HostConfig']) if obj['HostConfig'].get(k)!=old['HostConfig'].get(k)}})
    except Exception:pass
    raise
finally:
    (EVIDENCE/'e439-container-result.json').write_text(json.dumps(result,sort_keys=True,indent=2)+'\n')
    print(json.dumps({'event':'e439_disposable_acceptance','success':result.get('success',False)}))
