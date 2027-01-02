// Server-only usage metadata. Never persist prompts, completions, transcripts,
// audio, request URLs, credentials or arbitrary provider error bodies here.
import {AsyncLocalStorage} from "node:async_hooks";
import {randomUUID} from "node:crypto";
import {sql,transaction} from "./db";
import {withRepairs} from "./repair-log";

export type UsageEngine="ava"|"naming"|"logo"|"core"|"studio"|"foundation";
export type UsageUnits={inputTokens?:number;outputTokens?:number;cachedInputTokens?:number;inputAudioTokens?:number;outputAudioTokens?:number;inputImageTokens?:number;outputImageTokens?:number;cachedAudioTokens?:number;cachedImageTokens?:number;images?:number;searchCredits?:number;audioSeconds?:number};
// Each request owns a fresh tracker. Only the opaque operation ID is stored.
export type UsageOperation={id:string;attempt:number;lastStatus?:UsageEvent["status"]};
export type UsageContext={sessionId?:string;runId?:string;brandName?:string;engine:UsageEngine;operation?:UsageOperation};
export type UsageCall={engine?:UsageEngine;step:string;provider:string;model:string;units?:UsageUnits;imageSize?:string;operation?:string;attempt?:number;nonBillable?:true;acceptedStatuses?:readonly number[]};
export type UsageEvent={id:string;sessionId:string|null;runId:string;brandName:string;engine:UsageEngine;step:string;provider:string;model:string;
  status:"running"|"succeeded"|"failed"|"held";startedAt:string;endedAt:string|null;durationMs:number;attempt:number;units:UsageUnits;
  imageSize:string;usageKnown:boolean;errorCode:string|null;operation?:string};
export type PriceRule={provider:string;model:string;unit:keyof UsageUnits;variant:string;per:number;usd:number};
type Sink=(event:UsageEvent)=>Promise<void>;
const contextStore=new AsyncLocalStorage<UsageContext>();
const sinkStore=new AsyncLocalStorage<Sink>();
const engines=["ava","naming","logo","core","studio","foundation"];
export const USAGE_UNITS=["inputTokens","outputTokens","cachedInputTokens","inputAudioTokens","outputAudioTokens","inputImageTokens","outputImageTokens","cachedAudioTokens","cachedImageTokens","images","searchCredits","audioSeconds"] as const;
const unitKeys=USAGE_UNITS;
const label=(value:string,max=120)=>typeof value==="string"&&value.length>0&&value.length<=max&&!/[\p{Cc}\p{Cf}<>]|https?:|@/iu.test(value);
function requireUsage(ok:unknown):asserts ok{if(!ok)throw Error("invalid_usage_metadata");}
export function withUsageContext<T>(context:UsageContext,work:()=>Promise<T>):Promise<T>{
  requireUsage(engines.includes(context.engine)&&(!context.sessionId||label(context.sessionId))&&(!context.runId||label(context.runId,220)));
  return contextStore.run({...contextStore.getStore(),...context,runId:context.runId??contextStore.getStore()?.runId??randomUUID()},()=>withRepairs(work));
}
export function currentUsageContext(){return contextStore.getStore()}
export function withUsageSink<T>(sink:Sink,work:()=>Promise<T>):Promise<T>{return sinkStore.run(sink,work);}
function safeUnits(value:UsageUnits={}):UsageUnits{
  const out:UsageUnits={};
  for(const key of unitKeys){const n=value[key];if(typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=1e12)out[key]=n;}
  return out;
}
async function persist(e:UsageEvent){
  await sql(`insert into imprint_usage_events
    (id,session_id,run_id,brand_name,engine,step,provider,model,status,started_at,ended_at,duration_ms,attempt,units,image_size,usage_known,error_code)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16,$17)
    on conflict(id) do update set status=excluded.status,ended_at=excluded.ended_at,duration_ms=excluded.duration_ms,
      units=excluded.units,usage_known=excluded.usage_known,error_code=excluded.error_code,model=excluded.model`,
    [e.id,e.sessionId,e.runId,e.brandName,e.engine,e.step,e.provider,e.model,e.status,e.startedAt,e.endedAt,e.durationMs,e.attempt,JSON.stringify(e.operation?{...e.units,operation:e.operation}:e.units),e.imageSize,e.usageKnown,e.errorCode]);
}
async function write(e:UsageEvent){try{await(sinkStore.getStore()??persist)(e);}catch{throw Error("usage_log_unavailable");}}
export async function beginUsage(meta:UsageCall){
  const context=contextStore.getStore(),engine=meta.engine??context?.engine??"foundation";
  requireUsage(engines.includes(engine)&&label(meta.step,96)&&label(meta.provider,48)&&label(meta.model,160));
  // Count the founder's explicit retry once, on its first call. A following
  // vision review belongs to the same operation but isn't another retry.
  const attempt=meta.attempt??(context?.operation&&!context.operation.lastStatus?context.operation.attempt:1);
  requireUsage(Number.isInteger(attempt)&&attempt>=1&&attempt<=10000);
  const started=Date.now(),operation=meta.operation??context?.operation?.id;
  const event:UsageEvent={id:randomUUID(),sessionId:context?.sessionId??null,runId:context?.runId??randomUUID(),
    brandName:context?.brandName&&label(context.brandName,160)?context.brandName:"",engine,step:meta.step,provider:meta.provider,model:meta.model,
    status:"running",startedAt:new Date(started).toISOString(),endedAt:null,durationMs:0,attempt,units:{},
    imageSize:meta.imageSize&&/^[\w:.-]{1,48}$/.test(meta.imageSize)&&!meta.imageSize.startsWith("op.")?meta.imageSize:"",usageKnown:false,errorCode:null,
    ...(operation&&/^[a-f0-9]{8,32}$/.test(operation)?{operation}:{})};
  await write(event);
  let finished=false;
  return {id:event.id,async finish(result:{status?:"succeeded"|"failed"|"held";units?:UsageUnits;usageKnown?:boolean;errorCode?:string;model?:string}={}){
    if(finished)return;
    const final:UsageEvent={...event,model:result.model&&label(result.model,160)?result.model:event.model,status:result.status??"succeeded",endedAt:new Date().toISOString(),durationMs:Math.max(0,Date.now()-started),
      units:safeUnits(result.units),usageKnown:result.usageKnown??meta.provider==="local",
      errorCode:result.errorCode&&/^[a-z][a-z0-9_]{0,79}$/.test(result.errorCode)?result.errorCode:null};
    await write(final);finished=true;
    if(context?.operation&&context.operation.id===operation)context.operation.lastStatus=final.status;
    return final;
  }};
}
export function providerUsage(raw:unknown,model=""):{units:UsageUnits;known:boolean}{
  if(!raw||typeof raw!=="object")return {units:{},known:false};
  const r=raw as Record<string,unknown>,u=(r.usage??(r.response as Record<string,unknown>|undefined)?.usage) as Record<string,unknown>|undefined;
  if(!u||typeof u!=="object")return {units:{},known:false};
  const details=(u.prompt_tokens_details??u.input_tokens_details??u.input_token_details) as Record<string,number>|undefined;
  const output=(u.completion_tokens_details??u.output_tokens_details??u.output_token_details) as Record<string,number>|undefined;
  const cached=(details as unknown as {cached_tokens_details?:Record<string,number>}|undefined)?.cached_tokens_details;
  const inputTotal=u.input_tokens??u.prompt_tokens,outputTotal=u.output_tokens??u.completion_tokens;
  const inputAudio=details?.audio_tokens,inputImage=details?.image_tokens,outputAudio=output?.audio_tokens;
  const imageModel=/(?:^|\/)gpt-image-/.test(model);
  const units=safeUnits({
    inputTokens:typeof inputTotal==="number"?Math.max(0,inputTotal-(inputAudio??0)-(inputImage??0)):undefined,
    outputTokens:typeof outputTotal==="number"&&!imageModel?Math.max(0,outputTotal-(outputAudio??0)):undefined,
    inputAudioTokens:inputAudio,outputAudioTokens:outputAudio,inputImageTokens:inputImage,
    outputImageTokens:imageModel&&typeof outputTotal==="number"?outputTotal:undefined,
    cachedInputTokens:typeof details?.cached_tokens==="number"?Math.max(0,details.cached_tokens-(cached?.audio_tokens??0)-(cached?.image_tokens??0)):undefined,
    cachedAudioTokens:cached?.audio_tokens,cachedImageTokens:cached?.image_tokens});
  return {units,known:Object.keys(units).length>0};
}
function failedAIEnvelope(raw:Record<string,unknown>|undefined,provider:string):boolean{
  if(!raw||!["openai","openrouter"].includes(provider))return false;
  // Inspect only the API envelope, never generated choices, output text or a
  // creative object's own error/status fields. Bare provider errors contain
  // only envelope metadata; ordinary draft fields do not qualify.
  const bareKeys=["error","status","code","message","type","param","request_id","requestId","id","object","model","provider","usage"];
  const envelope=raw.object==="response"||raw.object==="chat.completion"||Array.isArray(raw.choices)||Array.isArray(raw.data)||
    Object.keys(raw).every(key=>bareKeys.includes(key));
  if(!envelope)return false;
  const error=raw.error;
  const explicitError=typeof error==="string"?!!error.trim():!!error&&typeof error==="object"&&!Array.isArray(error)&&
    ["message","code","type"].some(key=>{const value=(error as Record<string,unknown>)[key];return typeof value==="string"&&!!value.trim()||typeof value==="number";});
  return explicitError||raw.object==="response"&&raw.status==="failed";
}
export function reportedSearchCredits(raw:unknown){
  if(!raw||typeof raw!=="object")return;
  const r=raw as Record<string,unknown>,credits=r.creditsUsed??r.credits_used;
  return typeof credits==="number"&&Number.isFinite(credits)&&credits>=0&&credits<=1e12?credits:undefined;
}
// One standard web search is the fallback estimate only for a successful reply.
export function firecrawlCredits(raw:unknown){return reportedSearchCredits(raw)??1;}
export function usageFetch(meta:UsageCall,send:typeof fetch=fetch,acceptReply?:(raw:unknown)=>boolean):typeof fetch{
  // The public registry lookups are genuinely free. Keep their actual provider,
  // timing and failures, without presenting absent billing receipts as a gap.
  // This cannot be used to waive an AI or search provider's missing receipt.
  const freeRdap=meta.nonBillable===true&&meta.model==="rdap"&&
    (meta.provider==="iana"&&meta.step==="domain-bootstrap"||meta.provider==="registry"&&meta.step==="domain-registration-check");
  requireUsage(meta.nonBillable===undefined||freeRdap);
  requireUsage(meta.acceptedStatuses===undefined||freeRdap&&meta.provider==="registry"&&
    Array.isArray(meta.acceptedStatuses)&&meta.acceptedStatuses.length===1&&meta.acceptedStatuses[0]===404);
  return (async(input,init)=>{
    const call=await beginUsage(meta);
    let response:Response;
    try{response=await send(input,init);}catch(error){await call.finish({status:"failed",errorCode:"transport_error",usageKnown:freeRdap});throw error;}
    let raw:unknown;
    // A streamed response is accounted at its final usage event by the caller.
    // Clone only ordinary JSON; never consume or retain the caller's response.
    if(typeof response.clone==="function"&&!response.headers?.get("content-type")?.includes("event-stream"))
      raw=await response.clone().json().catch(()=>undefined);
    const measured=providerUsage(raw,meta.model);
    const returned=raw&&typeof raw==="object"?raw as Record<string,unknown>:undefined;
    const failedEnvelope=failedAIEnvelope(returned,meta.provider)||
      (meta.provider==="firecrawl"&&returned?.success!==true)||
      (response.ok&&acceptReply!==undefined&&!acceptReply(raw));
    const succeeded=response.ok&&!failedEnvelope||!!meta.acceptedStatuses?.includes(response.status);
    if(freeRdap){
      const recorded=await call.finish({status:succeeded?"succeeded":"failed",units:{},usageKnown:true,
        ...(!succeeded?{errorCode:"http_"+response.status}:{})});
      if(recorded)rdapResponses.set(response,recorded);
      return response;
    }
    if(meta.provider==="firecrawl"){
      measured.units=safeUnits({searchCredits:succeeded?firecrawlCredits(raw):reportedSearchCredits(raw)});
      measured.known=Object.keys(measured.units).length>0;
    }
    if(succeeded&&meta.units){measured.units={...safeUnits(meta.units),...measured.units};measured.known=Object.keys(measured.units).length>0;}
    await call.finish({status:response.ok&&!failedEnvelope?"succeeded":"failed",units:measured.units,usageKnown:measured.known,
      model:pricedModelId(meta.model,returned?.model),
      ...(!response.ok?{errorCode:"http_"+response.status}:failedEnvelope?{errorCode:"provider_error"}:{})});
    return response;
  }) as typeof fetch;
}
export async function recordUsageStep<T>(meta:UsageCall,work:()=>Promise<T>):Promise<T>{
  const call=await beginUsage(meta);
  try{const result=await work();await call.finish({units:meta.units,usageKnown:meta.provider==="local"||!!meta.units});return result;}
  catch(error){await call.finish({status:"failed",errorCode:"step_failed",usageKnown:meta.provider==="local"});throw error;}
}
export async function recordUsageHold(meta:UsageCall){const call=await beginUsage(meta);await call.finish({status:"held",errorCode:"repair_hold",usageKnown:true});}
export async function recordUsageWarning(meta:UsageCall&{errorCode?:string}){
  const call=await beginUsage(meta);
  const code=meta.errorCode&&/^repaired_[a-z0-9_]{1,70}$/.test(meta.errorCode)?meta.errorCode:"repaired_output";
  await call.finish({status:"succeeded",errorCode:code,usageKnown:true});
}
export async function recordUsageFailure(meta:UsageCall&{errorCode?:string}){
  const call=await beginUsage(meta);
  const code=meta.errorCode&&/^[a-z][a-z0-9_]{0,79}$/.test(meta.errorCode)?meta.errorCode:"generation_failed";
  await call.finish({status:"failed",errorCode:code,usageKnown:true});
}
const rdapResponses=new WeakMap<Response,UsageEvent>();
export async function markRdapWarning(response:Response,errorCode="rdap_unconfirmed"){
  const event=rdapResponses.get(response);
  if(!event)return;
  // warning is derived from this error code. The status column stays within the existing check.
  const warning:UsageEvent={...event,status:"succeeded",errorCode:/^[a-z][a-z0-9_]{0,79}$/.test(errorCode)?errorCode:"rdap_unconfirmed"};
  await write(warning);
  rdapResponses.set(response,warning);
}
export function baseModelId(model:string){
  return model.replace(/-\d{4}-\d{2}-\d{2}$/,"");
}
// Budget estimates and recorded costs must price the same model id.
// A dated snapshot returned by the provider wins when it belongs to the requested model.
export function pricedModelId(requested:string,returned:unknown){
  if(typeof returned!=="string"||!returned||returned.length>160)return requested;
  if(returned===requested||baseModelId(returned)===baseModelId(requested))return returned;
  return requested;
}
function priceRulesFor(event:Pick<UsageEvent,"provider"|"model">,rules:PriceRule[]){
  const exact=rules.filter(r=>r.provider===event.provider&&r.model===event.model);
  const base=baseModelId(event.model);
  const fallback=base===event.model?[]:rules.filter(r=>r.provider===event.provider&&r.model===base);
  // Snapshot rates win per unit. A missing snapshot unit falls back to the base model.
  return {exact,fallback};
}
export function estimateUsage(event:Pick<UsageEvent,"provider"|"model"|"units"|"usageKnown"|"imageSize">,rules:PriceRule[]){
  if(!event.usageKnown)return {usd:null,knownUsd:0,missing:["usage"]};
  if(event.provider==="local")return {usd:0,knownUsd:0,missing:[] as string[]};
  const rates=priceRulesFor(event,rules);
  const findRate=(key:keyof UsageUnits)=>
    rates.exact.find(r=>r.unit===key&&r.variant===event.imageSize)??rates.exact.find(r=>r.unit===key&&r.variant==="")
    ??rates.fallback.find(r=>r.unit===key&&r.variant===event.imageSize)??rates.fallback.find(r=>r.unit===key&&r.variant==="");
  // A configured flat per-image/second estimate is an alternative billing
  // basis. Counts remain visible alongside tokens but are never charged twice.
  const flat=event.units.images&&findRate("images")?"images":event.units.audioSeconds&&findRate("audioSeconds")?"audioSeconds":null;
  const hasTokens=Object.entries(event.units).some(([k,v])=>k.endsWith("Tokens")&&v>0);
  let cost=0;const missing:string[]=[];
  for(const key of unitKeys){
    if(flat&&key!==flat)continue;
    if(!flat&&hasTokens&&(key==="images"||key==="audioSeconds"))continue;
    let quantity=event.units[key]??0;
    // Reported cached inputs are included in OpenAI's input token total.
    const cache=({inputTokens:"cachedInputTokens",inputAudioTokens:"cachedAudioTokens",inputImageTokens:"cachedImageTokens"} as Partial<Record<keyof UsageUnits,keyof UsageUnits>>)[key];
    if(cache&&findRate(cache))quantity=Math.max(0,quantity-(event.units[cache]??0));
    if(key.startsWith("cached")&&!findRate(key))continue;
    if(!quantity)continue;
    const rule=findRate(key);
    if(!rule){missing.push(key);continue;}
    cost+=quantity/rule.per*rule.usd;
  }
  const knownUsd=Math.round(cost*1e10)/1e10;
  return {usd:missing.length?null:knownUsd,knownUsd,missing};
}
export type UsageTotal={key:string;brandName:string;calls:number;failures:number;retries:number;holds:number;durationMs:number;elapsedMs:number;estimatedUsd:number;unpricedCalls:number;providers:string[];engines:string[];status:string;date:string;end:string;noUsage?:boolean};
const optionalLookup=(event:UsageEvent)=>event.model==="rdap"&&(event.step==="domain-registration-check"||event.step==="domain-bootstrap");
function latestBy(events:UsageEvent[],id:(event:UsageEvent)=>string){
  const latest=new Map<string,UsageEvent>();
  for(const event of events){
    const key=id(event),previous=latest.get(key);
    if(!previous||event.startedAt>=previous.startedAt)latest.set(key,event);
  }
  return [...latest.values()];
}
function groupStatus(events:UsageEvent[],kind:"run"|"session"|"group"){
  if(events.some(event=>event.status==="running"))return "running";
  const material=events.filter(event=>!optionalLookup(event));
  const operation=(event:UsageEvent)=>event.operation||event.step;
  const unrecovered=latestBy(material,event=>event.runId+"\0"+operation(event)).some(event=>event.status==="failed");
  const materialFailures=material.filter(event=>event.status==="failed");
  const optionalFailures=events.some(event=>optionalLookup(event)&&event.status==="failed");
  const warnings=events.some(event=>event.errorCode==="rdap_unconfirmed"||!!event.errorCode?.startsWith("repaired_"));
  const runOk=(runId:string)=>!latestBy(material.filter(event=>event.runId===runId),event=>operation(event)).some(event=>event.status==="failed");
  if(kind==="session"){
    // Recover by stage (engine), not by the failure's step label. A later
    // successful logo research run must leave the session partial.
    const recoveredLater=unrecovered&&materialFailures.every(failed=>material.some(event=>
      event.engine===failed.engine&&event.status==="succeeded"&&event.runId!==failed.runId&&event.startedAt>failed.startedAt&&runOk(event.runId)));
    if(unrecovered&&!recoveredLater)return "failed";
    // A later successful run must not hide an earlier failed run.
    if(materialFailures.length)return "partial";
    if(optionalFailures||warnings)return "warning";
  }else if(kind==="group"){
    if(materialFailures.length)return unrecovered&&!material.some(event=>event.status==="succeeded")?"failed":"partial";
    if(optionalFailures||warnings)return "warning";
  }else{
    if(unrecovered)return "failed";
    if((optionalFailures||warnings)&&!materialFailures.length)return "warning";
  }
  const latest=latestBy(events,()=> "group")[0];
  return latest?.status??"succeeded";
}
export function summarizeUsage(events:UsageEvent[],rules:PriceRule[]){
  const collect=(key:(e:UsageEvent)=>string,kind:"run"|"session"|"group")=>{
    const groups=new Map<string,UsageTotal>();
    const members=new Map<string,UsageEvent[]>();
    for(const event of events){
      const id=key(event),price=estimateUsage(event,rules);
      const row=groups.get(id)??{key:id,brandName:event.brandName,calls:0,failures:0,retries:0,holds:0,durationMs:0,elapsedMs:0,estimatedUsd:0,unpricedCalls:0,providers:[],engines:[],status:"succeeded",date:event.startedAt,end:event.endedAt??event.startedAt};
      row.calls++;row.failures+=Number(event.status==="failed");row.retries+=Number(event.attempt>1);row.holds+=Number(event.status==="held");row.durationMs+=event.durationMs;
      row.estimatedUsd=Math.round((row.estimatedUsd+price.knownUsd)*1e10)/1e10;row.unpricedCalls+=Number(price.usd===null);
      if(!row.providers.includes(event.provider))row.providers.push(event.provider);
      if(!row.engines.includes(event.engine)){row.engines.push(event.engine);row.engines.sort();}
      if(event.startedAt<row.date)row.date=event.startedAt;
      if((event.endedAt??event.startedAt)>row.end)row.end=event.endedAt??event.startedAt;
      row.elapsedMs=Math.max(0,Date.parse(row.end)-Date.parse(row.date));
      if(!row.brandName)row.brandName=event.brandName;
      groups.set(id,row);
      members.set(id,[...(members.get(id)??[]),event]);
    }
    return [...groups.values()].map(row=>({...row,status:groupStatus(members.get(row.key)??[],kind)}));
  };
  return {sessions:collect(e=>e.sessionId??"unassigned","session"),runs:collect(e=>e.runId,"run"),engines:collect(e=>e.engine,"group"),
    days:collect(e=>e.startedAt.slice(0,10),"group"),months:collect(e=>e.startedAt.slice(0,7),"group"),
    steps:collect(e=>e.engine+" · "+e.step,"group")};
}
export function usageCsv(events:UsageEvent[],rules:PriceRule[]){
  const cell=(value:unknown)=>{let s=String(value??"");if(/^[=+@\-\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
  const header=["session_id","run_id","brand","date","engine","step","provider","model","status","attempt","duration_ms",...unitKeys,"image_size","estimated_usd","estimate_status"];
  const rows=events.map(e=>{const price=estimateUsage(e,rules);return[e.sessionId,e.runId,e.brandName,e.startedAt,e.engine,e.step,e.provider,e.model,e.status,e.attempt,e.durationMs,...unitKeys.map(k=>e.units[k]),e.imageSize,price.usd,price.usd===null?"incomplete estimate":"estimate"];});
  return [header,...rows].map(row=>row.map(cell).join(",")).join("\r\n")+"\r\n";
}
export function usageStepsCsv(events:UsageEvent[],rules:PriceRule[]){
  const cell=(value:unknown)=>{let s=String(value??"");if(/^[=+@\-\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
  const steps=summarizeUsage(events,rules).steps;
  const header=["step","calls","failed","estimated_usd","unpriced_calls"];
  const rows=steps.map(row=>[row.key,row.calls,row.failures,row.estimatedUsd,row.unpricedCalls]);
  return [header,...rows].map(row=>row.map(cell).join(",")).join("\r\n")+"\r\n";
}
export async function priceRules():Promise<PriceRule[]>{
  const rows=await sql<PriceRule>("select provider,model,unit,variant,per::float8,usd::float8 from imprint_usage_prices order by provider,model,unit,variant");return rows;
}
// Estimates use the same editable table as the admin report. This is not a
// provider receipt and must never release a reservation for an unknown charge.
export async function estimateUsageCost(meta:{provider:string;model:string;units:UsageUnits;imageSize?:string;usageKnown?:boolean}):Promise<number|null>{
  return estimateUsage({...meta,imageSize:meta.imageSize??"",usageKnown:meta.usageKnown??true},await priceRules()).usd;
}
export async function savePriceRule(rule:PriceRule,actor:string){
  requireUsage(label(rule.provider,48)&&label(rule.model,160)&&unitKeys.includes(rule.unit)&&/^[-\w:.]{0,48}$/.test(rule.variant)&&
    Number.isFinite(rule.per)&&rule.per>0&&Number.isFinite(rule.usd)&&rule.usd>=0&&rule.usd<=1e6&&label(actor,120));
  return transaction(async()=>{
    const [before]=await sql("select provider,model,unit,variant,per,usd from imprint_usage_prices where provider=$1 and model=$2 and unit=$3 and variant=$4 for update",[rule.provider,rule.model,rule.unit,rule.variant]);
    await sql(`insert into imprint_usage_prices(provider,model,unit,variant,per,usd,updated_by) values($1,$2,$3,$4,$5,$6,$7)
      on conflict(provider,model,unit,variant) do update set per=excluded.per,usd=excluded.usd,updated_by=excluded.updated_by,updated_at=now()`,[rule.provider,rule.model,rule.unit,rule.variant,rule.per,rule.usd,actor]);
    await sql("insert into imprint_usage_price_audit(actor,before_rule,after_rule) values($1,$2::jsonb,$3::jsonb)",[actor,JSON.stringify(before??null),JSON.stringify(rule)]);
    return rule;
  });
}
export async function listUsageEvents(filters:{sessionId?:string;from?:string;to?:string;brand?:string;engine?:string;limit?:number}={}):Promise<UsageEvent[]>{
  const rows=await sql<UsageEvent>(`select id,session_id as "sessionId",run_id as "runId",resolved_brand as "brandName",engine,step,provider,model,status,
    started_at as "startedAt",ended_at as "endedAt",duration_ms::float8 as "durationMs",attempt,units,image_size as "imageSize",usage_known as "usageKnown",error_code as "errorCode"
    from (select e.*,coalesce(nullif(e.brand_name,''),b.name,'') as resolved_brand from imprint_usage_events e
      left join lateral (select payload#>>'{naming,name}' as name from imprint_brief_versions where session_id=e.session_id
        and project_key='imprint:v1:brief' order by revision desc limit 1) b on true) usage
    where ($1::text is null or session_id=$1) and ($2::timestamptz is null or started_at>=$2)
      and ($3::timestamptz is null or started_at<$3) and ($4::text is null or resolved_brand ilike $4 escape '\\')
      and ($5::text is null or engine=$5) order by started_at desc,id limit $6`,
    [filters.sessionId??null,filters.from??null,filters.to??null,filters.brand?"%"+filters.brand.replace(/[\\%_]/g,"\\$&")+"%":null,filters.engine??null,filters.limit===undefined?null:Math.min(50000,Math.max(1,filters.limit))]);
  return rows.map(r=>{
    const raw=r.units as UsageUnits&{operation?:unknown};
    const operation=typeof raw?.operation==="string"&&/^[a-f0-9]{8,32}$/.test(raw.operation)?raw.operation:undefined;
    const units={...raw};delete (units as {operation?:unknown}).operation;
    return {...r,units,startedAt:new Date(r.startedAt).toISOString(),endedAt:r.endedAt?new Date(r.endedAt).toISOString():null,...(operation?{operation}:{})};
  });
}
export async function includeUnrecordedSessions(totals:UsageTotal[],filters:{sessionId?:string;from?:string;to?:string;brand?:string;engine?:string}):Promise<UsageTotal[]>{
  // Include founders who have not made a call yet, without importing interview
  // answers or personal names. Historic absence of usage is not a $0 invoice.
  if(filters.engine)return totals;
  const rows=await sql<{id:string;name:string;started:string;phase:string}>(`select s.id,coalesce(b.name,'') as name,s.started_at as started,s.phase from sessions s
    left join lateral(select payload#>>'{naming,name}' as name from imprint_brief_versions where session_id=s.id
      and project_key='imprint:v1:brief' order by revision desc limit 1) b on true
    where ($1::text is null or s.id=$1) and ($2::timestamptz is null or s.started_at>=$2)
      and ($3::timestamptz is null or s.started_at<$3) and ($4::text is null or b.name ilike $4 escape '\\')`,
    [filters.sessionId??null,filters.from??null,filters.to??null,filters.brand?"%"+filters.brand.replace(/[\\%_]/g,"\\$&")+"%":null]);
  const seen=new Set(totals.map(t=>t.key));
  return [...totals,...rows.filter(r=>!seen.has(r.id)).map(r=>({key:r.id,brandName:r.name,calls:0,failures:0,retries:0,holds:0,durationMs:0,elapsedMs:0,estimatedUsd:0,unpricedCalls:0,providers:[],engines:[],status:r.phase,date:new Date(r.started).toISOString(),end:new Date(r.started).toISOString(),noUsage:true}))];
}
