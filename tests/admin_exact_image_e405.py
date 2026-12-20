"""Compare old/fixed E404 Nginx routes against the immutable deployed app image.
Only anonymous GETs; no interview, provider, database or administrator login.
"""
from __future__ import annotations
import importlib.util,json,os,socket,subprocess,sys,tempfile,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
DOMAIN='imprintstudio.duckdns.org'
SOURCE='c292a12c58b6701e8f747c2927f1f0074c6ba15f'
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,path)
    m=importlib.util.module_from_spec(spec);sys.modules[name]=m;spec.loader.exec_module(m);return m
n=load('e405_nginx',ROOT/'deploy/admin-nginx-e404.py')
# Import next to the unchanged QA helper without invoking any controller command.
c=load('e405_client',ROOT/'deploy/client-release-controller-e404.py')
def port():
    with socket.socket() as s:s.bind(('127.0.0.1',0));return s.getsockname()[1]
paths=['/','/api/sessions/current','/admin','/%61dmin','/ADMIN',
'/api/admin/sessions','/api/admin/links','/api/admin/config','/api/admin/diagnostic',
'/api/admin/files/e404-probe','/api/admin/sessions/e404-probe/export',
'/api/%61dmin/sessions','/api/ADMIN/sessions','/.env']
app_port=int(os.environ['E405_APP_PORT']);results={}
with tempfile.TemporaryDirectory(prefix='imprint-e405-exact-') as temp:
    d=Path(temp);https=port();http=port()
    subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1',
        '-keyout',str(d/'key.pem'),'-out',str(d/'cert.pem'),'-subj','/CN='+DOMAIN,
        '-addext','subjectAltName=DNS:'+DOMAIN],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    old='server { listen 80; server_name '+DOMAIN+'; return 301 https://$host$request_uri; }\nserver { listen 443 ssl; server_name '+DOMAIN+'; ssl_certificate /etc/letsencrypt/live/'+DOMAIN+'/fullchain.pem; ssl_certificate_key /etc/letsencrypt/live/'+DOMAIN+'/privkey.pem;\n'+n.OLD_SNIPPET+'\n}'
    fixed=n.rewrite(old)
    # The single proposed route change: exact /admin normalizes its upstream URI.
    assert fixed.count('proxy_pass http://127.0.0.1:3000/admin;')==1
    original=fixed.replace('proxy_pass http://127.0.0.1:3000/admin;','proxy_pass http://127.0.0.1:3000;')
    for label,config in [('original_e404',original),('corrected_e405',fixed)]:
        config=config.replace('listen 80;',f'listen 127.0.0.1:{http};').replace('listen 443 ssl;',f'listen 127.0.0.1:{https} ssl;')
        config=config.replace('/etc/letsencrypt/live/'+DOMAIN+'/fullchain.pem',str(d/'cert.pem')).replace('/etc/letsencrypt/live/'+DOMAIN+'/privkey.pem',str(d/'key.pem'))
        config=config.replace('http://127.0.0.1:3000',f'http://127.0.0.1:{app_port}')
        whole='pid '+str(d/'nginx.pid')+';\nerror_log '+str(d/'error.log')+';\nevents {}\nhttp { access_log off; '+config+'\n}\n'
        (d/'nginx.conf').write_text(whole)
        subprocess.run(['nginx','-t','-c',str(d/'nginx.conf'),'-p',temp],check=True,capture_output=True)
        proc=subprocess.Popen(['nginx','-c',str(d/'nginx.conf'),'-p',temp,'-g','daemon off; master_process off;'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        observations={}
        def fixture_run(*args,capture=True,timeout=8):
            # Preserve actual health logic, changing only the disposable endpoint/CA.
            a=list(args)
            assert a[0]=='curl'
            a=[v.replace(DOMAIN+':443:127.0.0.1',DOMAIN+':'+str(https)+':127.0.0.1').replace('https://'+DOMAIN+'/',f'https://{DOMAIN}:{https}/') for v in a]
            a[1:1]=['--cacert',str(d/'cert.pem')]
            p=subprocess.run(a,text=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=timeout)
            if p.returncode:raise c.Blocked('fixture curl failed')
            value=p.stdout.strip()
            body,code,kind=value.rsplit('\n',2)
            path=args[-1].split(DOMAIN,1)[-1]
            observations[path]={'status':int(code),'content_type':kind.split(';')[0],'body_bytes':len(body.encode()),
                'login_shell': 'studio-login' in body,
                'login_required':body.strip()=='{"error":"Sign in required."}'}
            return value
        c.run=fixture_run
        try:
            for _ in range(60):
                try:
                    if c.http_check(3000,'/',True):break
                except (OSError,subprocess.TimeoutExpired):pass
                time.sleep(.1)
            checks=[]
            for path in paths:
                ok=c.http_check(3000,path,True)
                checks.append({'path':path,'passed':ok,**observations.get(path,{})})
            results[label]={'checks':checks,'passed':all(x['passed'] for x in checks)}
        finally:
            proc.terminate();proc.wait(timeout=5)
    result={'scope':'immutable deployed app in disposable Docker + real TLS/Nginx, anonymous GET only',
        'source_sha':SOURCE,'results':results,'live_server_changed':False,'interview_run':False,'admin_login':False}
    (ROOT/'evidence').mkdir(exist_ok=True)
    (ROOT/'evidence/e405-exact-image.json').write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps(result,indent=2))
    assert results['corrected_e405']['passed'],'Corrected public checks did not all pass'
    assert not results['original_e404']['passed'],'Original failure not reproduced; do not assume this is the diagnosis'
    assert [x['path'] for x in results['original_e404']['checks'] if not x['passed']]==['/%61dmin'],'Failure differs from expected encoded static route'
