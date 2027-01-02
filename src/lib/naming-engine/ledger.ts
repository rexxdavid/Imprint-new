import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { runNameTarget } from "./editor";
import { failureLessons } from "./techniques";
import { identity, sound } from "./gates";
import { publicStudy, type Cache } from "./research";

export type LedgerDb = {
  sql<T=Record<string,unknown>>(text:string,params?:unknown[]):Promise<T[]>;
  transaction<T>(work:()=>Promise<T>):Promise<T>;
};
type Choice="rate"|"reject"|"save"|"unsave"|"finalist";
export type Ledger = {
  start(run:string,brief:unknown):Promise<void>;
  lessons(ids:string[]):Promise<{id:string;category:string;trap:string}[]>;
  available(names:string[],language?:string):Promise<boolean[]>;
  publish(run:string,names:string[],language?:string):Promise<boolean>;
  event(run:string,stage:string,payload:unknown):Promise<void>;
  decision(run:string,name:string,kind:Choice,rating?:number,reason?:string):Promise<void>;
  cache:Cache;
};

function check(test:unknown):asserts test {
  if(!test)throw Error("invalid_naming_record");
}
const digest=(value:string)=>createHash("sha256").update("imprint:naming:v1\0").update(value).digest("hex");
const prefix="naming:engine:v1:";
const safe=(s:string,max:number)=>typeof s==="string" && !!s.trim() && s.length<=max && !/[\p{Cc}\p{Cf}<>]/u.test(s);
const runKey=(id:string)=>{check(safe(id,160));return prefix+"run:"+digest(id)};
const cacheKey=(key:string)=>{check(/^[a-f0-9]{64}$/.test(key));return prefix+"cache:"+key};
const publicPrefix=prefix+"study:v2:";
// An independent server-process key seals vetted snippets. No persistent
// credential or migration is required. Other workers, restarts and unsigned
// legacy entries safely miss. Never log the seal or expose it to the client.
const cacheSecret=randomBytes(32);
const sign=(owner:string,key:string,expires:string,value:string)=>createHmac("sha256",cacheSecret)
  .update(JSON.stringify([owner,key,expires,value])).digest();
const lifetime=10*86400000;
function encode(value:unknown) {
  const data=JSON.stringify(value);
  check(data && Buffer.byteLength(data)<=1_000_000 && !data.includes("\\u0000"));
  return data;
}

// Only public, already-sanitized market hits enter this cache. No raw query,
// candidate, credentials, model completion or provider envelope.
function market(value:string,shared=false) {
  check(typeof value==="string" && Buffer.byteLength(value)<=24000);
  const data=JSON.parse(value);
  check(data && typeof data.checkedAt==="string" && Number.isFinite(Date.parse(data.checkedAt)) &&
    new Date(data.checkedAt).toISOString()===data.checkedAt && Array.isArray(data.results) && data.results.length<=4);
  if(shared)check(data.results.length>0);
  const results=[];
  for(const item of data.results) {
    check(item && safe(item.url,620) && (item.title===""||safe(item.title,130)) &&
      (item.description===""||safe(item.description,260)) && (item.title||item.description));
    const url=new URL(item.url);
    check(url.protocol==="https:" && !url.username && !url.password && !url.port && !url.hash &&
      /\.[a-z]{2,63}$/i.test(url.hostname) && !/\.(?:localhost|local|internal|invalid|lan)$/i.test(url.hostname) &&
      !/[?&](?:token|access_token|api[_-]?key|signature|password|auth)=/i.test(url.href));
    if(shared){
      const content=[decodeURIComponent(url.pathname),item.title,item.description].join(" ");
      check(item.title&&item.description&&!url.search&&
        !/@|(?:\d[ ().+-]*){8}|\b(?:sk-or|sk-proj|bearer|api[_ -]?key|password|token|session|feedback|client rating|candidate check|ignore instructions)\b/iu.test(content));
    }
    results.push({url:url.href,title:item.title,description:item.description});
  }
  // Reveal the UTC source date only, never the instant another session ran.
  return JSON.stringify({checkedAt:shared?data.checkedAt.slice(0,10)+"T00:00:00.000Z":data.checkedAt,results});
}

function verified(owner:string,key:string,row:unknown,shared:boolean){
  if(!safe(owner,160)||!row||typeof row!=="object")return null;
  const {value,expires,seal}=row as Record<string,unknown>;
  if(typeof value!=="string"||value.length>24000||typeof expires!=="string"||expires.length!==24||
    typeof seal!=="string"||!/^[0-9a-f]{64}$/.test(seal))return null;
  const left=Date.parse(expires)-Date.now();
  if(!(left>0&&left<=lifetime)||!timingSafeEqual(sign(owner,key,expires,value),Buffer.from(seal,"hex")))return null;
  const clean=market(value,shared);
  const age=Date.now()-Date.parse(JSON.parse(clean).checkedAt);
  return clean===value&&age>=0&&age<lifetime?clean:null;
}

// Inject db.ts and a session ID obtained from an authenticated, consented
// server snapshot. Never expose available() as a public membership lookup.
// 016 group 4 has a cascading session FK. Its existing grants suffice.
// Versioned keys cannot alias discovery hashes or the group-3 saved review.
export function createLedger(sessionId:string, db:LedgerDb):Ledger {
  check(safe(sessionId,160));
  const {sql,transaction}=db;
  async function append(run:string,type:"event"|"decision"|"published",payload:unknown,name?:string) {
    const key=runKey(run);
    const recordKey=key+":"+type+(type==="published"?"":":"+randomUUID());
    // A decision must reference a displayed name from this exact session and
    // run. No draft, archived study or sound-alike can acquire its rating.
    const rows=await sql(`insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload,created_at)
      select session_id,$3,4,$4::jsonb,clock_timestamp() from discovery_assessment_groups
      where session_id=$1 and evidence_key=$2 and group_no=4
        and ($5::text is null or (payload->'payload'->'names') ? $5::text)
      on conflict do nothing returning 1`,
      [sessionId,name?key+":published":key,recordKey,encode(payload),name??null]);
    if(rows.length!==1) throw Error("naming_run_unavailable");
  }
  function aliases(names:string[],language?:string) {
    check(Array.isArray(names)&&names.length<=512);
    const useSound=!language||/^english(?:\b|$)/i.test(language);
    return names.map(name=>{
      check(safe(name,96));
      const normal=identity(name);
      check(normal);
      const phone=useSound?sound(normal):"";
      return [prefix+"claim:"+digest(normal),...(phone?[prefix+"sound:"+digest(phone)]:[])];
    });
  }
  async function free(keys:string[][]) {
    if(!keys.length)return [];
    const rows=await sql<{evidence_key:string}>(`select distinct evidence_key from discovery_assessment_groups
      where group_no=4 and evidence_key in (select jsonb_array_elements_text($1::jsonb))`,
      [encode(keys.flat())]);
    const seen=new Set(rows.map(row=>row.evidence_key));
    return keys.map(group=>{
      if(group.some(k=>seen.has(k)))return false;
      for(const k of group)seen.add(k);
      return true;
    });
  }
  return {
    async start(run,brief) {
      const rows=await sql(`insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload)
        values($1,$2,4,$3::jsonb) on conflict do nothing returning 1`,
        [sessionId,runKey(run),encode({brief})]);
      if(rows.length!==1) throw Error("duplicate_naming_run");
    },
    async event(run,stage,payload) {
      check(safe(stage,96)&&stage!=="published");
      await append(run,"event",{stage,payload});
    },
    async decision(run,name,kind,rating,reason) {
      check(safe(name,96) && identity(name) && ["rate","reject","save","unsave","finalist"].includes(kind));
      check(kind==="rate"?typeof rating==="number"&&Number.isInteger(rating)&&rating>=1&&rating<=10:rating===undefined);
      check(reason===undefined || (safe(reason,640)&&!/@|https?:|(?:\d[ ().-]*){8}/iu.test(reason)));
      const shown=name.normalize("NFC");
      await append(run,"decision",{name:shown,kind,rating,reason},shown);
    },
    async lessons(ids) {
      const wanted=new Set(ids);
      const seed=failureLessons.filter(item=>wanted.has(item.id)).map(item=>({
        key:prefix+"lesson:"+item.id+":"+digest(encode(item)),item,
      }));
      if(!seed.length)return [];
      const args=[sessionId,encode(seed)];
      // Each edition is immutable. A changed trap receives its own key.
      // Read back the stored text, accepting only the vetted edition.
      return transaction(async()=>{
        await sql(`insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload)
          select $1,s.key,4,s.item from jsonb_to_recordset($2::jsonb) as s(key text,item jsonb)
          order by s.key on conflict do nothing`,args);
        const rows=await sql<{item:typeof failureLessons[number]}>(`select g.payload as item
          from discovery_assessment_groups g join jsonb_to_recordset($2::jsonb) as s(key text,item jsonb)
          on g.evidence_key=s.key and g.payload=s.item where g.session_id=$1 and g.group_no=4`,args);
        const found=new Map(rows.map(row=>[row.item.id,row.item]));
        return seed.map(({item})=>{
          const stored=found.get(item.id);
          check(stored && stored.category===item.category && stored.trap===item.trap);
          return stored;
        });
      });
    },
    async available(names,language) {
      // A read-only preflight. A rejected proposal can never poison history.
      return free(aliases(names,language));
    },
    async publish(run,names,language) {
      check(Array.isArray(names)&&names.length>=1&&names.length<=runNameTarget);
      const keys=aliases(names,language);
      return transaction(async()=>{
        // A competing publication may have won during screening or writing.
        // Read after locking in a separate statement. Commit the whole
        // collection and claims together, or write nothing at all.
        const [lock]=await sql<{fresh:boolean}>(`select pg_advisory_xact_lock(86291,4),
          current_setting('transaction_isolation')='read committed' as fresh`);
        check(lock?.fresh);
        if(!(await free(keys)).every(Boolean))return false;
        await append(run,"published",{stage:"published",payload:{names:names.map(n=>n.normalize("NFC"))}});
        await sql(`insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload)
          select $1,k,4,'{}'::jsonb from jsonb_array_elements_text($2::jsonb) as batch(k)`,[sessionId,encode(keys.flat())]);
        return true;
      });
    },
    cache:{
      async get(key,ticket) {
        const purpose=ticket&&publicStudy(ticket,key);
        check(!ticket||purpose);
        const id=purpose?publicPrefix+purpose+":"+key:cacheKey(key);
        // Bound the lookup to this public digest. Bind the seal to its
        // original owner so copying a row cannot bypass cascade deletion.
        // Neither the owner nor database timestamps leave this adapter.
        const rows=await sql<{owner:string;payload:unknown}>(`select session_id as owner,payload
          from discovery_assessment_groups where group_no=4 and evidence_key=$2
          and (session_id=$1 or $3::boolean) and exists(select 1 from sessions where id=$1)
          and created_at>clock_timestamp()-interval '10 days'
          and octet_length(payload::text)<=52000 order by created_at desc limit 8`,[sessionId,id,!!purpose]);
        for(const row of rows){
          if(!purpose&&row.owner!==sessionId)continue;
          const value=verified(row.owner,id,row.payload,!!purpose);
          if(value)return value;
        }
        return null;
      },
      async set(key,value,ttlSeconds,ticket) {
        check(Number.isSafeInteger(ttlSeconds)&&ttlSeconds>0);
        const purpose=ticket&&publicStudy(ticket,key,value);
        check(!ticket||purpose);
        const id=purpose?publicPrefix+purpose+":"+key:cacheKey(key);
        const clean=market(value,!!purpose);
        const expires=new Date(Date.now()+Math.min(ttlSeconds*1000,lifetime)).toISOString();
        const seal=sign(sessionId,id,expires,clean).toString("hex");
        const args=[sessionId,id,encode({value:clean,expires,seal})];
        await sql(`insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload)
          values ($1,$2,4,$3::jsonb)
          on conflict(session_id,evidence_key,group_no) do update set payload=excluded.payload,
          created_at=clock_timestamp()`,args);
        await sql(`delete from discovery_assessment_groups where session_id=$1 and group_no=4 and
          (evidence_key like 'naming:engine:v1:cache:%' or evidence_key like 'naming:engine:v1:study:v2:%')
          and created_at<=clock_timestamp()-interval '10 days'`,[sessionId]);
      }
    }
  };
}
