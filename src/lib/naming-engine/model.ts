// Server-only transport. The caller verifies the session, consent and budget,
// and reserves the full ceiling before each independent job. No automatic retry
// of the same provider. OpenAI is a backup only after OpenRouter fails closed.
import { AsyncLocalStorage } from "node:async_hooks";
import {namingPlan} from "./plan";
import type { Model } from "./editor";
import { AVA_MODEL, MAX_AVA_COST_USD } from "../ava-supervisor";
import { openRouterProviderPolicy } from "../llm";

const endpoint="https://openrouter.ai/api/v1/chat/completions";
export const openaiEndpoint="https://api.openai.com/v1/chat/completions";
const maxBytes=28_000, maxTokens=4096, maxReplyBytes=131_072;
const maxPrice=namingPlan.modelRates;
const maxCost=Math.min(namingPlan.modelCents/100,MAX_AVA_COST_USD);
// Even at one token per input byte, ($2 × 28,000 + $10 × 4,096) / 1M
// leaves $0.00304 for the provider's framing within one $0.10 reservation.
const ceiling=(maxPrice.prompt*maxBytes+maxPrice.completion*maxTokens)/1_000_000;

type Receipt={inputTokens:number;outputTokens:number;costUSD:number;latencyMs:number};
export class NamingModelError extends Error {
  readonly code:string;
  readonly usage?:Receipt;
  constructor(code:string,usage?:Receipt) {
    super(code);
    this.code=code;
    this.usage=usage;
  }
}
type Completion = {
  model?:unknown;provider?:unknown;error?:unknown;
  usage?:{prompt_tokens?:unknown;completion_tokens?:unknown;cost?:unknown};
  choices?:{finish_reason?:unknown;message?:{content?:unknown;refusal?:unknown}}[];
};
export type NamingModelAttempt={started:boolean};
export const namingModelAttempt=new AsyncLocalStorage<NamingModelAttempt>();
function check(ok:unknown,code:string):asserts ok {
  if(!ok)throw new NamingModelError(code);
}
function count(value:unknown):value is number {
  return typeof value==="number" && Number.isSafeInteger(value) && value>0;
}
function statusCode(status:number){
  return Number.isInteger(status)&&status>=100&&status<=599?String(status):"error";
}
function openaiKey(){
  const key=process.env.OPENAI_API_KEY?.trim()??"";
  return key&&!/[^\x21-\x7e]/.test(key)?key:"";
}
export function openaiNamingModel(){
  const override=process.env.IMPRINT_OPENAI_NAMING_MODEL?.trim();
  // This exact model is disclosed on the permission screen. Ignore a
  // credential accidentally copied into the model setting.
  if(override&&/^[A-Za-z0-9._:-]{1,80}$/.test(override)&&!/^sk-/i.test(override)&&
    ![process.env.OPENAI_API_KEY,process.env.IMPRINT_OPENROUTER_API_KEY,process.env.FIRECRAWL_API_KEY]
      .some(key=>key?.trim()===override))return override;
  return AVA_MODEL.replace(/^openai\//,"");
}
export function estimateOpenAICost(promptTokens:number,completionTokens:number){
  return (maxPrice.prompt*promptTokens+maxPrice.completion*completionTokens)/1_000_000;
}
function fallbackStatus(code:string){
  return code==="naming_unavailable"||code==="provider_timeout"||
    /^naming_provider_error_(?:402|429|5\d\d)$/.test(code);
}

// Never return or log provider diagnostics, raw rejected content or keys.
async function completion(res:Response,prefix:"naming_provider_error"|"naming_openai_error"):Promise<Completion>{
  if(!res.ok || res.redirected || !res.body) {
    void res.body?.cancel().catch(()=>{});
    throw new NamingModelError(prefix+"_"+statusCode(res.status));
  }
  const reader=res.body.getReader();
  const bytes=Buffer.alloc(maxReplyBytes);
  let size=0;
  for(;;) {
    const {value,done}=await reader.read();
    if(done)break;
    if(size+value.byteLength>bytes.length){
      void reader.cancel().catch(()=>{});
      throw new NamingModelError("oversized_naming_result");
    }
    bytes.set(value,size);
    size+=value.byteLength;
  }
  try{return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes.subarray(0,size)));}
  catch{throw new NamingModelError("invalid_naming_result");}
}

function readResult(reply:Completion,opts:{
  key:string;started:number;signal:AbortSignal;timeout:AbortSignal;expectModel:string;openai:boolean;
}):{value:unknown;costUSD:number;usage:Receipt}{
  const inputTokens=reply?.usage?.prompt_tokens,outputTokens=reply?.usage?.completion_tokens;
  const reported=reply?.usage?.cost;
  const costUSD=opts.openai
    ?(typeof reported==="number"&&Number.isFinite(reported)&&reported>=0?reported:
      count(inputTokens)&&count(outputTokens)?estimateOpenAICost(inputTokens,outputTokens):NaN)
    :reported;
  const modelOk=opts.openai
    ?typeof reply?.model==="string"&&(reply.model===opts.expectModel||reply.model.startsWith(opts.expectModel+"-"))
    :reply?.model===AVA_MODEL && (reply.provider===undefined||reply.provider==="OpenAI");
  check(modelOk,"provider_mismatch");
  check(count(inputTokens)&&count(outputTokens)&&typeof costUSD==="number"&&Number.isFinite(costUSD)&&costUSD>=0,"unverified_usage");
  const usage={inputTokens,outputTokens,costUSD,latencyMs:Math.max(0,Date.now()-opts.started)};
  const reject=(code:string):never=>{throw new NamingModelError(code,usage);};
  if(!(inputTokens<=maxBytes&&outputTokens<=maxTokens&&costUSD<=maxCost))reject("spend_limit");
  if(opts.signal.aborted||opts.timeout.aborted)reject("cancelled");
  const first=reply.choices?.[0],content=first?.message?.content;
  if(reply.error||!Array.isArray(reply.choices)||reply.choices.length!==1||first?.finish_reason!=="stop"||
    first.message?.refusal||typeof content!=="string"||content.length>64_000||content.includes(opts.key))
    reject("incomplete_naming_result");
  let value:unknown;
  try{value=JSON.parse(content as string);}catch{reject("invalid_naming_result");}
  if(!value||typeof value!=="object"||Array.isArray(value)||JSON.stringify(value).includes(opts.key))
    reject("invalid_naming_result");
  return {value,costUSD,usage};
}

async function dispatch(opts:{
  url:string;key:string;body:string;send:typeof fetch;signal:AbortSignal;timeout:AbortSignal;
  prefix:"naming_provider_error"|"naming_openai_error";
}){
  try{
    return await completion(await opts.send(opts.url,{
      method:"POST",redirect:"error",cache:"no-store",body:opts.body,
      headers:{authorization:"Bearer "+opts.key,"content-type":"application/json"},
      signal:AbortSignal.any([opts.signal,opts.timeout]),
    }),opts.prefix);
  }catch(error){
    if(error instanceof NamingModelError)throw error;
    if(opts.signal.aborted)throw new NamingModelError("cancelled");
    if(opts.timeout.aborted)throw new NamingModelError("provider_timeout");
    throw new NamingModelError(opts.prefix==="naming_openai_error"?"naming_openai_unavailable":"naming_unavailable");
  }
}

export function namingModel({key,send=fetch}:{key:string;send?:typeof fetch}):Model {
  return async(job,signal)=>{
    const started=Date.now();
    let usage:Receipt|undefined;
    const attempt:NamingModelAttempt={started:false};
    const run=async()=>{
      const backup=openaiKey();
      const openrouter=typeof key==="string"?key.trim():"";
      check(!signal.aborted,"cancelled");
      check(typeof window==="undefined"&&ceiling<=maxCost&&
        process.env.IMPRINT_ENABLE_CLIENT_AI==="1"&&process.env.IMPRINT_REALTIME_SEMANTIC==="1"&&
        process.env.IMPRINT_SEMANTIC_PROVIDER_CLEARED==="1"&&
        process.env.IMPRINT_OPENROUTER_MODELS?.trim()===AVA_MODEL&&
        process.env.IMPRINT_OPENROUTER_RETENTION==="approved_safety_retention"&&
        ((openrouter.length>0&&!/[^\x21-\x7e]/.test(openrouter))||backup.length>0),"provider_disabled");
      check(job&&["generator","director","writer","artDirector","visualReview"].includes(job.role)&&typeof job.system==="string"&&job.system.trim(),"invalid_naming_job");
      let data:string;
      try{data=JSON.stringify(job.data);}catch{throw new NamingModelError("invalid_naming_job");}
      check(typeof data==="string"&&Buffer.byteLength(job.system)+Buffer.byteLength(data)<=maxBytes,"invalid_naming_job");
      const messages=[{role:"system",content:job.system},{role:"user",content:data}];
      check(messages.every(m=>(!openrouter||!m.content.includes(openrouter))&&(!backup||!m.content.includes(backup))&&
        !/\bsk-(?:or-v1|proj)-[A-Za-z0-9_-]+/i.test(m.content)),"invalid_naming_job");
      const invokeOpenAI=async()=>{
        check(backup.length>0,"provider_disabled");
        const timeout=AbortSignal.timeout(55_000);
        const model=openaiNamingModel();
        const body=JSON.stringify({
          model,messages,max_tokens:maxTokens,response_format:{type:"json_object"},
        });
        const reply=await dispatch({url:openaiEndpoint,key:backup,body,send,signal,timeout,prefix:"naming_openai_error"});
        const result=readResult(reply,{key:backup,started,signal,timeout,expectModel:model,openai:true});
        usage=result.usage;
        return {value:result.value,costUSD:result.costUSD};
      };
      if(!openrouter)return invokeOpenAI();
      try{
        const timeout=AbortSignal.timeout(55_000);
        const body=JSON.stringify({
          model:AVA_MODEL,messages,max_tokens:maxTokens,response_format:{type:"json_object"},
          provider:{...openRouterProviderPolicy(),only:["OpenAI"],allow_fallbacks:false,max_price:maxPrice},
          prompt_cache_options:{mode:"explicit"},usage:{include:true},
        });
        const reply=await dispatch({url:endpoint,key:openrouter,body,send,signal,timeout,prefix:"naming_provider_error"});
        const result=readResult(reply,{key:openrouter,started,signal,timeout,expectModel:AVA_MODEL,openai:false});
        usage=result.usage;
        return {value:result.value,costUSD:result.costUSD};
      }catch(error){
        if(error instanceof NamingModelError&&error.usage)usage=error.usage;
        const code=signal.aborted?"cancelled":error instanceof NamingModelError?error.code:"naming_unavailable";
        if(backup&&!signal.aborted&&fallbackStatus(code))return invokeOpenAI();
        throw error instanceof NamingModelError?error:new NamingModelError(code,usage);
      }
    };
    try{
      return await namingModelAttempt.run(attempt,run);
    } catch(error) {
      const timeout=error instanceof NamingModelError&&error.code==="provider_timeout";
      const code=signal.aborted?"cancelled":timeout?"provider_timeout":
        error instanceof NamingModelError?error.code:usage?"invalid_naming_result":"naming_unavailable";
      throw new NamingModelError(code,usage??(error instanceof NamingModelError?error.usage:undefined));
    }
  };
}
