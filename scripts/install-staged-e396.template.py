#!/usr/bin/python3
"""E396 one-command installation: repair if necessary, authorize one staged resume.
Arms the existing supervised workflow, never releases apps or enables automatic mode. Old code/history preserved.
"""
from __future__ import annotations
import argparse,base64,contextlib,fcntl,hashlib,json,os,stat,sys,time,types,uuid,zlib
from pathlib import Path
BUNDLE='__BUNDLE__'
OLD_PAIR_SHA='c43261ceb25f368260702ff5d1beb7b4a4c93b69ca9bd21b1e785b474ca9c4df'
PAIR=Path('/usr/local/lib/imprint-paired-release-e391.py')
ROOT=Path('/usr/local/lib/imprint-staged-e396')
STATE=Path('/var/lib/imprint-paired-release')
AUTH=STATE/'e396-authorization.json'
ATTEMPT=STATE/'e396-attempt.json'

class Blocked(RuntimeError):pass

def require(ok,code):
    if not ok:raise Blocked(code)

def load(name,source):
    module=types.ModuleType(name);sys.modules[name]=module
    exec(compile(source,name,'exec'),module.__dict__);return module

def sources():
    raw=zlib.decompress(base64.b64decode(BUNDLE));require(len(raw)<200000,'unexpected_bundle_size')
    rows=json.loads(raw);require(set(rows)=={'repair','resume','pair'},'unexpected_bundle_members')
    for row in rows.values():
        require(hashlib.sha256(row['source'].encode()).hexdigest()==row['sha256'],'bundle_hash_mismatch')
        compile(row['source'],'reviewed-source','exec')
    return rows

def install():
    rows=sources();r=load('e396_install_repair',rows['repair']['source'])
    r.secure(PAIR.parent,True);old=r.read_private(PAIR,65536)
    require(hashlib.sha256(old).hexdigest()==OLD_PAIR_SHA,'installed_coordinator_changed')
    old_mode=stat.S_IMODE(PAIR.lstat().st_mode)
    for path in (ROOT,AUTH,ATTEMPT):
        require(not path.exists() and not path.is_symlink(),'e396_installation_or_attempt_already_exists')
    r.secure(STATE,True);r.secure(r.ARCHIVES,True)
    p=load('e396_original_pair',old.decode());c=p.load_helpers();policy=p.plan()
    require(policy['mode']=='paused' and policy['trial_sha']==r.CANDIDATE and
            policy.get('last_failure',{}).get('sha')==r.CANDIDATE,'paused_trial_changed')
    before=p.binding(c,p.boundaries(c,policy));plan_bytes=r.read_private(r.PLAN)
    # Existing proofs are verified, never silently overwritten or treated as a new approval.
    if not r.PROOF.exists() and not r.PROOF.is_symlink():
        r.repair()
    else:
        require(r.read_json(r.PROOF).get('candidate_sha')==r.CANDIDATE,'existing_staged_proof_wrong_candidate')
        r.verify_loaded_image()
    proof=r.read_json(r.PROOF)
    staged=load('e396_install_resume',rows['resume']['source'])
    artifact={**r.ARTIFACT,'verified_run_attempts':[{'id':r.CI['run_id'],'attempt':r.CI['attempt']}]}
    staged.validate_pinned_proof(r,proof,artifact,[r.CI['run_id']])
    require(hashlib.sha256(r.read_private(r.BACKUP,65536)).hexdigest()==r.BACKUP_SHA,'backup_helper_changed')
    staged.capacity(c)
    require(p.binding(c,p.boundaries(c,policy))==before and r.read_private(r.PLAN)==plan_bytes,
            'protected_state_changed_before_installation')
    archive=r.ARCHIVES/('e396_'+uuid.uuid4().hex[:12]);archive.mkdir(mode=0o700)
    r.write_atomic(archive/'coordinator-before.py',old,old_mode)
    r.write_atomic(archive/'paired-policy-before.json',plan_bytes)
    armed=dict(policy);armed.update(mode='supervised',staged_resume='E396')
    armed_bytes=(json.dumps(armed,sort_keys=True,indent=2)+'\n').encode()
    auth={'version':1,'scope':'E396-one-use-cached-resume','candidate_sha':r.CANDIDATE,
          'authorized_at':int(time.time()),'runtime_binding':before,
          'policy_sha256':hashlib.sha256(armed_bytes).hexdigest(),
          'proof_sha256':hashlib.sha256(r.read_private(r.PROOF)).hexdigest()}
    replaced=False;authorized=False;armed_written=False
    try:
        ROOT.mkdir(mode=0o700)
        r.write_atomic(ROOT/'repair-helper-e394.py',rows['repair']['source'].encode())
        r.write_atomic(ROOT/'resume-staged-e396.py',rows['resume']['source'].encode())
        require(r.read_private(PAIR,65536)==old,'coordinator_changed_concurrently')
        r.write_atomic(PAIR,rows['pair']['source'].encode(),old_mode);replaced=True
        new=load('e396_installed_pair',r.read_private(PAIR,65536).decode())
        actual=new.load_staged_resume();actual.repair_module()
        require(new.binding(c,new.boundaries(c,new.plan()))==before and r.read_private(r.PLAN)==plan_bytes,
                'protected_state_changed_during_installation')
        r.save_json(AUTH,auth);authorized=True
        require(actual.private(AUTH)==auth,'staged_authorization_readback_failed')
        r.write_atomic(r.PLAN,armed_bytes);armed_written=True
        require(new.plan()==armed,'supervised_policy_readback_failed')
        receipt={'event':'staged_resume_installed','candidate_sha':r.CANDIDATE,
                 'applications_unchanged':True,'paired_mode':'supervised','automatic_releases_enabled':False,
                 'helper_and_local_image_verified':True,'one_use_authorization':True,
                 'authorization_valid_seconds':staged.MAX_AGE,'release_executed':False,
                 'private_archive':str(archive),'next_action':'run_existing_trusted_paired_release_workflow'}
        r.save_json(archive/'receipt.json',receipt);print(json.dumps(receipt),flush=True)
        return receipt
    except BaseException:
        if armed_written:r.write_atomic(r.PLAN,plan_bytes)
        if authorized and AUTH.exists() and r.read_json(AUTH)==auth:AUTH.unlink()
        if replaced:r.write_atomic(PAIR,old,old_mode)
        r.save_json(archive/'stopped.json',{'event':'staged_installation_stopped','coordinator_restored':replaced,
                     'repair_proof_preserved':True,'applications_not_released':True})
        raise

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--install-approved-staged-resume',action='store_true',required=True)
    parser.parse_args();require(os.geteuid()==0,'existing_VPS_administrator_console_required');os.umask(0o077)
    with contextlib.ExitStack() as stack:
        for name in ('imprint-qa-install.lock','imprint-release.lock','imprint-qa-deploy.lock'):
            lock=stack.enter_context(open('/run/lock/'+name,'a'))
            try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
            except BlockingIOError:raise Blocked('another_server_operation_active') from None
        install()

if __name__=='__main__':
    try:main()
    except BaseException as error:
        reason=str(error) if isinstance(error,Blocked) else 'staged_installation_stopped_'+type(error).__name__
        print(json.dumps({'event':'staged_installation_stopped','reason':reason,'retry_requires_review':True}),file=sys.stderr)
        sys.exit(1)
