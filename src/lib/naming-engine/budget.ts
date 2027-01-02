import { estimateOpenAIReceipt, namingModelAttempt, openaiEndpoint } from "./model";
import { firecrawlCredits, reportedSearchCredits } from "../ai-usage";
import { firecrawlAttempt, firecrawlEndpoint, firecrawlResults, readJson } from "./research";
import { type RunContext } from "./run";
import {namingPlan,namingEstimate} from "./plan";

type Charge="model"|"search";
export type BudgetUsage=Readonly<{
  reservedCents:number;models:number;queries:number;searchCredits:number;modelUSD:number;searchUSD:number;unverified:number;
}>;
const endpoint="https://openrouter.ai/api/v1/chat/completions";
const metadata="https://openrouter.ai/api/v1/generation?id=";
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);

// Hold the quoted maximum until an actual USD receipt settles a request.
// Fixed-point units round charges upward. A missing or estimated receipt keeps
// its entire hold. A model error never authorizes another provider.
export const {budgetCents:namingBudgetCents,searchCents,modelCents}=namingPlan;
const microsPerCent=10_000;
export function canFundUnpricedSearches() {
  return namingEstimate().fits;
}
export function createBudget(send:typeof fetch=fetch,testing=false){
  const available={model:0,search:0};
  const totals={models:0,queries:0,searchCredits:0,modelUSD:0,searchUSD:0,unverified:0};
  const metadataReads=new Set<string>();
  let pending=0,overrun=false,committed=0;
  function hold(cents:number) {
    const next=committed+cents*microsPerCent;
    if(!testing&&next>namingBudgetCents*microsPerCent)return false;
    committed=next;
    return true;
  }
  const reserve:RunContext["reserve"]=async(kind,units)=>{
    if(overrun||typeof window!=="undefined")return false;
    if(kind==="model"&&units===modelCents&&hold(modelCents))available.model++;
    else if(kind==="search"&&units===1&&hold(searchCents))pending++;
    else return kind==="domain"&&units===1;
    return true;
  };
  const approveSearch=async(maximumUSD:number)=>{
    if(overrun||pending===0||maximumUSD!==searchCents/100)return false;
    pending--;available.search++;
    return true;
  };
  async function receipt(kind:Charge,res:Response,url:string){
    const firecrawl=kind==="search"&&url===firecrawlEndpoint;
    if((!res.ok&&!firecrawl)||res.redirected||Number(res.headers.get("content-length"))>262144)return;
    // Bound the wait as well as bytes. Cancelling one branch of a cloned,
    // oversized stream may otherwise wait for its still-unread sibling.
    let timer:ReturnType<typeof setTimeout>|undefined;
    try {
      const payload=await Promise.race([readJson(res.clone()),
        new Promise<undefined>(resolve=>{timer=setTimeout(()=>resolve(undefined),3000)})]);
      if(!payload)return;
      if(firecrawl){
        // One reservation per logical search. A failed attempt can still
        // report credits, but never infer a charge for an unusable reply.
        if(!res.ok||!Array.isArray(firecrawlResults(payload))){
          totals.searchCredits+=reportedSearchCredits(payload)??0;
          return;
        }
        const scope=firecrawlAttempt.getStore();
        if(scope?.counted)return;
        totals.searchCredits+=firecrawlCredits(payload);
        totals.unverified--;
        if(scope)scope.counted=true;
        return;
      }
      if(!record(payload.usage))return;
      let amount=typeof payload.usage.cost==="number"?payload.usage.cost:NaN;
      const reported=Number.isFinite(amount)&&amount>=0;
      if(!reported){
        const prompt=payload.usage.prompt_tokens,completion=payload.usage.completion_tokens;
        if(kind!=="model"||url!==openaiEndpoint||typeof prompt!=="number"||typeof completion!=="number"||
          !Number.isSafeInteger(prompt)||!Number.isSafeInteger(completion)||prompt<=0||completion<=0)return;
        const requested=namingModelAttempt.getStore()?.model??(typeof payload.model==="string"?payload.model:"");
        const estimate=await estimateOpenAIReceipt({model:payload.model,usage:payload.usage},requested);
        if(estimate===null)return;
        amount=estimate;
      }
      if(kind==="search"&&amount===0)return;
      // The provider's search total already includes model and tool costs.
      // Standard runs stop on overruns. Testing records the full receipt,
      // including any amount above the historical per-request estimate.
      const key=kind==="model"?"modelUSD":"searchUSD";
      totals[key]+=amount;
      totals.unverified--;
      const slot=kind==="model"?modelCents:searchCents;
      if(!testing&&amount>slot/100){overrun=true;return}
      if(reported||testing&&amount>slot/100)committed-=slot*microsPerCent-Math.ceil(amount*1_000_000);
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
        // Defensive only: a repeated attempt needs its own reservation. The
        // Naming model transport does not retry or switch providers.
        if(!hold(modelCents))throw Error("spend_limit");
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
    if(!free)await receipt(kind,res,url);
    return res;
  };
  const usage:BudgetUsage=Object.freeze({
    get reservedCents(){return Math.ceil(committed/microsPerCent)},
    get models(){return totals.models},
    get queries(){return totals.queries},
    get searchCredits(){return totals.searchCredits},
    get modelUSD(){return totals.modelUSD},
    get searchUSD(){return totals.searchUSD},
    get unverified(){return totals.unverified},
  });
  // Keep enough for the independent critic and both writers. Recalculate
  // after market research and each receipt instead of screening the entire pool.
  function screenCapacity(extraModels=0){
    if(testing)return namingPlan.target;
    const jobs=extraModels+1+Math.ceil(namingPlan.target/namingPlan.collectionSize);
    const available=namingBudgetCents-usage.reservedCents-jobs*modelCents;
    return Math.max(0,Math.floor(available/namingEstimate(1).requiredCents));
  }
  return {reserve,approveSearch,searchSend:wrap("search"),modelSend:wrap("model"),usage,screenCapacity};
}
