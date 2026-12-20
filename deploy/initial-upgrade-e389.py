#!/usr/bin/python3
"""Approved E388 initial upgrade: QA first, then client. Not unattended promotion.
Private backups/restores remain on this VPS. No public routing, provider calls,
policy enablement, historical cleanup or restore over a live database.
"""
from __future__ import annotations
import argparse, contextlib, fcntl, hashlib, importlib.util, json, os, re
import secrets, shutil, signal, stat, subprocess, sys, time, uuid, ipaddress, io, tarfile
from pathlib import Path

TARGET_SHA = 'a42801a357025254f4ec743450cc612367676c19'
TARGET_IMAGE = 'sha256:93d0c3ecfdef4f385c74e806adbe1d2abc936bc19467c616c4bb4463d4cdcc67'
CLIENT_OLD_SHA = '94c32b9cfd90033cff4713a14e32e31b0dc789f6'
HELPERS = Path('/usr/local/lib/imprint-release-e380')
HELPER_HASHES = {'qa-release-controller.py':'67c52896eb213863baf2d4dff5e2606de81befaec50f19550b84d2f1022c563b',
 'client-release-controller.py':'cc7f15b5e311cbe2d23c320b883f29675a7374716accf04606c3d7dd20809c50'}
BACKUPS = Path('/opt/imprint-backups')
QA_POLICY = Path('/etc/imprint/qa-automation-enabled')
CLIENT_POLICY = Path('/etc/imprint/client-release-policy.json')
PUBLIC_CONFIG = Path('/etc/nginx/conf.d/imprint-public.conf')
GIB=1024**3
RESERVE=4*GIB
MAX_DB=384*1024**2
LABEL='imprint.initial-upgrade-e389'
CONFIG_TS='import type { NextConfig } from "next";\n\nconst nextConfig: NextConfig = {\n  serverExternalPackages: ["@electric-sql/pglite", "pg"],\n  poweredByHeader: false,\n  webpack: (config, { isServer }) => {\n    if (!isServer) {\n      config.resolve.alias = { ...config.resolve.alias, "onnxruntime-node": false };\n      config.resolve.fallback = { ...(config.resolve.fallback ?? {}), fs: false, path: false, crypto: false };\n    }\n    return config;\n  },\n};\n\nexport default nextConfig;\n'
CONFIG_MJS='const nextConfig = {\n  serverExternalPackages: ["@electric-sql/pglite", "pg"],\n  poweredByHeader: false,\n  webpack: (config, { isServer }) => {\n    if (!isServer) {\n      config.resolve.alias = { ...config.resolve.alias, "onnxruntime-node": false };\n      config.resolve.fallback = { ...(config.resolve.fallback ?? {}), fs: false, path: false, crypto: false };\n    }\n    return config;\n  },\n};\n\nexport default nextConfig;\n'
# Source blobs from E353, equal to the latest tested application migration set.
MIGRATION_BLOBS = {
  "001_init.sql": "ccf91eff75ad744cc4674045591d95bc345c9a14",
  "002_extraction.sql": "8a8cc1df715c4ffbb3c5d7219b7f6af3b455c535",
  "003_limits.sql": "eaeb7a0d048a61b7e4d49b1af7ae030af5ba21dc",
  "004_answer_history.sql": "6005e54b6b31ced8a191f816eb9181fd256bc071",
  "005_single_use_invitation.sql": "b9c65fac8fd380e05a8eb794baeb3b05a7fb8304",
  "006_discovery_followup.sql": "9ffe3f4625fe84779c9945b130cfea9c25669ea0",
  "007_discovery_continuation.sql": "e50ac81bbab629a95149162d4ea173d64fdc7b06",
  "008_adaptive_continuation.sql": "b4bc7019e20ce0ba7897e5e8325ac93295dce967",
  "009_interview_semantic_state.sql": "7724117381cf42e1921c2b0b8745b7f8e1cf0f2c",
  "010_semantic_consent.sql": "075a01f78a27d335d896c4b1f9dcec4b09775264",
  "011_repeat_interview_links.sql": "95df04c1b9b2765f2bcf7a7c28e814dc1261e7d5",
  "012_semantic_analysis_work.sql": "008461fb3e57eadc1e7550ac19a75a934294b6a8",
  "013_semantic_consent_revision.sql": "7887bf4539070d4da1189d94584a62fd3eb2e623",
  "014_analysis_key_version.sql": "ac8ed046bb7bc999f223aa794e3ae264ecc2efac",
  "015_submission_receipts.sql": "1663408a11e6c0e90ffbfe6de49410702ebdedb9",
  "016_assessment_groups.sql": "6e25d9d22c9dc2d58bfdfd6914381d9fbcff6ae5"
}
SYNTHETIC_JS = "// E377: bounded synthetic HTTP acceptance; NEVER point this runner at a client host.\nimport assert from 'node:assert/strict';\nimport {writeFileSync, mkdirSync} from 'node:fs';\nconst base = process.env.IMPRINT_SYNTHETIC_BASE+'/api/';\nassert.equal(process.env.IMPRINT_UPGRADE_SYNTHETIC,'1','Isolated synthetic database required');\nassert.equal(process.env.IMPRINT_ACCEPTANCE_SYNTHETIC,'1','Synthetic run not enabled');\nconst facts = {1:'We are preparing to launch a home fragrance business. We have not started selling.',\n 2:'We plan to sell soy candles and reed diffusers in refillable glass jars.',\n 3:'I worked in retail and helped people choose gifts.',4:'I wanted people to enjoy welcoming spaces at home.',\n 5:'We will begin in Lagos and deliver within Nigeria.',6:'Everyone',\n 7:'They want clear burn-time information and scents that are not overpowering.',8:'Quality',\n 9:'Not sure yet',11:'Honesty, careful product testing and less packaging waste matter to us.',\n 12:'Warm, calm and thoughtful.',13:'Relaxed, welcome and confident in their choice.',\n 14:'Grow',15:'We need a new name for the business.',16:'No ideas yet.',\n 17:'Short familiar everyday words that are easy to say.',18:'No cultural or personal reference is required.',\n 19:'I prefer simple names with clear spelling.',20:'Avoid perfume ingredient names and confusing spelling.'};\nconst follow = {6:'Adults aged 25 to 40 buying affordable candles for their own homes.',\n 8:'Customers can compare tested burn times printed on the label and return empty jars.',\n 14:'We want repeat customers in Lagos before expanding delivery to other Nigerian cities.'};\nassert.match(process.env.SOURCE_SHA||'',/^[a-f0-9]{40}$/,'Exact candidate SHA required');\nconst report={scope:'isolated synthetic initial-upgrade HTTP interview; not live client AI acceptance',\n sourceSha:process.env.SOURCE_SHA, paidProviderCalls:0,checks:[],journey:[],passed:false};\nlet cookie='',token='';\nfunction ok(name){report.checks.push(name);}\nasync function req(path,method='GET',body,auth='client',expected=200){\n const headers={'sec-fetch-site':'same-origin','x-real-ip':'127.0.0.1','content-type':'application/json'};\n if(auth==='admin'&&cookie)headers.cookie=cookie;\n if(auth==='client'&&token)headers.authorization='Bearer '+token;\n const r=await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(20000)});\n assert.equal(r.status,expected,`${method} ${path.replace(/admin\\/sessions\\/[^/]+/,'admin/sessions/[synthetic]')} status`);\n if(path==='admin/login') cookie=r.headers.get('set-cookie')?.split(';')[0]||'';\n assert.match(r.headers.get('cache-control')||'',/no-store/,'Private response must not be cached');\n return r.json();\n}\ntry{\n await req('admin/sessions','GET',undefined,'none',401);ok('Unauthenticated admin rejected');\n await req('sessions/current','GET',undefined,'none',401);ok('Unauthenticated resume rejected');\n await req('admin/login','POST',{key:process.env.IMPRINT_ADMIN_KEY},'admin');\n assert.match(cookie,/^imprint_admin=/);\n const baseline=(await req('admin/sessions','GET',undefined,'admin')).sessions.length;\n const {link}=await req('admin/links','POST',{label:'E377 SYNTHETIC WRITTEN ACCEPTANCE ONLY'},'admin');\n assert.equal((await req('admin/sessions','GET',undefined,'admin')).sessions.length,baseline);\n assert.match(link.path,/^\\/i\\/[a-z0-9]+$/);ok('Fresh invitation does not create a session');\n const landing=await fetch(process.env.IMPRINT_SYNTHETIC_BASE+link.path,{signal:AbortSignal.timeout(15000)});\n assert.equal(landing.status,200);assert.match(await landing.text(),/imprint/i);ok('Invitation landing page loads');\n let created=await req('sessions','POST',{name:'E377 Synthetic Home Brand',email:'e377@example.invalid',mode:'write',linkCode:link.code},'none');\n token=created.token;let view=created.view;const id=view.id;\n assert.ok(token&&id);assert.equal(view.semanticConsent,false);\n assert.equal(view.semanticAvailable,false);ok('No inherited AI consent; external AI disabled for this fixture');\n await req('sessions','POST',{name:'E377 duplicate',mode:'write',linkCode:link.code},'none',409);ok('Consumed invitation cannot start a second session');\n await req('sessions/current/semantic-consent','POST',{consent:true},'client',409);ok('Cannot enable unapproved external AI');\n view=(await req('sessions/current/status','POST',{status:{startingFromScratch:true},continue:true})).view;\n const mainSeen=new Set(),followSeen=new Set(),q10=new Set();let answers=0;\n for(let i=0;i<64&&view.phase!=='review';i++){\n  const p=view.prompt;assert.ok(p&&p.ask,'Missing current question');\n  const b={questionId:p.questionId,subKey:p.subKey,source:'typed'};\n  if(view.interviewRevision!=null)b.revision=view.interviewRevision;\n  if(p.phase==='freedom'||p.input==='choice'){\n   assert.ok(p.choices?.length);b.choice=p.choices[1]||p.choices[0];\n  }else if(p.phase==='followup'){\n   followSeen.add(p.questionId);b.text=follow[p.questionId]||'Not sure yet';\n  }else{\n   assert.ok(p.questionId>=1&&p.questionId<=20);mainSeen.add(p.questionId);\n   if(p.input==='split10') {b.price='Mid-range';b.channel='Website and Instagram';q10.add('price');q10.add('channel');}\n   else if(p.questionId===10){q10.add(p.subKey);b.text=p.subKey==='price'?'Mid-range':'Website and Instagram';}\n   else b.text=facts[p.questionId];\n   assert.ok(b.text||b.price,'Fixture answer missing');\n  }\n  const before=JSON.stringify(p);\n  view=(await req('sessions/current/answers','POST',b)).view;answers++;\n  assert.ok(view);assert.notEqual(JSON.stringify(view.prompt),before,'Question must advance');\n  const resumed=(await req('sessions/current')).view;\n  assert.equal(resumed.id,id);assert.deepEqual(resumed.prompt,view.prompt);\n  assert.equal(resumed.phase,view.phase);\n  report.journey.push({phase:p.phase,questionId:p.questionId,subKey:p.subKey,nextPhase:view.phase,nextQuestion:view.prompt?.questionId??null});\n }\n assert.equal(view.phase,'review');assert.equal(mainSeen.size,20,'All 20 main questions must be represented');\n assert.deepEqual([...q10].sort(),['channel','price']);\n for(const q of [6,8,14]) assert.ok(followSeen.has(q),'Missing local clarification for question '+q);\n ok('All 20 questions and both pricing/channel parts completed');\n ok('Audience, differentiation and growth trigger relevant deterministic clarifications');\n ok('Fresh HTTP resume preserves the current question after every answer');\n const review=(await req('sessions/current/review')).review;\n assert.ok(review?.items?.length>=20);\n const draft=review.items.map(x=>({...x,status:x.reviewed.trim()?'confirmed':'pending'}));\n const chosen=draft.find(x=>x.questionId===4);assert.ok(chosen);\n const original=chosen.original;chosen.reviewed='I wanted people to enjoy welcoming spaces in their homes.';\n const saved=(await req('sessions/current/review','POST',{evidenceHash:review.evidenceHash,items:draft})).review;\n assert.equal(saved.items.find(x=>x.key===chosen.key).reviewed,chosen.reviewed);\n const fresh=(await req('sessions/current/review')).review;\n assert.deepEqual(fresh.items.map(x=>({key:x.key,reviewed:x.reviewed,status:x.status})),saved.items.map(x=>({key:x.key,reviewed:x.reviewed,status:x.status})));\n assert.equal(fresh.items.find(x=>x.key===chosen.key).original,original);ok('Reviewed edit survives reload while original answer stays unchanged');\n await req('sessions/current/review','POST',{evidenceHash:'stale-evidence',items:draft},'client',409);ok('Stale review save rejected');\n const exported=await req('sessions/current/export');\n assert.ok(exported.record?.answers?.length>=20);assert.ok(exported.text?.length>100);\n assert.equal(exported.record.consolidated_review_status,'unapproved evidence; consultant review required');\n const originalAnswers=JSON.stringify(exported.record.answers);\n ok('Readable JSON/text export; source retained and consultant approval not fabricated');\n const listing=(await req('admin/sessions','GET',undefined,'admin')).sessions.find(x=>x.id===id);\n assert.equal(listing?.phase,'review');assert.ok(listing.completedAt);ok('Administrator sees completed interview');\n const repeat=(await req('admin/sessions/'+id+'/repeat','POST',{label:'E377 SYNTHETIC REPEAT ONLY'},'admin')).link;\n assert.ok(repeat?.code&&repeat.code!==link.code);ok('Separate repeat invitation issued');\n const firstToken=token;\n const repeated=await req('sessions','POST',{name:'E377 Synthetic Repeat',mode:'write',linkCode:repeat.code},'none');\n token=repeated.token;\n assert.notEqual(repeated.view.id,id);assert.equal(repeated.view.semanticConsent,false);\n assert.equal(repeated.view.phase,'status');\n const repeatRecord=(await req('sessions/current/export')).record;\n assert.equal(repeatRecord.raw_answers.length,0);assert.equal(repeatRecord.raw_followups.length,0);\n assert.ok(repeatRecord.answers.every(x=>x.answer===''&&x.source==='unanswered'&&x.follow_ups.length===0));\n ok('Repeat starts separately with no inherited answers or consent');\n token=firstToken;\n assert.equal(JSON.stringify((await req('sessions/current/export')).record.answers),originalAnswers);\n ok('Original interview unchanged after repeat is started');\n report.passed=true;report.summary={mainQuestions:mainSeen.size,localFollowupQuestions:[...followSeen].sort((a,b)=>a-b),answerSubmissions:answers};\n}catch(e){report.error=String(e?.message||e);process.exitCode=1;}\nfinally{console.log(JSON.stringify(report));}\n"

class Blocked(RuntimeError): pass

def require(ok, code):
    if not ok: raise Blocked(code)

def run(*args, data=None, timeout=60, output=None):
    # Never include argv, stderr or SQL/credentials in user-visible exceptions.
    try:
        p=subprocess.run(args,input=data,stdout=output or subprocess.PIPE,
                         stderr=subprocess.PIPE,timeout=timeout)
    except (OSError,subprocess.SubprocessError):
        raise Blocked('command_unavailable_or_timed_out') from None
    require(p.returncode==0,'command_failed_private_output_withheld')
    return (p.stdout or b'').decode().strip() if output is None else ''

def inspect(kind,name): return json.loads(run('docker',kind,'inspect',name))[0]
def blob(data): return hashlib.sha1(b'blob '+str(len(data)).encode()+b'\0'+data).hexdigest()
def sha(path): return hashlib.sha256(Path(path).read_bytes()).hexdigest()
def literal(s): return "'"+s.replace("'","''")+"'"
def ident(s):
    require(isinstance(s,str) and re.fullmatch('[a-z_][a-z0-9_]{0,62}',s),'unexpected_database_identifier')
    return '"'+s+'"'

def secure(path, directory=False):
    s=path.lstat()
    require((stat.S_ISDIR(s.st_mode) if directory else stat.S_ISREG(s.st_mode))
            and s.st_uid==0 and not s.st_mode&0o022,'unsafe_administrator_path')

def private_json(path,value):
    with path.open('x',encoding='utf8') as f:
        json.dump(value,f,sort_keys=True,indent=2); f.write('\n'); f.flush(); os.fsync(f.fileno())
    path.chmod(0o600)

def disabled():
    require(not QA_POLICY.exists() and not QA_POLICY.is_symlink()
            and not CLIENT_POLICY.exists() and not CLIENT_POLICY.is_symlink(),'release_policy_not_absent')

def load_helpers():
    secure(HELPERS,True)
    for name,digest in HELPER_HASHES.items():
        secure(HELPERS/name);require(sha(HELPERS/name)==digest,'installed_helper_revision_mismatch')
    spec=importlib.util.spec_from_file_location('e389client',HELPERS/'client-release-controller.py')
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m

def migration_sql(migrations,names):
    # Same pinned SQL and ledger insertion semantics; executed in one transaction.
    return '\n'.join(migrations[n]+"\nINSERT INTO public.schema_migrations(name) VALUES ("+literal(n)+");" for n in names)

SCHEMA_SQL=r"""SELECT jsonb_build_object(
 'columns',(SELECT jsonb_agg(to_jsonb(x) ORDER BY tab,ord) FROM
  (SELECT c.relname tab,a.attnum ord,a.attname col,format_type(a.atttypid,a.atttypmod) typ,
   a.attnotnull nn,pg_get_expr(d.adbin,d.adrelid) def,a.attidentity ident,a.attgenerated gen
   FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid
   LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
   WHERE n.nspname='public' AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped) x),
 'constraints',(SELECT jsonb_agg(to_jsonb(x) ORDER BY tab,nam) FROM
  (SELECT c.relname tab,k.conname nam,pg_get_constraintdef(k.oid,true) def,k.convalidated valid
   FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public') x),
 'indexes',(SELECT jsonb_agg(to_jsonb(x) ORDER BY tab,nam) FROM
  (SELECT tablename tab,indexname nam,indexdef def FROM pg_indexes WHERE schemaname='public') x),
 'triggers',(SELECT jsonb_agg(to_jsonb(x) ORDER BY tab,nam) FROM
  (SELECT c.relname tab,t.tgname nam,pg_get_triggerdef(t.oid,true) def,t.tgenabled enabled
   FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND NOT t.tgisinternal) x),
 'functions',(SELECT jsonb_agg(to_jsonb(x) ORDER BY nam,args) FROM
  (SELECT p.proname nam,pg_get_function_identity_arguments(p.oid) args,pg_get_functiondef(p.oid) def
   FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prokind='f') x),
 'sequences',(SELECT jsonb_agg(to_jsonb(x) ORDER BY nam) FROM
  (SELECT sequencename nam,data_type typ,start_value,min_value,max_value,increment_by,cycle,cache_size
   FROM pg_sequences WHERE schemaname='public') x),
 'relations',(SELECT jsonb_agg(to_jsonb(x) ORDER BY nam) FROM
  (SELECT c.relname nam,c.relkind kind,c.relrowsecurity rls,c.relforcerowsecurity force_rls
   FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','v','m','f','p')) x)
)::text"""
TABLES_SQL="SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename"
SEQS_SQL="SELECT sequencename FROM pg_sequences WHERE schemaname='public' ORDER BY sequencename"
LEDGER_SQL='SELECT name FROM public.schema_migrations ORDER BY name'

class Upgrade:
    def __init__(self):
        self.runid='e389_'+uuid.uuid4().hex[:12]
        self.path=BACKUPS/self.runid
        self.phase='preflight'; self.done=[];self.scratch=[];self.network=None;self.volume=None
        self.migrations={};self.ref_schema=None;self.client=None;self.base={};self.pg=None
    def emit(self,event,**fields):
        safe={'at':time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime()),'event':event,'phase':self.phase,'run':self.runid,**fields}
        if self.path.exists():
            with (self.path/'events.jsonl').open('a') as f:
                f.write(json.dumps(safe,sort_keys=True)+'\n');f.flush();os.fsync(f.fileno())
        print(json.dumps(safe,sort_keys=True),flush=True)
    def space(self,extra=0):
        require(shutil.disk_usage(BACKUPS).free>=RESERVE+extra,'insufficient_space_stop_without_cleanup')
    def memory_capacity(self,minimum_ram=160*1024**2):
        info=Path('/proc/meminfo').read_text()
        ram=re.search(r'^MemAvailable:\s+(\d+) kB$',info,re.M)
        swap=re.search(r'^SwapFree:\s+(\d+) kB$',info,re.M)
        require(ram is not None and swap is not None,'memory_metadata_unavailable')
        free_ram,free_swap=int(ram.group(1))*1024,int(swap.group(1))*1024
        require(free_ram>=minimum_ram and free_ram+free_swap>=1024*1024**2,
                'insufficient_existing_memory_or_swap_no_resize')
    def sql(self,container,dbname,query,readonly=True,timeout=90):
        ident(dbname)
        opts='-c statement_timeout=60000 -c lock_timeout=5000'+(' -c default_transaction_read_only=on' if readonly else '')
        return run('docker','exec','-i','-e','PGOPTIONS='+opts,container,'sh','-ec',
          'exec psql -X -w -qAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$1"','sh',dbname,
          data=(query+';\n').encode(),timeout=timeout).strip()
    def ledger(self,c,d): return self.sql(c,d,LEDGER_SQL).splitlines()
    def schema(self,c,d): return self.sql(c,d,SCHEMA_SQL)
    def tables(self,c,d):
        names=self.sql(c,d,TABLES_SQL).splitlines()
        for n in names:ident(n)
        require(0<len(names)<=60,'unexpected_table_inventory');return names
    def fingerprints(self,c,d):
        out={}
        for tab in self.tables(c,d):
            if tab=='schema_migrations':continue
            q=f"SELECT jsonb_build_object('count',count(*),'hash',md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY md5(to_jsonb(t)::text)),''))) FROM public.{ident(tab)} t"
            out[tab]=self.sql(c,d,q)
        for seq in self.sql(c,d,SEQS_SQL).splitlines():
            out['sequence:'+seq]=self.sql(c,d,f'SELECT jsonb_build_array(last_value,is_called) FROM public.{ident(seq)}')
        return out
    def pgsize(self,c,d):
        n=self.sql(c,d,'SELECT pg_database_size(current_database())')
        require(n.isdigit() and int(n)<=MAX_DB,'database_size_requires_review');return int(n)
    def preflight(self):
        require(os.geteuid()==0,'administrator_required');disabled();secure(BACKUPS,True)
        require(stat.S_IMODE(BACKUPS.stat().st_mode)==0o700,'backup_permissions_must_be_private')
        self.client=load_helpers()
        c,q,db,qdb=self.client.container_snapshot()
        self.client.qa.validate_environment(q['Config']['Env'])
        require(c['Config']['Image']=='imprint-staging:'+CLIENT_OLD_SHA,'initial_client_version_changed')
        require(q['Config']['Image']=='imprint-staging:'+TARGET_SHA and q['Image']==TARGET_IMAGE,'initial_qa_image_changed')
        target=inspect('image','imprint-staging:'+TARGET_SHA)
        require(target['Id']==TARGET_IMAGE and not target['Config'].get('Volumes'),'pinned_image_identity_mismatch')
        require(db['Image']==qdb['Image'],'database_engine_images_differ')
        for obj,name in [(qdb,'imprint-qa-db'),(db,'imprint-test-db')]:
            require(obj['Config']['Image']=='postgres:16','unexpected_database_image')
            require(obj['State']['Running'] and not obj['HostConfig'].get('Privileged'),'database_not_safely_running')
            require(len(obj['Mounts'])==1 and obj['Mounts'][0]['Type']=='volume' and obj['Mounts'][0]['Destination']=='/var/lib/postgresql/data','unexpected_database_storage')
        require(db['Mounts'][0]['Name']!=qdb['Mounts'][0]['Name'],'shared_database_volume')
        self.base={'qa':q,'test':c,'qa_db':qdb,'test_db':db};self.pgimage=db['Image']
        for role in ('qa','test'):
            cont='imprint-'+role+'-db';name='imprint_'+role
            version=self.sql(cont,name,'SHOW server_version_num');require(version.isdigit() and 160000<=int(version)<170000,'postgres_16_required')
            require(self.ledger(cont,name)==list(MIGRATION_BLOBS)[:15 if role=='qa' else 11],'initial_migration_ledger_changed')
        require(self.client.qa.healthy_pair(),'initial_application_health_failed')
        total=sum(self.pgsize('imprint-'+role+'-db','imprint_'+role) for role in ('qa','test'))
        self.space(6*total+384*1024**2)
        self.memory_capacity(128*1024**2)
        secure(PUBLIC_CONFIG);self.routehash=sha(PUBLIC_CONFIG)
        self.volumes=set(run('docker','volume','ls','-q').splitlines())
        self.originals={}
        for cid in run('docker','ps','-aq','--no-trunc').splitlines():
            obj=inspect('container',cid);self.originals[cid]=self.stable(obj)
        self.emit('initial_upgrade_preflight_passed',target_sha=TARGET_SHA,free_bytes=shutil.disk_usage(BACKUPS).free,
          qa_before=15,client_before=11,through_migration=16)
    @staticmethod
    def stable(o):
        return {'id':o['Id'],'name':o['Name'],'image':o['Image'],'config':o['Config'],
                'host':o['HostConfig'],'mounts':o['Mounts'],'running':o['State']['Running']}
    def read_migrations(self):
        js="const fs=require('fs');let r={};for(let n of fs.readdirSync('/app/migrations').filter(n=>n.endsWith('.sql')).sort())r[n]=fs.readFileSync('/app/migrations/'+n).toString('base64');console.log(JSON.stringify(r))"
        import base64
        raw=json.loads(run('docker','exec','imprint-qa-app','node','-e',js))
        require(set(raw)==set(MIGRATION_BLOBS),'image_migration_files_differ')
        for name,encoded in raw.items():
            b=base64.b64decode(encoded,validate=True);require(blob(b)==MIGRATION_BLOBS[name],'image_migration_content_changed')
            self.migrations[name]=b.decode()
    def config_read(self,cid,name,optional=False):
        require(re.fullmatch(r'[a-f0-9]{64}',cid) and name in ('next.config.ts','next.config.mjs','next.config.js'),'invalid_fixed_config_target')
        p=subprocess.run(['docker','cp',cid+':/app/'+name,'-'],stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=15)
        if p.returncode:
            # Docker's fixed-path missing-file message is not disclosed. Any other error stops.
            require(optional and b'Could not find the file' in p.stderr,'runtime_config_read_failed')
            return None
        require(len(p.stdout)<=32768,'runtime_config_archive_oversized')
        with tarfile.open(fileobj=io.BytesIO(p.stdout),mode='r:*') as t:
            members=t.getmembers()
            require(len(members)==1 and members[0].isreg() and members[0].name==name and members[0].size<=8192,'runtime_config_not_regular')
            return t.extractfile(members[0]).read()
    def runtime_config(self,cid):
        obj=inspect('container',cid)
        require(not obj['State']['Running'] and not obj['Mounts'],'runtime_config_requires_stopped_unmounted_app')
        require(obj['Image'] in {TARGET_IMAGE,self.base['test']['Image']},'runtime_config_image_not_approved')
        ts=self.config_read(cid,'next.config.ts')
        require(ts==CONFIG_TS.encode() and blob(ts)=='6b16ed37a9655f1e93fb81ac737807a0b90b1efb','runtime_typescript_config_changed')
        require(self.config_read(cid,'next.config.js',True) is None,'unexpected_higher_priority_config')
        prior=self.config_read(cid,'next.config.mjs',True)
        require(prior in (None,CONFIG_MJS.encode()),'unexpected_runtime_module_config')
        if prior is None:
            # Add the equivalent JavaScript config to this stopped container only. Keep TS original.
            # Never install packages or follow a container path on the host.
            stream=io.BytesIO()
            with tarfile.open(fileobj=stream,mode='w') as t:
                member=tarfile.TarInfo('next.config.mjs');member.size=len(CONFIG_MJS.encode());member.mode=0o644;member.uid=0;member.gid=0
                t.addfile(member,io.BytesIO(CONFIG_MJS.encode()))
            run('docker','cp','-',cid+':/app/',data=stream.getvalue())
        require(self.config_read(cid,'next.config.mjs')==CONFIG_MJS.encode() and self.config_read(cid,'next.config.ts')==ts,'runtime_config_copy_verification_failed')
        private_json(self.path/('runtime-config-'+cid[:12]+'.json'),{'container_id':cid,'typescript_original_blob':blob(ts),'module_blob':blob(CONFIG_MJS.encode()),'existing_module_identical':prior is not None,'no_environment_change':True})
    def create_scratch(self):
        self.path.mkdir(mode=0o700)
        private_json(self.path/'original-roles-private.json',self.base)
        self.network=run('docker','network','create','--internal','--label',LABEL+'='+self.runid,self.runid)
        net=inspect('network',self.network);require(net['Internal'] is True,'scratch_network_not_internal')
        self.volume=run('docker','volume','create','--label',LABEL+'='+self.runid,self.runid+'_pg')
        password=secrets.token_hex(24);self.password=password
        env=self.path/'scratch-pg.env';env.write_text('POSTGRES_USER=postgres\nPOSTGRES_PASSWORD='+password+'\n');env.chmod(0o600)
        name=self.runid+'_pg'
        cid=run('docker','run','-d','--name',name,'--label',LABEL+'='+self.runid,'--network',self.network,
            '--env-file',str(env),'--mount','type=volume,src='+self.volume+',dst=/var/lib/postgresql/data',
            '--memory','256m','--memory-swap','512m','--pids-limit','256','--restart=no',self.pgimage,
            '-c','max_connections=30','-c','shared_buffers=32MB',timeout=90)
        self.scratch.append(cid);self.pg=name
        for _ in range(40):
            try:
                if self.sql(name,'postgres','SELECT 1')=='1':break
            except Blocked:pass
            time.sleep(1)
        else:raise Blocked('scratch_postgres_not_ready')
        for dbname in ('expected','restore_qa','restore_test','synthetic'):
            self.sql(name,'postgres','CREATE DATABASE '+ident(dbname),False)
        self.sql(name,'expected',self.full_schema(),False)
        self.ref_schema=self.schema(name,'expected')
        self.sql(name,'synthetic',self.full_schema(),False)
    def full_schema(self):
        return "BEGIN; CREATE TABLE public.schema_migrations(name text primary key,applied_at timestamptz not null default now());\n"+migration_sql(self.migrations,list(MIGRATION_BLOBS))+"\nCOMMIT"
    def scratch_app(self,image,dbname,full=False):
        self.space(128*1024**2);self.memory_capacity()
        name=self.runid+'_app_'+secrets.token_hex(4)
        env=self.path/(name+'.env')
        key=secrets.token_hex(24)
        dburl=f'postgresql://postgres:{self.password}@{self.pg}:5432/{dbname}'
        env.write_text('DATABASE_URL='+dburl+'\nDATABASE_URL_UNPOOLED='+dburl+'\nIMPRINT_REQUIRE_DATABASE=1\nIMPRINT_ADMIN_KEY='+key+
           '\nIMPRINT_ENABLE_CLIENT_AI=0\nIMPRINT_REALTIME_SEMANTIC=0\nIMPRINT_SEMANTIC_PROVIDER_CLEARED=0\nIMPRINT_REALTIME_LOCAL=1\nIMPRINT_ENABLE_FOLLOWUP=0\nIMPRINT_UPGRADE_SYNTHETIC=1\nIMPRINT_ACCEPTANCE_SYNTHETIC=1\nSOURCE_SHA='+TARGET_SHA+'\n')
        env.chmod(0o600)
        cid=run('docker','create','--name',name,'--label',LABEL+'='+self.runid,'--network',self.network,
            '--env-file',str(env),'--restart=no','--memory','512m','--memory-swap','1024m','--pids-limit','256','--cap-drop=ALL',
            '--security-opt=no-new-privileges',image,timeout=90)
        self.scratch.append(cid)
        try:
            self.runtime_config(cid);run('docker','start',cid)
            current=inspect('container',cid)
            networks=current['NetworkSettings']['Networks']
            require(len(networks)==1,'scratch_application_has_extra_network')
            ip=next(iter(networks.values()))['IPAddress']
            require(ipaddress.ip_address(ip).version==4 and ipaddress.ip_address(ip).is_private,'scratch_address_invalid')
            for _ in range(40):
                try:
                    run('curl','-fsS','--noproxy','*','--max-time','3','-o','/dev/null','http://'+ip+':3000/',timeout=5);break
                except Blocked:
                    require(inspect('container',cid)['State']['Running'],'isolated_application_exited')
                    time.sleep(1)
            else:raise Blocked('isolated_application_not_healthy')
            if full:
                driver=self.runid+'_driver_'+secrets.token_hex(4)
                result=run('docker','run','--rm','-i','--name',driver,'--label',LABEL+'='+self.runid,
                    '--network',self.network,'--env-file',str(env),'-e','IMPRINT_SYNTHETIC_BASE=http://'+name+':3000',
                    '--memory','192m','--memory-swap','384m','--pids-limit','128','--cap-drop=ALL',
                    '--security-opt=no-new-privileges','--entrypoint','node',image,
                    '--input-type=module','-',data=SYNTHETIC_JS.encode(),timeout=180)
                rows=[json.loads(x) for x in result.splitlines() if x.startswith('{')]
                require(len(rows)==1 and rows[0].get('passed') is True,'isolated_written_journey_failed')
                private_json(self.path/'synthetic-written-acceptance.json',rows[0])
                self.emit('synthetic_written_journey_passed',main_questions=20,external_ai=False,scope='isolated_new_database_not_client_answers')
        finally:
            if sys.exc_info()[0] is not None:
                # Always private; the restored clone can contain client records.
                meta=inspect('container',cid)
                private_json(self.path/(name+'-failure-private.json'),{'state':meta['State']})
                log=self.path/(name+'-startup-private.log')
                with log.open('xb') as out:
                    subprocess.run(['docker','logs','--tail','100',cid],stdout=out,stderr=out,timeout=15)
                log.chmod(0o600)
                self.emit('isolated_application_check_failed',oom_killed=bool(meta['State'].get('OOMKilled')),exit_code=meta['State'].get('ExitCode'))
            self.remove_scratch_container(cid)
    def remove_scratch_container(self,cid):
        obj=inspect('container',cid)
        require(obj['Config']['Labels'].get(LABEL)==self.runid,'scratch_identity_changed')
        if obj['State']['Running']:run('docker','stop','-t','15',cid,timeout=30)
        run('docker','rm',cid);self.scratch.remove(cid)
    def backup(self,role):
        c='imprint-'+role+'-db';db='imprint_'+role;self.space(3*self.pgsize(c,db))
        f=self.path/(role+'.dump')
        with f.open('xb') as out:
            run('docker','exec',c,'sh','-ec','exec pg_dump -w -U "$POSTGRES_USER" -d "$1" -Fc','sh',db,timeout=180,output=out)
            out.flush();os.fsync(out.fileno())
        require(0<f.stat().st_size<=MAX_DB,'backup_size_unexpected');f.chmod(0o600)
        private_json(self.path/(role+'-backup.json'),{'sha256':sha(f),'bytes':f.stat().st_size,'live_database':db})
        return f
    def restore(self,dump,dbname):
        require(self.pg==self.runid+'_pg' and dbname in ('restore_qa','restore_test'),'restore_target_not_isolated')
        obj=inspect('container',self.pg)
        require(obj['Config']['Labels'].get(LABEL)==self.runid and obj['HostConfig']['NetworkMode']==self.network,
                'restore_container_identity_changed')
        with dump.open('rb') as source:
            p=subprocess.run(['docker','exec','-i',self.pg,'pg_restore','-w','-U','postgres','-d',dbname,
              '--exit-on-error','--single-transaction','--no-owner','--no-privileges'],stdin=source,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=240)
        require(p.returncode==0,'isolated_backup_restore_failed')
    def guard_sql(self,query,expected,code):
        require(re.fullmatch(r'E389_[A-Z_]+',code), 'invalid_guard_code')
        tag='$e389_'+hashlib.sha256((query+'\0'+expected).encode()).hexdigest()+'$'
        require(tag not in query and tag not in expected, 'guard_delimiter_collision')
        return "DO "+tag+" BEGIN IF ("+query+") IS DISTINCT FROM "+literal(expected)+" THEN RAISE EXCEPTION '"+code+"'; END IF; END "+tag+";"
    def fingerprint_sql(self,container,dbname):
        out={}
        for tab in self.tables(container,dbname):
            if tab=='schema_migrations':continue
            out[tab]=f"SELECT jsonb_build_object('count',count(*),'hash',md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY md5(to_jsonb(t)::text)),'')))::text FROM public.{ident(tab)} t"
        for seq in self.sql(container,dbname,SEQS_SQL).splitlines():
            out['sequence:'+seq]=f'SELECT jsonb_build_array(last_value,is_called)::text FROM public.{ident(seq)}'
        return out
    def migrate_query(self,names):
        return migration_sql(self.migrations,names)
    def unchanged_boundaries(self,role):
        disabled();require(sha(PUBLIC_CONFIG)==self.routehash,'routing_changed_stop')
        for r in ('qa','test'):
            o=inspect('container','imprint-'+r+'-db')
            require(o['Id']==self.base[r+'_db']['Id'] and o['Mounts']==self.base[r+'_db']['Mounts'] and o['State']['Running'],'database_boundary_changed')
        if role=='qa':
            require(inspect('container','imprint-test-app')['Id']==self.base['test']['Id'],'client_changed_during_qa')
    def role(self,role):
        self.phase=role+'_backup_and_rehearsal';self.unchanged_boundaries(role)
        old=self.base[role];app='imprint-'+role+'-app';db='imprint_'+role;cont='imprint-'+role+'-db';clone='restore_'+role
        require(inspect('container',app)['Id']==old['Id'],'application_changed_before_maintenance')
        self.space(4*self.pgsize(cont,db))
        restart=self.client.restart_policy(old);paused=False;committed=False;renamed=None;newid=None
        try:
            run('docker','update','--restart=no',old['Id']);paused=True
            run('docker','stop','-t','30',old['Id'],timeout=45)
            self.emit('maintenance_started',role=role)
            # All source app connections have been closed; any unexpected writer blocks commit.
            before_schema=self.schema(cont,db);before_data=self.fingerprints(cont,db);ledger=self.ledger(cont,db)
            expected_prefix=15 if role=='qa' else 11
            require(ledger==list(MIGRATION_BLOBS)[:expected_prefix],'ledger_changed_before_backup')
            private_json(self.path/(role+'-before-private.json'),{'schema':before_schema,'integrity':before_data,'ledger':ledger})
            dump=self.backup(role);self.restore(dump,clone)
            require(self.schema(self.pg,clone)==before_schema and self.fingerprints(self.pg,clone)==before_data,
                    'restored_database_differs_from_paused_source')
            self.emit('backup_restore_verified',role=role,scope='isolated_copy',backup_bytes=dump.stat().st_size)
            pending=list(MIGRATION_BLOBS)[expected_prefix:]
            self.sql(self.pg,clone,'BEGIN;\n'+self.migrate_query(pending)+'\nCOMMIT',False)
            require(self.ledger(self.pg,clone)==list(MIGRATION_BLOBS) and self.schema(self.pg,clone)==self.ref_schema,
                    'rehearsed_schema_incompatible_no_live_migration')
            after_data=self.fingerprints(self.pg,clone)
            # Test both the candidate and old application's basic compatibility on the restored copy;
            # no authenticated requests to original sessions and no provider credentials are supplied.
            self.scratch_app(TARGET_IMAGE,clone)
            if old['Image']!=TARGET_IMAGE:self.scratch_app(old['Image'],clone)
            require(self.fingerprints(self.pg,clone)==after_data,'rehearsal_app_changed_restored_records')
            private_json(self.path/(role+'-rehearsed-private.json'),{'schema':self.ref_schema,'integrity':after_data,'pending':pending})
            self.space(2*self.pgsize(cont,db));self.unchanged_boundaries(role)
            self.phase=role+'_atomic_migration'
            queries=self.fingerprint_sql(self.pg,clone)
            current_tables=self.tables(cont,db)
            sql='BEGIN; SET LOCAL lock_timeout=\'5s\'; SET LOCAL statement_timeout=\'60s\'; SELECT pg_advisory_xact_lock(7272741);\n'
            sql+='LOCK TABLE '+','.join('public.'+ident(t) for t in current_tables)+' IN ACCESS EXCLUSIVE MODE;\n'
            sql+=self.guard_sql(SCHEMA_SQL,before_schema,'E389_SCHEMA_CHANGED')+'\n'
            sql+=self.guard_sql("SELECT string_agg(name,E'\\n' ORDER BY name) FROM public.schema_migrations",'\n'.join(ledger),'E389_LEDGER_CHANGED')+'\n'
            for t,v in before_data.items():sql+=self.guard_sql(queries[t],v,'E389_DATA_CHANGED')+'\n'
            sql+=self.migrate_query(pending)+'\n'+self.guard_sql(SCHEMA_SQL,self.ref_schema,'E389_SCHEMA_MISMATCH')+'\n'
            for t,v in after_data.items():sql+=self.guard_sql(queries[t],v,'E389_DATA_MISMATCH')+'\n'
            sql+='COMMIT;'
            self.sql(cont,db,sql,False,timeout=180);committed=True
            require(self.ledger(cont,db)==list(MIGRATION_BLOBS) and self.fingerprints(cont,db)==after_data,'post_commit_readback_failed')
            self.emit('migration_committed',role=role,through=16,original_records_match_rehearsal=True)
            self.phase=role+'_application_check'
            if role=='test':
                renamed='imprint-client-pre-e389-'+self.runid[5:]
                run('docker','rename',old['Id'],renamed)
                envfile=self.path/'client-original.env';envfile.write_text('\n'.join(self.client.canonical_environment(old['Config']['Env']))+'\n');envfile.chmod(0o600)
                # This is explicitly authorized bootstrap, not a fake automated promotion receipt.
                args=self.client.client_run_args(old,TARGET_SHA,envfile)
                args[-1:-1]=['--label',LABEL+'='+self.runid]
                require(args[:3]==['docker','run','-d'],'unexpected_client_creation_contract')
                newid=run('docker','create',*args[3:],timeout=90)
                self.runtime_config(newid);run('docker','start',newid)
            else:
                self.runtime_config(old['Id'])
                run('docker','update','--restart='+restart,old['Id']);run('docker','start',old['Id']);newid=old['Id']
            healthy=False
            for _ in range(40):
                if all(self.client.http_check(3002 if role=='qa' else 3000,p) for p in ('/','/api/sessions/current')):healthy=True;break
                time.sleep(1)
            require(healthy,'post_upgrade_application_health_failed')
            actual=inspect('container',app)
            require(actual['Image']==TARGET_IMAGE,'activated_image_mismatch')
            if role=='test':
                require(self.client.environment(actual['Config']['Env'])==self.client.environment(old['Config']['Env']),'client_environment_changed')
            else:require(actual['Config']['Env']==old['Config']['Env'],'qa_environment_changed')
            self.unchanged_boundaries(role);self.done.append(role)
            self.emit('role_upgrade_passed',role=role,target_sha=TARGET_SHA,previous_client_retained=bool(renamed),external_ai_tested=False)
        except BaseException:
            # Application-only recovery; never pg_restore over original data.
            if paused:
                try:
                    if renamed:
                        p=subprocess.run(['docker','container','inspect',app],stdout=subprocess.PIPE,stderr=subprocess.PIPE)
                        if p.returncode==0:
                            bad=json.loads(p.stdout)[0]
                            require(bad['Id']!=old['Id'] and bad['Config'].get('Labels',{}).get(LABEL)==self.runid and bad['Image']==TARGET_IMAGE,'rollback_target_ambiguous')
                            run('docker','update','--restart=no',bad['Id'])
                            if bad['State']['Running']:run('docker','stop','-t','15',bad['Id'],timeout=30)
                            run('docker','rename',bad['Id'],'imprint-client-failed-e389-'+self.runid[5:])
                        run('docker','rename',old['Id'],app)
                    run('docker','update','--restart='+restart,old['Id']);run('docker','start',old['Id'])
                    self.emit('old_application_restarted',role=role,database_migration_committed=committed,database_restored_over_live=False)
                except BaseException:self.emit('application_recovery_requires_administrator',role=role,database_migration_committed=committed)
            raise
    def cleanup_scratch(self):
        # Only ephemeral resources created by this invocation; never an original object.
        for cid in self.scratch[:]:self.remove_scratch_container(cid)
        if self.volume:
            v=inspect('volume',self.volume);require(v.get('Labels',{}).get(LABEL)==self.runid,'scratch_volume_identity_changed')
            run('docker','volume','rm',self.volume);self.volume=None
        if self.network:
            n=inspect('network',self.network);require(n.get('Labels',{}).get(LABEL)==self.runid,'scratch_network_identity_changed')
            run('docker','network','rm',self.network);self.network=None
    def final_checks(self):
        self.unchanged_boundaries('test')
        require(set(run('docker','volume','ls','-q').splitlines())==self.volumes,'original_volume_inventory_changed')
        for cid,old in self.originals.items():
            if cid in (self.base['qa']['Id'],self.base['test']['Id']):continue
            require(self.stable(inspect('container',cid))==old,'unrelated_container_changed')
        require(self.client.qa.healthy_pair(),'final_application_health_failed')
    def execute(self):
        self.preflight();self.read_migrations()
        # This small VPS cannot keep two live apps plus a rehearsal app comfortably
        # resident. Pause only QA first; the client stays running until QA has passed.
        qa=self.base['qa'];restart=self.client.restart_policy(qa);qa_paused=False
        try:
            run('docker','update','--restart=no',qa['Id']);qa_paused=True
            run('docker','stop','-t','30',qa['Id'],timeout=45)
            self.emit('qa_maintenance_for_isolated_rehearsal',client_running=True)
            self.memory_capacity();self.create_scratch()
            self.phase='synthetic_image_acceptance';self.scratch_app(TARGET_IMAGE,'synthetic',True)
            self.role('qa');require(self.done==['qa'],'qa_acceptance_required_before_client');self.role('test')
            self.phase='finish';self.cleanup_scratch();self.final_checks()
            self.emit('initial_upgrade_complete',qa_passed=True,client_passed=True,through_migration=16,
                      target_sha=TARGET_SHA,backups=str(self.path),free_bytes=shutil.disk_usage(BACKUPS).free,
                      public_route_changed=False,automatic_releases_enabled=False,external_ai_calls=0,
                      live_data_restored_over=False,acceptance='database_integrity_and_local_health_plus_isolated_synthetic_HTTP')
        except BaseException:
            if qa_paused and 'qa' not in self.done:
                try:
                    run('docker','update','--restart='+restart,qa['Id']);run('docker','start',qa['Id'])
                    self.emit('qa_application_restored_after_preparation_failure',original_container_retained=True)
                except BaseException:self.emit('qa_recovery_requires_administrator')
            raise

def main():
    parser=argparse.ArgumentParser(description='One-time approved initial upgrade; no live-data restore.')
    parser.add_argument('--apply-approved-e388',action='store_true',required=True)
    parser.parse_args();os.umask(0o077)
    os.environ['PATH']='/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'
    require(os.geteuid()==0,'administrator_required')
    with contextlib.ExitStack() as stack:
        for name in ('imprint-qa-install.lock','imprint-release.lock','imprint-qa-deploy.lock'):
            f=stack.enter_context(open('/run/lock/'+name,'a'))
            try:fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB)
            except BlockingIOError:raise Blocked('another_server_operation_active') from None
        u=Upgrade()
        try:u.execute()
        except BaseException as e:
            u.emit('initial_upgrade_stopped',reason=str(e) if isinstance(e,Blocked) else 'unexpected_'+type(e).__name__,
                   completed_roles=u.done,backups=str(u.path) if u.path.exists() else None,
                   automatic_releases_enabled=False,do_not_retry_blindly=True)
            # Retain failed scratch copies and backups for private administrator investigation.
            raise SystemExit(1)
if __name__=='__main__':
    signal.signal(signal.SIGTERM,lambda *_:(_ for _ in ()).throw(InterruptedError('terminated')))
    try:main()
    except Blocked as e:print(json.dumps({'event':'initial_upgrade_blocked','reason':str(e)}));sys.exit(1)
