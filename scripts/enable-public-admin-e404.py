#!/usr/bin/python3
"""Owner-approved E404 HTTPS admin publication. No database/container/key changes.
Updates only the existing routing/health policy together; exact prior bytes retained.
"""
from __future__ import annotations
import argparse,base64,contextlib,fcntl,hashlib,importlib.util,json,os,stat,sys,tempfile,time,types,urllib.request,uuid,zlib
from pathlib import Path
BUNDLE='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'
EXPECTED_APP='c292a12c58b6701e8f747c2927f1f0074c6ba15f'
OLD_WORKFLOW='9a2a4a82148a0d762433b6c5d8d3b6d7c26c441e'
NEW_WORKFLOW='5ce05400a12a7c9435aa661e4883720f07f2bf3a'
OLD_CLIENT='cc7f15b5e311cbe2d23c320b883f29675a7374716accf04606c3d7dd20809c50'
OLD_PAIR='66dc416c85267b5a063909b564421fc4590156feb9614884b1cb52f81f084eb0'
HELPERS=Path('/usr/local/lib/imprint-release-e380')
CLIENT=HELPERS/'client-release-controller.py'
PAIR=Path('/usr/local/lib/imprint-paired-release-e391.py')
PUBLIC=Path('/etc/nginx/conf.d/imprint-public.conf')
CP=Path('/etc/imprint/client-release-policy.json')
PLAN=Path('/etc/imprint/paired-release-policy.json')
RECORD=Path('/var/lib/imprint-admin-public-e404')
BACKUPS=Path('/opt/imprint-backups')
FILES=(PUBLIC,CP,PLAN,CLIENT,PAIR)
class Blocked(RuntimeError):pass
def require(ok,code):
    if not ok:raise Blocked(code)
def digest(b):return hashlib.sha256(b).hexdigest()
def gitblob(b):return hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()
def secure(p,directory=False):
    s=p.lstat()
    require((stat.S_ISDIR(s.st_mode) if directory else stat.S_ISREG(s.st_mode)) and s.st_uid==0 and not s.st_mode&0o022,'unsafe_root_owned_path')
def read_bytes(p,limit=200000):
    secure(p);require(p.stat().st_size<=limit,'oversized_private_file');return p.read_bytes()
def write(p,data,mode):
    fd,name=tempfile.mkstemp(prefix='.e404-',dir=p.parent)
    try:
        os.fchmod(fd,mode)
        with os.fdopen(fd,'wb') as out:out.write(data);out.flush();os.fsync(out.fileno())
        os.replace(name,p)
        d=os.open(p.parent,os.O_DIRECTORY)
        try:os.fsync(d)
        finally:os.close(d)
    finally:
        if os.path.exists(name):os.unlink(name)
def encoded(value):return (json.dumps(value,sort_keys=True,indent=2)+'\n').encode()
def module(name,source):
    m=types.ModuleType(name);sys.modules[name]=m;exec(compile(source,name,'exec'),m.__dict__);return m
def sources():
    raw=zlib.decompress(base64.b64decode(BUNDLE));require(len(raw)<=100000,'unexpected_bundle_size')
    rows=json.loads(raw);require(set(rows)=={'client','pair','nginx'},'unexpected_bundle_members')
    for row in rows.values():
        require(set(row)=={'source','sha256'} and digest(row['source'].encode())==row['sha256'],'bundle_hash_mismatch')
        compile(row['source'],'reviewed-source','exec')
    return rows
def verify_workflow():
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self,*args):return None
    url='https://raw.githubusercontent.com/rexxdavid/Imprint-new/main/.github/workflows/paired-release-e391.yml'
    with urllib.request.build_opener(NoRedirect).open(url,timeout=20) as response:data=response.read(32769)
    require(len(data)<=32768 and gitblob(data)==NEW_WORKFLOW,'reviewed_main_workflow_not_present')
def check_direct_admin(c):
    # Read-only probes through the already-running application, never real admin login.
    for path,expected in [('/admin','200'),('/api/admin/sessions','401'),('/api/admin/links','401'),('/api/admin/config','401'),('/api/admin/diagnostic','401'),('/api/admin/files/e404-probe','401'),('/api/admin/sessions/e404-probe/export','401')]:
        raw=c.run('curl','--silent','--show-error','--max-time','6','--noproxy','*','--output','-','--write-out','\n%{http_code}\n%{content_type}','http://127.0.0.1:3000'+path,timeout=8)
        body,code,kind=raw.rsplit('\n',2);require(len(body.encode())<=262144,'oversized_health_response')
        require(code==expected,'admin_authentication_boundary_failed')
        if path=='/admin':require(kind.startswith('text/html') and 'studio-login' in body and '/_next/' in body,'admin_login_shell_missing')
        else:require(kind.startswith('application/json') and json.loads(body)=={'error':'Sign in required.'},'unauthenticated_admin_data_exposed')
def install():
    rows=sources()
    require(not RECORD.exists() and not RECORD.is_symlink(),'publication_already_attempted_review_existing_receipt')
    for p in (HELPERS,PAIR.parent,PUBLIC.parent,CP.parent,RECORD.parent,BACKUPS):secure(p,True)
    old={p:read_bytes(p) for p in FILES};modes={p:stat.S_IMODE(p.lstat().st_mode) for p in FILES}
    require(digest(old[CLIENT])==OLD_CLIENT and digest(old[PAIR])==OLD_PAIR,'installed_controller_revision_changed')
    p=module('e404_original_pair',old[PAIR].decode());c=p.load_helpers();policy=p.plan()
    require(policy['mode']=='automatic' and policy['workflow_blob']==OLD_WORKFLOW,'expected_completed_automatic_release_required')
    objects=p.boundaries(c,policy);before=p.binding(c,objects)
    require(objects[0]['Config']['Image']==objects[1]['Config']['Image']=='imprint-staging:'+EXPECTED_APP,'canonical_link_application_not_active')
    require(objects[0]['Image']==objects[1]['Image'],'qa_client_image_mismatch')
    check_direct_admin(c);verify_workflow()
    n=module('e404_nginx',rows['nginx']['source']);new_route=n.rewrite(old[PUBLIC].decode()).encode()
    require(c.qa.shutil.disk_usage(BACKUPS).free>=1024**3,'insufficient_configuration_backup_headroom')
    cp=json.loads(old[CP]);require(cp['enabled'] is False,'individual_policy_must_stay_disabled')
    newcp=dict(cp,nginx_sha256=digest(new_route))
    newplan=dict(policy,mode='supervised',trial_sha=EXPECTED_APP,workflow_blob=NEW_WORKFLOW,
                 nginx_sha256=digest(new_route),admin_access='authenticated-public')
    # E396 was a consumed one-use resume, not authorization for this new public boundary.
    newplan.pop('staged_resume',None);newplan.pop('pending',None)
    proposed={PUBLIC:new_route,CP:encoded(newcp),PLAN:encoded(newplan),CLIENT:rows['client']['source'].encode(),PAIR:rows['pair']['source'].encode()}
    for x in FILES:require(read_bytes(x)==old[x],'configuration_changed_during_preflight')
    archive=BACKUPS/('admin-e404-'+uuid.uuid4().hex[:12]);archive.mkdir(mode=0o700)
    for i,x in enumerate(FILES):
        backup=archive/f'{i:02d}-{x.name}';write(backup,old[x],0o600)
        require(read_bytes(backup)==old[x],'backup_readback_failed')
    write(archive/'manifest.json',encoded({'files':[{'path':str(x),'sha256':digest(old[x]),'mode':modes[x]} for x in FILES]}),0o600)
    RECORD.mkdir(mode=0o700);mutated=False
    try:
        mutated=True
        write(PLAN,encoded(dict(policy,mode='paused')),modes[PLAN])
        for x in (CLIENT,PAIR,CP,PUBLIC):write(x,proposed[x],modes[x])
        c.run('nginx','-t');c.run('nginx','-s','reload')
        new=module('e404_public_pair',proposed[PAIR].decode());fresh=new.load_helpers()
        for _ in range(12):
            if fresh.public_health():break
            time.sleep(.5)
        require(fresh.public_health(),'authenticated_public_health_checks_failed')
        require(new.binding(fresh,fresh.container_snapshot())==before,'protected_runtime_identity_changed')
        write(PLAN,proposed[PLAN],modes[PLAN])
        require(new.plan()==newplan,'public_policy_readback_failed')
        require(new.binding(fresh,new.boundaries(fresh,newplan))==before,'protected_state_changed_after_publication')
        for x in FILES:require(read_bytes(x)==proposed[x],'installed_config_readback_failed')
        receipt={'event':'authenticated_admin_published','at':time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime()),
                 'admin_url':'https://imprintstudio.duckdns.org/admin','public_invitation_origin':'https://imprintstudio.duckdns.org',
                 'anonymous_admin_data_denied':True,'existing_admin_login_required':True,'login_rate_limit_configured':True,
                 'applications_databases_unchanged':True,'automatic_releases_enabled':False,'paired_mode':'supervised',
                 'public_checks_pending':True,'candidate_sha':EXPECTED_APP,'trusted_workflow_blob':NEW_WORKFLOW,
                 'private_configuration_backup':str(archive),'next_action':'run_existing_paired_release_for_external_confirmation'}
        write(RECORD/'receipt.json',encoded(receipt),0o600);write(archive/'result.json',encoded(receipt),0o600)
        print(json.dumps(receipt,sort_keys=True),flush=True);return receipt
    except BaseException:
        restored=True
        if mutated:
            for x in (CLIENT,PAIR,CP,PUBLIC,PLAN):
                try:write(x,old[x],modes[x])
                except BaseException:restored=False
            try:
                c.run('nginx','-t');c.run('nginx','-s','reload')
                require(all(read_bytes(x)==old[x] for x in FILES),'restore_readback_failed')
                for _ in range(12):
                    if c.public_health():break
                    time.sleep(.5)
                require(c.public_health(),'old_route_health_not_restored')
            except BaseException:restored=False
        failure={'event':'public_admin_setup_stopped','previous_configuration_restored':restored,'retry_requires_review':True}
        try:write(RECORD/'failed.json',encoded(failure),0o600)
        except BaseException:pass
        print(json.dumps(failure),file=sys.stderr,flush=True)
        raise

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--enable-authenticated-public-admin',action='store_true',required=True);parser.parse_args()
    require(os.geteuid()==0,'administrator_context_required');os.umask(0o077)
    with contextlib.ExitStack() as locks:
        for name in ('imprint-qa-install.lock','imprint-release.lock','imprint-qa-deploy.lock'):
            lock=locks.enter_context(open('/run/lock/'+name,'a'))
            try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
            except BlockingIOError:raise Blocked('another_release_operation_active') from None
        install()
if __name__=='__main__':
    try:main()
    except BaseException as e:
        code=str(e) if isinstance(e,Blocked) else 'stopped_'+type(e).__name__
        print(json.dumps({'event':'public_admin_setup_not_confirmed','reason':code,'retry_requires_review':True}),file=sys.stderr);sys.exit(1)
