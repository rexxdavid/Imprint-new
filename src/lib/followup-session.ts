import {assessmentCheckpoint} from "./assessment-checkpoint";
import { sql, transaction } from "./db";
import {fieldReadiness,readinessSummary} from "./evidence-readiness";
import { sha256, type Visitor } from "./http";
import { allow } from "./limits";
import { assessDiscoveryFollowups } from "./llm";
import { followupEvidence, nextFollowup, TOPICS, type Gap, type Attempt, type Evidence } from "./followup";
import type { SavedAnswer, Followup } from "./adapt";

type Turn = Attempt & { questionId:number; question:string; source:"typed"|"voice"|"voice + edited"|"deferred" };
type Row = { revision:number; evidence_hash:string; assessment:Gap[]; turns:Turn[]; provider:string; state:string };
type Context = { id:string; hash:string; evidence:Evidence[]; answers:SavedAnswer[]; history:Followup[] };
async function context(token:string,byId=false):Promise<Context|null>{
  const [s]=await sql<{id:string;phase:string;followups:Followup[];brand_status:unknown;identity_notes:string;scope_notes:string;creative_freedom:string}>(
    "select id,phase,followups,brand_status,identity_notes,scope_notes,creative_freedom from sessions where "+(byId?"id":"resume_token_hash")+"=$1",[byId?token:sha256(token)]);
  if(!s||s.phase!=="review")return null;
  const answers=await sql<SavedAnswer>('select question_id as "questionId",sub_key as "subKey",answer,source,presented_lead as "presentedLead",presented_ask as "presentedAsk" from answers where session_id=$1 order by question_id,sub_key',[s.id]);
  const evidence=followupEvidence(answers);
  for(const [i,f] of (s.followups??[]).entries())if(f.answer.trim()&&f.source!=="deferred")evidence.push({id:"prior:"+i,questionId:f.questionId,subKey:f.subKey,text:f.answer,source:f.source??"typed"});
  return {id:s.id,hash:sha256(JSON.stringify([answers,s.followups,s.brand_status,s.identity_notes,s.scope_notes,s.creative_freedom])),evidence,answers,history:s.followups??[]};
}
async function read(id:string){return (await sql<Row>("select revision,evidence_hash,assessment,turns,provider,state from discovery_followup_sessions where session_id=$1",[id]))[0]??null;}
function present(c:Context,r:Row|null){
 if(!r)return {state:"not_started",revision:0,turns:[],next:null,unresolved:[],research:[],approved:false};
 const fresh=r.evidence_hash===c.hash&&r.state!=="assessment_unavailable";
 const route=nextFollowup(fresh?r.assessment:[],r.turns);
 return {state:r.evidence_hash!==c.hash?"stale":r.state,revision:r.revision,turns:r.turns,
 next:r.evidence_hash===c.hash&&r.state==="active"?route.next:null,unresolved:route.unresolved,research:route.research,approved:false};
}
export async function getFollowupSession(token:string){const c=await context(token);return c?present(c,await read(c.id)):null;}
function withTurns(c:Context,turns:Turn[]):Evidence[]{
 return [...c.evidence,...turns.flatMap((t,i)=>t.deferred?[]:[{id:"turn:"+i,questionId:t.questionId,subKey:t.questionId===10?(t.field==="price"?"price":"channel"):"",text:t.answer,source:t.source}])];
}
export async function changeFollowupSession(token:string,body:Record<string,unknown>,visitor:Visitor){
 const c=await context(token);if(!c)return null;
 const old=await read(c.id);
 if(body.revision!==(old?.revision??0))return null;
 const start=body.action==="start",retry=body.action==="retry";
 const restart=body.action==="restart"&&!!old&&old.evidence_hash!==c.hash&&body.consent===true;
 if(start&& (old||body.consent!==true))return null;
 if(!start&&!restart&&(!old||old.evidence_hash!==c.hash))return null;
 if(retry&&old?.state!=="assessment_unavailable")return null;
 let turns:Turn[]=restart?[]:[...(old?.turns??[])];
 if(!start&&!retry&&!restart){
   if(body.action!=="answer"||old?.state!=="active")return null;
   const gap=nextFollowup(old.assessment,turns).next;
   if(!gap||body.field!==gap.field)return null;
   const deferred=body.defer===true;
   const answer=typeof body.text==="string"?body.text:"";
   if(answer.length>8000||(!deferred&&!answer.trim()))return null;
   const source=deferred?"deferred":body.source==="voice"?"voice":body.source==="voice + edited"?"voice + edited":"typed";
   turns.push({field:gap.field,questionId:gap.questionId,question:gap.question!,answer:deferred?"":answer,deferred,source});
 }
 // Existing consent is scoped to this assessment session. No model request without it.
 if(!visitor.trusted||!(await allow("followup-session:"+c.id,12,60*60*1000))||!(await allow("followup-visitor:"+visitor.id,24,60*60*1000)))return null;
 // Persist an accepted answer before calling the external provider. The same
 // existing unavailable state supports retry after a crash or timeout.
 let expected=old?.revision??0;
 if(!start&&!retry&&!restart){
  const saved=await transaction(async()=>{
   await sql("select id from sessions where id=$1 for update",[c.id]);
   const fresh=await context(token);if(!fresh||fresh.hash!==c.hash)return false;
   const snapshot={revision:expected+1,evidence_hash:c.hash,assessment:[],turns,provider:"unavailable",state:"assessment_unavailable"};
   const rows=await sql(`with changed as (update discovery_followup_sessions set revision=revision+1,assessment=\'[]\'::jsonb,turns=$3::jsonb,provider=\'unavailable\',state=\'assessment_unavailable\',updated_at=now() where session_id=$1 and revision=$2 and evidence_hash=$4 returning revision) insert into discovery_followup_snapshots(session_id,revision,snapshot) select $1,revision,$5::jsonb from changed returning revision`,[c.id,expected,JSON.stringify(turns),c.hash,JSON.stringify(snapshot)]);
   return rows.length===1;
  });
  if(!saved)return null;
  expected++;
 }
 const evidence=withTurns(c,turns);
 const {withUsageContext}=await import("./ai-usage");
 const result=await withUsageContext({engine:"ava",sessionId:c.id},()=>assessDiscoveryFollowups(evidence,undefined,assessmentCheckpoint(c.id,'client-consented',c.hash,evidence)));
 const assessment=result.gaps??[];
 const state=!result.gaps?"assessment_unavailable":nextFollowup(assessment,turns).next?"active":"review";
 const fresh=await context(token);if(!fresh||fresh.hash!==c.hash)return null;
 const snapshot={revision:expected+1,evidence_hash:c.hash,assessment,turns,provider:result.provider,state};
 // Single statement CAS + append-only snapshot, so duplicate tabs cannot overwrite a turn.
 const rows=await sql<{revision:number}>(old?
 `with changed as (update discovery_followup_sessions set revision=revision+1,assessment=$3::jsonb,turns=$4::jsonb,provider=$5,state=$6,evidence_hash=$7,updated_at=now() where session_id=$1 and revision=$2 and evidence_hash=$9 returning revision)
 insert into discovery_followup_snapshots(session_id,revision,snapshot) select $1,revision,$8::jsonb from changed returning revision`:
 `with changed as (insert into discovery_followup_sessions(session_id,revision,assessment,turns,provider,state,evidence_hash) values($1,$2,$3::jsonb,$4::jsonb,$5,$6,$7) on conflict(session_id) do nothing returning revision)
 insert into discovery_followup_snapshots(session_id,revision,snapshot) select $1,revision,$8::jsonb from changed returning revision`,
 [c.id,old?expected:1,JSON.stringify(assessment),JSON.stringify(turns),result.provider,state,c.hash,JSON.stringify(snapshot),...(old?[old.evidence_hash]:[])]);
 if(!rows.length)return null;
 return getFollowupSession(token);
}
export async function followupExport(id:string){
 const row=await read(id);if(!row)return null;const c=await context(id,true);return {...row,stale:!c||c.hash!==row.evidence_hash,approved:false};
}

 // Canonical final assessment uses the same evidence identifiers the provider saw.
 // Original and follow-up answers remain distinct, and stale conclusions never
 // enter the active handover. This is an unapproved respondent report.
 export async function finalDiscoveryAssessment(id:string){
  const c=await context(id,true);
  if(!c)return null;
  const row=await read(id);
  const fresh=!!row&&row.evidence_hash===c.hash&&row.state!=="assessment_unavailable";
  const turns=fresh?row!.turns:[];
  const gaps=fresh?row!.assessment:[];
  const history=[...c.history,...turns.map(t=>({questionId:t.questionId,subKey:t.questionId===10?(t.field==="price"?"price":"channel"):"",prompt:t.question,answer:t.answer,source:t.source}))];
  const evidence=withTurns(c,turns);
  return buildFinalAssessment(c.hash,row?.revision??0,fresh?row!.state:row&&row.evidence_hash!==c.hash?"stale":"assessment_required",c.answers,history,evidence,gaps);
 }
 export function buildFinalAssessment(revision:string,assessmentRevision:number,status:string,answers:SavedAnswer[],history:Followup[],evidence:Evidence[],gaps:Gap[]){
  const fresh=(status==="review"||status==="active")&&gaps.length===Object.keys(TOPICS).length;
  const fields=fieldReadiness(answers,history,fresh?gaps:[],fresh,evidence);
  const deliverables=readinessSummary(fields);
  const unresolved=fresh?gaps.filter(g=>g.owner==="client"&&["partial","unclear","unknown","contradictory"].includes(g.status)):[];
  return {schemaVersion:"discovery.final.v1",evidenceRevision:revision,assessmentRevision,status:fresh?status:status==="stale"?"stale":"assessment_required",fields,deliverables,evidence,unresolved,research:fresh?gaps.filter(g=>g.owner==="research"):[],requiresHumanReview:true,approved:false as const};
 }
