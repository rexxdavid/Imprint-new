import {namingPlan} from "./plan";
import {approved,fromReport,requireValue,type Approval,type Choices} from "./brief";
import type {AvaReport} from "../ava-report";
import {editorialVersion,generator,director,writer,grade,pool,cards,collectionSize,runNameTarget,compareScores,allowsEmptyCoinage,wantsCoinedNames,namingLanguage,type Model,type Job,type Score} from "./editor";
import {noteRepair} from "../repair-log";
import {gateNames,identity,ownerRivals} from "./gates";
import {coinageRoute,lessonsFor} from "./techniques";
import {analogueSourceIds,createResearch,studyVerified,type Screen,type Search,type Rdap} from "./research";
import type {Ledger} from "./ledger";
import { NamingModelError } from "./model";
import type {NamingRecoveryCandidate} from "../naming-types";

const stopCodes=new Set([
  "cancelled","provider_timeout","provider_disabled","provider_mismatch","unverified_usage","spend_limit",
  "invalid_naming_job","invalid_naming_result","incomplete_naming_result","oversized_naming_result",
  "naming_unavailable","naming_openai_unavailable","brief_changed","invalid_cost","history_unavailable",
  "missing_critique","repeated_story","invalid_output","invalid_list","territories","analogues",
  "bucket_size","pool_size","incomplete_critique","unrecognised_name","invalid_rubric","missing_spoken_test",
  "incomplete_cards","unexpected_story","unverified_claim","generation_failed","naming_transport_failed",
  "model_price_unavailable","firecrawl_key_missing","ai_provider_key_missing","ai_provider_unavailable","ai_settings_unavailable",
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
  testing?:boolean;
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
    await event("reserved",{role:job.role,call:++calls,...(ctx.testing?{clientTesting:true}:{maximumCents:namingPlan.modelCents})});
    const result=await ctx.model(job,signal);
    requireValue(Number.isFinite(result.costUSD)&&result.costUSD>=0&&(ctx.testing||result.costUSD<=namingPlan.modelCents/100),"invalid_cost");
    paid+=result.costUSD;
    await event("receipt",{role:job.role,call:calls,costUSD:result.costUSD});
    await current();
    return result.value;
  };
  const searchLimit=ctx.testing?Number.MAX_SAFE_INTEGER:namingPlan.maxSearches;
  const research=createResearch({cache:ledger.cache,signal,maxSearches:searchLimit,
    search:async(q,s)=>{await permit("search",1);return ctx.search(q,s)},
    rdap:async(q,s)=>{await permit("domain",1);return ctx.rdap(q,s)}});
  const stats=()=>({calls,paid,screened,...research.usage});
  const candidates=new Map<string,{screen?:Screen;score?:Score}>();
  const partial=():NamingRecoveryCandidate[]=>[...candidates].sort(([,a],[,b])=>
    a.score&&b.score?compareScores(a.score,b.score):a.score?-1:b.score?1:a.screen?-1:b.screen?1:0)
    .slice(0,caps.shown).map(([name,value])=>({name,
      stage:value.score?"reviewed":value.screen&&screening(value.screen)==="editor"?"critic_pending":"research_pending",
      checksCompleted:value.screen?.queries.filter(q=>q.status==="completed").length??0,
      checksRequired:namingPlan.checks.length,
      ...(value.score?{critic:{mean:value.score.mean,scores:[...value.score.scores]}}:{})}));
  const stop=async(reason:string)=>{
    // Stale publication claims cannot be offered as available alternatives.
    const saved=reason==="history_changed"?[]:partial();
    await event("held",{reason,partial:saved,...stats()});
    return {status:"held" as const,reason,collections:[],partial:saved,stats:stats()};
  };
  try {
    const scope=brief.publicScope;
    const lessons=await ledger.lessons(lessonsFor(scope.subcategory+" "+brief.businessModel).map(l=>l.id));
    await event("lessons",lessons);
    const market=await research.market(scope);
    await current();
    await event("research",market);
    if(!studyVerified(market))return stop("research_incomplete");
    if(market.status!=="completed"||market.competitors.length<1||analogueSourceIds(market).length<2)await event("research_warning",{warning:"research_partial"});
    const allowInvented=wantsCoinedNames(brief)?allowsEmptyCoinage(brief)||undefined:false;
    const seen:string[]=[...(brief.prior??[])],finished:{screen:Screen;score:Score}[]=[];
    const named=ownerRivals(brief.hard.filter(s=>s.field==="competitors").map(s=>s.quote));
    for(let round=0;round<=(ctx.refill?caps.refills:0);round++){
      // A refill is optional. Only fully screened, critic-approved candidates
      // can reach the writers, whose own reservations are still mandatory.
      if(searchLimit-research.usage.searches<namingPlan.checks.length){
        if(finished.length)break;
        return stop("search_budget_exhausted");
      }
      if(ctx.screenCapacity&&ctx.screenCapacity(1)<1){
        if(finished.length)break;
        return stop("spend_limit");
      }
      const batch=pool(await ask(generator(brief,market,lessons,seen)),brief,market);
      await event("pool",{round,...batch});
      const names=batch.candidates.map(c=>c.name);
      const gates=gateNames(names,{competitors:[...market.competitors,...named],history:seen,
        language:namingLanguage(brief),marksRequired:brief.marksRequired,lockedSpellings:brief.lockedSpellings,avoid:brief.avoid,
        offer:scope.subcategory+" "+brief.businessModel,allowInvented,
        coinedCandidates:new Set(batch.candidates.filter(c=>coinageRoute(c.territory)).map(c=>c.name))});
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
      for(const name of queue)candidates.set(name,{});
      let offset=0,incomplete=false;
      while(offset<queue.length){
        // Screen enough to make a useful critic decision, not the entire pool.
        // The remaining query allowance belongs to the run, not each candidate.
        const queryCapacity=Math.floor((searchLimit-research.usage.searches)/namingPlan.checks.length);
        const take=Math.min(caps.shown-finished.length+2,caps.screenBatch,queue.length-offset,
          ctx.screenCapacity?.()??caps.screenBatch,queryCapacity);
        if(!take)break;
        const shortlist=queue.slice(offset,offset+take);
        const checks=await research.screen(scope,shortlist);
        offset+=shortlist.length;
        screened+=checks.length;
        await current();
        await event("preliminary",{round,checks:checks.map(row=>({row,disposition:screening(row)}))});
        for(const row of checks){
          if(screening(row)==="reject")candidates.delete(row.name);
          else candidates.set(row.name,{screen:row});
        }
        const survivors=checks.filter(row=>screening(row)==="editor");
        if(survivors.length){
          const scored=grade(await ask(director(brief,market,survivors)),survivors);
          await event("critic",{round,scored});
          for(const score of scored){
            if(score.pass){
              const screen=survivors.find(r=>r.name===score.name)!;
              finished.push({score,screen});candidates.set(score.name,{score,screen});
            }else candidates.delete(score.name);
          }
        }
        if(checks.some(c=>c.status!=="completed")){incomplete=true;break;}
        if(finished.length>=caps.shown)break;
      }
      if(!offset)break;
      if(finished.length>=caps.shown||incomplete)break;
    }
    if(finished.length<1)return stop("insufficient_survivors");
    if(finished.length<caps.shown)noteRepair("naming-shortlist","Kept a shorter shortlist");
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
    requireValue(shown.length>=1&&new Set(shown.map(x=>identity(x.name))).size===shown.length,"incomplete_collection");
    requireValue(new Set(shown.map(x=>identity(x.story))).size===shown.length,"repeated_story");
    await current();
    await event("stories",{collections,stats:stats()});
    await current();
    if(!await ledger.publish(run,shown.map(x=>x.name),namingLanguage(brief)))return stop("history_changed");
    return {status:"ready" as const,collections,stats:stats()};
  }catch(error){
    // No raw response body, provider error string, credentials or transcript.
    await event("stopped",{aborted:signal.aborted,error:safeStopCode(error),...stats()}).catch(()=>{});
    if(!signal.aborted&&safeStopCode(error)==="spend_limit"&&candidates.size){
      await current();
      return stop("spend_limit");
    }
    throw error;
  }
}
