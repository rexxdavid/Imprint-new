"""R20 only. Default inspection cannot change a deployment or retire a rollback."""
import json, contextlib, fcntl, hashlib, importlib.util, os, shutil, stat, sys, tempfile, traceback
from pathlib import Path
PAIR = Path('/usr/local/lib/imprint-paired-release-e391.py')
PAIR_HASH = '797c7894caf209bff205b586216f0afa9ae0cbfdc042ebecfeb45bb276e59f08'
BACKUPS = Path('/opt/imprint-backups')
WORKFLOW = '5ce05400a12a7c9435aa661e4883720f07f2bf3a'
OLD = 'ce29b5fdcfd334d1c57120ff2e6c429421e4a0dd'
NEW = '9f1cac01b3b8a3a8cac745bc0842a82e00889e5a'
OLD_IMAGE = 'sha256:f9304a9f1ff1f43525a4069c2c2d0163563345ddea04b0426ac973849df35aa4'
OLD_ART = 'sha256:a852b8a5c58689c19794f8045182d764fbb40bd11182ea9e69672bffe4ccf380'
THRESHOLD = 6 * 1024**3 + 2 * 485953508
ARCHIVE_HASH = '2b04c0b28bae745cee118d5fd484471b501718e6798cbeec9cfbf05d1e2e38c5'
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
    check(m.plan()==policy and policy['mode']=='paused' and 'staged_resume' not in policy)
    check(policy['workflow_blob']==WORKFLOW and policy['trial_sha']==OLD)
    check(policy['last_failure']['sha']==NEW and policy['pending']['sha']==NEW)
    check(policy['pending']['run_id']==51108195513 and policy['pending']['run_attempt']==1)
    check(policy['pending']['workflow_sha']=='8916600d6da52ef2f87899e5023e73b52f614938')
    previous=policy['confirmed']
    check(previous['sha']==OLD and previous['run_id']==51100581195 and previous['run_attempt']==1)
    objects=m.boundaries(c,policy)
    check(m.binding(c,objects)==previous['binding'])
    live,qa,db,qdb=objects
    check(live['Config']['Image']==qa['Config']['Image']=='imprint-staging:'+OLD)
    check(live['Image']==qa['Image']==OLD_IMAGE and db['Id']!=qdb['Id'])
    check(previous['artifact_digest']==OLD_ART and previous['artifact_id']==17565281527)
    q=c.safe_json(c.QA_RECEIPT)
    check(q['scope']=='qa-runtime' and q['version']==1 and q['sha']==OLD and q['image_id']==OLD_IMAGE)
    check(q['repository']==m.REPO and q['branch']==m.BRANCH and q['qa_container_id']==qa['Id'])
    check(q['artifact_digest']==OLD_ART and q['artifact_id']==previous['artifact_id'])
    check(sorted(q['required_run_ids'])==[51100017400,51100017529,51100017562])
    r=c.safe_json(c.STATE/'verified-release.json')
    check(r['sha']==OLD and r['image_id']==OLD_IMAGE and r['scope']=='client-runtime')
    check(previous['confirmed_at']<=policy['pending']['started_at']<=policy['last_failure']['at'])
    check(q['verified_at']<=previous['confirmed_at'] and r['verified_at']<=previous['confirmed_at'])
def rearm(m,c,policy):
    validate(m,c,policy)
    check(shutil.disk_usage(m.STATE).free>=THRESHOLD+64*1024**2)
    m.secure(BACKUPS,True)
    folder=Path(tempfile.mkdtemp(prefix='e451-r20-receipts-',dir=BACKUPS))
    for source in (m.PLAN,m.CLIENT_POLICY,c.QA_RECEIPT,c.STATE/'verified-release.json'):
        m.secure(source)
        dest=folder/(source.parent.name+'-'+source.name)
        with dest.open('xb') as out:
            out.write(source.read_bytes())
            out.flush()
            os.fsync(out.fileno())
        check(dest.read_bytes()==source.read_bytes())
    d=os.open(folder,os.O_DIRECTORY)
    try: os.fsync(d)
    finally: os.close(d)
    proposed=dict(policy,mode='supervised',trial_sha=NEW)
    proposed.pop('pending')
    validate(m,c,policy)
    try:
        m.atomic(m.PLAN,proposed)
        check(m.plan()==proposed)
        check(m.binding(c,m.boundaries(c,proposed))==policy['confirmed']['binding'])
    except BaseException:
        m.atomic(m.PLAN,policy)
        check(m.plan()==policy)
        raise
    print('supervised only',NEW,'external confirmation required')
def main():
    os.umask(0o077)
    check(os.geteuid()==0 and sys.flags.isolated and sys.dont_write_bytecode)
    action=sys.argv[1:] or ['inspect']
    check(action in (['inspect'],['preview-rollbacks'],['archive-approved',NEW],['supervise',NEW]))
    with contextlib.ExitStack() as stack:
        for lock in ['imprint-qa-install.lock','imprint-release.lock','imprint-qa-deploy.lock']:
            f=stack.enter_context(open('/run/lock/'+lock,'a'))
            fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB)
        m=trusted('paired20',PAIR,PAIR_HASH)
        c=m.load_helpers()
        policy=m.plan()
        verify=lambda:validate(m,c,policy)
        verify()
        print('R19 receipts and runtime binding verified. R20 paused. Available and required bytes',shutil.disk_usage(m.STATE).free,THRESHOLD,flush=True)
        if action[0] in ('preview-rollbacks','archive-approved'):
            arch=trusted('archive20',Path(__file__).with_name('retain20.py'),ARCHIVE_HASH)
            try:
                report=arch.retire(verify,apply=action[0]=='archive-approved')
                print(json.dumps({k:v for k,v in report.items() if k not in ('retired','archive')}),flush=True)
            except arch.Blocked as err:
                print('halted',str(err),flush=True)
                raise
            verify()
        elif action[0]=='supervise':
            rearm(m,c,policy)
if __name__=='__main__':
    try: main()
    except BaseException as err:
        print('stopped',type(err).__name__,[f.lineno for f in traceback.extract_tb(err.__traceback__) if Path(f.filename).name in (Path(__file__).name,'retain20.py')])
        sys.exit(1)
