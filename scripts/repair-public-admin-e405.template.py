#!/usr/bin/python3
"""Reviewed E405 correction after the rolled-back E404 admin publication. No database/container/key changes.
Updates only the existing routing/health policy together; exact prior bytes retained.
"""
from __future__ import annotations
import argparse,base64,contextlib,fcntl,hashlib,importlib.util,json,os,stat,sys,tempfile,time,types,urllib.request,uuid,zlib
from pathlib import Path
BUNDLE='__BUNDLE__'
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
PREVIOUS_RECORD=Path('/var/lib/imprint-admin-public-e404')
RECORD=Path('/var/lib/imprint-admin-public-e405')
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
    fd,name=tempfile.mkstemp(prefix='.e405-',dir=p.parent)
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

def verify_previous_rollback(old,modes):
    """Authorize only the single recorded E404 failure after exact prior restoration.
    Read all metadata privately. Never delete, rename or replace the earlier record.
    """
    secure(PREVIOUS_RECORD,True)
    require(stat.S_IMODE(PREVIOUS_RECORD.lstat().st_mode)==0o700,'unsafe_previous_record_mode')
    require(not (PREVIOUS_RECORD/'receipt.json').exists() and not (PREVIOUS_RECORD/'receipt.json').is_symlink(),'previous_publication_already_succeeded')
    error=PREVIOUS_RECORD/'failed.json'
    failure=json.loads(read_bytes(error,4096))
    require(stat.S_IMODE(error.lstat().st_mode)==0o600 and failure=={
        'event':'public_admin_setup_stopped','previous_configuration_restored':True,'retry_requires_review':True},
        'reviewed_rollback_receipt_missing')
    matches=list(BACKUPS.glob('admin-e404-*'))
    require(len(matches)==1,'ambiguous_previous_publication_backup')
    archive=matches[0]
    import re
    require(re.fullmatch(r'admin-e404-[a-f0-9]{12}',archive.name) is not None,'invalid_previous_backup_name')
    secure(archive,True)
    require(stat.S_IMODE(archive.lstat().st_mode)==0o700,'unsafe_previous_backup_mode')
    expected={'files':[{'path':str(x),'sha256':digest(old[x]),'mode':modes[x]} for x in FILES]}
    require(json.loads(read_bytes(archive/'manifest.json',8192))==expected,'previous_originals_not_restored')
    require(not (archive/'result.json').exists() and not (archive/'result.json').is_symlink(),'previous_publication_result_present')
    for i,x in enumerate(FILES):
        require(read_bytes(archive/f'{i:02d}-{x.name}')==old[x],'previous_backup_differs_from_restored_config')
    return archive

PROBE_PATHS=('/', '/api/sessions/current', '/admin', '/%61dmin', '/ADMIN',
    '/api/admin/sessions', '/api/admin/links', '/api/admin/config',
    '/api/admin/diagnostic', '/api/admin/files/e404-probe',
    '/api/admin/sessions/e404-probe/export', '/api/%61dmin/sessions',
    '/api/ADMIN/sessions', '/.env')
def health_results(client):
    # Run the original strict checks without printing response bodies/credentials.
    return [{'path':path,'passed':client.http_check(3000,path,True)} for path in PROBE_PATHS]

def check_encoded_static_route(client):
    raw=client.run('curl','--silent','--show-error','--max-time','6','--noproxy','*',
        '--output','-','--write-out','\n%{http_code}\n%{content_type}',
        'http://127.0.0.1:3000/%61dmin',timeout=8)
    body,code,kind=raw.rsplit('\n',2)
    require(len(body.encode())<=262144 and code=='404' and kind.startswith('text/html'),
        'encoded_static_route_differs_from_reproduced_case')

def install():
    rows=sources()
    require(not RECORD.exists() and not RECORD.is_symlink(),'publication_already_attempted_review_existing_receipt')
    for p in (HELPERS,PAIR.parent,PUBLIC.parent,CP.parent,RECORD.parent,BACKUPS):secure(p,True)
    old={p:read_bytes(p) for p in FILES};modes={p:stat.S_IMODE(p.lstat().st_mode) for p in FILES}
    previous_backup=verify_previous_rollback(old,modes)
    require(digest(old[CLIENT])==OLD_CLIENT and digest(old[PAIR])==OLD_PAIR,'installed_controller_revision_changed')
    p=module('e404_original_pair',old[PAIR].decode());c=p.load_helpers();policy=p.plan()
    require(policy['mode']=='automatic' and policy['workflow_blob']==OLD_WORKFLOW,'expected_completed_automatic_release_required')
    objects=p.boundaries(c,policy);before=p.binding(c,objects)
    require(objects[0]['Config']['Image']==objects[1]['Config']['Image']=='imprint-staging:'+EXPECTED_APP,'canonical_link_application_not_active')
    require(objects[0]['Image']==objects[1]['Image'],'qa_client_image_mismatch')
    check_direct_admin(c);check_encoded_static_route(c);verify_workflow()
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
    archive=BACKUPS/('admin-e405-'+uuid.uuid4().hex[:12]);archive.mkdir(mode=0o700)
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
        checks=[]
        for _ in range(12):
            checks=health_results(fresh)
            if all(row['passed'] for row in checks):break
            time.sleep(.5)
        report={'event':'public_admin_health_results','checks':checks,'passed':all(row['passed'] for row in checks)}
        write(RECORD/'health-checks.json',encoded(report),0o600)
        write(archive/'health-checks.json',encoded(report),0o600)
        print(json.dumps(report,sort_keys=True),flush=True)
        require(report['passed'] and fresh.public_health(),'authenticated_public_health_checks_failed')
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
                 'private_configuration_backup':str(archive),'previous_E404_failure_preserved':True,'reviewed_correction':'canonical_static_admin_upstream','next_action':'run_existing_paired_release_for_external_confirmation'}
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
    parser=argparse.ArgumentParser();parser.add_argument('--repair-reviewed-admin-publication',action='store_true',required=True);parser.parse_args()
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
