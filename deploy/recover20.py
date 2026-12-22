"""R23 only. Default inspection cannot change a deployment or retire a rollback."""
import json, contextlib, fcntl, hashlib, importlib.util, os, shutil, stat, sys, tempfile, traceback
from pathlib import Path
PAIR = Path('/usr/local/lib/imprint-paired-release-e391.py')
PAIR_HASH = '797c7894caf209bff205b586216f0afa9ae0cbfdc042ebecfeb45bb276e59f08'
BACKUPS = Path('/opt/imprint-backups')
WORKFLOW = '5ce05400a12a7c9435aa661e4883720f07f2bf3a'
OLD = '0ab15beb8945b3f6f1a712b28d406cc03498ceed'
NEW = '0ab15beb8945b3f6f1a712b28d406cc03498ceed'
OLD_IMAGE = 'sha256:2266136d3e290d94113e724556699ae6cdd00238851dcba007e3ff89ac6ad250'
OLD_ART = 'sha256:e03aa5b3f298d1803869772ddb0e6d6df38149a6efa42f11e98bb6ffbd784581'
THRESHOLD = 6 * 1024**3 + 2 * 485953508
ARCHIVE_HASH = '59a045fdf0262db9202b61478a409a823ce192b53d1e119657d1cf2fda7f62bb'
def check(ok):
    if not ok:
        raise RuntimeError('guard failed')
def trusted(name,path,digest):
    st=path.lstat()
    check(stat.S_ISREG(st.st_mode) and st.st_uid==0 and not st.st_mode & 0o022)
    check(hashlib.sha256(path.read_bytes()).hexdigest()==digest)
    spec=importlib.util.spec_from_file_location(name,path)
    module=importlib.util.module_from_spec(spec)
    sys.modules[name]=module
    spec.loader.exec_module(module)
    return module
def validate(m,c,policy):
    check(m.plan()==policy and policy['mode']=='automatic' and not policy.get('pending') and 'staged_resume' not in policy)
    check(policy['workflow_blob']==WORKFLOW and policy['trial_sha']==OLD)
    previous=policy['confirmed']
    check(previous['sha']==OLD and previous['run_id']==51120118672 and previous['run_attempt']==1)
    objects=m.boundaries(c,policy)
    check(m.binding(c,objects)==previous['binding'])
    live,qa,db,qdb=objects
    check(live['Config']['Image']==qa['Config']['Image']=='imprint-staging:'+OLD)
    check(live['Image']==qa['Image']==OLD_IMAGE and db['Id']!=qdb['Id'])
    check(previous['artifact_digest']==OLD_ART and previous['artifact_id']==17573475929)
    q=c.safe_json(c.QA_RECEIPT)
    check(q['scope']=='qa-runtime' and q['version']==1 and q['sha']==OLD and q['image_id']==OLD_IMAGE)
    check(q['repository']==m.REPO and q['branch']==m.BRANCH and q['qa_container_id']==qa['Id'])
    check(q['artifact_digest']==OLD_ART and q['artifact_id']==previous['artifact_id'])
    check(sorted(q['required_run_ids'])==[51119690544,51119690595,51119691003])
    r=c.safe_json(c.STATE/'verified-release.json')
    check(r['sha']==OLD and r['image_id']==OLD_IMAGE and r['scope']=='client-runtime')
    check(previous['confirmed_at']>0)
    check(q['verified_at']<=previous['confirmed_at'] and r['verified_at']<=previous['confirmed_at'])
def main():
    os.umask(0o077)
    check(os.geteuid()==0 and sys.flags.isolated and sys.dont_write_bytecode)
    action=sys.argv[1:] or ['inspect']
    check(action in (['inspect'],['preview-rollbacks'],['archive-approved',NEW]))
    with contextlib.ExitStack() as stack:
        for lock in ['imprint-qa-install.lock','imprint-release.lock','imprint-qa-deploy.lock']:
            f=stack.enter_context(open('/run/lock/'+lock,'a'))
            fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB)
        m=trusted('paired20',PAIR,PAIR_HASH)
        c=m.load_helpers()
        policy=m.plan()
        verify=lambda:validate(m,c,policy)
        verify()
        print('R22 automatic and bound. Available and required bytes',shutil.disk_usage(m.STATE).free,THRESHOLD,flush=True)
        if action[0] in ('preview-rollbacks','archive-approved'):
            arch=trusted('archive20',Path(__file__).with_name('retain20.py'),ARCHIVE_HASH)
            try:
                report=arch.retire(verify,apply=action[0]=='archive-approved')
                print(json.dumps({k:v for k,v in report.items() if k not in ('retired','archive')}),flush=True)
            except arch.Blocked as err:
                print('halted',str(err),flush=True)
                raise
            verify()
if __name__=='__main__':
    try: main()
    except BaseException as err:
        print('stopped',type(err).__name__,[f.lineno for f in traceback.extract_tb(err.__traceback__) if Path(f.filename).name in (Path(__file__).name,'retain20.py')])
        sys.exit(1)
