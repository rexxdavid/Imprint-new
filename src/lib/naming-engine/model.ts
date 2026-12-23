// Server-only transport. The caller verifies the session, consent and budget,
// and reserves the full ceiling before each independent job. No automatic retry.
import type { Model } from "./editor";
import { AVA_MODEL, MAX_AVA_COST_USD } from "../ava-supervisor";
import { openRouterProviderPolicy } from "../llm";

const endpoint="https://openrouter.ai/api/v1/chat/completions";
const maxBytes=28_000, maxTokens=4096, maxReplyBytes=131_072;
const maxPrice={prompt:2,completion:10,request:0};
const maxCost=Math.min(0.10,MAX_AVA_COST_USD);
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
function check(ok:unknown,code:string):asserts ok {
  if(!ok)throw new NamingModelError(code);
}
function count(value:unknown):value is number {
  return typeof value==="number" && Number.isSafeInteger(value) && value>0;
}

// Never return or log provider diagnostics, raw rejected content or keys.
async function completion(res:Response):Promise<Completion>{
  if(!res.ok || res.redirected || !res.body) {
    void res.body?.cancel().catch(()=>{});
    throw new NamingModelError("naming_provider_error");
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

export function namingModel({key,send=fetch}:{key:string;send?:typeof fetch}):Model {
  return async(job,signal)=>{
    const started=Date.now(), timeout=AbortSignal.timeout(55_000);
    let usage:Receipt|undefined;
    try {
      check(!signal.aborted,"cancelled");
      check(typeof window==="undefined"&&typeof key==="string"&&key.length>0&&
        !/[^\x21-\x7e]/.test(key)&&ceiling<=maxCost&&
        process.env.IMPRINT_ENABLE_CLIENT_AI==="1"&&process.env.IMPRINT_REALTIME_SEMANTIC==="1"&&
        process.env.IMPRINT_SEMANTIC_PROVIDER_CLEARED==="1"&&
        process.env.IMPRINT_OPENROUTER_MODELS?.trim()===AVA_MODEL&&
        process.env.IMPRINT_OPENROUTER_RETENTION==="approved_safety_retention","provider_disabled");
      check(job&&["generator","director","writer","artDirector","visualReview"].includes(job.role)&&typeof job.system==="string"&&job.system.trim(),"invalid_naming_job");
      let data:string;
      try{data=JSON.stringify(job.data);}catch{throw new NamingModelError("invalid_naming_job");}
      check(typeof data==="string"&&Buffer.byteLength(job.system)+Buffer.byteLength(data)<=maxBytes,"invalid_naming_job");
      const messages=[{role:"system",content:job.system},{role:"user",content:data}];
      check(messages.every(m=>!m.content.includes(key)&&!/\bsk-(?:or-v1|proj)-[A-Za-z0-9_-]+/i.test(m.content)),"invalid_naming_job");
      const body=JSON.stringify({
        model:AVA_MODEL,messages,max_tokens:maxTokens,response_format:{type:"json_object"},
        provider:{...openRouterProviderPolicy(),only:["OpenAI"],allow_fallbacks:false,max_price:maxPrice},
        prompt_cache_options:{mode:"explicit"},usage:{include:true},
      });
      const reply=await completion(await send(endpoint,{
        method:"POST",redirect:"error",cache:"no-store",body,
        headers:{authorization:"Bearer "+key,"content-type":"application/json"},
        signal:AbortSignal.any([signal,timeout]),
      }));
      const inputTokens=reply?.usage?.prompt_tokens,outputTokens=reply?.usage?.completion_tokens,costUSD=reply?.usage?.cost;
      check(reply?.model===AVA_MODEL && (reply.provider===undefined||reply.provider==="OpenAI"),"provider_mismatch");
      check(count(inputTokens)&&count(outputTokens)&&typeof costUSD==="number"&&Number.isFinite(costUSD)&&costUSD>=0,"unverified_usage");
      usage={inputTokens,outputTokens,costUSD,latencyMs:Math.max(0,Date.now()-started)};
      check(inputTokens<=maxBytes&&outputTokens<=maxTokens&&costUSD<=maxCost,"spend_limit");
      check(!signal.aborted&&!timeout.aborted,"cancelled");
      const first=reply.choices?.[0],content=first?.message?.content;
      check(!reply.error&&Array.isArray(reply.choices)&&reply.choices.length===1&&first?.finish_reason==="stop"&&
        !first.message?.refusal&&typeof content==="string"&&content.length<=64_000&&!content.includes(key),"incomplete_naming_result");
      const value:unknown=JSON.parse(content);
      check(value&&typeof value==="object"&&!Array.isArray(value)&&!JSON.stringify(value).includes(key),"invalid_naming_result");
      return {value,costUSD};
    } catch(error) {
      const code=signal.aborted?"cancelled":timeout.aborted?"provider_timeout":
        error instanceof NamingModelError?error.code:usage?"invalid_naming_result":"naming_unavailable";
      throw new NamingModelError(code,usage);
    }
  };
}
