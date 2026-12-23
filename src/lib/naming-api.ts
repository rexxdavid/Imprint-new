import { randomUUID } from "node:crypto";
import { sql, transaction } from "./db";
import { json, type Visitor } from "./http";
import { allow } from "./limits";
import { bounded, cleared, consented, Problem, snapshot } from "./ava-api";
import { avaJobs, clientBudget } from "./ava-gate";
import { avaProviderKey } from "./ava-runtime";
import { namingDetailsOpen } from "./ava-examples";
import { generateNamingStep, NamingGenerationError } from "./naming-generation";
import { changeNaming, fresh, namingInputs, NamingProblem, project, requireNaming, steps, type NamingState } from "./naming-state";
import type { NamingAction } from "./naming-types";

type Body=NamingAction & {revision:number};
const key="naming:v1:studio";
const perDay=86_400_000;
const read=async(id:string)=>{
  const [row]=await sql<{payload:NamingState}>("select payload from discovery_assessment_groups where session_id=$1 and evidence_key=$2 and group_no=3",[id,key]);
  return row?.payload??fresh();
};

// All writes take snapshot's sessions lock before accessing this independent
// checkpoint. FK cascade covers erasure. Never mutate the Ava transcript.
async function persist(id:string,state:NamingState){
  state.revision++;
  await sql(`insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload)
    values($1,$2,3,$3::jsonb) on conflict(session_id,evidence_key,group_no)
    do update set payload=excluded.payload`,[id,key,JSON.stringify(state)]);
}

async function open(token:string) {
  const s=await snapshot(token,true);
  requireNaming(consented(s),"consent_required",403);
  requireNaming(s.row.memory.done&&s.row.memory.turns.length&&!s.row.lease&&!s.row.busy,"unavailable",409);
  const state=await read(s.owner.id);
  const m=s.row.memory;
  const refused=m.coverage.some(c=>c.field==="naming" && ["declined","not_applicable","contradiction"].includes(c.status));
  const canGenerate=cleared()&&!refused&&namingDetailsOpen(m.coverage,m.startingFromScratch);
  const inputs=namingInputs(m);
  const view=()=>project(state,inputs,canGenerate,s.row.revision);
  return {s,state,view};
}

async function bodyFor(request:Request):Promise<Body> {
  requireNaming(request.method==="POST","method",405);
  requireNaming(request.headers.get("content-type")?.split(";")[0]==="application/json","format",415);
  const buf=await bounded(request,4096);
  let body:Body;
  try{body=JSON.parse(buf.toString("utf8"))}catch{throw new NamingProblem("invalid_review",400)}
  requireNaming(body && typeof body==="object" && typeof body.action==="string" && Number.isSafeInteger(body.revision));
  return body;
}

async function startStep(token:string,body:Body|null,visitor:Visitor){
  return transaction(async()=>{
    const {s,state,view}=await open(token);
    if(!body)return {response:json(view())};
    requireNaming(body.revision===view().revision,"stale_revision");
    changeNaming(state,view(),body,s.owner.semantic_consent_revision,s.row.revision);
    const id=s.owner.id;
    if(body.action!=="advance"){
      requireNaming(await allow("naming:changes:"+id,640,perDay),"spend_limit",429);
      await persist(id,state);
      return {response:json(view())};
    }
    const work=state.pending!;
    requireNaming(state.calls+steps-work.step<=36,"spend_limit",429);
    // Up to six passes across both directions, including failed attempts.
    requireNaming(state.calls<36&&await allow("naming:session:"+id,18,perDay) &&
      (s.owner.live_ava || (await allow("naming:qa:"+visitor.id,36,perDay)&&await allow("naming:qa",72,perDay))),"spend_limit",429);
    const lease=randomUUID();
    if(work.lease&&state.history.at(-1)?.outcome==="reserved")state.history[state.history.length-1].outcome="expired";
    work.lease={id:lease,until:Date.now()+85_000};
    state.calls++;
    state.history.push({mode:work.brief.mode,step:work.step,at:Date.now(),outcome:"reserved"});
    await persist(id,state);
    return {id,lease};
  });
}

async function perform(token:string,id:string,lease:string,request:Request) {
  const controller=new AbortController();
  const signal=AbortSignal.any([controller.signal,request.signal,AbortSignal.timeout(70_000)]);
  const jobs=avaJobs;
  const active=async()=>{
    const context=await open(token);
    const work=context.state.pending;
    requireNaming(context.s.owner.id===id&&work?.lease?.id===lease,"stale_revision");
    return {...context,work};
  };
  let result:Awaited<ReturnType<typeof generateNamingStep>>|undefined;
  let usage:unknown;
  let code="generation_failed";
  try {
    // The reservation is committed and counted before the key meter check.
    // Never hold a DB connection while waiting on a provider.
    const funded=await clientBudget();
    if(!funded) code="spend_limit";
    else {
      const work=await transaction(async()=>{
        const a=await active();
        requireNaming(a.view().canGenerate&&a.s.row.revision===a.work.interview &&
          a.s.owner.semantic_consent_revision===a.work.epoch&&a.work.lease!.until>Date.now(),"interview_changed");
        jobs.set(id,controller);
        return a.work;
      });
      result=await generateNamingStep({...work.brief,previous:work.previous,feedback:work.feedback},work.draft,work.step,avaProviderKey("text"),signal);
      usage=result.usage;
    }
  } catch(error) {
    if(error instanceof NamingGenerationError) {
      usage=error.usage;
      if(error.code==="spend_limit") code="spend_limit";
    }
    if(error instanceof NamingProblem||error instanceof Problem)code=error.code;
  } finally {
    if(jobs.get(id)===controller)jobs.delete(id);
  }
  return transaction(async()=>{
    const {s,state,view,work}=await active();
    if(s.row.revision!==work.interview||work.epoch!==s.owner.semantic_consent_revision||!view().canGenerate){
      result=undefined;code="interview_changed";
    }
    if(signal.aborted||work.lease!.until<=Date.now())result=undefined;
    delete work.lease;
    const record=state.history.at(-1)!;
    record.usage=usage;
    record.outcome=result?"complete":code;
    if(result?.result && work.step===steps-1){
      const current=state.rounds[work.brief.mode];
      if(current)(state.previous??=[]).push(current);
      state.rounds[work.brief.mode]={...work.brief,...result.result,ratings:{},saved:[]};
      delete state.pending;
    }else if(result){
      work.step++; work.draft=result.draft;
    }
    await persist(id,state);
    return result?json(view()):json({error:code},code==="spend_limit"?429:code==="interview_changed"?409:502);
  });
}

export async function handleNaming(request:Request,token:string,visitor:Visitor) {
  try{
    const start=await startStep(token,request.method==="GET"?null:await bodyFor(request),visitor);
    if(start.response)return start.response;
    return await perform(token,start.id,start.lease,request);
  }catch(error){
    if(error instanceof Problem||error instanceof NamingProblem)return json({error:error.code},error.status);
    return json({error:"unavailable"},503);
  }
}

// Only called after admin authentication. The administrator cannot grant the
// participant’s consent, spend, edit their choices or see a partial shortlist.
export async function adminNaming(id:string) {
  const state=await read(id);
  const view=project(state,{evidence:[],language:""},false,0);
  return json({...view,progress:null});
}
