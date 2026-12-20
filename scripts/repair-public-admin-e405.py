#!/usr/bin/python3
"""Reviewed E405 correction after the rolled-back E404 admin publication. No database/container/key changes.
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
