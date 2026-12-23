import {approved,fromReport,requireValue,type Approval,type Choices} from "./brief";
import type {AvaReport} from "../ava-report";
import {editorialVersion,generator,director,writer,grade,pool,cards,type Model,type Job,type Score} from "./editor";
import {gateNames,identity,ownerRivals} from "./gates";
import {lessonsFor} from "./techniques";
import {createResearch,type Screen,type Search,type Rdap} from "./research";
import type {Ledger} from "./ledger";

// This is a server module. The authenticated owner, consent and spending
// callbacks are mandatory. No credentials or privileged IDs come from a form.
export type SavedInput={report:Pick<AvaReport,"memory">;choices:Choices;revision:number;receipt:Approval};
export type RunContext={
  run:string;read:()=>Promise<SavedInput>;ledger:Ledger;model:Model;
  search:Search;rdap:Rdap;signal:AbortSignal;
  // The caller reserves before each provider operation. A separate adapter
  // may also check funding for its billed search requests.
  reserve:(kind:"model"|"search"|"domain",units:number)=>Promise<boolean>;
  refill?:boolean;
};
// $2.16 lease: 6×$0.10 model calls + search reservations of $0.03. Screening 24
// names needs 4 market + 96 candidate searches, so extra batches run only while
// reservation and director/writer headroom remain inside that ceiling.
export const caps={models:6,modelCents:60,searches:100,domains:96,screened:24,refills:1,reservationCents:216,screenBatch:12,modelHeadroomCents:30};
function screening(row:Screen) {
  if(row.conflict==="same_category")return "reject";
  if(row.status!=="completed"||row.conflict==="unknown"||row.conflict==="adjacent"||!["no_obvious_match","definition_found"].includes(row.meaning))
    return "review";
  // Domain checks are independent. Unknown and taken remain attached to the
  // exact domain tested and never count as evidence of availability.
  return "editor";
}
export async function runNaming(ctx:RunContext) {
  const {run,ledger,signal}=ctx;
  const source=await ctx.read();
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
  let calls=0,paid=0,screened=0,reservedCents=0;
  const event=(stage:string,payload:unknown)=>ledger.event(run,stage,payload);
  const permit=async(kind:"model"|"search"|"domain",units:number)=>{
    await current();
    requireValue(await ctx.reserve(kind,units),"spend_limit");
    if(kind==="model")reservedCents+=10;
    else if(kind==="search")reservedCents+=3;
    signal.throwIfAborted();
  };
  const afford=(count:number)=>{
    if(count<=0)return false;
    if(screened+count>caps.screened)return false;
    if(research.usage.searches+4*count>caps.searches)return false;
    if(research.usage.domains+4*count>caps.domains)return false;
    return reservedCents+12*count+caps.modelHeadroomCents<=caps.reservationCents;
  };
  const ask=async(job:Job)=>{
    requireValue(calls<caps.models,"spend_limit");
    await permit("model",10);
    await event("reserved",{role:job.role,call:++calls,maximumCents:10});
    const result=await ctx.model(job,signal);
    requireValue(Number.isFinite(result.costUSD)&&result.costUSD>=0&&result.costUSD<=.10,"invalid_cost");
    paid+=result.costUSD;
    await event("receipt",{role:job.role,call:calls,costUSD:result.costUSD});
    await current();
    return result.value;
  };
  const research=createResearch({cache:ledger.cache,signal,maxSearches:caps.searches,maxDomains:caps.domains,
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
    const analogues=market.queries.filter(q=>q.purpose==="analogue"&&q.results.length);
    if(market.status!=="completed"||!market.competitors.length||analogues.length<2||
      new Set(analogues.flatMap(q=>q.results.map(r=>r.url))).size<2)return stop("research_incomplete");
    const seen:string[]=[...(brief.prior??[])],finished:{screen:Screen;score:Score}[]=[];
    const named=ownerRivals(brief.hard.filter(s=>s.field==="competitors").map(s=>s.quote));
    for(let round=0;round<=(ctx.refill?caps.refills:0);round++){
      const batch=pool(await ask(generator(brief,market,lessons,seen)),brief,market);
      await event("pool",{round,...batch});
      const names=batch.candidates.map(c=>c.name);
      const gates=gateNames(names,{competitors:[...market.competitors,...named],history:seen,
        language:scope.language,marksRequired:brief.marksRequired,lockedSpellings:brief.lockedSpellings,avoid:brief.avoid});
      seen.push(...names);
      for(const r of gates)if(!/^[\p{L}\p{M}\p{N} &,’'+()-]+$/u.test(r.name)||!/\p{L}/u.test(r.name)||/(?:\d[ ()-]*){7}/.test(r.name))
        r.reasons.push("invalid_public_keyword");
      const eligible=gates.filter(r=>!r.reasons.length);
      const available=await ledger.available(eligible.map(r=>r.name),scope.language);
      requireValue(available.length===eligible.length&&available.every(v=>typeof v==="boolean"),"history_unavailable");
      eligible.forEach((r,i)=>{if(!available[i])r.reasons.push("previously_proposed")});
      await event("gates",{round,decisions:gates});
      const queue=eligible.filter(r=>!r.reasons.length).map(r=>r.name);
      if(!queue.length)continue;
      const survivors:Screen[]=[];
      let offset=0,incomplete=false,firstBatch=true,firstSurvivors=0;
      while(offset<queue.length&&screened<caps.screened){
        if(!firstBatch&&(firstSurvivors>=5||finished.length+survivors.length>=5))break;
        let take=Math.min(caps.screenBatch,caps.screened-screened,queue.length-offset);
        while(take>0&&!afford(take))take--;
        if(!take)break;
        const shortlist=queue.slice(offset,offset+take);
        const checks=await research.screen(scope,shortlist);
        offset+=shortlist.length;
        screened+=checks.length;
        await current();
        await event("preliminary",{round,checks:checks.map(row=>({row,disposition:screening(row)}))});
        survivors.push(...checks.filter(row=>screening(row)==="editor"));
        if(firstBatch){firstSurvivors=survivors.length;firstBatch=false;}
        if(checks.some(c=>c.status!=="completed")){incomplete=true;break;}
        if(finished.length+survivors.length>=5)break;
      }
      if(!offset)break;
      // Never spend a critic call when even a perfect score could not yield
      // one complete collection. Preserve capacity for an authorised refill.
      if(survivors.length&&(finished.length+survivors.length>=5||
        ctx.refill&&round<caps.refills&&screened<caps.screened&&!incomplete)){
        const scored=grade(await ask(director(brief,market,survivors)),survivors);
        await event("critic",{round,scored});
        for(const score of scored)if(score.pass)finished.push({score,screen:survivors.find(r=>r.name===score.name)!});
      }
      if(finished.length>=5||incomplete)break;
      if(firstSurvivors>=5||screened>=caps.screened||!afford(1))break;
    }
    if(finished.length<5)return stop("insufficient_survivors");
    finished.sort((a,b)=>b.score.mean-a.score.mean||a.screen.name.localeCompare(b.screen.name));
    const selected=finished.slice(0,Math.floor(finished.length/5)*5);
    const collections:(ReturnType<typeof cards>[number]&{critic:Score})[][]=[];
    for(let i=0;i<selected.length;i+=5){
      const picks=selected.slice(i,i+5);
      const group=picks.map(x=>x.screen);
      const written=cards(await ask(writer(brief,group)),group);
      collections.push(written.map(card=>{
        const critic=picks.find(p=>p.score.name===card.name)?.score;
        requireValue(critic?.pass,"missing_critique");
        return {...card,critic};
      }));
    }
    const shown=collections.flat();
    requireValue(new Set(shown.map(x=>identity(x.story))).size===shown.length,"repeated_story");
    await current();
    await event("stories",{collections,stats:stats()});
    await current();
    if(!await ledger.publish(run,shown.map(x=>x.name),scope.language))return stop("history_changed");
    return {status:"ready" as const,collections,stats:stats()};
  }catch(error){
    // No raw response body, provider error string, credentials or transcript.
    await event("stopped",{aborted:signal.aborted,...stats()}).catch(()=>{});
    throw error;
  }
}
