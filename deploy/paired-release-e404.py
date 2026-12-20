#!/usr/bin/python3
"""Root-owned E391 coordinator. No migration, cleanup, shell or provider calls.
Old QA/client controllers remain byte-identical and disabled outside this process.
A root-owned state permits one pinned trial; trusted external checks unlock updates.
"""
from __future__ import annotations
import contextlib, fcntl, hashlib, importlib.util, json, os, re, signal, stat
import subprocess, sys, tempfile, time
from pathlib import Path

HELPERS=Path('/usr/local/lib/imprint-release-e380')
HASHES={'qa-release-controller.py':'67c52896eb213863baf2d4dff5e2606de81befaec50f19550b84d2f1022c563b',
        'client-release-controller.py':'6cbab27d60e1842786b302d94583e1eafd7d46faa5b768e16e841ee31225c976'}
STATE=Path('/var/lib/imprint-paired-release')
PLAN=Path('/etc/imprint/paired-release-policy.json')
CLIENT_POLICY=Path('/etc/imprint/client-release-policy.json')
QA_ENABLE=Path('/etc/imprint/qa-automation-enabled')
WORKFLOW='.github/workflows/paired-release-e391.yml'
REPO='rexxdavid/Imprint-new'
BRANCH='feature/integrated-discovery-e229'
PUBLIC_STEP='Verify external public HTTPS and access controls'
JOB='release'
SHA=re.compile(r'[a-f0-9]{40}')
DIGEST=re.compile(r'[a-f0-9]{64}')

class Blocked(RuntimeError): pass

def require(condition,code):
    if not condition:raise Blocked(code)

def secure(p,directory=False):
    s=Path(p).lstat()
    require((stat.S_ISDIR(s.st_mode) if directory else stat.S_ISREG(s.st_mode)) and s.st_uid==0 and not s.st_mode&0o022,'unsafe_root_owned_path')

def read(p,limit=32768):
    secure(p);require(p.stat().st_size<=limit,'oversized_private_record')
    data=json.loads(p.read_text());require(isinstance(data,dict),'invalid_private_record');return data

def atomic(p,data):
    fd,name=tempfile.mkstemp(prefix='.e391-',dir=p.parent)
    try:
        with os.fdopen(fd,'w') as out:
            json.dump(data,out,sort_keys=True);out.write('\n');out.flush();os.fsync(out.fileno())
        os.replace(name,p)
        d=os.open(p.parent,os.O_DIRECTORY)
        try:os.fsync(d)
        finally:os.close(d)
    finally:
        if os.path.exists(name):os.unlink(name)

def load_helpers():
    secure(HELPERS,True)
    for name,digest in HASHES.items():
        p=HELPERS/name;secure(p)
        require(hashlib.sha256(p.read_bytes()).hexdigest()==digest,'installed_controller_revision_changed')
    spec=importlib.util.spec_from_file_location('e391client',HELPERS/'client-release-controller.py')
    c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c);return c

def plan():
    p=read(PLAN)
    require(p.get('version')==1 and p.get('repository')==REPO and p.get('branch')==BRANCH,'policy_scope_mismatch')
    require(p.get('mode') in ('supervised','running','awaiting_confirmation','automatic','paused'),'invalid_release_mode')
    require(SHA.fullmatch(p.get('trial_sha','')) is not None and SHA.fullmatch(p.get('workflow_blob','')) is not None,'invalid_policy_pin')
    require(DIGEST.fullmatch(p.get('environment_sha256','')) is not None and DIGEST.fullmatch(p.get('nginx_sha256','')) is not None,'invalid_settings_pin')
    return p

def emit(event,**fields):
    row={'event':event,'scope':'qa-to-client','broker':'E391-PAIR','at':time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime()),**fields}
    with (STATE/'events.jsonl').open('a') as f:
        f.write(json.dumps(row,sort_keys=True)+'\n');f.flush();os.fsync(f.fileno())
    print(json.dumps(row,sort_keys=True),flush=True)

def envelope(raw):
    require(len(raw)<=8192,'token_envelope_too_large')
    e=json.loads(raw)
    require(isinstance(e,dict) and set(e)=={'token','run_id','run_attempt'},'invalid_token_envelope')
    require(type(e['run_id']) is int and e['run_id']>0 and type(e['run_attempt']) is int and 0<e['run_attempt']<10000,'invalid_workflow_identity')
    return e

def workflow_context(gh,p,e,external=False):
    rid=e['run_id'];attempt=e['run_attempt']
    r=gh.get('/actions/runs/'+str(rid))
    require(r.get('head_repository',{}).get('full_name')==REPO and r.get('head_branch')=='main' and
      r.get('path','').split('@')[0]==WORKFLOW and r.get('event') in ('push','workflow_dispatch','workflow_run') and
      r.get('run_attempt')==attempt and r.get('status')=='in_progress','untrusted_or_stale_workflow')
    commit=r.get('head_sha','');require(SHA.fullmatch(commit) is not None,'invalid_workflow_source')
    tree=gh.get('/git/trees/'+commit+'?recursive=1')
    require(tree.get('truncated') is False,'truncated_workflow_tree')
    entries=[x for x in tree.get('tree',[]) if x.get('path')==WORKFLOW]
    require(len(entries)==1 and entries[0].get('sha')==p['workflow_blob'],'trusted_workflow_changed')
    if external:
        jobs=gh.get(f'/actions/runs/{rid}/attempts/{attempt}/jobs?per_page=100')
        require(type(jobs.get('total_count')) is int and jobs['total_count']<=100,'incomplete_workflow_jobs')
        rows=[j for j in jobs.get('jobs',[]) if j.get('name')==JOB and j.get('run_id')==rid]
        require(len(rows)==1,'missing_trusted_release_job')
        steps=[s for s in rows[0].get('steps',[]) if s.get('name')==PUBLIC_STEP]
        require(len(steps)==1 and steps[0].get('status')=='completed' and steps[0].get('conclusion')=='success','external_public_checks_not_verified')
    return {'run_id':rid,'run_attempt':attempt,'workflow_sha':commit}

def boundaries(c,p):
    require(not QA_ENABLE.exists() and not QA_ENABLE.is_symlink(),'individual_qa_policy_must_remain_disabled')
    cp=read(CLIENT_POLICY)
    require(cp.get('enabled') is False,'individual_client_policy_must_remain_disabled')
    current=c.container_snapshot()
    checked=c.read_policy(current[0],False)
    require(checked['environment_sha256']==p['environment_sha256'] and checked['nginx_sha256']==p['nginx_sha256'],'publication_settings_changed')
    require(c.client_health() and c.public_health() and c.qa.health(3002),'published_application_health_failed')
    return current

def binding(c,objects):
    client,qa,db,qdb=objects
    return {'client_id':client['Id'],'qa_id':qa['Id'],'client_image':client['Image'],'qa_image':qa['Image'],
      'client_tag':client['Config']['Image'],'qa_tag':qa['Config']['Image'],
      'db_id':db['Id'],'qa_db_id':qdb['Id'],
      'db_mounts':c.digest(db['Mounts']),'qa_db_mounts':c.digest(qdb['Mounts']),
      'client_settings':c.environment_fingerprint(client['Config']['Env']),
      'qa_settings':c.digest(sorted(qa['Config']['Env']))}

@contextlib.contextmanager
def delegated_policies(c):
    """Enable only these imported modules under the held release lock, not wrappers."""
    cp=read(CLIENT_POLICY);require(cp.get('enabled') is False,'individual_client_policy_enabled')
    original_q,original_c=c.qa.ENABLED,c.POLICY
    with tempfile.TemporaryDirectory(prefix='delegated-',dir=STATE) as tmp:
        d=Path(tmp);q=d/'qa';q.write_text('qa-only\n');q.chmod(0o600)
        cp['enabled']=True;f=d/'client';atomic(f,cp)
        c.qa.ENABLED=q;c.POLICY=f
        try:yield
        finally:c.qa.ENABLED=original_q;c.POLICY=original_c

def check_qa_ledger(c,names):
    out=c.run('docker','exec','imprint-qa-db','sh','-ec',
      'exec psql -X -w -U "$POSTGRES_USER" -d imprint_qa -At -v ON_ERROR_STOP=1 -c "SELECT name FROM public.schema_migrations ORDER BY name"')
    require(out.splitlines()==names,'qa_ledger_changed_no_automatic_migrations')

def validate_pair(c,sha,gh):
    client,qa,db,qdb=c.container_snapshot()
    artifact,runs=c.qa.verify_release(gh,sha,client['Config']['Image'].split(':')[1])
    c.verify_client_ledger(artifact['migration_names']);check_qa_ledger(c,artifact['migration_names'])
    receipt=c.safe_json(c.QA_RECEIPT);c.check_receipt(receipt,sha,qa,artifact,runs)
    require(client['Config']['Image']==qa['Config']['Image']=='imprint-staging:'+sha and client['Image']==qa['Image'],'pair_not_same_verified_image')
    client_receipt=c.safe_json(c.STATE/'verified-release.json')
    require(client_receipt.get('sha')==sha and client_receipt.get('image_id')==client['Image'] and client_receipt.get('scope')=='client-runtime','client_activation_receipt_missing')
    return binding(c,(client,qa,db,qdb)),artifact


def load_staged_resume():
    path=Path('/usr/local/lib/imprint-staged-e396/resume-staged-e396.py')
    secure(path.parent,True);secure(path)
    require(hashlib.sha256(path.read_bytes()).hexdigest()=='cdbb37f84cb7466bed7d46a1d884f70823b211da5798a76096cfd09aceed0d2f','staged_resume_module_changed')
    spec=importlib.util.spec_from_file_location('e396resume',path)
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module

def release(c,p,sha,e):
    staged=load_staged_resume() if p['mode']=='supervised' and p.get('staged_resume')=='E396' else None
    require(p['mode'] in ('supervised','automatic','awaiting_confirmation'),'release_mode_not_ready')
    require(p['mode']=='automatic' or sha==p['trial_sha'],'only_approved_trial_sha_permitted')
    gh=c.qa.GitHub(e['token']);context=workflow_context(gh,p,e)
    current=boundaries(c,p)
    artifact,runs=c.qa.verify_release(gh,sha,current[1]['Config']['Image'].split(':')[1])
    c.verify_client_ledger(artifact['migration_names']);check_qa_ledger(c,artifact['migration_names'])
    if p['mode']=='awaiting_confirmation':
        require(p.get('pending',{}).get('sha')==sha,'confirmation_required_before_another_release')
        now,_=validate_pair(c,sha,gh)
        require(now==p['pending']['binding'],'pair_changed_before_confirmation')
        p['pending'].update(context);atomic(PLAN,p)
        emit('paired_release_awaiting_confirmation',sha=sha,automatic_releases_enabled=False,reused=True);return
    before=binding(c,current)
    prepared=staged.prepare(c,p,sha,gh,artifact,runs,before) if staged else None
    if staged:
        require(binding(c,boundaries(c,p))==before,'runtime_changed_during_staged_proof')
        staged.consume(prepared,context)
    p['mode']='running';p['pending']={'sha':sha,**context,'started_at':int(time.time())};atomic(PLAN,p)
    try:
        with delegated_policies(c):
            if staged:
                staged.release_qa(c,sha,gh,prepared,lambda:binding(c,c.container_snapshot()))
            else:
                c.qa.release(sha,e['token'])
            # Mandatory precise QA receipt validation happens again inside client release.
            c.release(sha,e['token'])
        after,artifact=validate_pair(c,sha,gh)
        for key in ('db_id','qa_db_id','db_mounts','qa_db_mounts','client_settings','qa_settings'):
            require(after[key]==before[key],'protected_identity_or_settings_changed')
        boundaries(c,p)
        p['mode']='awaiting_confirmation';p['trial_sha']=sha
        p.pop('staged_resume',None)
        p['pending'].update(binding=after,artifact_id=artifact['id'],artifact_digest=artifact['digest'],released_at=int(time.time()))
        atomic(PLAN,p)
        emit('paired_release_awaiting_confirmation',sha=sha,image_id=after['client_image'],automatic_releases_enabled=False,
             external_checks_required=True,qa_passed=True,client_passed=True)
    except BaseException:
        p['mode']='paused';p['last_failure']={'sha':sha,'at':int(time.time())};atomic(PLAN,p)
        emit('paired_release_paused',sha=sha,automatic_releases_enabled=False,review_receipts_before_retry=True)
        raise

def confirm(c,p,sha,e):
    require(p['mode']=='awaiting_confirmation' and p.get('pending',{}).get('sha')==sha,'no_matching_supervised_release')
    gh=c.qa.GitHub(e['token'])
    require(e['run_id']==p['pending'].get('run_id') and e['run_attempt']==p['pending'].get('run_attempt'),'confirmation_workflow_mismatch')
    require(0<=int(time.time())-p['pending'].get('released_at',0)<=3600,'confirmation_expired')
    # GitHub can take a moment to record the immediately preceding completed step.
    for n in range(8):
        try:workflow_context(gh,p,e,True);break
        except Blocked as error:
            if str(error)!='external_public_checks_not_verified' or n==7:raise
            time.sleep(2)
    boundaries(c,p);actual,artifact=validate_pair(c,sha,gh)
    require(actual==p['pending']['binding'] and artifact['id']==p['pending']['artifact_id'] and artifact['digest']==p['pending']['artifact_digest'],'confirmation_provenance_changed')
    p['mode']='automatic';p['confirmed']={**p.pop('pending'),'confirmed_at':int(time.time())};atomic(PLAN,p)
    emit('paired_automation_enabled',sha=sha,automatic_releases_enabled=True,
         external_checks_verified=True,public_route_verified=True,run_id=e['run_id'],run_attempt=e['run_attempt'])

def main():
    os.umask(0o077);require(os.geteuid()==0,'administrator_context_required');secure(STATE,True)
    require(len(sys.argv) in (2,3),'invalid_command')
    command=sys.argv[1];require(command in ('status','release','confirm'),'invalid_command')
    require((command=='status' and len(sys.argv)==2) or (command!='status' and len(sys.argv)==3 and SHA.fullmatch(sys.argv[2])),'invalid_fixed_target')
    with contextlib.ExitStack() as locks:
        names=['imprint-release.lock'] if command=='status' else ['imprint-qa-install.lock','imprint-release.lock']
        for name in names:
            lock=locks.enter_context(open('/run/lock/'+name,'a'))
            try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
            except BlockingIOError:raise Blocked('another_release_operation_active') from None
        c=load_helpers();p=plan()
        if command=='status':
            objects=boundaries(c,p)
            emit('paired_status',mode=p['mode'],automatic_releases_enabled=p['mode']=='automatic',trial_sha=p['trial_sha'],
                 qa_image=objects[1]['Config']['Image'],client_image=objects[0]['Config']['Image'],public_healthy=True,admin_access='authenticated-public',
                 free_bytes=c.qa.shutil.disk_usage(STATE).free)
            return
        e=envelope(sys.stdin.buffer.read(8193))
        (release if command=='release' else confirm)(c,p,sys.argv[2],e)

if __name__=='__main__':
    signal.signal(signal.SIGTERM,lambda *_:(_ for _ in ()).throw(InterruptedError('terminated')))
    try:main()
    except BaseException as e:
        # Imported controller diagnostics are themselves controlled, but do not relay arbitrary text.
        code=str(e) if isinstance(e,Blocked) else 'controller_or_command_failed_'+type(e).__name__
        print(json.dumps({'event':'paired_operation_stopped','reason':code,'automatic_release_not_confirmed':True}),file=sys.stderr)
        sys.exit(1)
