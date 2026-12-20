#!/usr/bin/python3
"""E391: approved publication + pinned supervised release preparation.
No migration, client-record read, live AI invocation or routine auto-enablement.
"""
from __future__ import annotations
import argparse, contextlib, fcntl, hashlib, importlib.util, io, json, os, re
import shutil, signal, stat, subprocess, sys, tempfile, time, uuid
from pathlib import Path
PAIR_SOURCE='#!/usr/bin/python3\n"""Root-owned E391 coordinator. No migration, cleanup, shell or provider calls.\nOld QA/client controllers remain byte-identical and disabled outside this process.\nA root-owned state permits one pinned trial; trusted external checks unlock updates.\n"""\nfrom __future__ import annotations\nimport contextlib, fcntl, hashlib, importlib.util, json, os, re, signal, stat\nimport subprocess, sys, tempfile, time\nfrom pathlib import Path\n\nHELPERS=Path(\'/usr/local/lib/imprint-release-e380\')\nHASHES={\'qa-release-controller.py\':\'67c52896eb213863baf2d4dff5e2606de81befaec50f19550b84d2f1022c563b\',\n        \'client-release-controller.py\':\'cc7f15b5e311cbe2d23c320b883f29675a7374716accf04606c3d7dd20809c50\'}\nSTATE=Path(\'/var/lib/imprint-paired-release\')\nPLAN=Path(\'/etc/imprint/paired-release-policy.json\')\nCLIENT_POLICY=Path(\'/etc/imprint/client-release-policy.json\')\nQA_ENABLE=Path(\'/etc/imprint/qa-automation-enabled\')\nWORKFLOW=\'.github/workflows/paired-release-e391.yml\'\nREPO=\'rexxdavid/Imprint-new\'\nBRANCH=\'feature/integrated-discovery-e229\'\nPUBLIC_STEP=\'Verify external public HTTPS and access controls\'\nJOB=\'release\'\nSHA=re.compile(r\'[a-f0-9]{40}\')\nDIGEST=re.compile(r\'[a-f0-9]{64}\')\n\nclass Blocked(RuntimeError): pass\n\ndef require(condition,code):\n    if not condition:raise Blocked(code)\n\ndef secure(p,directory=False):\n    s=Path(p).lstat()\n    require((stat.S_ISDIR(s.st_mode) if directory else stat.S_ISREG(s.st_mode)) and s.st_uid==0 and not s.st_mode&0o022,\'unsafe_root_owned_path\')\n\ndef read(p,limit=32768):\n    secure(p);require(p.stat().st_size<=limit,\'oversized_private_record\')\n    data=json.loads(p.read_text());require(isinstance(data,dict),\'invalid_private_record\');return data\n\ndef atomic(p,data):\n    fd,name=tempfile.mkstemp(prefix=\'.e391-\',dir=p.parent)\n    try:\n        with os.fdopen(fd,\'w\') as out:\n            json.dump(data,out,sort_keys=True);out.write(\'\\n\');out.flush();os.fsync(out.fileno())\n        os.replace(name,p)\n        d=os.open(p.parent,os.O_DIRECTORY)\n        try:os.fsync(d)\n        finally:os.close(d)\n    finally:\n        if os.path.exists(name):os.unlink(name)\n\ndef load_helpers():\n    secure(HELPERS,True)\n    for name,digest in HASHES.items():\n        p=HELPERS/name;secure(p)\n        require(hashlib.sha256(p.read_bytes()).hexdigest()==digest,\'installed_controller_revision_changed\')\n    spec=importlib.util.spec_from_file_location(\'e391client\',HELPERS/\'client-release-controller.py\')\n    c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c);return c\n\ndef plan():\n    p=read(PLAN)\n    require(p.get(\'version\')==1 and p.get(\'repository\')==REPO and p.get(\'branch\')==BRANCH,\'policy_scope_mismatch\')\n    require(p.get(\'mode\') in (\'supervised\',\'running\',\'awaiting_confirmation\',\'automatic\',\'paused\'),\'invalid_release_mode\')\n    require(SHA.fullmatch(p.get(\'trial_sha\',\'\')) is not None and SHA.fullmatch(p.get(\'workflow_blob\',\'\')) is not None,\'invalid_policy_pin\')\n    require(DIGEST.fullmatch(p.get(\'environment_sha256\',\'\')) is not None and DIGEST.fullmatch(p.get(\'nginx_sha256\',\'\')) is not None,\'invalid_settings_pin\')\n    return p\n\ndef emit(event,**fields):\n    row={\'event\':event,\'scope\':\'qa-to-client\',\'broker\':\'E391-PAIR\',\'at\':time.strftime(\'%Y-%m-%dT%H:%M:%SZ\',time.gmtime()),**fields}\n    with (STATE/\'events.jsonl\').open(\'a\') as f:\n        f.write(json.dumps(row,sort_keys=True)+\'\\n\');f.flush();os.fsync(f.fileno())\n    print(json.dumps(row,sort_keys=True),flush=True)\n\ndef envelope(raw):\n    require(len(raw)<=8192,\'token_envelope_too_large\')\n    e=json.loads(raw)\n    require(isinstance(e,dict) and set(e)=={\'token\',\'run_id\',\'run_attempt\'},\'invalid_token_envelope\')\n    require(type(e[\'run_id\']) is int and e[\'run_id\']>0 and type(e[\'run_attempt\']) is int and 0<e[\'run_attempt\']<10000,\'invalid_workflow_identity\')\n    return e\n\ndef workflow_context(gh,p,e,external=False):\n    rid=e[\'run_id\'];attempt=e[\'run_attempt\']\n    r=gh.get(\'/actions/runs/\'+str(rid))\n    require(r.get(\'head_repository\',{}).get(\'full_name\')==REPO and r.get(\'head_branch\')==\'main\' and\n      r.get(\'path\',\'\').split(\'@\')[0]==WORKFLOW and r.get(\'event\') in (\'push\',\'workflow_dispatch\',\'workflow_run\') and\n      r.get(\'run_attempt\')==attempt and r.get(\'status\')==\'in_progress\',\'untrusted_or_stale_workflow\')\n    commit=r.get(\'head_sha\',\'\');require(SHA.fullmatch(commit) is not None,\'invalid_workflow_source\')\n    tree=gh.get(\'/git/trees/\'+commit+\'?recursive=1\')\n    require(tree.get(\'truncated\') is False,\'truncated_workflow_tree\')\n    entries=[x for x in tree.get(\'tree\',[]) if x.get(\'path\')==WORKFLOW]\n    require(len(entries)==1 and entries[0].get(\'sha\')==p[\'workflow_blob\'],\'trusted_workflow_changed\')\n    if external:\n        jobs=gh.get(f\'/actions/runs/{rid}/attempts/{attempt}/jobs?per_page=100\')\n        require(type(jobs.get(\'total_count\')) is int and jobs[\'total_count\']<=100,\'incomplete_workflow_jobs\')\n        rows=[j for j in jobs.get(\'jobs\',[]) if j.get(\'name\')==JOB and j.get(\'run_id\')==rid]\n        require(len(rows)==1,\'missing_trusted_release_job\')\n        steps=[s for s in rows[0].get(\'steps\',[]) if s.get(\'name\')==PUBLIC_STEP]\n        require(len(steps)==1 and steps[0].get(\'status\')==\'completed\' and steps[0].get(\'conclusion\')==\'success\',\'external_public_checks_not_verified\')\n    return {\'run_id\':rid,\'run_attempt\':attempt,\'workflow_sha\':commit}\n\ndef boundaries(c,p):\n    require(not QA_ENABLE.exists() and not QA_ENABLE.is_symlink(),\'individual_qa_policy_must_remain_disabled\')\n    cp=read(CLIENT_POLICY)\n    require(cp.get(\'enabled\') is False,\'individual_client_policy_must_remain_disabled\')\n    current=c.container_snapshot()\n    checked=c.read_policy(current[0],False)\n    require(checked[\'environment_sha256\']==p[\'environment_sha256\'] and checked[\'nginx_sha256\']==p[\'nginx_sha256\'],\'publication_settings_changed\')\n    require(c.client_health() and c.public_health() and c.qa.health(3002),\'published_application_health_failed\')\n    return current\n\ndef binding(c,objects):\n    client,qa,db,qdb=objects\n    return {\'client_id\':client[\'Id\'],\'qa_id\':qa[\'Id\'],\'client_image\':client[\'Image\'],\'qa_image\':qa[\'Image\'],\n      \'client_tag\':client[\'Config\'][\'Image\'],\'qa_tag\':qa[\'Config\'][\'Image\'],\n      \'db_id\':db[\'Id\'],\'qa_db_id\':qdb[\'Id\'],\n      \'db_mounts\':c.digest(db[\'Mounts\']),\'qa_db_mounts\':c.digest(qdb[\'Mounts\']),\n      \'client_settings\':c.environment_fingerprint(client[\'Config\'][\'Env\']),\n      \'qa_settings\':c.digest(sorted(qa[\'Config\'][\'Env\']))}\n\n@contextlib.contextmanager\ndef delegated_policies(c):\n    """Enable only these imported modules under the held release lock, not wrappers."""\n    cp=read(CLIENT_POLICY);require(cp.get(\'enabled\') is False,\'individual_client_policy_enabled\')\n    original_q,original_c=c.qa.ENABLED,c.POLICY\n    with tempfile.TemporaryDirectory(prefix=\'delegated-\',dir=STATE) as tmp:\n        d=Path(tmp);q=d/\'qa\';q.write_text(\'qa-only\\n\');q.chmod(0o600)\n        cp[\'enabled\']=True;f=d/\'client\';atomic(f,cp)\n        c.qa.ENABLED=q;c.POLICY=f\n        try:yield\n        finally:c.qa.ENABLED=original_q;c.POLICY=original_c\n\ndef check_qa_ledger(c,names):\n    out=c.run(\'docker\',\'exec\',\'imprint-qa-db\',\'sh\',\'-ec\',\n      \'exec psql -X -w -U "$POSTGRES_USER" -d imprint_qa -At -v ON_ERROR_STOP=1 -c "SELECT name FROM public.schema_migrations ORDER BY name"\')\n    require(out.splitlines()==names,\'qa_ledger_changed_no_automatic_migrations\')\n\ndef validate_pair(c,sha,gh):\n    client,qa,db,qdb=c.container_snapshot()\n    artifact,runs=c.qa.verify_release(gh,sha,client[\'Config\'][\'Image\'].split(\':\')[1])\n    c.verify_client_ledger(artifact[\'migration_names\']);check_qa_ledger(c,artifact[\'migration_names\'])\n    receipt=c.safe_json(c.QA_RECEIPT);c.check_receipt(receipt,sha,qa,artifact,runs)\n    require(client[\'Config\'][\'Image\']==qa[\'Config\'][\'Image\']==\'imprint-staging:\'+sha and client[\'Image\']==qa[\'Image\'],\'pair_not_same_verified_image\')\n    client_receipt=c.safe_json(c.STATE/\'verified-release.json\')\n    require(client_receipt.get(\'sha\')==sha and client_receipt.get(\'image_id\')==client[\'Image\'] and client_receipt.get(\'scope\')==\'client-runtime\',\'client_activation_receipt_missing\')\n    return binding(c,(client,qa,db,qdb)),artifact\n\ndef release(c,p,sha,e):\n    require(p[\'mode\'] in (\'supervised\',\'automatic\',\'awaiting_confirmation\'),\'release_mode_not_ready\')\n    require(p[\'mode\']==\'automatic\' or sha==p[\'trial_sha\'],\'only_approved_trial_sha_permitted\')\n    gh=c.qa.GitHub(e[\'token\']);context=workflow_context(gh,p,e)\n    current=boundaries(c,p)\n    artifact,_=c.qa.verify_release(gh,sha,current[1][\'Config\'][\'Image\'].split(\':\')[1])\n    c.verify_client_ledger(artifact[\'migration_names\']);check_qa_ledger(c,artifact[\'migration_names\'])\n    if p[\'mode\']==\'awaiting_confirmation\':\n        require(p.get(\'pending\',{}).get(\'sha\')==sha,\'confirmation_required_before_another_release\')\n        now,_=validate_pair(c,sha,gh)\n        require(now==p[\'pending\'][\'binding\'],\'pair_changed_before_confirmation\')\n        p[\'pending\'].update(context);atomic(PLAN,p)\n        emit(\'paired_release_awaiting_confirmation\',sha=sha,automatic_releases_enabled=False,reused=True);return\n    before=binding(c,current)\n    p[\'mode\']=\'running\';p[\'pending\']={\'sha\':sha,**context,\'started_at\':int(time.time())};atomic(PLAN,p)\n    try:\n        with delegated_policies(c):\n            c.qa.release(sha,e[\'token\'])\n            # Mandatory precise QA receipt validation happens again inside client release.\n            c.release(sha,e[\'token\'])\n        after,artifact=validate_pair(c,sha,gh)\n        for key in (\'db_id\',\'qa_db_id\',\'db_mounts\',\'qa_db_mounts\',\'client_settings\',\'qa_settings\'):\n            require(after[key]==before[key],\'protected_identity_or_settings_changed\')\n        boundaries(c,p)\n        p[\'mode\']=\'awaiting_confirmation\';p[\'trial_sha\']=sha\n        p[\'pending\'].update(binding=after,artifact_id=artifact[\'id\'],artifact_digest=artifact[\'digest\'],released_at=int(time.time()))\n        atomic(PLAN,p)\n        emit(\'paired_release_awaiting_confirmation\',sha=sha,image_id=after[\'client_image\'],automatic_releases_enabled=False,\n             external_checks_required=True,qa_passed=True,client_passed=True)\n    except BaseException:\n        p[\'mode\']=\'paused\';p[\'last_failure\']={\'sha\':sha,\'at\':int(time.time())};atomic(PLAN,p)\n        emit(\'paired_release_paused\',sha=sha,automatic_releases_enabled=False,review_receipts_before_retry=True)\n        raise\n\ndef confirm(c,p,sha,e):\n    require(p[\'mode\']==\'awaiting_confirmation\' and p.get(\'pending\',{}).get(\'sha\')==sha,\'no_matching_supervised_release\')\n    gh=c.qa.GitHub(e[\'token\'])\n    require(e[\'run_id\']==p[\'pending\'].get(\'run_id\') and e[\'run_attempt\']==p[\'pending\'].get(\'run_attempt\'),\'confirmation_workflow_mismatch\')\n    require(0<=int(time.time())-p[\'pending\'].get(\'released_at\',0)<=3600,\'confirmation_expired\')\n    # GitHub can take a moment to record the immediately preceding completed step.\n    for n in range(8):\n        try:workflow_context(gh,p,e,True);break\n        except Blocked as error:\n            if str(error)!=\'external_public_checks_not_verified\' or n==7:raise\n            time.sleep(2)\n    boundaries(c,p);actual,artifact=validate_pair(c,sha,gh)\n    require(actual==p[\'pending\'][\'binding\'] and artifact[\'id\']==p[\'pending\'][\'artifact_id\'] and artifact[\'digest\']==p[\'pending\'][\'artifact_digest\'],\'confirmation_provenance_changed\')\n    p[\'mode\']=\'automatic\';p[\'confirmed\']={**p.pop(\'pending\'),\'confirmed_at\':int(time.time())};atomic(PLAN,p)\n    emit(\'paired_automation_enabled\',sha=sha,automatic_releases_enabled=True,\n         external_checks_verified=True,public_route_verified=True,run_id=e[\'run_id\'],run_attempt=e[\'run_attempt\'])\n\ndef main():\n    os.umask(0o077);require(os.geteuid()==0,\'administrator_context_required\');secure(STATE,True)\n    require(len(sys.argv) in (2,3),\'invalid_command\')\n    command=sys.argv[1];require(command in (\'status\',\'release\',\'confirm\'),\'invalid_command\')\n    require((command==\'status\' and len(sys.argv)==2) or (command!=\'status\' and len(sys.argv)==3 and SHA.fullmatch(sys.argv[2])),\'invalid_fixed_target\')\n    with contextlib.ExitStack() as locks:\n        names=[\'imprint-release.lock\'] if command==\'status\' else [\'imprint-qa-install.lock\',\'imprint-release.lock\']\n        for name in names:\n            lock=locks.enter_context(open(\'/run/lock/\'+name,\'a\'))\n            try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)\n            except BlockingIOError:raise Blocked(\'another_release_operation_active\') from None\n        c=load_helpers();p=plan()\n        if command==\'status\':\n            objects=boundaries(c,p)\n            emit(\'paired_status\',mode=p[\'mode\'],automatic_releases_enabled=p[\'mode\']==\'automatic\',trial_sha=p[\'trial_sha\'],\n                 qa_image=objects[1][\'Config\'][\'Image\'],client_image=objects[0][\'Config\'][\'Image\'],public_healthy=True,\n                 free_bytes=c.qa.shutil.disk_usage(STATE).free)\n            return\n        e=envelope(sys.stdin.buffer.read(8193))\n        (release if command==\'release\' else confirm)(c,p,sys.argv[2],e)\n\nif __name__==\'__main__\':\n    signal.signal(signal.SIGTERM,lambda *_:(_ for _ in ()).throw(InterruptedError(\'terminated\')))\n    try:main()\n    except BaseException as e:\n        # Imported controller diagnostics are themselves controlled, but do not relay arbitrary text.\n        code=str(e) if isinstance(e,Blocked) else \'controller_or_command_failed_\'+type(e).__name__\n        print(json.dumps({\'event\':\'paired_operation_stopped\',\'reason\':code,\'automatic_release_not_confirmed\':True}),file=sys.stderr)\n        sys.exit(1)\n'
NGINX_SOURCE='"""Strict edit of the single known placeholder location; no generic Nginx rewrites."""\nfrom dataclasses import dataclass\nimport re\nDOMAIN=\'imprintstudio.duckdns.org\'\nclass Invalid(ValueError): pass\n@dataclass\nclass Token:\n    value:str;start:int;end:int\n@dataclass\nclass Node:\n    words:list;children:list|None;start:int;end:int\n\ndef tokens(s):\n    out=[];i=0\n    while i<len(s):\n        if s[i].isspace():i+=1;continue\n        if s[i]==\'#\':\n            j=s.find(\'\\n\',i);i=len(s) if j<0 else j+1;continue\n        start=i\n        if s[i] in \'{};\':out.append(Token(s[i],i,i+1));i+=1;continue\n        if s[i] in "\\"\'":\n            q=s[i];i+=1;value=\'\'\n            while i<len(s) and s[i]!=q:\n                if s[i]==\'\\\\\':\n                    if i+1>=len(s):raise Invalid(\'unterminated_escape\')\n                    value+=s[i:i+2];i+=2\n                else:value+=s[i];i+=1\n            if i==len(s):raise Invalid(\'unterminated_string\')\n            i+=1;out.append(Token(value,start,i));continue\n        while i<len(s) and not s[i].isspace() and s[i] not in \'{};#\':i+=1\n        if i==start:raise Invalid(\'invalid_token\')\n        out.append(Token(s[start:i],start,i))\n    return out\n\ndef parse(s):\n    ts=tokens(s)\n    def seq(i,nested):\n        nodes=[]\n        while i<len(ts):\n            if ts[i].value==\'}\':\n                if not nested:raise Invalid(\'unbalanced_close\')\n                return nodes,i+1,ts[i].end\n            start=ts[i].start;words=[]\n            while i<len(ts) and ts[i].value not in (\';\',\'{\',\'}\'):\n                words.append(ts[i].value);i+=1\n            if not words or i==len(ts) or ts[i].value==\'}\':raise Invalid(\'incomplete_directive\')\n            if ts[i].value==\';\':nodes.append(Node(words,None,start,ts[i].end));i+=1\n            else:\n                child,i,end=seq(i+1,True);nodes.append(Node(words,child,start,end))\n        if nested:raise Invalid(\'unclosed_block\')\n        return nodes,i,len(s)\n    return seq(0,False)[0]\n\nSNIPPET=\'\'\'# E391 client-only route; QA remains private.\n    location ~* ^/(admin|api/admin)(/|$) { access_log off; return 404; }\n    location ~ /\\\\. { access_log off; return 404; }\n    location / {\n        proxy_pass http://127.0.0.1:3000;\n        proxy_http_version 1.1;\n        proxy_set_header Connection "";\n        proxy_set_header Host $host;\n        proxy_set_header X-Real-IP $remote_addr;\n        proxy_set_header X-Forwarded-For $remote_addr;\n        proxy_set_header X-Forwarded-Proto $scheme;\n        proxy_set_header X-Forwarded-Host $host;\n        proxy_set_header X-Forwarded-Port $server_port;\n        proxy_set_header CF-Connecting-IP "";\n        proxy_set_header Fly-Client-IP "";\n        proxy_set_header True-Client-IP "";\n        proxy_set_header Fastly-Client-IP "";\n        proxy_set_header Forwarded "";\n        proxy_buffering off;\n        proxy_cache off;\n        proxy_connect_timeout 5s;\n        proxy_read_timeout 135s;\n        client_max_body_size 2m;\n        add_header Cache-Control "no-store" always;\n        add_header Referrer-Policy "no-referrer" always;\n        add_header X-Content-Type-Options "nosniff" always;\n        access_log off;\n        error_log /dev/null crit;\n    }\'\'\'\n\ndef rewrite(s):\n    if len(s)>32768:raise Invalid(\'oversized_config\')\n    servers=parse(s)\n    if not servers or any(n.words!=[\'server\'] or n.children is None for n in servers):raise Invalid(\'unexpected_top_level\')\n    target=[];http=[]\n    for n in servers:\n        names=[x.words[1:] for x in n.children if x.words[0]==\'server_name\']\n        if names!=[[DOMAIN]]:raise Invalid(\'unexpected_domain\')\n        listen=[x.words[1:] for x in n.children if x.words[0]==\'listen\']\n        if any(\'443\' in x and \'ssl\' in x for x in listen):target.append(n)\n        elif listen and all(x[0] in (\'80\',\'[::]:80\') for x in listen):http.append(n)\n        else:raise Invalid(\'unexpected_listener\')\n    if len(target)!=1 or len(http)!=1:raise Invalid(\'expected_one_http_one_https_server\')\n    tls=target[0]\n    allowed={\'listen\',\'server_name\',\'ssl_certificate\',\'ssl_certificate_key\',\'ssl_protocols\',\'ssl_ciphers\',\'ssl_prefer_server_ciphers\',\'ssl_dhparam\',\'include\',\'location\',\'access_log\',\'error_log\',\'add_header\',\'default_type\'}\n    if any(x.words[0] not in allowed for x in tls.children):raise Invalid(\'unexpected_tls_directive\')\n    for directive,filename in [(\'ssl_certificate\',\'fullchain.pem\'),(\'ssl_certificate_key\',\'privkey.pem\')]:\n        vals=[x.words[1:] for x in tls.children if x.words[0]==directive]\n        if vals!=[[\'/etc/letsencrypt/live/\'+DOMAIN+\'/\'+filename]]:raise Invalid(\'unexpected_certificate_path\')\n    for x in tls.children:\n        if x.words[0]==\'include\' and x.words[1:]!=[\'/etc/letsencrypt/options-ssl-nginx.conf\']:raise Invalid(\'unexpected_tls_include\')\n    loc=[x for x in tls.children if x.words[0]==\'location\']\n    if len(loc)!=1 or loc[0].words!=[\'location\',\'/\'] or loc[0].children is None:raise Invalid(\'expected_single_placeholder_location\')\n    children=loc[0].children\n    if any(x.children is not None or x.words[0] not in (\'default_type\',\'return\',\'add_header\') for x in children):raise Invalid(\'unexpected_placeholder_directive\')\n    returns=[x.words for x in children if x.words[0]==\'return\']\n    if len(returns)!=1 or len(returns[0])!=3 or returns[0][1]!=\'200\' or \'Secure connection established\' not in returns[0][2]:raise Invalid(\'placeholder_changed\')\n    # Preserve TLS and HTTP renewal directives exactly. Suppress ordinary token-URL logging.\n    changes=[(loc[0].start,loc[0].end,SNIPPET)]\n    for server in servers:\n        if any(x.words[0]==\'access_log\' for x in server.children):\n            for x in server.children:\n                if x.words[0]==\'access_log\':changes.append((x.start,x.end,\'access_log off;\'))\n        else:changes.append((server.end-1,server.end-1,\'\\n    access_log off;\\n\'))\n    for start,end,value in sorted(changes,reverse=True):s=s[:start]+value+s[end:]\n    return s\n'
WORKFLOW_BLOB='9a2a4a82148a0d762433b6c5d8d3b6d7c26c441e'

TARGET_SHA='652c817f9625a7730b7f4b37470b1e21eeb00f52'
ACTIVE_SHA='a42801a357025254f4ec743450cc612367676c19'
ACTIVE_IMAGE='sha256:93d0c3ecfdef4f385c74e806adbe1d2abc936bc19467c616c4bb4463d4cdcc67'
PUBLIC=Path('/etc/nginx/conf.d/imprint-public.conf')
STATE=Path('/var/lib/imprint-paired-release')
PLAN=Path('/etc/imprint/paired-release-policy.json')
CP=Path('/etc/imprint/client-release-policy.json')
QE=Path('/etc/imprint/qa-automation-enabled')
GATE=Path('/usr/local/sbin/imprint-qa-ssh')
PAIR=Path('/usr/local/lib/imprint-paired-release-e391.py')
WRAPPER=Path('/usr/local/sbin/imprint-paired-release')
SUDO=Path('/etc/sudoers.d/imprint-paired-release-e391')
GATE_HASH='4b08c920d857c3a89f0af43a459dc88069a11ed19db52ab6c5131aab4ad007d7'
BACKUPS=Path('/opt/imprint-backups')
MIGRATIONS=['001_init.sql','002_extraction.sql','003_limits.sql','004_answer_history.sql',
 '005_single_use_invitation.sql','006_discovery_followup.sql','007_discovery_continuation.sql',
 '008_adaptive_continuation.sql','009_interview_semantic_state.sql','010_semantic_consent.sql',
 '011_repeat_interview_links.sql','012_semantic_analysis_work.sql','013_semantic_consent_revision.sql',
 '014_analysis_key_version.sql','015_submission_receipts.sql','016_assessment_groups.sql']

class Blocked(RuntimeError):pass

def require(ok,code):
    if not ok:raise Blocked(code)

def run(*args,timeout=30):
    try:p=subprocess.run(args,capture_output=True,timeout=timeout)
    except (OSError,subprocess.SubprocessError):raise Blocked('fixed_command_unavailable_or_timeout') from None
    require(p.returncode==0,'fixed_command_failed_private_details_withheld')
    return p.stdout.decode().strip()

def secure(p,directory=False):
    s=p.lstat();require((stat.S_ISDIR(s.st_mode) if directory else stat.S_ISREG(s.st_mode)) and s.st_uid==0 and not s.st_mode&0o022,'unsafe_administrator_path')

def digest(b):return hashlib.sha256(b).hexdigest()

def write(p,b,mode=0o600):
    fd,name=tempfile.mkstemp(prefix='.e391-',dir=p.parent)
    try:
        with os.fdopen(fd,'wb') as f:f.write(b);f.flush();os.fsync(f.fileno())
        os.chmod(name,mode);os.replace(name,p)
        d=os.open(p.parent,os.O_DIRECTORY)
        try:os.fsync(d)
        finally:os.close(d)
    finally:
        if os.path.exists(name):os.unlink(name)

def save_json(p,x):write(p,(json.dumps(x,sort_keys=True,indent=2)+'\n').encode())

def helper_module():
    import types
    p=types.ModuleType('e391pair');sys.modules[p.__name__]=p
    exec(compile(PAIR_SOURCE,'pinned-pair','exec'),p.__dict__)
    return p,p.load_helpers()

def nginx_rewrite(s):
    import types
    n=types.ModuleType('e391nginx');sys.modules[n.__name__]=n
    exec(compile(NGINX_SOURCE,'pinned-nginx-parser','exec'),n.__dict__)
    try:return n.rewrite(s)
    except ValueError as e:raise Blocked('routing_'+str(e)) from None

def stable(c,o):
    return c.digest({'id':o['Id'],'image':o['Image'],'config':o['Config'],
                    'host':o['HostConfig'],'mounts':o['Mounts'],'running':o['State']['Running']})

def upgrade_receipt():
    # Read ONLY bounded controlled event metadata, never backup dump/answer/private config.
    success=[]
    for d in BACKUPS.glob('e389_*'):
        if d.is_symlink() or not d.is_dir():continue
        secure(d,True);f=d/'events.jsonl'
        if not f.exists():continue
        secure(f);require(f.stat().st_size<262144,'oversized_upgrade_events')
        for line in f.read_text().splitlines():
            r=json.loads(line)
            if r.get('event')=='initial_upgrade_complete' and r.get('target_sha')==ACTIVE_SHA:
                require(r.get('qa_passed') is True and r.get('client_passed') is True and
                    r.get('through_migration')==16 and r.get('live_data_restored_over') is False,'invalid_upgrade_receipt')
                success.append(r)
    require(success,'completed_initial_upgrade_receipt_required')
    return success[-1]

def preflight(c):
    for p in (PLAN,CP,QE,PAIR,WRAPPER,SUDO):require(not p.exists() and not p.is_symlink(),'publication_setup_already_present_or_policy_not_disabled')
    require(not STATE.exists() and not STATE.is_symlink(),'publication_state_already_present')
    secure(BACKUPS,True);secure(PUBLIC);secure(GATE)
    require(digest(GATE.read_bytes())==GATE_HASH,'restricted_gateway_changed')
    require(PUBLIC.stat().st_size<=32768,'public_config_oversized')
    upgrade_receipt()
    snapshot=c.container_snapshot()
    for app in snapshot[:2]:
        require(app['Config']['Image']=='imprint-staging:'+ACTIVE_SHA and app['Image']==ACTIVE_IMAGE,'upgraded_runtime_identity_changed')
    # Existing real-client AI processing has not been accepted in this phase.
    values=c.environment(snapshot[0]['Config']['Env'])
    require(all(values.get(k,'0')!='1' for k in ('IMPRINT_ENABLE_CLIENT_AI','IMPRINT_REALTIME_SEMANTIC')),'client_AI_flags_need_separate_acceptance_no_settings_changed')
    require(c.client_health() and c.qa.health(3002),'local_health_failed')
    for role in ('qa','test'):
        out=run('docker','exec','imprint-'+role+'-db','sh','-ec',
          'exec psql -X -w -U "$POSTGRES_USER" -d "$1" -At -v ON_ERROR_STOP=1 -c "SELECT name FROM public.schema_migrations ORDER BY name"',
          'sh','imprint_'+role)
        require(out.splitlines()==MIGRATIONS,'migration_ledger_no_longer_matches_completed_upgrade')
    require(shutil.disk_usage(BACKUPS).free>=6*1024**3,'publication_capacity_below_reviewed_minimum')
    renew=Path('/etc/letsencrypt/renewal/imprintstudio.duckdns.org.conf');secure(renew)
    require(renew.stat().st_size<32768 and re.search(r'^authenticator\s*=\s*nginx\s*$',renew.read_text(),re.M),'certificate_renewal_method_changed')
    run('nginx','-t')
    active=run('nginx','-T');require('# configuration file '+str(PUBLIC)+':' in active,'public_config_not_active')
    return snapshot

def gateway(original):
    marker="printf '%s\\n' 'Denied: command is outside the IMPRINT release allowlist' >&2"
    require(original.count(marker)==1,'gateway_marker_mismatch')
    addition=r"""# E391 paired coordinator; fixed actions only. No shell or arbitrary target.
if [[ "$command" == paired-status ]]; then
  exec /usr/bin/timeout 90 /usr/bin/sudo -n /usr/local/sbin/imprint-paired-release status
elif [[ "$command" =~ ^paired-release\ ([a-f0-9]{40})$ ]]; then
  exec /usr/bin/timeout 1500 /usr/bin/sudo -n /usr/local/sbin/imprint-paired-release release "${BASH_REMATCH[1]}"
elif [[ "$command" =~ ^paired-confirm\ ([a-f0-9]{40})$ ]]; then
  exec /usr/bin/timeout 120 /usr/bin/sudo -n /usr/local/sbin/imprint-paired-release confirm "${BASH_REMATCH[1]}"
fi
"""
    return original.replace(marker,addition+marker)

def setup(release_lock=None):
    p,c=helper_module();before=preflight(c)
    old=PUBLIC.read_bytes();gateold=GATE.read_bytes();new=nginx_rewrite(old.decode()).encode()
    require(old!=new,'route_not_changed')
    archive=BACKUPS/('e391_'+uuid.uuid4().hex[:12]);archive.mkdir(mode=0o700)
    write(archive/'nginx-before.conf',old);write(archive/'gateway-before.sh',gateold)
    save_json(archive/'scope.json',{'approved_phase':'publication and supervised then gated automatic release',
        'target':TARGET_SHA,'no_migrations':True,'no_AI_calls':True,'original_nginx_sha256':digest(old)})
    created=[];route_changed=False;gate_changed=False
    try:
        newgate=gateway(gateold.decode()).encode()
        wrapper=b'#!/bin/bash\nset -euo pipefail\nexec /usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin /usr/bin/python3 -I -B /usr/local/lib/imprint-paired-release-e391.py "$@"\n'
        sud=b'imprint-deploy ALL=(root) NOPASSWD: /usr/local/sbin/imprint-paired-release status, /usr/local/sbin/imprint-paired-release release *, /usr/local/sbin/imprint-paired-release confirm *\n'
        write(archive/'sudoers.new',sud,0o440);run('visudo','-cf',str(archive/'sudoers.new'))
        write(archive/'gateway.new',newgate,0o700);run('bash','-n',str(archive/'gateway.new'))
        STATE.mkdir(mode=0o700);created.append(STATE)
        for file,data,mode in ((PAIR,PAIR_SOURCE.encode(),0o644),(WRAPPER,wrapper,0o755),(SUDO,sud,0o440)):
            write(file,data,mode);created.append(file)
        run('visudo','-c')
        # Write only the reviewed client-only location; certificates/renewal/private proxy untouched.
        require(PUBLIC.read_bytes()==old,'route_changed_during_setup')
        write(PUBLIC,new,stat.S_IMODE(PUBLIC.stat().st_mode));route_changed=True
        run('nginx','-t');run('nginx','-s','reload')
        healthy=False
        for _ in range(12):
            if c.public_health():healthy=True;break
            time.sleep(1)
        require(healthy,'published_route_health_failed')
        policy={'version':1,'enabled':False,'repository':p.REPO,'branch':p.BRANCH,
          'target':c.APP,'database':c.DB,'public_domain':c.DOMAIN,
          'environment_sha256':c.environment_fingerprint(before[0]['Config']['Env']),
          'nginx_sha256':digest(new),'semantic_client_processing_approved':False}
        save_json(CP,policy);created.append(CP)
        releaseplan={'version':1,'repository':p.REPO,'branch':p.BRANCH,'mode':'supervised',
          'trial_sha':TARGET_SHA,'workflow_blob':WORKFLOW_BLOB,
          'environment_sha256':policy['environment_sha256'],'nginx_sha256':policy['nginx_sha256'],
          'approved_at':int(time.time()),'setup_archive':str(archive)}
        save_json(PLAN,releaseplan);created.append(PLAN)
        require(GATE.read_bytes()==gateold,'gateway_changed_during_setup')
        write(GATE,newgate,0o755);gate_changed=True
        # Check the actual restricted unprivileged route, not just a root import.
        if release_lock:fcntl.flock(release_lock,fcntl.LOCK_UN)
        try:raw=run('runuser','-u','imprint-deploy','--','env','SSH_ORIGINAL_COMMAND=paired-status',str(GATE),timeout=90)
        finally:
            if release_lock:fcntl.flock(release_lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        rows=[json.loads(x) for x in raw.splitlines() if x.strip()]
        require(len(rows)==1 and rows[0].get('event')=='paired_status' and rows[0].get('mode')=='supervised' and
          rows[0].get('public_healthy') is True,'restricted_pair_status_failed')
        after=c.container_snapshot()
        require(all(stable(c,a)==stable(c,b) for a,b in zip(before,after)),'application_or_database_changed_during_publication')
        require(not QE.exists() and c.read_policy(after[0])['enabled'] is False,'individual_policies_not_disabled')
        receipt={'event':'publication_prepared_for_supervised_release','public_route_healthy':True,
          'client_only':True,'admin_public_access_blocked':True,'routine_automation_enabled':False,
          'mode':'supervised','trial_sha':TARGET_SHA,'workflow_blob':WORKFLOW_BLOB,
          'backup':str(archive),'applications_unchanged':True,'external_AI_calls':0,
          'free_bytes':shutil.disk_usage(BACKUPS).free}
        save_json(archive/'receipt.json',receipt);print(json.dumps(receipt,sort_keys=True),flush=True)
    except BaseException:
        restored=True
        # Revert only files this invocation created, preserving archive/evidence and all data.
        for f in reversed(created):
            try:
                if f==STATE:continue # status audit stays private for investigation
                if f.exists() and not f.is_symlink():f.unlink()
            except OSError:restored=False
        try:
            if gate_changed:write(GATE,gateold,0o755)
            if route_changed:write(PUBLIC,old,stat.S_IMODE(PUBLIC.stat().st_mode));run('nginx','-t');run('nginx','-s','reload')
            run('visudo','-c')
        except BaseException:restored=False
        receipt={'event':'publication_setup_stopped','previous_route_restored':restored,
                 'routine_automation_enabled':False,'backup':str(archive),'do_not_retry_blindly':True}
        save_json(archive/'stopped.json',receipt);print(json.dumps(receipt),flush=True);raise

def main():
    a=argparse.ArgumentParser();a.add_argument('--apply-approved-e390',action='store_true',required=True);a.parse_args()
    os.umask(0o077);os.environ['PATH']='/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'
    require(os.geteuid()==0,'administrator_required')
    with contextlib.ExitStack() as stack:
        release_lock=None
        for n in ('imprint-qa-install.lock','imprint-release.lock','imprint-qa-deploy.lock'):
            f=stack.enter_context(open('/run/lock/'+n,'a'))
            try:fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB)
            except BlockingIOError:raise Blocked('another_operation_active') from None
            if n=='imprint-release.lock':release_lock=f
        # paired-status needs the same lock; release only around bounded status via parameter below.
        setup(release_lock)
if __name__=='__main__':
    signal.signal(signal.SIGTERM,lambda *_:(_ for _ in ()).throw(InterruptedError('terminated')))
    try:main()
    except BaseException as e:
        print(json.dumps({'event':'publication_blocked','reason':str(e) if isinstance(e,Blocked) else 'operation_failed_'+type(e).__name__,
                          'routine_automation_enabled':False}),file=sys.stderr);sys.exit(1)
