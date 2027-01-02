import {journal} from "./journey-log";
import {clientTesting} from "./client-testing";
import {withUsageContext,recordUsageFailure,recordUsageHold,recordUsageWarning} from "./ai-usage";
import {takeRepairs} from "./repair-log";
import {rangeMatchesOffers} from "./product-range";
import {generationReady} from "./generation-readiness";
import {directionText,namingDossier} from "./brief-research";
import {namingMemory} from "./brand-memory";
import {saveName,sharedInputs,saveFoundation,saveNamingResearch} from "./shared-brief";
import {readSharedBrief,briefPointer,BriefChanged} from "./shared-brief-store";
import {selectionFor} from "./strategy-store";
import { sql, transaction } from "./db";
import { json, sha256, type Visitor } from "./http";
import { allow } from "./limits";
import { bounded, consented, Problem, snapshot } from "./ava-api";
import { avaJobs, clientBudget } from "./ava-gate";
import {readAISettings,defaultAISettings,type AISettings} from "./ai-settings";
import {AIProviderError,resolveAIProvider} from "./ai-provider";
import { namingEntry,canConfirmExistingName } from "./naming-access";
import {closingMemory} from "./ava-closing-review";
import {namingProviders} from "./naming-engine/providers";
import {canFundUnpricedSearches,createBudget} from "./naming-engine/budget";
import {createLedger} from "./naming-engine/ledger";
import {namingModel} from "./naming-engine/model";
import {firecrawlSearch,registryRdap,type FirecrawlClock,type MarketStudy,type Search} from "./naming-engine/research";
import {runNaming,safeStopCode} from "./naming-engine/run";
import {present} from "./naming-presentation";
import {withScene} from "./naming-scene";
import type {ApprovedIllustration} from "./naming-illustration";
import { confirmedExistingName, changeNaming, fresh, NamingProblem, project, requireNaming, blank, refreshNamingLease, NAMING_HEARTBEAT_MS, NAMING_RUN_TIMEOUT_MS, type Work, type NamingState } from "./naming-state";
import type { NamingAction, NamingRound, NamingRecovery } from "./naming-types";

type Body=NamingAction & {revision:number};
function namingFlags(settings:AISettings){
  return process.env.IMPRINT_ENABLE_CLIENT_AI==="1"&&process.env.IMPRINT_REALTIME_SEMANTIC==="1"&&
    process.env.IMPRINT_SEMANTIC_PROVIDER_CLEARED==="1"&&
    (settings.activeProvider!=="openrouter"||process.env.IMPRINT_OPENROUTER_RETENTION==="approved_safety_retention");
}
function namingReady(settings:AISettings){
  const key=settings.activeProvider==="openai"?process.env.OPENAI_API_KEY:
    process.env.IMPRINT_AVA_CLIENT_KEY||process.env.IMPRINT_OPENROUTER_API_KEY;
  return namingFlags(settings)&&!!key?.trim()&&!!process.env.FIRECRAWL_API_KEY?.trim();
}
export function checkNamingResearchBudget(){
  requireNaming(process.env.FIRECRAWL_API_KEY?.trim(),"firecrawl_key_missing",503);
  requireNaming(canFundUnpricedSearches(),"research_budget_unverified",409);
}
export function checkNamingProviders(grant:unknown,settings:AISettings=defaultAISettings()){
  requireNaming(grant===namingProviders(settings).grant,"providers_changed",409);
}
export function namingSearch(budget:ReturnType<typeof createBudget>,_legacyKey?:string,clock:FirecrawlClock={}):Search{
  const key=process.env.FIRECRAWL_API_KEY?.trim();
  requireNaming(key,"firecrawl_key_missing",503);
  return firecrawlSearch(key,budget.searchSend,clock);
}
const key="naming:v1:studio";
const perDay=86_400_000;
const read=async(id:string,lock=false)=>{
  const [row]=await sql<{payload:NamingState}>("select payload from discovery_assessment_groups where session_id=$1 and evidence_key=$2 and group_no=3"+(lock?" for update":""),[id,key]);
  return row?.payload??fresh();
};

// All writes take snapshot's sessions lock before accessing this independent
// checkpoint. FK cascade covers erasure. Never mutate the Ava transcript.
async function persist(id:string,state:NamingState,action="checkpoint"){
  state.revision++;
  await sql(`insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload)
    values($1,$2,3,$3::jsonb) on conflict(session_id,evidence_key,group_no)
    do update set payload=excluded.payload`,[id,key,JSON.stringify(state)]);
  if(clientTesting()){
    const pick=state.finalist;
    await journal(id,{kind:"names",revision:state.revision,action:state.issue||action,
      selection:pick?state.rounds[pick.mode]?.ideas[pick.index]?.name:state.keptName?.name,
      rounds:Object.values(state.rounds).flatMap(r=>r?[{run:r.run,mode:r.mode,names:r.ideas.map(i=>i.name),
        saved:r.saved.map(i=>r.ideas[i]?.name),rejected:(r.rejected??[]).map(i=>r.ideas[i]?.name),scores:r.ratings,reasons:r.reasons}]:[])});
  }
}

async function open(token:string) {
  const s=await snapshot(token,true);
  requireNaming(consented(s),"consent_required",403);
  requireNaming(s.row.memory.done&&s.row.memory.turns.length&&!s.row.lease&&!s.row.busy,"unavailable",409);
  const state=await read(s.owner.id,true);
  const m=s.row.memory;
  const preference=await selectionFor(s.owner.id,{interview:s.row.revision,epoch:s.owner.semantic_consent_revision});
  const shared=await readSharedBrief(sql,s.owner.id);
  const direction=shared?.direction?shared.direction.choice:preference?.choice;
  if(shared?.direction)requireNaming(preference?.choice===direction,"stale_revision",409);
  const available=!preference||!!direction||preference.status==="skipped";
  const settings=await readAISettings();
  const canGenerate=available&&namingReady(settings)&&namingEntry(m)!=="closed";
  let inputs:ReturnType<typeof sharedInputs>;
  try{inputs=sharedInputs(shared,m,s.owner.semantic_consent_revision,s.row.revision);}
  catch(error){if(error instanceof BriefChanged)throw new NamingProblem("stale_revision");throw error;}
  const view=()=>{
    const providers=namingProviders(settings);
    // Opaque, scoped to this version of the founder's answers and permission.
    const draftScope=sha256(JSON.stringify(["naming-draft-v1",s.owner.id,s.owner.semantic_consent_revision,
      s.row.revision,direction,state.rounds.open?.run,state.rounds.cultural?.run]));
    const confirmed=confirmedExistingName(state,m,s.owner.semantic_consent_revision,s.row.revision);
    const existingName=canConfirmExistingName(m)?{interviewRevision:s.row.revision,
      name:confirmed??m.spellings?.find(r=>r.kind==="brand"&&r.value)?.value??"",confirmed:!!confirmed}:undefined;
    const issue=state.issue??(!process.env.FIRECRAWL_API_KEY?.trim()?"firecrawl_key_missing":
      !(settings.activeProvider==="openai"?process.env.OPENAI_API_KEY:process.env.IMPRINT_AVA_CLIENT_KEY||process.env.IMPRINT_OPENROUTER_API_KEY)?.trim()?"ai_provider_key_missing":undefined);
    const base={...project(state,inputs,canGenerate,s.row.revision),issue,existingName,providers,searchProvider:providers.search,draftScope};
    // A stale naming form cannot silently accept a direction picked in another tab.
    return direction?{...base,direction,revision:1_000_000_000_000+(preference?.revision??0)*10_000_000_000+base.revision}:base;};
  return {s,state,view,canGenerate,settings,direction:shared?.direction?.selected?directionText(shared.direction.selected):direction};
}

// Called only by the explicit existing-name form in the same transaction
// as the caller's permission and project checks. Never start a naming round.
export async function saveExistingName(token:string,body:Record<string,unknown>){
  const {s,state}=await open(token);
  const epoch=s.owner.semantic_consent_revision,interview=s.row.revision;
  requireNaming(body.revision===interview&&
    !confirmedExistingName(state,s.row.memory,epoch,interview),"stale_revision",409);
  requireNaming(body.action==="keep"&&body.approval===true&&typeof body.name==="string","invalid_name");
  // The explicit keep decision supersedes exploration, without deleting its
  // history or inferring approval from the earlier interview answer.
  for(const round of Object.values(state.rounds))if(round&&!state.previous.some(r=>r.run===round.run))state.previous.push(round);
  state.rounds={};state.finalist=null;
  delete state.pending;delete state.issue;delete state.recovery;
  state.keptName={name:body.name,approval:true,interview,epoch};
  const name=confirmedExistingName(state,s.row.memory,epoch,interview);
  requireNaming(name,"invalid_name");
  requireNaming(clientTesting()||await allow("naming:changes:"+s.owner.id,640,perDay),"spend_limit",429);
  const approved=await saveName(sql,s.owner.id,s.row.memory,epoch,interview,state);
  state.sharedSource=briefPointer(approved).source;
  await persist(s.owner.id,state,"kept");
  avaJobs.get(s.owner.id)?.abort();
  return name;
}

async function bodyFor(request:Request):Promise<Body> {
  requireNaming(request.method==="POST","method",405);
  requireNaming(request.headers.get("content-type")?.split(";")[0]==="application/json","format",415);
  const buf=await bounded(request,8192);
  let body:Body;
  try{body=JSON.parse(buf.toString("utf8"))}catch{throw new NamingProblem("invalid_review",400)}
  requireNaming(body && typeof body==="object" && typeof body.action==="string" && Number.isSafeInteger(body.revision));
  return body;
}

async function recordChanges(id:string,body:Body,state:NamingState,prior?:NamingRound) {
  if(body.action!=="review"&&body.action!=="confirm")return;
  const round=state.rounds[body.mode]!;
  const ledger=createLedger(id,{sql,transaction});
  if(body.action==="confirm"){
    await ledger.decision(round.run,round.ideas[body.index].name,"finalist");
    return;
  }
  for(const [i,idea] of round.ideas.entries()){
    const rating=round.ratings[i],reason=round.reasons?.[i];
    if(round.saved.includes(i)!==prior?.saved.includes(i))
      await ledger.decision(round.run,idea.name,round.saved.includes(i)?"save":"unsave");
    if(rating&&rating!==prior?.ratings[i])
      await ledger.decision(round.run,idea.name,"rate",rating,reason);
    if(round.rejected?.includes(i)&&!prior?.rejected?.includes(i))
      await ledger.decision(round.run,idea.name,"reject",undefined,reason);
  }
  // Snapshots also record clearing a rating or editing a reason by itself.
  await ledger.event(round.run,"review",{saved:round.saved,ratings:round.ratings,reasons:round.reasons,rejected:round.rejected});
}
async function startStep(token:string,body:Body|null,visitor:Visitor){
  return transaction(async()=>{
    const {s,state,view,canGenerate,direction,settings}=await open(token);
    const id=s.owner.id;
    if(state.pending&&state.pending.lease.until<=Date.now()){
      delete state.pending;
      state.issue="interrupted";
      const bill=state.costs[state.costs.length-1];
      bill.status="interrupted";
      await persist(id,state);
      return {response:body?json({error:"stale_revision"},409):json(view())};
    }
    if(!body)return {response:json(view())};
    requireNaming(body.revision===view().revision,"stale_revision",409);
    const prior=body.action==="review"&&["open","cultural"].includes(body.mode)?structuredClone(state.rounds[body.mode]):undefined;
    if(body.action==="start"){
      checkNamingResearchBudget();
      checkNamingProviders(body.grant,settings);
      await resolveAIProvider("naming",{settings});
      requireNaming(generationReady(s.row.memory,consented(s),{route:"new",preferences:body.preferences}),
        "brief_required",409);
      const {fields,evidence}=view();
      requireNaming(Array.isArray(body.include)&&["offer","audience","difference"].every(
        key=>fields.some((f,i)=>f===key&&body.include.includes(i))),"brief_required",409);
      const selection=body.include;
      const offers=evidence.flatMap((text,i)=>fields[i]==="offer"&&selection.includes(i)?[text.split(" · ").slice(2).join(" · ")]:[]);
      requireNaming(rangeMatchesOffers(s.row.memory.range,offers),"lead_offers_required",409);
    }
    changeNaming(state,body,s.row.memory,s.owner.semantic_consent_revision,s.row.revision,canGenerate,direction);
    if(body.action!=="start"){
      requireNaming(clientTesting()||await allow("naming:changes:"+id,640,perDay),"spend_limit",429);
      if(body.action==="confirm"||body.action==="reopen"){
        const b=await saveName(sql,id,s.row.memory,s.owner.semantic_consent_revision,s.row.revision,state);
        if(b.naming)state.sharedSource=briefPointer(b).source;
        else delete state.sharedSource;
      }
      await recordChanges(id,body,state,prior);
      await persist(id,state,body.action);
      if(body.action==="cancel")avaJobs.get(id)?.abort();
      return {response:json(view())};
    }
    await saveFoundation(sql,id,s.row.memory,s.owner.semantic_consent_revision,s.row.revision);
    requireNaming(s.owner.live_ava||(await allow("naming:qa:"+visitor.id,6,perDay)&&await allow("naming:qa",12,perDay)),"spend_limit",429);
    await persist(id,state,"started");
    return {response:json(view()),job:{id,work:state.pending!}};
  });
}

const steps:Record<string,number>={research:1,pool:2,gates:3,preliminary:3,critic:4,stories:5};
type Ready=Extract<Awaited<ReturnType<typeof runNaming>>,{status:"ready"}>;
type Pool=Parameters<typeof present>[4];

async function perform(token:string,id:string,job:Work){
  return withUsageContext({sessionId:id,runId:job.run,engine:"naming"},()=>performWork(token,id,job));
}
async function performWork(token:string,id:string,job:Work) {
  const controller=new AbortController();
  const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(NAMING_RUN_TIMEOUT_MS)]);
  const {run}=job;
  // Roll the lease while this worker is alive. Progress writes stay revision-
  // stable so a pending Stop button does not go stale. A crashed process stops
  // beating and the 15-minute lease still expires.
  const beat=async()=>{
    if(signal.aborted)return;
    await transaction(async()=>{
      const state=await read(id,true);
      if(!refreshNamingLease(state,run))return;
      await sql("update discovery_assessment_groups set payload=$3::jsonb where session_id=$1 and evidence_key=$2 and group_no=3",
        [id,key,JSON.stringify(state)]);
    });
  };
  let pulse:ReturnType<typeof setInterval>|undefined;
  // Repeat immediately before transport, including retries and domain queries.
  const check=async()=>{
    signal.throwIfAborted();
    const settings=await readAISettings();
    requireNaming(namingReady(settings),!process.env.FIRECRAWL_API_KEY?.trim()?"firecrawl_key_missing":"ai_provider_key_missing",503);
    const [valid]=await sql(`select 1 from sessions s join links l on l.id=s.link_id
      join discovery_assessment_groups a on a.session_id=s.id and a.group_no=1 and a.evidence_key='ava:v1:state'
      join discovery_assessment_groups n on n.session_id=s.id and n.group_no=3 and n.evidence_key=$2
      where s.id=$1 and s.phase='status' and l.repeat_of_session_id is null and s.semantic_consent
      and s.semantic_consent_revision=$3 and (a.payload->>'consent_revision')::int=$3
      and (a.payload->>'revision')::int=$4 and s.resume_token_hash=$5
      and n.payload #>> '{pending,run}'=$6 and n.payload #>> '{pending,receipt,digest}'=$7
      and n.payload #>> '{pending,grant}'=$8
      and (n.payload #>> '{pending,lease,until}')::bigint>extract(epoch from now())*1000`,
      [id,key,job.epoch,job.interview,sha256(token),run,job.receipt.digest,job.grant]);
    requireNaming(valid,"interview_changed",409);
    checkNamingProviders(job.grant,await readAISettings());
  };
  // Commit each in-flight billable attempt before sending it. A restart
  // between a dispatch and its receipt must leave a visible unknown charge.
  const dispatch:typeof fetch=async(input,init)=>{
    signal.throwIfAborted();
    if(init?.method==="POST"){
      await transaction(async()=>{
        const state=await read(id,true);
        requireNaming(state.pending?.run===run&&state.pending.lease.until>Date.now(),"interview_changed",409);
        Object.assign(state.costs[state.costs.length-1],budget.usage);
        await sql("update discovery_assessment_groups set payload=$3::jsonb where session_id=$1 and evidence_key=$2 and group_no=3",
          [id,key,JSON.stringify(state)]);
      });
    }
    await check();
    signal.throwIfAborted();
    return fetch(input,init);
  };
  const testing=clientTesting();
  const budget=createBudget(dispatch,testing);
  const active=async()=>{
    signal.throwIfAborted();
    const a=await open(token);
    const w=a.state.pending;
    checkNamingProviders(job.grant,await readAISettings());
    requireNaming(a.s.owner.id===id&&a.canGenerate&&w?.run===run&&w.grant===job.grant&&
      w.lease.until>Date.now()&&a.s.row.revision===w.interview&&a.s.owner.semantic_consent_revision===w.epoch,
      "interview_changed",409);
    return {...a,work:w};
  };
  const ledger=createLedger(id,{sql,transaction});
  let market:MarketStudy|undefined,pool:Pool|undefined,ready:Ready|undefined;
  let issue="generation_failed",delivered=false,recovery:NamingRecovery|undefined;
  try {
    pulse=setInterval(()=>{void beat().catch(()=>{})},NAMING_HEARTBEAT_MS);
    void beat().catch(()=>{});
    checkNamingResearchBudget();
    if(!(await clientBudget()))throw new NamingProblem("spend_limit",429);
    const saved=await transaction(async()=>{
      const {s,work}=await active();
      avaJobs.set(id,controller);
      const source=await readSharedBrief(sql,id);
      const context=namingMemory(source,work.brief.evidence,work.brief.preferences?.notes);
      return {context,report:{memory:closingMemory(s.row.memory)},choices:work.choices,receipt:work.receipt,revision:s.row.revision};
    });
    // Only concurrent preflights share the same in-flight DB read. Nothing
    // stays cached across calls. Recheck membership, grant and revision
    // without pulling the entire transcript and story archive per lookup.
    let checking:Promise<typeof saved>|undefined;
    let illustration:ApprovedIllustration|undefined;
    const result=await runNaming({run,signal,testing,refill:true,
      read:()=>checking??=check().then(()=>saved).finally(()=>{checking=undefined}),
      reserve:budget.reserve,screenCapacity:budget.screenCapacity,
      model:withScene(job.brief,async(task,signal)=>{
        const model=namingModel({send:budget.modelSend,testing});
        // Private synthesis only. The independent critic and public search
        // receive neither memory nor retrieved evidence.
        if(task.role!=="generator"||!task.data||typeof task.data!=="object")return model(task,signal);
        const {memory,research}=saved.context;
        return model({...task,data:{...task.data,...(research?{untrustedFoundationResearch:research}:{}),
          ...(memory.length?{selectedBrandContext:memory}:{})}},signal);
      },art=>{illustration=art}),
      search:namingSearch(budget),
      rdap:process.env.IMPRINT_ACCEPTANCE_SYNTHETIC==="1"?async()=>({status:"unknown" as const,url:null}):registryRdap(dispatch),
      ledger:{...ledger,
        async event(r,stage,payload){
          await ledger.event(r,stage,payload);
          if(stage==="research"&&payload&&typeof payload==="object"&&Array.isArray((payload as MarketStudy).queries))market=payload as MarketStudy;
          if(stage==="pool")pool=payload as Pool;
          if(stage==="stories")ready={...(payload as Omit<Ready,"status">),status:"ready"};
          if(steps[stage]===undefined)return;
          await transaction(async()=>{
            const {state,work}=await active();
            if(stage==="research"&&market)await saveNamingResearch(sql,id,work.epoch,work.interview,
              namingDossier(market,work.brief.scope.market||work.brief.scope.subcategory,"Firecrawl"));
            work.step=Math.max(work.step,steps[stage]);
            Object.assign(state.costs[state.costs.length-1],budget.usage);
            // Progress updates do not make a pending Stop button stale.
            await sql("update discovery_assessment_groups set payload=$3::jsonb where session_id=$1 and evidence_key=$2 and group_no=3",
              [id,key,JSON.stringify(state)]);
          });
        },
        async publish(r,names,language){
          // db.transaction reuses its outer transaction. Commit publication,
          // cross-session claims and the review checkpoint as one unit.
          return transaction(async()=>{
            const {state,work}=await active();
            requireNaming(r===run&&ready&&market&&pool,"generation_failed",502);
            const round=present(run,work.brief,ready,market,pool,illustration);
            requireNaming(round.ideas.length===names.length&&round.ideas.every((idea,i)=>idea.name===names[i]));
            if(!await ledger.publish(r,names,language))return false;
            const current=state.rounds[round.mode];
            if(current)state.previous.push(current);
            const dossier=namingDossier(market,work.brief.scope.market||work.brief.scope.subcategory,"Firecrawl",pool.analogues);
            (state.studies??=[]).push({run:round.run,dossier});
            state.rounds[round.mode]=round;
            Object.assign(state.costs[state.costs.length-1],budget.usage,{status:"complete"});
            delete state.pending;
            delete state.issue;delete state.recovery;
            signal.throwIfAborted();
            await persist(id,state,"generated");
            return true;
          });
        }
      }
    });
    if(result.status==="ready")delivered=true;
    else {
      issue=result.reason==="history_changed"?"insufficient_survivors":result.reason;
      if(result.partial.length)recovery={run,mode:job.brief.mode,reason:issue,candidates:result.partial};
    }
  }catch(error){
    if(signal.aborted)issue="interrupted";
    else if(namingProviders(await readAISettings()).grant!==job.grant)issue="providers_changed";
    else if(error instanceof Error&&["spend_limit","providers_changed","research_budget_unverified","interview_changed","unavailable","firecrawl_key_missing","ai_provider_key_missing","ai_settings_unavailable"].includes(error.message))issue=error.message;
    else issue=safeStopCode(error);
  }finally{
    if(pulse)clearInterval(pulse);
    if(avaJobs.get(id)===controller)avaJobs.delete(id);
  }
  for(const repair of takeRepairs())await recordUsageWarning({step:repair.step,provider:"local",model:"naming-repair",errorCode:"repaired_output"});
  if(!delivered){
    if(["generation_failed","research_budget_unverified","naming_transport_failed"].includes(issue))
      await recordUsageFailure({step:"name-generation",provider:"local",model:"naming-policy",errorCode:issue});
    else await recordUsageHold({step:issue,provider:"local",model:"naming-policy"});
    await transaction(async()=>{
    // Never recreate a session or publish after cancellation. Reconcile
    // incurred charges against the exact attempt even after withdrawal.
    const [row]=await sql<{payload:NamingState}>("select payload from discovery_assessment_groups where session_id=$1 and evidence_key=$2 and group_no=3 for update",[id,key]);
    const state=row?.payload;
    const receipt=state?.costs.find(c=>c.at===job.at);
    if(!receipt||receipt.status==="complete")return;
    const owned=state.pending?.run===run;
    Object.assign(receipt,budget.usage,{status:owned?issue:receipt.status==="working"?"cancelled":receipt.status});
    if(owned){
      delete state.pending;state.issue=issue;
      if(recovery)state.recovery=recovery;
      await persist(id,state);
    }else await sql("update discovery_assessment_groups set payload=$3::jsonb where session_id=$1 and evidence_key=$2 and group_no=3",
      [id,key,JSON.stringify(state)]);
  });
  }
}

export async function handleNaming(request:Request,token:string,visitor:Visitor) {
  try{
    const start=await startStep(token,request.method==="GET"?null:await bodyFor(request),visitor);
    // Self-hosted Node process. Do not attach a durable, already-consented
    // run to its short POST connection. Polling and reloads are read-only.
    if(start.job)void perform(token,start.job.id,start.job.work).catch(()=>{console.error("Naming checkpoint unavailable")});
    return start.response;
  }catch(error){
    if(error instanceof AIProviderError)return json({error:error.code,provider:error.provider},503);
    if(error instanceof BriefChanged)return json({error:"stale_revision"},409);
    if(error instanceof Problem||error instanceof NamingProblem)return json({error:error.code},error.status);
    return json({error:"unavailable"},503);
  }
}

export async function adminNaming(id:string) {
  const state=await read(id);
  const view=project(state,{evidence:[],fields:[],language:"",refs:[],suggested:blank(),conflicts:[],fill:{proposals:[]}},false,0);
  return json({...view,progress:null,costs:[...state.costs].reverse()});
}
