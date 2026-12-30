import {namingPlan} from "./plan";
import {approved,fromReport,requireValue,type Approval,type Choices} from "./brief";
import type {AvaReport} from "../ava-report";
import {editorialVersion,generator,director,writer,grade,pool,cards,collectionSize,runNameTarget,compareScores,allowsEmptyCoinage,namingLanguage,type Model,type Job,type Score} from "./editor";
import {gateNames,identity,ownerRivals} from "./gates";
import {lessonsFor} from "./techniques";
import {createResearch,studyVerified,type Screen,type Search,type Rdap} from "./research";
import type {Ledger} from "./ledger";
import { NamingModelError } from "./model";

const stopCodes=new Set([
  "cancelled","provider_timeout","provider_disabled","provider_mismatch","unverified_usage","spend_limit",
  "invalid_naming_job","invalid_naming_result","incomplete_naming_result","oversized_naming_result",
  "naming_unavailable","naming_openai_unavailable","brief_changed","invalid_cost","history_unavailable",
  "missing_critique","repeated_story","invalid_output","invalid_list","territories","analogues",
  "bucket_size","pool_size","incomplete_critique","unrecognised_name","invalid_rubric","missing_spoken_test",
  "incomplete_cards","unexpected_story","unverified_claim","generation_failed","naming_transport_failed",
]);
export function safeStopCode(error:unknown){
  const code=error instanceof NamingModelError?error.code:error instanceof Error?error.message:"";
  if(stopCodes.has(code)||/^naming_(?:provider|openai)_error_\d{3}$/.test(code))return code;
  return "generation_failed";
}

// This is a server module. The authenticated owner, consent and spending
// callbacks are mandatory. No credentials or privileged IDs come from a form.
export type SavedInput={report:Pick<AvaReport,"memory">;choices:Choices;revision:number;receipt:Approval};
export type RunContext={
  run:string;read:()=>Promise<SavedInput>;ledger:Ledger;model:Model;
  search:Search;rdap:Rdap;signal:AbortSignal;
  // The caller reserves before each provider operation. A separate adapter
  // may also check funding for its billed search requests.
  reserve:(kind:"model"|"search"|"domain",units:number)=>Promise<boolean>;
  screenCapacity?:(extraModels?:number)=>number;
  refill?:boolean;
};
// A pool can contain more candidates than the approved run can pay to check.
// Never claim a name, or publish a collection, without all required checks.
export const caps={refills:1,screenBatch:32,shown:runNameTarget,collection:collectionSize};
export function screening(row:Screen) {
  if(row.conflict==="same_category"||row.meaning==="harmful")return "reject";
  if(row.status!=="completed"||row.conflict==="unknown"||row.meaning==="unknown")
    return "review";
  // needs_review, adjacent, unrelated and no_obvious_match travel to the critic
  // with their evidence. Domain checks stay independent and never reject a name.
  return "editor";
}
import {namingInputs} from "../naming-state";
import {withholdStrategy} from "../ava-publication";
export async function runNaming(ctx:RunContext) {
  const {run,ledger,signal}=ctx;
  const source=await ctx.read();
  // Reject stale queued approvals created before the selection boundary.
  if(source.choices.direction){
    const inputs=namingInputs(source.report.memory);
    requireValue(!withholdStrategy(inputs.refs.length,source.choices.include.length,source.choices.notes)&&
      inputs.refs.every(r=>source.choices.include.some(c=>c.field===r.field&&c.turn===r.turn&&c.note===r.note)),"brief_changed");
  }
  const brief=fromReport(source.report,source.choices,source.revision);
  approved(brief,source.receipt);
  const signed=source.receipt.digest;
  const current=async()=>{
    signal.throwIfAborted();
    const live=await ctx.read();
    requireValue(live.revision===brief.revision&&live.receipt?.digest===signed,"brief_changed");
    approved(fromReport(live.report,live.choices,live.revision),live.receipt);
    signal.throwIfAborted();
  };
  await current();
  await ledger.start(run,{editorialVersion,brief,approvalDigest:signed});
  let calls=0,paid=0,screened=0;
  const event=(stage:string,payload:unknown)=>ledger.event(run,stage,payload);
  const permit=async(kind:"model"|"search"|"domain",units:number)=>{
    await current();
    requireValue(await ctx.reserve(kind,units),"spend_limit");
    signal.throwIfAborted();
  };
  const ask=async(job:Job)=>{
    await permit("model",namingPlan.modelCents);
    await event("reserved",{role:job.role,call:++calls,maximumCents:namingPlan.modelCents});
    const result=await ctx.model(job,signal);
    requireValue(Number.isFinite(result.costUSD)&&result.costUSD>=0&&result.costUSD<=namingPlan.modelCents/100,"invalid_cost");
    paid+=result.costUSD;
    await event("receipt",{role:job.role,call:calls,costUSD:result.costUSD});
    await current();
    return result.value;
  };
  const research=createResearch({cache:ledger.cache,signal,
    search:async(q,s)=>{await permit("search",1);return ctx.search(q,s)},
    rdap:async(q,s)=>{await permit("domain",1);return ctx.rdap(q,s)}});
  const stats=()=>({calls,paid,screened,...research.usage});
  const stop=async(reason:string)=>{
    await event("held",{reason,...stats()});
    return {status:"held" as const,reason,collections:[],stats:stats()};
  };
  try {
    const scope=brief.publicScope;
    const lessons=await ledger.lessons(lessonsFor(scope.subcategory+" "+brief.businessModel).map(l=>l.id));
    await event("lessons",lessons);
    const market=await research.market(scope);
    await current();
    await event("research",market);
    if(!studyVerified(market))return stop("research_incomplete");
    const seen:string[]=[...(brief.prior??[])],finished:{screen:Screen;score:Score}[]=[];
    const named=ownerRivals(brief.hard.filter(s=>s.field==="competitors").map(s=>s.quote));
    for(let round=0;round<=(ctx.refill?caps.refills:0);round++){
      if(ctx.screenCapacity&&ctx.screenCapacity(1)<caps.shown-finished.length)return stop("spend_limit");
      const batch=pool(await ask(generator(brief,market,lessons,seen)),brief,market);
      await event("pool",{round,...batch});
      const names=batch.candidates.map(c=>c.name);
      const gates=gateNames(names,{competitors:[...market.competitors,...named],history:seen,
        language:namingLanguage(brief),marksRequired:brief.marksRequired,lockedSpellings:brief.lockedSpellings,avoid:brief.avoid,
        offer:scope.subcategory+" "+brief.businessModel,allowInvented:allowsEmptyCoinage(brief)});
      seen.push(...names);
      for(const r of gates)if(!/^[\p{L}\p{M}\p{N} &,’'+()-]+$/u.test(r.name)||!/\p{L}/u.test(r.name)||/(?:\d[ ()-]*){7}/.test(r.name))
        r.reasons.push("invalid_public_keyword");
      const eligible=gates.filter(r=>!r.reasons.length);
      const available=await ledger.available(eligible.map(r=>r.name),namingLanguage(brief));
      requireValue(available.length===eligible.length&&available.every(v=>typeof v==="boolean"),"history_unavailable");
      eligible.forEach((r,i)=>{if(!available[i])r.reasons.push("previously_proposed")});
      await event("gates",{round,decisions:gates});
      const queue=eligible.filter(r=>!r.reasons.length).map(r=>r.name);
      if(!queue.length)continue;
      const survivors:Screen[]=[];
      let offset=0,incomplete=false;
      while(offset<queue.length){
        const take=Math.min(caps.screenBatch,queue.length-offset,ctx.screenCapacity?.()??caps.screenBatch);
        if(!take)break;
        const shortlist=queue.slice(offset,offset+take);
        const checks=await research.screen(scope,shortlist);
        offset+=shortlist.length;
        screened+=checks.length;
        await current();
        await event("preliminary",{round,checks:checks.map(row=>({row,disposition:screening(row)}))});
        survivors.push(...checks.filter(row=>screening(row)==="editor"));
        if(checks.some(c=>c.status!=="completed")){incomplete=true;break;}
      }
      if(!offset)break;
      if(survivors.length){
        const scored=grade(await ask(director(brief,market,survivors)),survivors);
        await event("critic",{round,scored});
        for(const score of scored)if(score.pass)finished.push({score,screen:survivors.find(r=>r.name===score.name)!});
      }
      if(finished.length>=caps.shown||incomplete)break;
    }
    if(finished.length<caps.shown)return stop("insufficient_survivors");
    // Brand-fit ranking so Collection 1 holds names that already belong to
    // this offer. Mean remains the overall pass floor, with a category-fit floor.
    finished.sort((a,b)=>compareScores(a.score,b.score));
    const selected=finished.slice(0,caps.shown);
    const collections:(ReturnType<typeof cards>[number]&{critic:Score})[][]=[];
    for(let i=0;i<selected.length;i+=caps.collection){
      const picks=selected.slice(i,i+caps.collection);
      const group=picks.map(x=>x.screen);
      const written=cards(await ask(writer(brief,group)),group);
      collections.push(written.map(card=>{
        const critic=picks.find(p=>p.score.name===card.name)?.score;
        requireValue(critic?.pass,"missing_critique");
        return {...card,critic};
      }));
    }
    const shown=collections.flat();
    requireValue(new Set(shown.map(x=>identity(x.name))).size===caps.shown,"incomplete_collection");
    requireValue(new Set(shown.map(x=>identity(x.story))).size===shown.length,"repeated_story");
    await current();
    await event("stories",{collections,stats:stats()});
    await current();
    if(!await ledger.publish(run,shown.map(x=>x.name),namingLanguage(brief)))return stop("history_changed");
    return {status:"ready" as const,collections,stats:stats()};
  }catch(error){
    // No raw response body, provider error string, credentials or transcript.
    await event("stopped",{aborted:signal.aborted,error:safeStopCode(error),...stats()}).catch(()=>{});
    throw error;
  }
}
