// Server-side port of palette-and-persona 8ad1fae0, naming-research.ts and
// ai.server.ts. Only explicitly approved public keywords and candidate names
// belong here. Never turn the interview, founder story or a supplied URL into
// a search. Snippets are untrusted observations, never evidence of word origin.
import { createHash } from "node:crypto";

export type ResearchScope = {
  subcategory: string; market: string; language?: string; job: string; price: string; industry?: string;
};
type Status = "completed" | "failed" | "unavailable";
type Hit = {url:string; title:string; description:string};
export type Source = Hit & {checkedAt:string};
type Purpose = "category"|"market"|"analogue"|"name-category"|"name-market"|"name-brand"|"meaning";
export type Query = {purpose:Purpose; query:string; status:Status; checkedAt:string; results:Source[]};
export type MarketStudy = {
  status:Status; queries:Query[]; competitors:string[]; crowded:string[]; references:Source[];
};
type Registration = {status:"taken"|"not_found"|"unknown"; url:string|null};
export type DomainCheck = Registration & {domain:string; checkedAt:string};
export type Screen = {
  name:string; status:Status; queries:Query[]; domains:DomainCheck[]; preliminary:true;
  conflict:"same_category"|"adjacent"|"unrelated"|"unknown"|"no_obvious_match";
  meaning:"needs_review"|"no_obvious_match"|"unknown";
};
export type Search = (query:string, signal:AbortSignal)=>Promise<{status:Status;results:Hit[]}>;
export type Rdap = (domain:string, signal:AbortSignal)=>Promise<Registration>;
export type Cache = {
  get(key:string):Promise<string|null>;
  set(key:string,value:string,ttlSeconds:number):Promise<void>;
};
type Options = {search?:Search; rdap?:Rdap; cache?:Cache; signal?:AbortSignal; now?:()=>number; maxSearches?:number; maxDomains?:number};

const object = (v:unknown):v is Record<string,unknown> => !!v && typeof v==="object" && !Array.isArray(v);
const compact = (s:unknown,n:number) => typeof s==="string" ? s.replace(/[\p{Cc}\p{Cf}<>]/gu," ").replace(/\s+/gu," ").trim().slice(0,n) : "";
const normal = (s:string) => s.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
const phrase = (text:string, term:string) => !!normal(term) && (" "+normal(text)+" ").includes(" "+normal(term)+" ");
function keyword(s:string,max=90) {
  if (typeof s!=="string" || !s.trim() || s.length>max || !/\p{L}/u.test(s) ||
      !/^[\p{L}\p{M}\p{N} &,\u2019'\-\/()+]+$/u.test(s) || /(?:\d[ ()-]*){7}|\/\/|\b(?:sk-or|email|phone|password|apikey|token)\b/i.test(s))
    throw Error("invalid_public_keyword");
  return s.trim().normalize("NFC").replace(/ +/g," ");
}
function scopeFor(s:ResearchScope):ResearchScope {
  return {subcategory:keyword(s.subcategory),market:keyword(s.market),job:keyword(s.job),price:keyword(s.price,60),
    ...(s.industry?{industry:keyword(s.industry)}:{}),...(s.language?{language:keyword(s.language,48)}:{})};
}
// Accept public HTTPS result links for human review only. Never fetch them.
export function cleanHit(raw:unknown):Hit|undefined {
  if(!object(raw)||typeof raw.url!=="string"||raw.url.length>620) return;
  try {
    const u=new URL(raw.url);
    if (u.protocol!=="https:" || u.username || u.password || u.port || !/\.[a-z]{2,63}$/i.test(u.hostname) ||
      /\.(?:localhost|local|internal|invalid|lan)$/i.test(u.hostname)) return;
    u.hash="";
    if(u.href.length>620 || [...u.searchParams.keys()].some(k=>/^(?:token|access_token|api[_-]?key|signature|password|auth)$/i.test(k))) return;
    const title=compact(raw.title,130),description=compact(raw.description,260);
    if (title||description) return {url:u.href,title,description};
  } catch { /* malformed URL */ }
}
function cleanHits(raw:unknown[]):Hit[] {
  const results=new Map<string,Hit>();
  for (const item of raw.slice(0,4)) {
    const hit=cleanHit(item);
    if(hit) results.set(hit.url,hit);
  }
  return [...results.values()];
}
export async function readJson(res:Response) {
  const reader=res.body?.getReader();
  if(!reader || Number(res.headers.get("content-length"))>262144) {
    await reader?.cancel(); throw Error("invalid_size");
  }
  const chunks:Uint8Array[]=[];
  let size=0;
  while(true){
    const part=await reader.read();
    if(part.done) break;
    size+=part.value.length;
    if(size>262144) {await reader.cancel(); throw Error("invalid_size");}
    chunks.push(part.value);
  }
  const body:unknown=JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if(!object(body)) throw Error("invalid_payload");
  return body;
}

// https://docs.firecrawl.dev/api-reference/endpoint/search
export function firecrawlSearch(key:string|undefined,send:typeof fetch=fetch):Search {
  let blockedUntil=0;
  return async(query,signal)=>{
    if(!key?.trim()||Date.now()<blockedUntil) return {status:"unavailable",results:[]};
    try {
      const res=await send("https://api.firecrawl.dev/v2/search",{
        method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},
        body:JSON.stringify({query,limit:4,sources:["web"]}),redirect:"error",cache:"no-store",
        signal:AbortSignal.any([signal,AbortSignal.timeout(9000)]),
      });
      if(!res.ok) {
        if([401,402,403,429].includes(res.status))blockedUntil=Date.now()+60000;
        await res.body?.cancel();throw Error("search_failed");
      }
      const data=await readJson(res);
      const rows=object(data.data)?data.data.web:data.data;
      if(data.success!==true || !Array.isArray(rows)) throw Error("search_failed");
      const results=cleanHits(rows);
      if(rows.length&&!results.length) throw Error("search_failed");
      return {status:"completed",results};
    } catch {return {status:"failed",results:[]};}
  };
}

const registry="https://data.iana.org/rdap/dns.json";
// IANA must advertise this exact HTTPS endpoint. No user-selected hosts or
// redirects. Missing ccTLD records remain unknown until verified and pinned.
const pins:Record<string,string[]> = {
  com:["https://rdap.verisign.com/com/v1/"], ng:["https://rdap.nic.net.ng/"], co:["https://rdap.nic.co/"],
};
const unknown=():Registration=>({status:"unknown",url:null});
export function registryRdap(send:typeof fetch=fetch):Rdap {
  let services:Promise<unknown[]>|undefined,expires=0;
  return async(domain,signal)=>{
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:com|ng|com\.ng|co)$/.test(domain))return unknown();
    const tld=domain.split(".").at(-1)!;
    try {
      signal.throwIfAborted();
      if(!services || Date.now()>=expires) {
        expires=Date.now()+86400000;
        services=(async()=>{
          const response=await send(registry,{signal:AbortSignal.any([signal,AbortSignal.timeout(4500)]),redirect:"error",cache:"no-store"});
          if(!response.ok){await response.body?.cancel();throw Error("bad_bootstrap");}
          const body=await readJson(response);
          if(!Array.isArray(body.services))throw Error("bad_bootstrap");
          return body.services;
        })().catch(()=>{expires=Date.now()+60000;return [];});
      }
      const rows=await services;
      const base=pins[tld].find(allowed=>rows.some(item=>Array.isArray(item)&&Array.isArray(item[0])&&
        item[0].includes(tld)&&Array.isArray(item[1])&&item[1].includes(allowed)));
      if(!base)return unknown();
      const url=base+"domain/"+domain;
      const res=await send(url,{headers:{accept:"application/rdap+json, application/json"},
        signal:AbortSignal.any([signal,AbortSignal.timeout(4800)]),redirect:"error",cache:"no-store"});
      if(![200,404].includes(res.status)){await res.body?.cancel();return unknown();}
      const body=await readJson(res);
      // A valid RFC 7480 "not found" result is not a promise of availability.
      if(res.status===404 && body.errorCode===404)return {status:"not_found",url};
      if(res.status===200 && body.objectClassName==="domain"&&typeof body.ldhName==="string"&&body.ldhName.toLowerCase()===domain)
        return {status:"taken",url};
    }catch { /* timeout, rate limit, unavailable registry or invalid JSON */ }
    return unknown();
  };
}

const sectors=[
  "coffee","snacks","food","meals","restaurants","groceries","bakery","dining","beverages","delivery",
  "banking","payments","fintech","lending","insurance","accounting","retail","transport","logistics","travel",
  "fashion","apparel","sports","jewellery","beauty","skincare","cosmetics","fragrance","music","entertainment",
  "education","toys","healthcare","hotels","hospitality","property","construction","architecture","interiors",
  "marketing","software","productivity","technology","telecom","energy","automotive","furniture","design",
];
function marketQueries(scope:ResearchScope):[Purpose,string][] {
  const {subcategory,market,price,job}=scope;
  const exclude=subcategory+" "+(scope.industry??"");
  const nearby=/\b(comfort|calm|trust|reassurance|care|reliable)\b/i.test(job) ? ["hospitality","skincare","banking"] :
    /\b(status|style|pride|luxury|confidence)\b/i.test(job) ? ["fashion","hotels","automotive"] :
    /\b(fun|joy|play|belonging|community)\b/i.test(job)?["music","toys","sports"]:["logistics","apparel","education"];
  const subject=normal(exclude).replace(/ /g,"");
  const analogues=[...new Set([...nearby,...sectors])].filter(c=>!subject.includes(c.replace(/s$/,""))).slice(0,2);
  return [["category",subcategory+" "+market+" competing brands"],
    ["market",subcategory+" "+market+" "+price+" "+job+" products companies"],
    ...analogues.map((c):[Purpose,string]=>["analogue",c+" "+price+" "+job+" brands name origin"])];
}
function combined(queries:Query[]):Status {
  return queries.some(x=>x.status==="failed")?"failed":
    queries.some(x=>x.status==="unavailable")?"unavailable":"completed";
}
function assessMarket(scope:ResearchScope,queries:Query[]):MarketStudy {
  // Distinct title leads are candidate competitors to investigate, never
  // certified market share. Snippets remain attached for independent review.
  const references=[...new Map(queries.flatMap(q=>q.results).map(r=>[r.url,r])).values()];
  const proposals=queries.filter(q=>q.purpose!=="analogue").flatMap(q=>q.results)
    .map(hit=>hit.title.split(/\s*[|:–—]\s*|\s+-\s+/u)[0].trim())
    .filter(s=>s.length>=2 && s.length<=48 && s.split(" ").length<=5 &&
      !/^(?:\d|top\b|best\b|home\b|official\b)|\b(companies|brands|competitors|directory|review|list|guide|ranking)\b/i.test(s) &&
      !phrase(scope.subcategory+" "+scope.market,s) && /\p{L}/u.test(s));
  const competitors=[...new Map(proposals.map(x=>[normal(x),x])).values()];
  const counts=new Map<string,number>();
  for(const name of competitors){
    const key=normal(name).replace(/ /g,"");
    if(key.length<5)continue;
    for(const motif of [key.slice(0,3)+"…","…"+key.slice(-3)])counts.set(motif,(counts.get(motif)??0)+1);
  }
  const crowded=[...counts].filter(([,n])=>n>=2).map(([motif])=>motif);
  return {status:combined(queries),queries,competitors,crowded,references};
}
function checkConflict(scope:ResearchScope,name:string,checks:Query[]):Screen["conflict"] {
  const words=normal(scope.subcategory).split(" ").filter(w=>w.length>2 &&
    !["the","and","for","business","company","service","product","brands"].includes(w));
  const broad=normal(scope.industry??"").split(" ").filter(w=>w.length>2);
  let match=false,unknownContext=false,adjacent=false;
  for(const hit of checks.flatMap(q=>q.results)){
    const text=hit.title+" "+hit.description;
    if(!phrase(text,name))continue;
    match=true;
    const context=(" "+normal(text)+" ").replaceAll(" "+normal(name)+" "," ");
    if(phrase(context,scope.subcategory) || (words.length&&words.every(w=>phrase(context,w))))return "same_category";
    if([...broad,...words].some(w=>phrase(context,w))) adjacent=true;
    else if(!sectors.some(word=>phrase(context,word)))unknownContext=true;
  }
  if(adjacent)return "adjacent";
  if(unknownContext||combined(checks)!=="completed")return "unknown";
  return match?"unrelated":"no_obvious_match";
}
function allowance(n:number|undefined,max:number) {
  return n===undefined?max:Number.isSafeInteger(n)&&n>0?Math.min(n,max):0;
}
async function limited<T,U>(rows:T[],n:number,action:(v:T)=>Promise<U>) {
  const result:U[]=[];
  let index=0;
  await Promise.all(Array.from({length:Math.min(rows.length,n)},async()=>{
    while(index<rows.length) {const i=index++;result[i]=await action(rows[i]);}
  }));
  return result;
}
const lifetime=10*86400;
export function createResearch(options:Options={}) {
  const now=options.now??Date.now,signal=options.signal??new AbortController().signal;
  const usage={searches:0,domains:0,cached:0};
  const max=allowance(options.maxSearches,52),maxDomains=allowance(options.maxDomains,48);
  const stamp=()=>new Date(now()).toISOString();
  const cache=options.cache;
  async function lookup([purpose,query]:[Purpose,string]):Promise<Query>{
    signal.throwIfAborted();
    const key=createHash("sha256").update("imprint-public-study-v1\n"+purpose+"\n"+query).digest("hex");
    const reusable=cache&&["category","market","analogue"].includes(purpose);
    const answer=(status:Status,hits:Hit[]=[],checkedAt=stamp()):Query=>({purpose,query,status,checkedAt,
      results:hits.map(r=>({...r,checkedAt}))});
    if(reusable) {
      try {
        const data=await cache.get(key);
        const item:unknown=data && data.length<=24000?JSON.parse(data):null;
        if(object(item)&&typeof item.checkedAt==="string" && Array.isArray(item.results)&&item.results.length<=4){
          const age=now()-Date.parse(item.checkedAt),hits=cleanHits(item.results);
          if(age>=0&&age<lifetime*1000&&hits.length===item.results.length){
            usage.cached++;
            return answer("completed",hits,item.checkedAt);
          }
        }
      }catch{ /* invalid cache entry is a miss */ }
    }
    signal.throwIfAborted();
    if(!options.search||usage.searches>=max)return answer("unavailable");
    usage.searches++;
    try {
      const raw=await options.search(query,signal);
      signal.throwIfAborted();
      if(raw.status!=="completed")return answer(raw.status==="unavailable"?"unavailable":"failed");
      const results=cleanHits(raw.results);
      if(raw.results.length&&!results.length)return answer("failed");
      const checkedAt=stamp();
      if(reusable){
        const value=JSON.stringify({checkedAt,results});
        if(Buffer.byteLength(value)<=24000)await cache.set(key,value,lifetime).catch(()=>{});
      }
      return answer("completed",results,checkedAt);
    }catch{signal.throwIfAborted();return answer("failed");}
  }
  async function market(input:ResearchScope){
    const scope=scopeFor(input);
    const queries=await limited(marketQueries(scope),2,lookup);
    signal.throwIfAborted();
    return assessMarket(scope,queries);
  }
  async function domainCheck(domain:string):Promise<DomainCheck>{
    signal.throwIfAborted();
    const fallback=()=>({domain,checkedAt:stamp(),...unknown()});
    if(!options.rdap||usage.domains>=maxDomains||!/^[a-z0-9]{1,63}\./.test(domain))return fallback();
    usage.domains++;
    try {
      const row=await options.rdap(domain,signal);
      signal.throwIfAborted();
      return {...row,domain,checkedAt:stamp()};
    }catch{signal.throwIfAborted();return fallback();}
  }
  async function screen(input:ResearchScope,raw:readonly string[]):Promise<Screen[]>{
    const scope=scopeFor(input);
    if(raw.length>12||new Set(raw.map(normal)).size!==raw.length)throw Error("invalid_screening_batch");
    const names=raw.map(n=>{
      // Initials, hyphens and apostrophes are part of the actual name.
      // Names must never be able to add a query operator or contact detail.
      if(typeof n!=="string"||!n.trim()||n.length>80||!/[\p{L}\p{N}]/u.test(n)||
          !/^[\p{L}\p{M}\p{N} &’',.+()–—-]+$/u.test(n)||/(?:\d[ .()+-]*){7}|www\./i.test(n))
        throw Error("invalid_screening_name");
      return n;
    });
    return limited(names,2,async(name):Promise<Screen>=>{
      const quoted='"'+name+'" ';
      const queries=await limited<[Purpose,string],Query>([
        ["name-category",quoted+scope.subcategory],["name-market",quoted+scope.market],["name-brand",quoted+"brand company"],
        ["meaning",quoted+[scope.language,scope.market,"meaning slang dictionary"].filter(Boolean).join(" ")],
      ],2,lookup);
      const conflict=checkConflict(scope,name,queries.slice(0,3));
      const local=queries[3];
      const meaning=local.status!=="completed"?"unknown":
        local.results.some(r=>phrase(r.title+" "+r.description,name))?"needs_review":"no_obvious_match";
      // Only the explicit ASCII-friendly label is checked. Display the actual
      // queried domain separately so spelling variants are never implied.
      const key=normal(name).replace(/ /g,"");
      const domains=await limited(["com","ng","com.ng","co"],2,suffix=>
        domainCheck(key+"."+suffix));
      signal.throwIfAborted();
      return {name,status:combined(queries),conflict,domains,meaning,queries,preliminary:true};
    });
  }
  return {market,screen,usage};
}
