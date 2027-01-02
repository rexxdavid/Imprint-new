import {clientTesting} from "../client-testing";
import {journal,publicSource,reportText} from "../journey-log";
import {currentUsageContext,markRdapWarning,usageFetch} from "../ai-usage";
import {namingPlan} from "./plan";
import {unsafePublicContact} from "../ava-privacy";
// Server-side port of palette-and-persona 8ad1fae0, naming-research.ts and
// ai.server.ts. Only explicitly approved public keywords and candidate names
// belong here. Never turn the interview, founder story or a supplied URL into
// a search. Snippets are untrusted observations, never evidence of word origin.
import {allowedRegistryInput, encodedDomain, marketDomains} from "./domain-market";
import { AsyncLocalStorage } from "node:async_hooks";
import {priceCharacters,publicResearchJob,publicResearchPrice,publicSearchQuery,withoutPublicPrices} from "../naming-terms";
import { createHash, randomUUID } from "node:crypto";

export type ResearchScope = {
  subcategory: string; market: string; language?: string; job: string; price: string; industry?: string;
};
type Status = "completed" | "failed" | "unavailable";
type Hit = {url:string; title:string; description:string};
export type Source = Hit & {checkedAt:string};
type Purpose = "category"|"market"|"analogue"|"cultural"|"name-category"|"name-market"|"name-exact"|"name-brand"|"meaning";
type SearchResult = {status:Status;results:Hit[];zeroResults?:"exa_receipt";error?:string};
export type Query = {purpose:Purpose; query:string; status:Status; checkedAt:string; results:Source[];zeroResults?:"exa_receipt";error?:string};
export type MarketStudy = {
  status:Status; queries:Query[]; competitors:string[]; crowded:string[]; references:Source[];
};
type Registration = {status:"taken"|"not_found"|"unknown"; url:string|null};
export type DomainCheck = Registration & {domain:string; checkedAt:string};
export type Screen = {
  name:string; status:Status; queries:Query[]; domains:DomainCheck[]; preliminary:true;
  conflict:"same_category"|"adjacent"|"unrelated"|"unknown"|"no_obvious_match";
  meaning:"definition_found"|"needs_review"|"no_obvious_match"|"unknown"|"harmful";
};
export type Search = (query:string, signal:AbortSignal)=>Promise<SearchResult>;
export type Rdap = (domain:string, signal:AbortSignal)=>Promise<Registration>;
type StudyPurpose=Extract<Purpose,"category"|"market"|"analogue"|"cultural">;
type StudyAccess={readonly purpose:StudyPurpose};
// A public study is a capability issued here, never a browser-supplied flag.
// Bind a write to the sanitized successful search, not just a query hash.
const issued=new WeakMap<StudyAccess,{key:string;value?:string}>();
function access(purpose:StudyPurpose,key:string,value?:string){
  const ticket=Object.freeze({purpose});
  issued.set(ticket,{key,value});
  return ticket;
}
export function publicStudy(ticket:StudyAccess,key:string,value?:string){
  const item=issued.get(ticket);
  return item?.key===key&&item.value===value?ticket.purpose:null;
}
export type Cache = {
  get(key:string,ticket?:StudyAccess):Promise<string|null>;
  set(key:string,value:string,ttlSeconds:number,ticket?:StudyAccess):Promise<void>;
};
type Options = {search?:Search; rdap?:Rdap; cache?:Cache; signal?:AbortSignal; now?:()=>number; maxSearches?:number; maxDomains?:number};

const object = (v:unknown):v is Record<string,unknown> => !!v && typeof v==="object" && !Array.isArray(v);
const compact = (s:unknown,n:number) => typeof s==="string" ? s.replace(/[\p{Cc}\p{Cf}<>]/gu," ").replace(/\s+/gu," ").trim().slice(0,n) : "";
const normal = (s:string) => s.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
const phrase = (text:string, term:string) => !!normal(term) && (" "+normal(text)+" ").includes(" "+normal(term)+" ");
function keyword(s:string,max=90,amount=false) {
  if (typeof s!=="string" || !s.trim() || s.length>max || !/\p{L}/u.test(s) ||
      !/^[\p{L}\p{M}\p{N} &,\u2019'\-\/()+]+$/u.test(amount?priceCharacters(s):s) || unsafePublicContact(s) || /(?:\d[ ()-]*){7}|\/\/|\b(?:sk-or|email|password|apikey|token)\b/i.test(s))
    throw Error("invalid_public_keyword");
  return s.trim().normalize("NFC").replace(/ +/g," ");
}
// Creative-freedom labels and other non-language preferences must never enter
// a public meaning query or trigger cultural definition checks.
const preferenceLanguage=/^(?:surprise(?: me)?|inspired|close|open|any(?: language)?|none|no preference|not sure|unsure|unknown|tbd|n\/?a)$/i;
export function isPreferenceLanguage(language?:string){
  if(!language)return false;
  const value=language.trim().normalize("NFC");
  return !!value&&preferenceLanguage.test(value);
}
export function publicLanguage(language?:string){
  if(!language)return;
  const value=language.trim().normalize("NFC");
  if(!value||preferenceLanguage.test(value))return;
  return value;
}
function scopeFor(s:ResearchScope):ResearchScope {
  const language=publicLanguage(s.language);
  return {subcategory:keyword(s.subcategory),market:s.market===""?"":keyword(s.market),
    job:s.job===""?"":publicResearchJob(keyword(s.job)),price:s.price===""?"":keyword(s.price,60,true),
    ...(s.industry?{industry:keyword(s.industry)}:{}),...(language?{language:keyword(language,48)}:{})};
}
const searchTerms=(...parts:(string|undefined)[])=>parts.map(part=>withoutPublicPrices(part??"")).filter(Boolean).join(" ");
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
// Use the same response contract in the adapter and the cost ledger.
// A valid empty result is different from an entirely unusable response.
export function firecrawlResults(raw:unknown){
  if(!object(raw)||raw.success!==true)return "invalid_response";
  const rows=object(raw.data)?raw.data.web:raw.data;
  if(!Array.isArray(rows))return "invalid_response";
  const results=cleanHits(rows);
  return rows.length&&!results.length?"unusable_results":results;
}
async function readRdap404(res:Response):Promise<"available"|"unknown"|"unconfirmed">{
  const limit=262144,declared=Number(res.headers.get("content-length"));
  if(Number.isFinite(declared)&&declared>limit){await res.body?.cancel();return "unconfirmed";}
  const reader=res.body?.getReader();
  if(!reader)return "available";
  const chunks:Uint8Array[]=[];
  let size=0;
  try{
    while(true){
      const part=await reader.read();
      if(part.done)break;
      size+=part.value.length;
      if(size>limit){await reader.cancel();return "unconfirmed";}
      chunks.push(part.value);
    }
  }catch{
    await reader.cancel().catch(()=>{});
    return "unconfirmed";
  }
  const text=Buffer.concat(chunks).toString("utf8").trim();
  // Only an empty body is a genuine bare 404 from the pinned server.
  if(!text)return "available";
  const type=res.headers.get("content-type")??"";
  if(!/\b(?:application\/rdap\+json|application\/json)\b/i.test(type))return "unconfirmed";
  if(text.startsWith("{")||text.startsWith("[")){
    try{
      const body:unknown=JSON.parse(text);
      if(object(body)&&body.errorCode===404)return "available";
      if(object(body))return "unknown";
      return "unconfirmed";
    }catch{return "unconfirmed";}
  }
  return "unconfirmed";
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
export const firecrawlEndpoint="https://api.firecrawl.dev/v2/search";
// Budget uses this to count one reserved query per search. `counted` is set
// only after a successful Firecrawl HTTP response. A 429 retry stays on the
// same reservation.
export type FirecrawlAttempt={started:boolean;counted:boolean};
export const firecrawlAttempt=new AsyncLocalStorage<FirecrawlAttempt>();
export const researchPurpose=new AsyncLocalStorage<string>();
export type FirecrawlClock={
  now?:()=>number;
  sleep?:(ms:number,signal:AbortSignal)=>Promise<void>;
};
const firecrawlWindowMs=61_000,firecrawlMinRetryMs=60_000,firecrawlMaxRetryMs=120_000,firecrawlTimeoutMs=20_000;
const firecrawlMaxQueryRetries=16,firecrawlMaxConcurrent=2,firecrawlTransientRetries=2;
function abortError(signal:AbortSignal){
  return signal.reason instanceof Error?signal.reason:Object.assign(new Error("This operation was aborted"),{name:"AbortError"});
}
async function defaultSleep(ms:number,signal:AbortSignal){
  if(ms<=0){signal.throwIfAborted();return;}
  await new Promise<void>((resolve,reject)=>{
    const timer=setTimeout(()=>{signal.removeEventListener("abort",onAbort);resolve();},ms);
    const onAbort=()=>{clearTimeout(timer);reject(abortError(signal));};
    if(signal.aborted){clearTimeout(timer);reject(abortError(signal));return;}
    signal.addEventListener("abort",onAbort,{once:true});
  });
}
function firecrawlWaitMs(requested:number){
  return Math.min(firecrawlMaxRetryMs,Math.max(firecrawlMinRetryMs,requested));
}
export function firecrawlRetryAfterMs(header:string|null,now=Date.now()){
  if(!header)return firecrawlWindowMs;
  const trimmed=header.trim();
  if(/^\d+(?:\.\d+)?$/.test(trimmed)){
    const seconds=Number(trimmed);
    if(!(seconds>0))return firecrawlWindowMs;
    return firecrawlWaitMs(Math.ceil(seconds*1000));
  }
  const date=Date.parse(trimmed);
  if(Number.isFinite(date)){
    const wait=date-now;
    if(wait<=0)return firecrawlWindowMs;
    return firecrawlWaitMs(wait);
  }
  return firecrawlWindowMs;
}
function firecrawlFailure(error:string,status:"failed"|"unavailable"="failed"){
  return {status,results:[] as Hit[],error};
}
function timeoutLike(error:unknown){
  return error instanceof Error&&(error.name==="TimeoutError"||error.name==="AbortError"||/timeout/i.test(error.message));
}
export function firecrawlSearch(key:string|undefined,send:typeof fetch=fetch,clock:FirecrawlClock={}):Search {
  const now=clock.now??Date.now;
  const sleep=clock.sleep??defaultSleep;
  const token=key?.trim();
  let authBlockedUntil=0,creditsExhausted=false,inflight=0;
  let cooldown:Promise<void>|undefined;
  let gate=Promise.resolve();
  const slotWaiters:Array<()=>void>=[];
  const exclusive=async<T>(fn:()=>T|Promise<T>)=>{
    let release!:()=>void;
    const previous=gate;
    gate=new Promise<void>(resolve=>{release=resolve;});
    await previous;
    try{return await fn();}
    finally{release();}
  };
  const pause=async(signal:AbortSignal)=>{
    while(cooldown){
      signal.throwIfAborted();
      await cooldown;
    }
  };
  const beginCooldown=async(wait:number,signal:AbortSignal)=>{
    return exclusive(async()=>{
      if(cooldown)return;
      const pending=sleep(wait,signal).finally(()=>{if(cooldown===pending)cooldown=undefined;});
      cooldown=pending;
      void pending.catch(()=>{});
    });
  };
  const acquire=async(signal:AbortSignal)=>{
    signal.throwIfAborted();
    if(inflight<firecrawlMaxConcurrent){inflight++;return;}
    await new Promise<void>((resolve,reject)=>{
      const onAbort=()=>{
        const index=slotWaiters.indexOf(grant);
        if(index>=0)slotWaiters.splice(index,1);
        reject(abortError(signal));
      };
      const grant=()=>{signal.removeEventListener("abort",onAbort);inflight++;resolve();};
      if(signal.aborted){reject(abortError(signal));return;}
      slotWaiters.push(grant);
      signal.addEventListener("abort",onAbort,{once:true});
    });
  };
  const release=()=>{
    inflight=Math.max(0,inflight-1);
    slotWaiters.shift()?.();
  };
  const run=async(query:string,signal:AbortSignal)=>{
    const operation=randomUUID().replace(/-/g,"").slice(0,20);
    query=publicSearchQuery(query);
    if(!query||/"\s*"/.test(query))return firecrawlFailure("invalid_query");
    if(!token)return firecrawlFailure("missing_key","unavailable");
    if(creditsExhausted)return firecrawlFailure("http_402");
    let rateRetries=0,transientRetries=0,held=false,attempt=0;
    const drop=()=>{if(held){held=false;release();}};
    try{
      for(;;){
        signal.throwIfAborted();
        await pause(signal);
        if(creditsExhausted)return firecrawlFailure("http_402");
        if(now()<authBlockedUntil)return firecrawlFailure("http_401","unavailable");
        await acquire(signal);
        held=true;
        try {
          const res=await usageFetch({step:researchPurpose.getStore()??"research-search",provider:"firecrawl",model:"search",attempt:++attempt,operation},
            send,raw=>Array.isArray(firecrawlResults(raw)))(firecrawlEndpoint,{
            method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
            body:JSON.stringify({query,limit:4,sources:["web"]}),redirect:"error",cache:"no-store",
            signal:AbortSignal.any([signal,AbortSignal.timeout(firecrawlTimeoutMs)]),
          });
          if(res.status===429){
            // Stay on Firecrawl. Wait out this rate-limit window, then retry.
            // All candidates share a finite run budget, and a 10/min plan
            // may require several windows to complete those checks.
            const wait=firecrawlRetryAfterMs(res.headers.get("retry-after"),now());
            await res.body?.cancel();
            rateRetries++;
            if(rateRetries>firecrawlMaxQueryRetries)return firecrawlFailure("http_429");
            drop();
            await beginCooldown(wait,signal);
            continue;
          }
          if(res.status===402){
            creditsExhausted=true;
            await res.body?.cancel();
            return firecrawlFailure("http_402");
          }
          if(!res.ok) {
            if([401,403].includes(res.status))authBlockedUntil=now()+60000;
            await res.body?.cancel();
            if(res.status>=500&&transientRetries<firecrawlTransientRetries){
              transientRetries++;
              drop();
              await sleep(250*transientRetries,signal);
              continue;
            }
            return firecrawlFailure("http_"+res.status);
          }
          const results=firecrawlResults(await readJson(res));
          if(typeof results==="string")return firecrawlFailure(results);
          return {status:"completed" as const,results};
        } catch(error) {
          if(signal.aborted) {
            if(error instanceof Error&&error.name==="AbortError")throw error;
            return firecrawlFailure("aborted");
          }
          if(timeoutLike(error)&&transientRetries<firecrawlTransientRetries){
            transientRetries++;
            drop();
            await sleep(250*transientRetries,signal);
            continue;
          }
          return firecrawlFailure(timeoutLike(error)?"timeout":"network");
        } finally {
          drop();
        }
      }
    } finally {
      drop();
    }
  };
  return async(query,signal)=>{
    const result=await (firecrawlAttempt.getStore()?run(query,signal):
      firecrawlAttempt.run({started:false,counted:false},()=>run(query,signal)));
    const ctx=currentUsageContext();
    if(ctx?.sessionId&&clientTesting()){
      // The journey log stores the same price-free query that was searched.
      await journal(ctx.sessionId,{kind:"research",engine:ctx.engine,run:ctx.runId,purpose:researchPurpose.getStore()??"public search",
        query:reportText(publicSearchQuery(query)),result:result.status,sources:result.results.map(r=>({title:reportText(r.title),url:publicSource(r.url)}))});
    }
    return result;
  };
}

const registry="https://data.iana.org/rdap/dns.json";
// IANA must advertise this exact HTTPS endpoint. No user-selected hosts or
// redirects. Missing ccTLD records remain unknown until verified and pinned.
const pins:Record<string,string[]> = {
  com:["https://rdap.verisign.com/com/v1/"],
  net:["https://rdap.verisign.com/net/v1/"],
  org:["https://rdap.publicinterestregistry.org/rdap/"],
  ng:["https://rdap.nic.net.ng/"],
  ca:["https://rdap.ca.fury.ca/rdap/"],
  uk:["https://rdap.nominet.uk/uk/"],
  in:["https://rdap.nixiregistry.in/rdap/"],
  ke:["https://rdap.kenic.or.ke/"],
  id:["https://rdap.pandi.id/rdap/"],
  br:["https://rdap.registro.br/"],
  sn:["https://rdap.nic.sn/whois43/"],
  fr:["https://rdap.nic.fr/"],
  au:["https://rdap.cctld.au/rdap/"],
  nl:["https://rdap.sidn.nl/"],
  pl:["https://rdap.dns.pl/"],
  fi:["https://rdap.fi/rdap/rdap/"],
  no:["https://rdap.norid.no/"],
  ar:["https://rdap.nic.ar/"],
  sg:["https://rdap.sgnic.sg/rdap/"],
  co:["https://rdap.nic.co/"],
};
const unknown=():Registration=>({status:"unknown",url:null});
export function registryRdap(send:typeof fetch=fetch):Rdap {
  let services:Promise<unknown[]>|undefined,expires=0;
  return async(domain,signal)=>{
    if (!allowedRegistryInput(domain))return unknown();
    const tld=domain.split(".").at(-1)!;
    if(!Object.hasOwn(pins,tld))return unknown();
    try {
      signal.throwIfAborted();
      if(!services || Date.now()>=expires) {
        expires=Date.now()+86400000;
        services=(async()=>{
          const response=await usageFetch({step:"domain-bootstrap",provider:"iana",model:"rdap",nonBillable:true},send)(registry,{signal:AbortSignal.any([signal,AbortSignal.timeout(4500)]),redirect:"error",cache:"no-store"});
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
      const res=await usageFetch({step:"domain-registration-check",provider:"registry",model:"rdap",nonBillable:true,acceptedStatuses:[404]},send)(url,{headers:{accept:"application/rdap+json, application/json"},
        signal:AbortSignal.any([signal,AbortSignal.timeout(4800)]),redirect:"error",cache:"no-store"});
      if(![200,404].includes(res.status)){await res.body?.cancel();return unknown();}
      if(res.status===404){
        // Available only for JSON errorCode 404, or a genuinely bare 404 from
        // the pinned RDAP server. Malformed, oversized, or unreadable bodies
        // stay unconfirmed and are logged as a warning.
        const verdict=await readRdap404(res);
        if(verdict==="available")return {status:"not_found",url};
        if(verdict==="unconfirmed")await markRdapWarning(res);
        return unknown();
      }
      const body=await readJson(res);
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
function analogueSectors(scope:ResearchScope) {
  const {subcategory,job}=scope;
  const exclude=subcategory+" "+(scope.industry??"");
  const nearby=/\b(comfort|calm|trust|reassurance|care|reliable)\b/i.test(job) ? ["hospitality","skincare","banking"] :
    /\b(status|style|pride|luxury|confidence)\b/i.test(job) ? ["fashion","hotels","automotive"] :
    /\b(fun|joy|play|belonging|community)\b/i.test(job)?["music","toys","sports"]:
    /\b(?:coffee|tea|cocoa|espresso|caf[ée]|bakery|bread|chocolate|snack|drink|beverage|food|meal|restaurant)\b/i.test(exclude)?["hospitality","retail","travel"]:
    ["hospitality","retail","education"];
  const subject=normal(exclude).replace(/ /g,"");
  return [...new Set([...nearby,...sectors])].filter(c=>!subject.includes(c.replace(/s$/,"")));
}
function marketQueries(scope:ResearchScope):[Purpose,string][] {
  const {subcategory,market,job,price}=scope;
  const analogues=analogueSectors(scope).slice(0,2);
  // #98 includes the approved price band. Numeric prices are stripped before
  // the query is searched, stored, or written to the journey log.
  return [["category",searchTerms(subcategory,market,"competing brands")],
    [market?"market":"category",searchTerms(subcategory,market,publicResearchPrice(price),job,"products companies")],
    ...analogues.map((c):[Purpose,string]=>["analogue",searchTerms(c,publicResearchPrice(price),job,"brand identity case study")])];
}
function fallbackQueries(scope:ResearchScope):[Purpose,string][] {
  const {subcategory,market,job,price}=scope;
  const extra=analogueSectors(scope).slice(2,4);
  return [["category",searchTerms(subcategory,market,"brands")],
    [market?"market":"category",searchTerms(subcategory,market,"companies")],
    ...extra.map((c):[Purpose,string]=>["analogue",searchTerms(c,publicResearchPrice(price),"brand design cultural reference")]),
    ["analogue",searchTerms(analogueSectors(scope)[0],job,"brand identity case study")]];
}
// A market describes the audience. Only the customer's chosen tradition
// belongs in cultural research. Creative freedom never selects a language.
export function culturalQueryPlan(scope:ResearchScope,language=scope.language):[Purpose,string][] {
  if(!language?.trim())return [];
  const choice=publicLanguage(language);
  if(choice){
    const term=keyword(choice,48);
    return [["cultural",term+" naming traditions and heritage"],
      ["cultural",term+" language community sources and pronunciation"],
      ["cultural",term+" "+scope.subcategory+" naming references"]];
  }
  return [["cultural",scope.subcategory+" cultural brand names worldwide"],
    ["cultural",scope.subcategory+" cultural design heritage"],
    ["cultural",scope.subcategory+" community naming traditions"],
    ["cultural",scope.subcategory+" cross-cultural naming case studies"]];
}
function culturalFallbacks(scope:ResearchScope):[Purpose,string][] {
  const context=publicLanguage(scope.language)??scope.subcategory;
  return [["cultural",context+" design heritage brands"],
    ["cultural",context+" contemporary naming traditions"]];
}
export function isLowSignalSource(hit:{url:string;title:string;description:string}) {
  const host=hostOf(hit.url),blob=hit.title+" "+hit.description;
  if(/(?:^|\.)(?:aarp|nerdwallet|investopedia|fool|bankrate|kiplinger|buzzfeed|ranker)\./i.test(host))
    return true;
  if(/^(?:\d+[\).\s]|top\s+\d+\b|best\s+\d+\b)/i.test(hit.title.trim()))return true;
  if(/\b(?:\d+\s+(?:iconic|best|top|coolest|amazing)|with cooler perks|got their names|you need to know|personal[- ]finance|retirement planning|credit score)\b/i.test(blob))
    return true;
  if(/\b(?:listicle|roundup of|clickbait)\b/i.test(blob))return true;
  return false;
}
const hasEvidence=(q:Query)=>q.status==="completed"&&q.results.length>0;
function missingCulture(queries:Query[]) {
  const cultural=queries.filter(q=>q.purpose==="cultural");
  return cultural.length>0&&!cultural.some(hasEvidence);
}
export function studyVerified(study:MarketStudy) {
  // A partial market study can still be useful. A requested cultural direction
  // also needs a surviving source of its own, after low-signal hits are removed.
  return study.queries.some(hasEvidence)&&!missingCulture(study.queries);
}
export function analogueSourceIds(study:MarketStudy) {
  const urls=new Set(study.queries.filter(q=>q.purpose==="analogue"&&hasEvidence(q))
    .flatMap(q=>q.results.map(r=>r.url)));
  return study.references.flatMap((r,i)=>urls.has(r.url)?[i]:[]);
}
function combined(queries:Query[]):Status {
  return queries.some(x=>x.status==="failed")?"failed":
    queries.some(x=>x.status==="unavailable")?"unavailable":"completed";
}
// Result lists often have an article title ("Best X brands") instead of a
// company name. Accept only compact, verbatim leads from an explicit list.
// Never convert a model-written response or a domain into a competitor.
function leads(hit:Source){
  const title=hit.title.split(/\s*[|:–—]\s*|\s+-\s+/u)[0].trim();
  if(!/^(?:\d|top\b|best\b|home\b|official\b)|\b(companies|brands|competitors|directory|review|list|guide|ranking)\b/i.test(title))
    return [title];
  const named=hit.description.match(/\b(?:companies|brands|competitors|manufacturers|retailers)\s*(?:include|such as|are|:)\s+([^.!?;[\]]+)/iu);
  if(!named)return [];
  const items=named[1].split(/\s*(?:,\s*(?:and\s+)?|\band\b)\s*/u);
  if(items.length<2)return [];
  return items.filter(s=>/^[\p{Lu}\p{Lt}][\p{L}\p{M}\d’'-]*(?: (?:&|[\p{Lu}\p{Lt}][\p{L}\p{M}\d’'-]*)){0,3}$/u.test(s.trim())).map(s=>s.trim());
}
function assessMarket(scope:ResearchScope,queries:Query[]):MarketStudy {
  // Distinct title leads are candidate competitors to investigate, never
  // certified market share. Snippets remain attached for independent review.
  const cleaned=queries.map(q=>{
    if(q.purpose!=="analogue"&&q.purpose!=="cultural")return q;
    return {...q,results:q.results.filter(hit=>!isLowSignalSource(hit))};
  });
  queries=cleaned;
  const references=[...new Map(queries.flatMap(q=>q.results).map(r=>[r.url,r])).values()];
  const proposals=queries.filter(q=>q.purpose==="category"||q.purpose==="market").flatMap(q=>q.results)
    .flatMap(leads)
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
  const core=queries.filter(q=>q.purpose==="category"||q.purpose==="market"||q.purpose==="analogue");
  const status=missingCulture(queries)
    ?queries.some(q=>q.purpose==="cultural"&&q.status==="failed")?"failed":"unavailable"
    :combined(core.length?core:queries);
  return {status,queries,competitors,crowded,references};
}
// A lexical entry is evidence for the critic. It is neither a business use
// nor proof of translation or cultural fit. Require an explicit definition,
// keep the source, and withhold ambiguous entries and marked usage.
// Ordinary dictionary glosses, songs and idiom pages are review notes for the
// critic. Hard-drop only when a snippet shows a genuine severe, offensive or
// harmful meaning in the target market.
const harmful=/\b(?:taboo|slur|obscene|vulgar|offensive|derogatory|pejorative|insult\w*|demeaning|disparaging|profane|profanity|offend\w*|abuse|abusive|racist|sexist|sexual|porn\w*|hateful|hate speech|vulgar meaning|offensive meaning)\b/i;
const concerning=/\b(?:slang|rude|curse|violence|violent|hate|kill\w*|death|dead|disease|poison\w*|drug\w*|scam\w*|fraud\w*|idiot|fool\w*|stupid|embarrass\w*|double entendre|negative meaning|negative connotation)\b/i;
function definition(scope:ResearchScope,name:string,hit:Hit){
  const full=hit.title+" "+hit.description;
  if(harmful.test(normal(full))||concerning.test(normal(full))||/\b(?:ltd|inc|llc|trademark|brand|company|shop|store|official|limited)\b/i.test(full))
    return false;
  if(scope.language&&!phrase(full,scope.language))return false;
  const lexical=/\b(?:dictionar(?:y|ies)|lexicon|glossary|wiktionary|noun|adjective|adverb|verb)\b/i.test(full);
  // Match the spelling attached to the gloss, even if the heading repeats
  // it or another entry uses the same letters without tone marks.
  const spelled=(s:string)=>s.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu," ").trim();
  const words=" "+spelled(full)+" ",key=" "+spelled(name)+" ";
  for(let i=words.indexOf(key);i>=0;i=words.indexOf(key,i+1)){
    const tail=words.slice(i+key.length);
    if(/^(?:means|refers to|is the word for|translates to|literally means) [\p{L}\p{M}]+ /u.test(tail)||
      lexical&&/^(?:noun|adjective|adverb|verb|definition|meaning|is) (?:[\p{L}\p{M}]+ ){2}/u.test(tail))
      return true;
  }
  return false;
}
function harmfulHit(hit:Hit){
  return harmful.test(normal(hit.title+" "+hit.description));
}
function concerningHit(hit:Hit){
  return concerning.test(normal(hit.title+" "+hit.description));
}
function checkMeaning(scope:ResearchScope,name:string,local:Query):Screen["meaning"] {
  if(local.status!=="completed")return "unknown";
  const matches=local.results.filter(hit=>phrase(hit.title+" "+hit.description,name));
  if(!matches.length)return "no_obvious_match";
  if(matches.some(harmfulHit))return "harmful";
  if(matches.some(concerningHit))return "needs_review";
  // Cultural checks still require an explicit definition for the confirmed
  // language. Ordinary dictionary, YouTube and Issuu pages stay review notes.
  if(scope.language)return matches.every(hit=>definition(scope,name,hit))?"definition_found":"needs_review";
  return matches.some(hit=>definition(scope,name,hit))?"definition_found":"no_obvious_match";
}
// Compound nouns such as "coffee table" are a different product from a
// "coffee" subcategory. Strip those tails before category matching.
const compoundTails:Record<string,string[]>={coffee:["table","tables"]};
function withoutCompounds(context:string,subcategory:string){
  const sub=normal(subcategory),tails=compoundTails[sub];
  if(!tails)return context;
  let stripped=" "+normal(context)+" ";
  for(const tail of tails)stripped=stripped.split(" "+sub+" "+tail+" ").join(" ");
  return stripped;
}
function mentionsCategory(context:string,scope:ResearchScope,words:string[]){
  const cleaned=withoutCompounds(context,scope.subcategory);
  return phrase(cleaned,scope.subcategory)||(words.length>0&&words.every(w=>phrase(cleaned,w)));
}
const commercial=/\b(?:brand|brands|company|companies|shop|shops|store|stores|cafe|cafes|restaurant|restaurants|bakery|bakeries|product|products|ltd|limited|llc|inc|official|menu|founded|startup|kiosk|kiosks|outlet|outlets|foods|kitchen|roaster|roasters|sold|selling|sells)\b/i;
const listicleTitle=/(?:^(?:\d+[.)]|top\b|best\b|home\b|official\b)|\b(?:companies|brands|competitors|directory|review|list|guide|ranking|coffee shops|shops in)\b)/i;
const giftGoods=/\b(?:mugs?|tumblers?|t-?shirts?|hoodies?|gifts?|souvenirs?)\b/i;
function hostOf(url:string){
  try{return new URL(url).hostname;}catch{return "";}
}
function marketplaceGift(hit:Hit){
  const host=hostOf(hit.url),blob=hit.title+" "+hit.description;
  if(/(?:^|\.)(?:amazon|etsy|ebay|walmart|aliexpress)\./i.test(host))return true;
  return giftGoods.test(blob)&&(/\bBrand:\s*\S+/i.test(hit.description)||/\b(?:amazon|etsy)\b/i.test(blob));
}
function commercialSnippet(text:string){
  return text.replace(/\bBrand:\s*[^.]{0,80}/gi," ");
}
// Co-occurrence of a name and a category word is not a competing brand.
// same_category needs a commercial or product use in this category.
function competingUse(text:string){
  return commercial.test(commercialSnippet(text));
}
function socialPost(hit:Hit){
  const host=hostOf(hit.url),blob=hit.title+" "+hit.description;
  if(/(?:^|\.)(?:twitter|x|instagram|facebook|fb|reddit|tiktok|youtube|youtu|linkedin|threads|pinterest|tumblr)\./i.test(host))
    return true;
  return /\b(?:tweet(?:ed)?|instagram post|facebook post|reddit thread|tiktok|youtube video)\b/i.test(blob);
}
function titleLead(title:string){
  return title.split(/\s*[|:–—]\s*|\s+-\s+/u)[0].trim();
}
// same_category needs the candidate as the brand itself, not a loosely similar
// phrase or a social mention that happens to sit next to a category word.
function primaryBrandTitle(hit:Hit,name:string){
  if(!phrase(hit.title,name)||marketplaceGift(hit)||socialPost(hit))return false;
  const lead=normal(titleLead(hit.title)),key=normal(name);
  if(!lead||!key)return false;
  // A number can be part of the actual brand, e.g. "24 Seven Bakery".
  if(listicleTitle.test(hit.title))return false;
  if(/^\d+\s/u.test(hit.title)&&!(lead===key||lead.startsWith(key+" ")))return false;
  return lead===key||lead.startsWith(key+" ")||lead.endsWith(" "+key);
}
function checkConflict(scope:ResearchScope,name:string,checks:Query[]):Screen["conflict"] {
  const words=normal(scope.subcategory).split(" ").filter(w=>w.length>2 &&
    !["the","and","for","business","company","service","product","brands"].includes(w));
  const broad=normal(scope.industry??"").split(" ").filter(w=>w.length>2);
  let match=false,adjacent=false;
  for(const q of checks)for(const hit of q.results){
    const text=hit.title+" "+hit.description;
    if(!phrase(text,name))continue;
    const context=(" "+normal(text)+" ").replaceAll(" "+normal(name)+" "," ");
    const titled=primaryBrandTitle(hit,name);
    if(titled&&mentionsCategory(context,scope,words)&&(competingUse(text)||mentionsCategory(hit.title,scope,words)))
      return "same_category";
    if(definition(scope,name,hit))continue;
    const cleaned=withoutCompounds(context,scope.subcategory);
    if(!socialPost(hit)&&competingUse(text)&&[...broad,...words].some(w=>phrase(cleaned,w))) adjacent=true;
    if(q.purpose!=="meaning")match=true;
  }
  // Incomplete search stays unknown. Completed non-category hits are unrelated
  // and keep their URLs for editorial review.
  if(combined(checks)!=="completed")return "unknown";
  if(adjacent)return "adjacent";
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
  const max=allowance(options.maxSearches,Number.MAX_SAFE_INTEGER),maxDomains=allowance(options.maxDomains,Number.MAX_SAFE_INTEGER);
  const stamp=()=>new Date(now()).toISOString();
  const cache=options.cache;
  async function lookup([purpose,query]:[Purpose,string]):Promise<Query>{
    signal.throwIfAborted();
    // Store and search the same price-free query. The founder range stays in the brief.
    query=publicSearchQuery(query);
    const key=createHash("sha256").update("imprint-public-study-v1\n"+purpose+"\n"+query).digest("hex");
    const reusable=cache&&(purpose==="category"||purpose==="market"||purpose==="analogue"||purpose==="cultural");
    const answer=(status:Status,hits:Hit[]=[],checkedAt=stamp(),error?:string):Query=>({purpose,query,status,checkedAt,
      results:hits.map(r=>({...r,checkedAt})),...(error?{error}:{})});
    if(!query||/"\s*"/.test(query))return answer("unavailable",[],stamp(),"search_unavailable");
    if(reusable) {
      try {
        const data=await cache.get(key,access(purpose,key));
        const item:unknown=data && data.length<=24000?JSON.parse(data):null;
        if(object(item)&&typeof item.checkedAt==="string" && Array.isArray(item.results)&&item.results.length>0&&item.results.length<=4){
          const age=now()-Date.parse(item.checkedAt),hits=cleanHits(item.results);
          if(age>=0&&age<lifetime*1000&&hits.length===item.results.length){
            usage.cached++;
            return answer("completed",hits,item.checkedAt);
          }
        }
      }catch{ /* invalid cache entry is a miss */ }
    }
    signal.throwIfAborted();
    if(!options.search||usage.searches>=max)return answer("unavailable",[],stamp(),"search_unavailable");
    usage.searches++;
    try {
      const raw=await researchPurpose.run(purpose,()=>options.search!(query,signal));
      signal.throwIfAborted();
      if(raw.status!=="completed")return answer(raw.status==="unavailable"?"unavailable":"failed",[],stamp(),
        raw.error||(raw.status==="unavailable"?"search_unavailable":"search_failed"));
      const results=cleanHits(raw.results);
      if(raw.results.length&&!results.length)return answer("failed",[],stamp(),"unusable_results");
      const checkedAt=stamp();
      if(reusable&&results.length){
        const value=JSON.stringify({checkedAt,results});
        if(Buffer.byteLength(value)<=24000)await cache.set(key,value,lifetime,access(purpose,key,value)).catch(()=>{});
      }
      const completed=answer("completed",results,checkedAt);
      if(!reusable&&!results.length&&raw.zeroResults==="exa_receipt")completed.zeroResults="exa_receipt";
      return completed;
    }catch(error){
      signal.throwIfAborted();
      if(error instanceof Error&&error.message==="spend_limit")throw error;
      return answer("failed",[],stamp(),"search_failed");
    }
  }
  async function market(input:ResearchScope){
    const rawLanguage=typeof input.language==="string"?input.language.trim().normalize("NFC"):undefined;
    const scope=scopeFor(input);
    const seen=new Set<string>();
    const run=async(plan:[Purpose,string][])=>{
      const fresh=plan.filter(([,query])=>{
        if(seen.has(query))return false;
        seen.add(query);
        return true;
      });
      return limited(fresh,2,lookup);
    };
    const queries=await run(marketQueries(scope));
    const cultural=culturalQueryPlan({...scope,language:rawLanguage},rawLanguage);
    if(cultural.length)queries.push(...await run(cultural));
    signal.throwIfAborted();
    let study=assessMarket(scope,queries);
    if(!studyVerified(study)){
      if(!study.queries.some(hasEvidence))queries.push(...await run(fallbackQueries(scope)));
      if(cultural.length)queries.push(...await run(culturalFallbacks(scope)));
      signal.throwIfAborted();
      study=assessMarket(scope,queries);
    }
    return study;
  }
  async function domainCheck(domain:string,failed:boolean):Promise<DomainCheck>{
    signal.throwIfAborted();
    const fallback=()=>({domain,checkedAt:stamp(),...unknown()});
    const ascii=encodedDomain(domain);
    if(failed||!options.rdap||usage.domains>=maxDomains||!ascii)return fallback();
    usage.domains++;
    try {
      const row=await options.rdap(ascii,signal);
      signal.throwIfAborted();
      return {...row,domain,checkedAt:stamp()};
    }catch{signal.throwIfAborted();return fallback();}
  }
  async function screen(input:ResearchScope,raw:readonly string[]):Promise<Screen[]>{
    const scope=scopeFor(input);
    if(raw.length>32||new Set(raw.map(normal)).size!==raw.length)throw Error("invalid_screening_batch");
    const names=raw.map(n=>{
      // Initials, hyphens and apostrophes are part of the actual name.
      // Names must never be able to add a query operator or contact detail.
      if(typeof n!=="string"||!n.trim()||n.length>80||!/[\p{L}\p{N}]/u.test(n)||
          !/^[\p{L}\p{M}\p{N} &’',.+()–—-]+$/u.test(n)||/(?:\d[ .()+-]*){7}|www\./i.test(n))
        throw Error("invalid_screening_name");
      return n;
    });
    return limited(names,2,async(name):Promise<Screen>=>{
      const quoted='"'+name+'"';
      const terms={
        "name-category":scope.subcategory,"name-market":scope.market,"name-brand":"brand company",
        meaning:searchTerms(publicLanguage(scope.language),scope.market,"meaning slang dictionary"),
      };
      // Keep all four checks and their cost without claiming local coverage
      // when the founder has only approved a category.
      const checks=namingPlan.checks.map((purpose):[Purpose,string]=>purpose==="name-market"&&!scope.market
        ?["name-exact",quoted]:[purpose,quoted+" "+withoutPublicPrices(terms[purpose]??"")]);
      const queries=await limited(checks,2,lookup);
      const conflict=checkConflict(scope,name,queries);
      const meaning=checkMeaning(scope,name,queries.find(q=>q.purpose==="meaning")!);
      // Never imply that an accent-stripped spelling is the same registration.
      const key=name.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}-]/gu,"");
      const domains=await limited(marketDomains(scope.market),2,suffix=>
        domainCheck(key+"."+suffix,combined(queries)==="failed"));
      signal.throwIfAborted();
      return {name,status:combined(queries),conflict,domains,meaning,queries,preliminary:true};
    });
  }
  return {market,screen,usage};
}
