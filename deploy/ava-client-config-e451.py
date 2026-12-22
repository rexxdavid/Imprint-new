#!/usr/bin/python3
"""One-shot E451 client configuration for the already paired image.
Run as root with -IB. No migrations, invitations, account changes or inference.
check creates an unexposed temporary application with the proposed settings.
activate requires the same exact confirmed revision, plus prior hardware acceptance.
"""
import contextlib, fcntl, importlib.util, json, os, re, stat, subprocess, sys, tempfile, time, uuid
from pathlib import Path
from urllib.request import Request, build_opener, HTTPRedirectHandler, ProxyHandler

KEY = Path('/etc/imprint/ava-client.key')
PAIR = Path('/usr/local/lib/imprint-paired-release-e391.py')
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args): return None

def require(ok, msg):
    if not ok: raise RuntimeError(msg)

def execute(*args, timeout=60, stdin=None):
    result=subprocess.run(args,capture_output=True,text=True,timeout=timeout,input=stdin)
    if result.returncode and stdin is not None:
        print("private check",next((stage for stage in ('login','client config','logout','limit','fetch failed') if 'Error: '+stage in result.stderr),'failed'))
    require(result.returncode==0,'runtime check failed')
    return result.stdout.strip()

def read_key():
    meta=KEY.lstat()
    require(stat.S_ISREG(meta.st_mode) and meta.st_uid==0 and stat.S_IMODE(meta.st_mode)==0o600,'key storage')
    key=KEY.read_text().strip()
    require(re.fullmatch(r'sk-or-v1-[0-9a-f]{64}',key),'key format')
    request=Request('https://openrouter.ai/api/v1/key',headers={'Authorization':'Bearer '+key})
    with build_opener(ProxyHandler({}),NoRedirect()).open(request,timeout=12) as response:
        data=json.load(response)['data']
    require(data['limit']==10 and data['limit_reset'] is None and data['is_management_key'] is False and
            data['limit_remaining']==10 and data['usage']==0,'initial live credit')
    return key

def prepare(c,old,qa,key):
    env=c.environment(old['Config']['Env'])
    require(env.get('IMPRINT_ENABLE_CLIENT_AI')=='0' and env.get('IMPRINT_REALTIME_SEMANTIC')=='0' and
        not env.get('IMPRINT_AVA_CLIENT_KEY') and not env.get('IMPRINT_OPENROUTER_API_KEY') and
        'IMPRINT_AVA_QA' not in env and env.get('NODE_ENV')=='production','unexpected source settings')
    require(not any(key in v for v in qa['Config']['Env']),'shared key')
    env['DATABASE_URL_UNPOOLED']=env.get('DATABASE_URL_UNPOOLED') or env['DATABASE_URL']
    env.update(IMPRINT_ENABLE_CLIENT_AI='1',IMPRINT_REALTIME_SEMANTIC='1',IMPRINT_REALTIME_LOCAL='0',
        IMPRINT_SEMANTIC_PROVIDER_CLEARED='1',IMPRINT_ENABLE_FOLLOWUP='0',
        IMPRINT_OPENROUTER_RETENTION='approved_safety_retention',IMPRINT_OPENROUTER_MODELS='openai/gpt-6.2-sol',
        IMPRINT_AVA_CLIENT='1',IMPRINT_AVA_CLIENT_KEY=key,IMPRINT_AVA_CLIENT_CAP_USD='10',
        IMPRINT_AVA_CLIENT_VOICE='1',IMPRINT_AVA_CLIENT_FILES='1')
    return c.canonical_environment([k+'='+v for k,v in env.items()])

# Test authenticated configuration through the normal application. Close this new login only.
PROBE="""
const origin="http://127.0.0.1:3000/api/admin/";
// This isolated test connects directly from its own loopback in place of the TLS proxy.
const headers={'X-Real-IP':'127.0.0.1','Content-Type':'application/json','Sec-Fetch-Site':'same-origin'};
const login = await fetch(origin+"login",{method:"POST",headers,body:JSON.stringify({key:process.env.IMPRINT_ADMIN_KEY})});
if(!login.ok) throw Error("login");
headers.Cookie=login.headers.get("set-cookie").split(";")[0];
try {
  const cfg=await (await fetch(origin+"config",{headers})).json();
  if(cfg.llm!==true || cfg.clientAva!==true || cfg.adminConfigured!==true) throw Error("client config");
  const meter=await (await fetch('https://openrouter.ai/api/v1/key',{redirect:'error',headers:{Authorization:'Bearer '+process.env.IMPRINT_AVA_CLIENT_KEY}})).json();
  if(meter.data.limit!==10 || meter.data.usage!==0 || meter.data.limit_reset!==null || meter.data.is_management_key!==false) throw Error("limit");
} finally {
  if(!(await fetch(origin+"logout",{method:"POST",headers,body:'{}'})).ok) throw Error("logout");
}
console.log("verified");
"""
def probe(name):
    result=execute('docker','exec','-i','-u','node','-w','/app',name,'node','--input-type=module','-',stdin=PROBE)
    require(result=='verified','private verification')

def verify_image(c,name,old,env):
    now=json.loads(execute('docker','container','inspect',name))[0]
    require(now['Image']==old['Image'] and now['Config']['Image']==old['Config']['Image'] and
          c.canonical_environment(now['Config']['Env'])==env,'candidate identity')
    return now

def preview(c,args,old,env):
    name='imprint-ava-preflight-'+uuid.uuid4().hex[:12]
    test=list(args)
    test[test.index('--name')+1]=name
    test[test.index('--restart')+1]='no'
    i=test.index('-p')
    require(test[i+1]=='127.0.0.1:3000:3000','binding')
    del test[i:i+2]
    require('--publish' not in test and '-p' not in test,'private binding')
    container=execute(*test)
    try:
        require(not verify_image(c,name,old,env)['HostConfig']['PortBindings'],'exposed candidate')
        for _ in range(30):
            p=subprocess.run(['docker','exec',name,'node','-e',
                'fetch("http://127.0.0.1:3000/").then(r=>process.exit(r.status===200?0:1))'],
                capture_output=True,timeout=10)
            if p.returncode==0: break
            time.sleep(1)
        else: raise RuntimeError('candidate not ready')
        probe(name)
    finally:
        require(re.fullmatch('[0-9a-f]{64}',container) and execute('docker','inspect','--format','{{.Id}}',name)==container,'preview identity')
        execute('docker','rm','-f',container)

def activate(m,c,plan,policy,old,baseline,env,args,sha):
    backup=c.backup_database()
    require(c.qa.shutil.disk_usage(c.STATE).free>=4*c.qa.GIB,'storage reserve')
    require(m.binding(c,m.boundaries(c,m.plan()))==baseline and m.plan()==plan and m.read(c.POLICY)==policy,'drift')
    c.audit('ava_live_settings_backup',sha=sha,backup=backup,full_restore_tested=False)
    fingerprint=c.environment_fingerprint(env)
    client={**policy,'environment_sha256':fingerprint,'semantic_client_processing_approved':True}
    paired={**plan,'environment_sha256':fingerprint}
    ref='ava-live-'+uuid.uuid4().hex[:12]
    previous='imprint-client-previous-'+ref
    m.atomic(m.STATE/(ref+'-pre.json'),{'policy':policy,'plan':plan,'previous':previous,'before':baseline})
    stopped=renamed=changed=False
    try:
        execute('docker','update','--restart=no',c.APP)
        stopped=True
        execute('docker','stop',c.APP)
        execute('docker','rename',c.APP,previous)
        renamed=True
        execute(*args)
        verify_image(c,c.APP,old,env)
        for _ in range(30):
            if c.client_health() and c.public_health(): break
            time.sleep(2)
        else: raise RuntimeError('health')
        probe(c.APP)
        changed=True
        m.atomic(c.POLICY,client)
        m.atomic(m.PLAN,paired)
        current=m.binding(c,m.boundaries(c,m.plan()))
        require(current=={**baseline,'client_id':current['client_id'],'client_settings':fingerprint},'identity')
        require(m.plan()==paired and m.read(c.POLICY)==client,'pins')
        m.atomic(m.STATE/(ref+'-post.json'),{'after':current,'at':int(time.time()),'sha':sha})
        c.audit('ava_live_settings_applied',sha=sha,previous_container=previous)
    except BaseException:
        if changed:
            m.atomic(c.POLICY,policy)
            m.atomic(m.PLAN,plan)
        if renamed:
            if subprocess.run(['docker','inspect',c.APP],capture_output=True).returncode==0:
                execute('docker','update','--restart=no',c.APP)
                execute('docker','stop',c.APP)
                execute('docker','rename',c.APP,'imprint-client-failed-'+ref)
            execute('docker','rename',previous,c.APP)
        execute('docker','update','--restart='+c.restart_policy(old),c.APP)
        if stopped: execute('docker','start',c.APP)
        for _ in range(30):
            if c.client_health() and c.public_health(): break
            time.sleep(2)
        require(m.binding(c,m.boundaries(c,m.plan()))==baseline,'rollback')
        print('previous configuration restored',flush=True)
        raise
    print('client configuration active, published health and paired controls verified')

def main():
    os.umask(0o077)
    require(os.geteuid()==0 and len(sys.argv)==3,'arguments')
    action,sha=sys.argv[1:]
    require(action in ('check','activate') and re.fullmatch('[a-f0-9]{40}',sha),'action')
    require(PAIR.lstat().st_uid==0 and stat.S_ISREG(PAIR.lstat().st_mode) and not PAIR.lstat().st_mode&0o022,'controller')
    spec=importlib.util.spec_from_file_location('paired',PAIR)
    m=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    with contextlib.ExitStack() as stack:
        for filename in ['imprint-qa-install.lock','imprint-release.lock','imprint-qa-deploy.lock']:
            f=stack.enter_context(open('/run/lock/'+filename,'a'))
            fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB)
        c=m.load_helpers()
        plan=m.plan()
        require(plan['mode']=='automatic' and plan['confirmed']['sha']==sha and not plan.get('pending'),'confirmed pair')
        objects=m.boundaries(c,plan)
        baseline=m.binding(c,objects)
        old,qa,db,qdb=objects
        policy=c.read_policy(old)
        require(old['Image']==qa['Image'] and old['Config']['Image']==qa['Config']['Image']=='imprint-staging:'+sha and
            policy['enabled'] is False,'image mismatch')
        print('paired revision and existing policy verified',flush=True)
        env=prepare(c,old,qa,read_key())
        print('dedicated initial lifetime limit 10, usage 0, no reset',flush=True)
        with tempfile.TemporaryDirectory(dir=m.STATE) as tmp:
            envfile=Path(tmp)/'client.env'
            envfile.write_text('\n'.join(env)+'\n')
            args=c.client_run_args(old,sha,envfile)
            preview(c,args,old,env)
            require(m.binding(c,m.boundaries(c,m.plan()))==baseline,'runtime changed')
            print('private client configuration, Studio and provider meter verified, public unchanged',flush=True)
            if action=='activate':
                activate(m,c,plan,policy,old,baseline,env,args,sha)

if __name__=='__main__':
    try: main()
    except BaseException as error:
        import traceback
        print('halt',type(error).__name__,[f.lineno for f in traceback.extract_tb(error.__traceback__) if f.filename==__file__])
        sys.exit(1)
