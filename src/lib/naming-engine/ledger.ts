import { createHash, randomUUID } from "node:crypto";
import { failureLessons } from "./techniques";
import { identity, sound } from "./gates";
import type { Cache } from "./research";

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
function encode(value:unknown) {
  const data=JSON.stringify(value);
  check(data && Buffer.byteLength(data)<=1_000_000 && !data.includes("\\u0000"));
  return data;
}

// Only public, already-sanitized market hits enter this cache. No raw query,
// candidate, credentials, model completion or provider envelope.
function market(value:string) {
  check(typeof value==="string" && Buffer.byteLength(value)<=24000);
  const data=JSON.parse(value);
  check(data && typeof data.checkedAt==="string" && Number.isFinite(Date.parse(data.checkedAt)) &&
    new Date(data.checkedAt).toISOString()===data.checkedAt && Array.isArray(data.results) && data.results.length<=4);
  const results=[];
  for(const item of data.results) {
    check(item && safe(item.url,620) && (item.title===""||safe(item.title,130)) &&
      (item.description===""||safe(item.description,260)) && (item.title||item.description));
    const url=new URL(item.url);
    check(url.protocol==="https:" && !url.username && !url.password && !url.port && !url.hash &&
      /\.[a-z]{2,63}$/i.test(url.hostname) && !/\.(?:localhost|local|internal|invalid|lan)$/i.test(url.hostname) &&
      !/[?&](?:token|access_token|api[_-]?key|signature|password|auth)=/i.test(url.href));
    results.push({url:url.href,title:item.title,description:item.description});
  }
  return JSON.stringify({checkedAt:data.checkedAt,results});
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
      check(Array.isArray(names)&&names.length>0&&names.length<=20&&names.length%5===0);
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
      async get(key) {
        const [row]=await sql<{value:string}>(`select payload->>'value' as value from discovery_assessment_groups
          where session_id=$1 and evidence_key=$2 and group_no=4 and
          (payload->>'expires')::timestamptz>clock_timestamp()`,[sessionId,cacheKey(key)]);
        return row ? market(row.value):null;
      },
      async set(key,value,ttlSeconds) {
        check(Number.isSafeInteger(ttlSeconds)&&ttlSeconds>0);
        const args=[sessionId,cacheKey(key),market(value),Math.min(ttlSeconds,864000)];
        await sql(`insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload)
          values ($1,$2,4,jsonb_build_object('value',$3::text,'expires',clock_timestamp()+$4::int*interval '1 second'))
          on conflict(session_id,evidence_key,group_no) do update set payload=excluded.payload`,args);
        await sql(`delete from discovery_assessment_groups where session_id=$1 and group_no=4 and
          evidence_key like 'naming:engine:v1:cache:%' and (payload->>'expires')::timestamptz<=clock_timestamp()`,[sessionId]);
      }
    }
  };
}
