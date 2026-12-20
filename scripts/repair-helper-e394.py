#!/usr/bin/python3
"""E394: fixed-target backup-helper reconciliation and offline staged-image proof.
No deployment, policy reset, application restart, migration, image download or prune.
All database dumps, old helper bytes and private diagnostics stay on this host.
"""
from __future__ import annotations
import argparse, contextlib, fcntl, hashlib, io, json, os, re, shutil, stat
import subprocess, sys, tarfile, tempfile, threading, time, uuid, zlib
from pathlib import Path

CANDIDATE='652c817f9625a7730b7f4b37470b1e21eeb00f52'
IMAGE='sha256:f03ab179cb47a381ef9281909adf3ab56a2e4c2b673c9625270c7d3b91219008'
CONFIG='05c746323bfd1ac73ce613fcc7215609963b400ab5823056bdbe487dc74cbb73'
ACTIVE='a42801a357025254f4ec743450cc612367676c19'
ACTIVE_ID='sha256:93d0c3ecfdef4f385c74e806adbe1d2abc936bc19467c616c4bb4463d4cdcc67'
ARTIFACT={'id':17358457599,'digest':'sha256:f259743d089173c8dd7ad9049ab166af20ba0ab884076df461245b26ca7fdc76','size_in_bytes':482529940}
CI={'run_id':50607444644,'attempt':1,'job_id':156155890227,'source_sha':CANDIDATE}
GIB=1024**3
PLAN=Path('/etc/imprint/paired-release-policy.json')
CLIENT_POLICY=Path('/etc/imprint/client-release-policy.json')
BACKUP=Path('/usr/local/sbin/imprint-qa-backup')
ARCHIVES=Path('/opt/imprint-backups')
PROOF=Path('/var/lib/imprint-paired-release/e394-staged-verification.json')
PUBLIC=Path('/etc/nginx/conf.d/imprint-public.conf')
ENV={'PATH':'/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'}
BACKUP_SOURCE='''#!/usr/bin/env bash
set -euo pipefail
umask 077
test "$(id -u)" = 0
test "$(docker inspect -f '{{.HostConfig.NetworkMode}}' imprint-qa-db)" = imprint-qa
test "$(docker inspect -f '{{.State.Running}}' imprint-qa-db)" = true
dir=/opt/imprint-backups
install -d -m 0700 "$dir"
test ! -L "$dir"
file=$(mktemp "$dir/qa-auto-XXXXXXXX.dump")
trap 'rm -f -- "$file" "$file.sha256"' EXIT
docker exec imprint-qa-db sh -ec 'exec pg_dump -U "$POSTGRES_USER" -d imprint_qa -Fc' > "$file"
test -s "$file"
docker exec -i imprint-qa-db pg_restore -l < "$file" >/dev/null
sha256sum "$file" > "$file.sha256"
sha256sum -c "$file.sha256"
trap - EXIT
printf 'QA backup catalog verified: %s\\n' "$file"
'''
BACKUP_SHA='bcc2a50239309e2cac5f4bf5b0d554b76f6c803747a4ca2e12a0d7e3113f0368'

class Blocked(RuntimeError): pass

def require(ok,code):
    if not ok: raise Blocked(code)

def digest(raw):return hashlib.sha256(raw).hexdigest()

def secure(path, directory=False):
    s=path.lstat()
    require((stat.S_ISDIR(s.st_mode) if directory else stat.S_ISREG(s.st_mode)) and s.st_uid==0 and not s.st_mode & 0o022,'unsafe_root_owned_path')
    return s

def read_private(path,limit=32768):
    s=secure(path);require(s.st_size<=limit,'private_metadata_too_large')
    with path.open('rb') as f:raw=f.read(limit+1)
    require(len(raw)<=limit,'private_metadata_too_large')
    return raw

def read_json(path):
    row=json.loads(read_private(path));require(isinstance(row,dict),'invalid_private_metadata');return row

def write_atomic(path,raw,mode=0o600):
    fd,name=tempfile.mkstemp(prefix='.e394-',dir=path.parent)
    try:
        with os.fdopen(fd,'wb') as f:f.write(raw);f.flush();os.fsync(f.fileno())
        os.chmod(name,mode);os.replace(name,path)
        d=os.open(path.parent,os.O_DIRECTORY)
        try:os.fsync(d)
        finally:os.close(d)
    finally:
        if os.path.exists(name):os.unlink(name)

def save_json(path,row):write_atomic(path,(json.dumps(row,sort_keys=True,indent=2)+'\n').encode())

def run(*args,timeout=30):
    try:r=subprocess.run(args,capture_output=True,timeout=timeout,env=ENV)
    except (OSError,subprocess.SubprocessError):raise Blocked('fixed_command_unavailable_or_timeout') from None
    require(r.returncode==0,'fixed_command_failed_private_details_withheld')
    return r.stdout

def inspect(kind,name):
    fmt=('{{json .Id}}' if kind=='image' else
      '{"id":{{json .Id}},"image":{{json .Image}},"tag":{{json .Config.Image}},"running":{{json .State.Running}},"network":{{json .HostConfig.NetworkMode}},"ports":{{json .HostConfig.PortBindings}},"mounts":{{json .Mounts}}}')
    raw=run('/usr/bin/docker',kind,'inspect','--format',fmt,name)
    require(len(raw)<16384,'unexpected_inspection_size');return json.loads(raw)

def runtime_snapshot():
    return {name:inspect('container',name) for name in ('imprint-test-app','imprint-qa-app','imprint-test-db','imprint-qa-db')}

def check_runtime(s):
    for role,port in (('test','3000'),('qa','3002')):
        a=s['imprint-'+role+'-app'];db=s['imprint-'+role+'-db']
        require(a['running'] is True and db['running'] is True,'required_container_not_running')
        require(a['tag']=='imprint-staging:'+ACTIVE and a['image']==ACTIVE_ID,'active_image_changed')
        require(a['network']==db['network']=='imprint-'+role and not a['mounts'],'role_isolation_changed')
        require(a['ports']=={'3000/tcp':[{'HostIp':'127.0.0.1','HostPort':port}]},'application_port_changed')

def local_health():
    for url in ('http://127.0.0.1:3000/','http://127.0.0.1:3002/'):
        run('/usr/bin/curl','--fail','--silent','--show-error','--noproxy','*','--max-time','8','-o','/dev/null',url,timeout=10)
    root=run('/usr/bin/curl','--fail','--silent','--show-error','--noproxy','*','--max-time','8','--resolve','imprintstudio.duckdns.org:443:127.0.0.1','https://imprintstudio.duckdns.org/',timeout=10)
    require(len(root)<262144 and b'/_next/' in root and b'Secure connection established' not in root,'public_client_health_failed')

def tar_name(name):
    while name.startswith('./'):name=name[2:]
    require(bool(name) and not name.startswith('/') and '..' not in name.split('/') and '\\' not in name,'unsafe_export_member')
    return name.rstrip('/')

def hash_member(stream,size):
    raw_hash=hashlib.sha256();expanded_hash=hashlib.sha256();count=expanded=0
    first=stream.read(min(1024*1024,size));compressed=first.startswith(b'\x1f\x8b')
    decoder=zlib.decompressobj(16+zlib.MAX_WBITS) if compressed else None
    small=bytearray() if size<=2*1024*1024 else None
    chunk=first
    while chunk:
        count+=len(chunk);require(count<=size,'export_member_overrun');raw_hash.update(chunk)
        if small is not None:small.extend(chunk)
        if decoder:
            pending=chunk
            while pending:
                data=decoder.decompress(pending,1024*1024);pending=decoder.unconsumed_tail
                expanded+=len(data);require(expanded<=3*GIB,'export_expansion_limit');expanded_hash.update(data)
            require(not decoder.unused_data,'concatenated_export_compression')
        chunk=stream.read(min(1024*1024,size-count)) if count<size else b''
    require(count==size,'truncated_export_member')
    if decoder:require(decoder.eof,'truncated_compressed_layer')
    return {'raw':raw_hash.hexdigest(),'expanded':expanded_hash.hexdigest() if decoder else raw_hash.hexdigest(),'small':bytes(small) if small is not None else None}

def verify_export(stream,tag,config_digest):
    """Hash a local Docker export in memory; never extract or print config/layers."""
    files={};manifest=None;total=0;retained=0
    with tarfile.open(fileobj=stream,mode='r|') as archive:
        for member in archive:
            require(len(files)<2048,'too_many_export_members');name=tar_name(member.name)
            if member.isdir():continue
            require(member.isfile() and not member.issym() and not member.islnk(),'unsupported_export_member')
            require(name not in files,'duplicate_export_member');total+=member.size
            require(0<=member.size<=3*GIB and total<=4*GIB,'export_size_limit')
            info=hash_member(archive.extractfile(member),member.size);files[name]=info
            retained+=len(info['small']) if info['small'] is not None else 0
            require(retained<=8*1024*1024,'export_metadata_memory_limit')
            if name=='manifest.json':
                require(info['small'] is not None,'oversized_image_manifest');manifest=json.loads(info['small'])
    require(isinstance(manifest,list) and len(manifest)==1,'single_image_manifest_required')
    row=manifest[0];require(row.get('RepoTags')==[tag],'export_image_tag_changed')
    config_name=tar_name(row.get('Config',''));config=files.get(config_name)
    require(config and config['raw']==config_digest and config['small'] is not None,'image_config_does_not_match_verified_build')
    obj=json.loads(config['small']);diffs=obj.get('rootfs',{}).get('diff_ids');layers=row.get('Layers')
    require(isinstance(diffs,list) and isinstance(layers,list) and 0<len(layers)==len(diffs)<=100,'invalid_layer_binding')
    require(obj.get('os')=='linux' and obj.get('architecture')=='amd64','unexpected_image_platform')
    for layer,expected in zip(layers,diffs):
        require(isinstance(expected,str) and re.fullmatch(r'sha256:[a-f0-9]{64}',expected),'invalid_layer_digest')
        item=files.get(tar_name(layer));require(item and 'sha256:'+item['expanded']==expected,'image_layer_does_not_match_verified_build')
    return {'config_sha256':config_digest,'layers_verified':len(layers),'export_bytes_hashed':total,'platform':'linux/amd64'}

def verify_loaded_image():
    tag='imprint-staging:'+CANDIDATE
    require(inspect('image',tag)==IMAGE,'candidate_image_identity_changed')
    p=subprocess.Popen(['/usr/bin/docker','image','save',tag],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,env=ENV)
    expired=threading.Event()
    def terminate():
        expired.set()
        try:p.kill()
        except ProcessLookupError:pass
    timer=threading.Timer(240,terminate);timer.daemon=True;timer.start()
    try:
        proof=verify_export(p.stdout,tag,CONFIG)
        # Drain padding so Docker does not fail with a broken pipe.
        require(len(p.stdout.read(1024*1024+1))<=1024*1024,'excess_export_padding')
        require(p.wait(timeout=10)==0 and not expired.is_set(),'image_export_failed_or_timed_out')
    finally:
        timer.cancel()
        if p.poll() is None:p.kill();p.wait(timeout=10)
        p.stdout.close()
    require(inspect('image',tag)==IMAGE,'candidate_image_changed_during_verification')
    return {'candidate_sha':CANDIDATE,'image_id':IMAGE,**proof,'build_source':CI,'artifact_reference':ARTIFACT,
            'proof_scope':'config_and_all_exported_layer_hashes_match_pinned_successful_CI_build; not_original_zip_rehash'}

def preflight():
    for d in (ARCHIVES,PROOF.parent,BACKUP.parent):secure(d,True)
    require(not PROOF.exists() and not PROOF.is_symlink(),'repair_already_recorded_do_not_repeat')
    plan=read_json(PLAN)
    require(plan.get('mode')=='paused' and plan.get('trial_sha')==CANDIDATE and plan.get('last_failure',{}).get('sha')==CANDIDATE,'paused_trial_state_changed')
    require(not Path('/etc/imprint/qa-automation-enabled').exists(),'individual_qa_must_remain_disabled')
    cp=read_json(CLIENT_POLICY);require(cp.get('enabled') is False,'individual_client_must_remain_disabled')
    require(digest(read_private(PUBLIC))==plan.get('nginx_sha256')==cp.get('nginx_sha256'),'public_routing_changed')
    require(shutil.disk_usage(ARCHIVES).free>=4*GIB+64*1024**2,'four_GiB_reserve_plus_working_margin_required')
    before=runtime_snapshot();check_runtime(before);local_health()
    old=read_private(BACKUP,65536);require(secure(BACKUP).st_mode&stat.S_IXUSR,'backup_helper_not_executable')
    require(digest(BACKUP_SOURCE.encode())==BACKUP_SHA,'embedded_backup_source_invalid')
    run('/bin/bash','--noprofile','--norc','-n',str(BACKUP)) if digest(old)==BACKUP_SHA else None
    return {'runtime':before,'plan':read_private(PLAN),'client_policy':read_private(CLIENT_POLICY),'public':read_private(PUBLIC),'helper':old,'helper_mode':stat.S_IMODE(BACKUP.stat().st_mode)}

def repair():
    before=preflight()
    print(json.dumps({'event':'staged_image_verification_started','downloads':False,'deployment_retried':False}),flush=True)
    proof=verify_loaded_image()  # All proof gates precede helper replacement.
    require(runtime_snapshot()==before['runtime'] and read_private(PLAN)==before['plan'],'state_changed_during_inspection')
    archive=ARCHIVES/('e394_'+uuid.uuid4().hex[:12]);archive.mkdir(mode=0o700)
    write_atomic(archive/'qa-backup-before.sh',before['helper'])
    write_atomic(archive/'paired-policy-before.json',before['plan'])
    save_json(archive/'staged-image-proof.json',proof)
    stage=archive/'qa-backup-reviewed.sh';write_atomic(stage,BACKUP_SOURCE.encode(),0o700)
    run('/bin/bash','--noprofile','--norc','-n',str(stage))
    changed=False;proof_created=False
    try:
        require(read_private(BACKUP,65536)==before['helper'],'backup_helper_changed_concurrently')
        write_atomic(BACKUP,BACKUP_SOURCE.encode(),0o755);changed=True
        result=subprocess.run(['/usr/bin/env','-i','PATH='+ENV['PATH'],str(BACKUP)],capture_output=True,timeout=180,env=ENV)
        # Private output is retained locally only, never copied into public receipts.
        write_atomic(archive/'backup-check-private.stdout',result.stdout)
        write_atomic(archive/'backup-check-private.stderr',result.stderr)
        require(result.returncode==0,'reviewed_QA_backup_check_failed')
        require(shutil.disk_usage(ARCHIVES).free>=4*GIB,'four_GiB_reserve_breached')
        require(runtime_snapshot()==before['runtime'],'protected_runtime_changed')
        require(read_private(PLAN)==before['plan'] and read_private(CLIENT_POLICY)==before['client_policy'] and read_private(PUBLIC)==before['public'],'protected_policy_or_route_changed')
        local_health()
        proof.update(record='E394',verified_at_utc=time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime()),
                     backup_helper_sha256=BACKUP_SHA,qa_backup_catalogue_check_passed=True,
                     full_restore_tested=False,policy_rearmed=False)
        save_json(PROOF,proof);proof_created=True
        receipt={'event':'backup_helper_reconciled','loaded_candidate_verified':True,'qa_backup_catalogue_check_passed':True,
                 'full_restore_tested':False,'helper_changed':before['helper']!=BACKUP_SOURCE.encode(),
                 'applications_unchanged':True,'release_retried':False,'paired_mode':'paused','policy_changed':False,
                 'routine_automation_enabled':False,'reserve_bytes':4*GIB,'free_bytes':shutil.disk_usage(ARCHIVES).free,
                 'private_archive':str(archive),'image_proof':str(PROOF),'no_other_deletions':True}
        save_json(archive/'receipt.json',receipt);print(json.dumps(receipt),flush=True)
    except BaseException:
        if proof_created and PROOF.exists():
            # Remove only this invocation's failed completion marker; history remains.
            if read_json(PROOF)==proof:PROOF.unlink()
        if changed:write_atomic(BACKUP,before['helper'],before['helper_mode'])
        row={'event':'helper_repair_stopped','old_helper_restored':changed,'release_retried':False,'policy_changed':False,'private_archive':str(archive)}
        save_json(archive/'stopped.json',row);print(json.dumps(row),flush=True);raise

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--reconcile-approved-release-helper',action='store_true',required=True);parser.parse_args()
    require(os.geteuid()==0,'existing_VPS_administrator_console_required');os.umask(0o077)
    with contextlib.ExitStack() as stack:
        for name in ('imprint-qa-install.lock','imprint-release.lock','imprint-qa-deploy.lock'):
            f=stack.enter_context(open('/run/lock/'+name,'a'))
            try:fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB)
            except BlockingIOError:raise Blocked('another_server_operation_active') from None
        repair()

if __name__=='__main__':
    try:main()
    except BaseException as e:
        code=str(e) if isinstance(e,Blocked) else 'unexpected_'+type(e).__name__
        print(json.dumps({'event':'reconciliation_blocked','reason':code,'do_not_retry_blindly':True}),file=sys.stderr);sys.exit(1)
