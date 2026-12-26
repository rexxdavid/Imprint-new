import { estimateOpenAICost, namingModelAttempt, openaiEndpoint } from "./model";
import { firecrawlAttempt, firecrawlEndpoint, readJson } from "./research";
import { type RunContext } from "./run";

type Charge="model"|"search";
export type BudgetUsage=Readonly<{
  reservedCents:number;models:number;queries:number;modelUSD:number;searchUSD:number;unverified:number;
}>;
const endpoint="https://openrouter.ai/api/v1/chat/completions";
const metadata="https://openrouter.ai/api/v1/generation?id=";
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);

// One instance per run, shared by every worker and any refill. All checks and
// debits finish before yielding. Receipts cannot replenish the allowance.
export function createBudget(send:typeof fetch=fetch){
  const available={model:0,search:0};
  const counts={model:0,search:0,domain:0};
  const totals={reservedCents:0,models:0,queries:0,modelUSD:0,searchUSD:0,unverified:0};
  const metadataReads=new Set<string>();
  let pending=0,overrun=false;
  const reserve:RunContext["reserve"]=async(kind,units)=>{
    if(overrun||typeof window!=="undefined")return false;
    // Run-level screening, search and reservation ceilings are lifted so a
    // consented run can finish full research. Per-call reservation tokens and
    // provider receipts still record exact modelUSD and searchUSD.
    if(kind==="model"&&units===10){
      counts.model++;available.model++;totals.reservedCents+=10;
    }else if(kind==="search"&&units===1){
      counts.search++;pending++;totals.reservedCents+=3;
    }else if(kind==="domain"&&units===1){
      counts.domain++;
    }else return false;
    return true;
  };
  const approveSearch=async(maximumUSD:number)=>{
    if(overrun||pending===0||maximumUSD!==.03)return false;
    pending--;available.search++;
    return true;
  };
  async function receipt(kind:Charge,res:Response,url:string){
    if(!res.ok||res.redirected||Number(res.headers.get("content-length"))>262144)return;
    // Bound the wait as well as bytes. Cancelling one branch of a cloned,
    // oversized stream may otherwise wait for its still-unread sibling.
    let timer:ReturnType<typeof setTimeout>|undefined;
    try {
      const payload=await Promise.race([readJson(res.clone()),
        new Promise<undefined>(resolve=>{timer=setTimeout(()=>resolve(undefined),3000)})]);
      if(!payload||!record(payload.usage))return;
      let amount=typeof payload.usage.cost==="number"?payload.usage.cost:NaN;
      if(!Number.isFinite(amount)||amount<0){
        const prompt=payload.usage.prompt_tokens,completion=payload.usage.completion_tokens;
        if(kind!=="model"||url!==openaiEndpoint||typeof prompt!=="number"||typeof completion!=="number"||
          !Number.isSafeInteger(prompt)||!Number.isSafeInteger(completion)||prompt<=0||completion<=0)return;
        amount=estimateOpenAICost(prompt,completion);
      }
      if(kind==="search"&&amount===0)return;
      // The provider's search total already includes model and tool costs.
      // Count even a reported overrun, then disable further calls.
      const key=kind==="model"?"modelUSD":"searchUSD";
      totals[key]+=amount;
      totals.unverified--;
      if(amount>(kind==="model" ? .10 : .03)){overrun=true;return}
      if(kind==="search"&&typeof payload.id==="string"&&payload.id.length<=128&&/^gen-[a-zA-Z0-9-]+$/.test(payload.id))
        metadataReads.add(metadata+payload.id);
    }catch{/* Keep an unverified attempt. Never retain the provider body or exception. */}
    finally{clearTimeout(timer)}
  }
  const wrap=(kind:Charge):typeof fetch=>async(input,init)=>{
    const url=input instanceof Request?input.url:String(input);
    const method=init?.method??(input instanceof Request?input.method:"GET");
    if(overrun)throw Error("spend_limit");
    const free=kind==="search"&&method==="GET"&&metadataReads.delete(url);
    const firecrawl=kind==="search"&&method==="POST"&&url===firecrawlEndpoint;
    const firecrawlRetry=firecrawl&&firecrawlAttempt.getStore()?.started===true;
    const openai=kind==="model"&&method==="POST"&&url===openaiEndpoint;
    const modelRetry=openai&&namingModelAttempt.getStore()?.started===true;
    if(!free){
      if(firecrawl){
        // Firecrawl uses the same per-search reservation as OpenRouter, but
        // does not go through approveSearch. A retry stays on that slot.
        if(!firecrawlRetry){
          if(pending===0)throw Error("spend_limit");
          pending--;
          totals.queries++;
          totals.unverified++;
          const scope=firecrawlAttempt.getStore();
          if(scope)scope.started=true;
        }
      }else if(modelRetry){
        // OpenRouter already consumed this model reservation. The OpenAI
        // backup stays on the same slot and records its own receipt.
        totals.unverified++;
      }else{
        if(method!=="POST"||(url!==endpoint&&!openai)||!available[kind])throw Error("spend_limit");
        available[kind]--;
        if(kind==="model"){
          totals.models++;
          const scope=namingModelAttempt.getStore();
          if(scope)scope.started=true;
        }else totals.queries++;
        totals.unverified++;
      }
    }
    let res:Response;
    try{res=await send(input,{...init,redirect:"error",cache:"no-store"})}
    catch{throw Error("naming_transport_failed")}
    if(!free){
      if(firecrawl){
        // Firecrawl bills outside OpenRouter. A completed HTTP search is a
        // counted query even when the body has no OpenRouter usage receipt.
        if(res.ok&&!res.redirected){
          if(totals.unverified>0)totals.unverified--;
          const scope=firecrawlAttempt.getStore();
          if(scope)scope.counted=true;
        }
      }else await receipt(kind,res,url);
    }
    return res;
  };
  const usage:BudgetUsage=Object.freeze({
    get reservedCents(){return totals.reservedCents},
    get models(){return totals.models},
    get queries(){return totals.queries},
    get modelUSD(){return totals.modelUSD},
    get searchUSD(){return totals.searchUSD},
    get unverified(){return totals.unverified},
  });
  return {reserve,approveSearch,searchSend:wrap("search"),modelSend:wrap("model"),usage};
}
