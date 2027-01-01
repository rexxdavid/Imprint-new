// Server-only transport. The caller verifies the session, consent and budget,
// and reserves the full ceiling before each independent job. The admin-selected
// provider is authoritative; failures never trigger another provider.
import { AsyncLocalStorage } from "node:async_hooks";
import {namingPlan} from "./plan";
import type { Model } from "./editor";
import { MAX_AVA_COST_USD } from "../ava-supervisor";
import {AIProviderError,resolveAIProvider,providerChatBody,type AIRole,type AISelection} from "../ai-provider";
import {estimateUsageCost,providerUsage,usageFetch} from "../ai-usage";
import { openRouterProviderPolicy } from "../llm";

export const openaiEndpoint="https://api.openai.com/v1/chat/completions";
const maxBytes=28_000, maxTokens=4096, maxReplyBytes=131_072;
const maxCost=Math.min(namingPlan.modelCents/100,MAX_AVA_COST_USD);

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
export function openaiNamingModel(){ return "gpt-4.1"; }
export async function estimateOpenAICost(promptTokens:number,completionTokens:number,model="gpt-4.1",cachedInputTokens=0){
  return estimateUsageCost({provider:"openai",model,units:{inputTokens:promptTokens,outputTokens:completionTokens,...(cachedInputTokens?{cachedInputTokens}:{})}});
}
export async function namingModelPrices(selected:AISelection){
  const [prompt,completion]=await Promise.all([
    estimateUsageCost({provider:selected.provider,model:selected.model,units:{inputTokens:1_000_000}}),
    estimateUsageCost({provider:selected.provider,model:selected.model,units:{outputTokens:1_000_000}}),
  ]);
  check(prompt!==null&&completion!==null&&prompt>0&&completion>0,"model_price_unavailable");
  return {prompt,completion,request:0};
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
  testing:boolean;key:string;started:number;signal:AbortSignal;timeout:AbortSignal;expectModel:string;openai:boolean;prices:{prompt:number;completion:number};outputLimit:number;
}):{value:unknown;costUSD:number;usage:Receipt}{
  const inputTokens=reply?.usage?.prompt_tokens,outputTokens=reply?.usage?.completion_tokens;
  const reported=reply?.usage?.cost;
  const costUSD=opts.openai
    ?(typeof reported==="number"&&Number.isFinite(reported)&&reported>=0?reported:
      count(inputTokens)&&count(outputTokens)?(opts.prices.prompt*inputTokens+opts.prices.completion*outputTokens)/1_000_000:NaN)
    :reported;
  const modelOk=opts.openai
    ?typeof reply?.model==="string"&&(reply.model===opts.expectModel||reply.model.startsWith(opts.expectModel+"-"))
    :reply?.model===opts.expectModel&&(reply.provider===undefined||!opts.expectModel.startsWith("openai/")||reply.provider==="OpenAI");
  check(modelOk,"provider_mismatch");
  check(count(inputTokens)&&count(outputTokens)&&typeof costUSD==="number"&&Number.isFinite(costUSD)&&costUSD>=0,"unverified_usage");
  const usage={inputTokens,outputTokens,costUSD,latencyMs:Math.max(0,Date.now()-opts.started)};
  const reject=(code:string):never=>{throw new NamingModelError(code,usage);};
  if(!(inputTokens<=maxBytes&&outputTokens<=opts.outputLimit&&(opts.testing||costUSD<=maxCost)))reject("spend_limit");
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

const roleMap:Record<JobRole,AIRole>={generator:"naming",director:"critic",writer:"copy",artDirector:"studioPlanner",visualReview:"vision"};
type JobRole=Parameters<Model>[0]["role"];
export function namingModel({send=fetch,resolve=resolveAIProvider,prices=namingModelPrices,testing=false}:{
  // Accepted for older callers only. Credentials cannot choose a provider.
  testing?:boolean;key?:string;send?:typeof fetch;resolve?:(role:AIRole)=>Promise<AISelection>;prices?:typeof namingModelPrices;
}={}):Model {
  return async(job,signal)=>{
    const started=Date.now();
    let usage:Receipt|undefined;
    const attempt:NamingModelAttempt={started:false};
    const run=async()=>{
      check(!signal.aborted,"cancelled");
      check(typeof window==="undefined"&&
        process.env.IMPRINT_ENABLE_CLIENT_AI==="1"&&process.env.IMPRINT_REALTIME_SEMANTIC==="1"&&
        process.env.IMPRINT_SEMANTIC_PROVIDER_CLEARED==="1","provider_disabled");
      check(job&&Object.hasOwn(roleMap,job.role)&&typeof job.system==="string"&&job.system.trim(),"invalid_naming_job");
      const selected=await resolve(roleMap[job.role]);
      check(selected.key.length>0&&!/[^\x21-\x7e]/.test(selected.key),"ai_provider_key_missing");
      if(selected.provider==="openrouter")check(process.env.IMPRINT_OPENROUTER_RETENTION==="approved_safety_retention","provider_disabled");
      let data:string;
      try{data=JSON.stringify(job.data);}catch{throw new NamingModelError("invalid_naming_job");}
      check(typeof data==="string"&&Buffer.byteLength(job.system)+Buffer.byteLength(data)<=maxBytes,"invalid_naming_job");
      const messages=[{role:"system",content:job.system},{role:"user",content:data}];
      check(messages.every(m=>!m.content.includes(selected.key)&&
        !/\bsk-(?:or-v1|proj)-[A-Za-z0-9_-]+/i.test(m.content)),"invalid_naming_job");
      const rates=await prices(selected);
      // Reserve for a conservative input bound and provider framing. A costly
      // critic may use fewer output tokens while the ten-name run cap stays fixed.
      const inputBound=Buffer.byteLength(job.system)+Buffer.byteLength(data)+512;
      const outputLimit=testing?maxTokens:Math.min(maxTokens,Math.floor((maxCost*1_000_000-rates.prompt*inputBound)/rates.completion));
      check(outputLimit>=512,"spend_limit");
      const timeout=AbortSignal.timeout(55_000);
      const body=JSON.stringify(providerChatBody(selected,{
        messages,max_tokens:outputLimit,response_format:{type:"json_object"},
        provider:{...openRouterProviderPolicy(),...(selected.model.startsWith("openai/")?{only:["OpenAI"]}:{}),allow_fallbacks:false,...(testing?{}:{max_price:rates})},
        prompt_cache_options:{mode:"explicit"},usage:{include:true},
      }));
      const steps:Record<JobRole,string>={generator:"name-generation",director:"critic-pass",writer:"copywriting",artDirector:"art-direction",visualReview:"visual-review"};
      const measuredSend=usageFetch({step:steps[job.role],provider:selected.provider,model:selected.model},send);
      const reply=await dispatch({url:selected.baseUrl+"/chat/completions",key:selected.key,body,send:measuredSend,signal,timeout,
        prefix:selected.provider==="openai"?"naming_openai_error":"naming_provider_error"});
      const result=readResult(reply,{testing,key:selected.key,started,signal,timeout,expectModel:selected.model,openai:selected.provider==="openai",prices:rates,outputLimit});
      const reported=reply?.usage?.cost;
      if(selected.provider==="openai"&&!(typeof reported==="number"&&Number.isFinite(reported)&&reported>=0)){
        const model=typeof reply.model==="string"?reply.model:selected.model;
        const measured=providerUsage(reply,model);
        const shared=await estimateUsageCost({provider:"openai",model,units:measured.units,usageKnown:measured.known});
        if(shared!==null){result.costUSD=shared;result.usage.costUSD=shared;}
      }
      usage=result.usage;
      return {value:result.value,costUSD:result.costUSD};
    };
    try{return await namingModelAttempt.run(attempt,run);}
    catch(error){
      const code=signal.aborted?"cancelled":error instanceof AIProviderError?error.code:
        error instanceof NamingModelError?error.code:usage?"invalid_naming_result":"naming_unavailable";
      throw new NamingModelError(code,usage??(error instanceof NamingModelError?error.usage:undefined));
    }
  };
}
