import {sql} from "./db";
import {validateConfirmation,type Confirmation} from "./semantic-confirmation";
import type {Prompt} from "./adapt";
import {liveEvidenceRecord,sourceBindings} from "./live-evidence-record";
import {fieldReadiness,readinessSummary} from "./evidence-readiness";
import {sha256} from "./http";
import {interviewEvidence,selectInterviewGap,liveDecisionGap} from "./interview-intelligence";
import type {SavedAnswer,Followup} from "./adapt";
import {validateAssessment,type Gap} from "./followup";

export type PendingQuestion={questionId:number;subKey:string;gap:Gap;confirmation?:Confirmation};
export type InterviewState={revision:number;evidence_hash:string;pending:PendingQuestion|null;assessment:Gap[]};
export function evidenceHash(answers:SavedAnswer[],followups:Followup[]){
 return sha256(JSON.stringify([answers.map(({questionId,subKey,answer,source,presentedAsk})=>({questionId,subKey,answer,source,presentedAsk})),followups.map(({questionId,subKey,prompt,answer,source})=>({questionId,subKey,prompt,answer,source}))]));
}
export async function readInterviewState(id:string):Promise<InterviewState|null>{
 return (await sql<InterviewState>("select revision,evidence_hash,pending,assessment from discovery_interview_state where session_id=$1",[id]))[0]??null;
}
export function pendingFor(state:InterviewState|null,answers:SavedAnswer[],followups:Followup[]):PendingQuestion|null{
 if(!state||state.evidence_hash!==evidenceHash(answers,followups))return null;
 return state.pending;
}
// Atomic proposal replacement; stale model responses cannot overwrite a newer revision.
// Callers must separately authenticate the session and verify live evidence before invoking.
export async function saveInterviewProposal(id:string,expected:number,answers:SavedAnswer[],followups:Followup[],current:SavedAnswer,raw:unknown){
 const evidence=interviewEvidence(answers,followups);
 const gaps=validateAssessment(raw,evidence);
 if(!gaps)return false;
 const gap=selectInterviewGap(raw,evidence,current,followups);
 const pending=gap?{questionId:current.questionId,subKey:current.subKey,gap}:null;
 const hash=evidenceHash(answers,followups);
 const changed=await sql("insert into discovery_interview_state(session_id,revision,evidence_hash,pending,assessment) select $1,1,$3,$4::jsonb,$5::jsonb where $2=0 or exists(select 1 from discovery_interview_state where session_id=$1 and revision=$2) on conflict(session_id) do update set revision=discovery_interview_state.revision+1,evidence_hash=excluded.evidence_hash,pending=excluded.pending,assessment=excluded.assessment,updated_at=now() where discovery_interview_state.revision=$2 returning revision",[id,expected,hash,JSON.stringify(pending),JSON.stringify(gaps)]);
 return changed.length===1;
}
export async function claimInterviewRevision(id:string,revision:number):Promise<boolean>{
 const rows=await sql("insert into discovery_interview_receipts(session_id,revision) select $1,$2 where exists(select 1 from discovery_interview_state where session_id=$1 and revision=$2) on conflict do nothing returning revision",[id,revision]);
 return rows.length===1;
}

// Consume a pending question and append its answer in one SQL statement.
// Caller supplies the authenticated session id and the exact state and history it displayed.
export async function consumeInterviewQuestion(id:string,state:InterviewState,answers:SavedAnswer[],history:Followup[],body:Record<string,unknown>):Promise<boolean>{
 const pending=pendingFor(state,answers,history);
 if(!pending||pending.confirmation||!pending.gap.question||body.revision!==state.revision||body.questionId!==pending.questionId||body.subKey!==pending.subKey)return false;
 const deferred=body.defer===true;
 const answer=typeof body.text==="string"?body.text:"";
 if(answer.length>8000||(!deferred&&!answer.trim()))return false;
 const source=deferred?"deferred":body.source==="voice"?"voice":body.source==="voice + edited"?"voice + edited":"typed";
 const turn:Followup={questionId:pending.questionId,subKey:pending.subKey,prompt:pending.gap.question,answer:deferred?"":answer,source,rawTranscript:source.includes("voice")&&typeof body.rawTranscript==="string"?body.rawTranscript.slice(0,8000):"",evidenceProposal:pending.gap,evidenceBindings:sourceBindings(interviewEvidence(answers,history),pending.gap.evidenceIds)};
 const next=[...history,turn];
 const rows=await sql(`with consumed as (
 update discovery_interview_state set revision=revision+1,pending=null,evidence_hash=$4,assessment='[]'::jsonb,updated_at=now()
 where session_id=$1 and revision=$2 and evidence_hash=$3 and pending is not null
 and exists(select 1 from sessions where id=$1 and followups=$5::jsonb)
 returning session_id
 ), saved as (
 update sessions set followups=$6::jsonb,updated_at=now()
 where id in (select session_id from consumed) returning id
 ) insert into discovery_interview_receipts(session_id,revision)
 select id,$2 from saved returning revision`,[id,state.revision,state.evidence_hash,evidenceHash(answers,next),JSON.stringify(history),JSON.stringify(next)]);
 return rows.length===1;
}

export function discoveryHandover(state:InterviewState|null,answers:SavedAnswer[],history:Followup[]){
 const fresh=!!state&&state.evidence_hash===evidenceHash(answers,history);
 const gaps=fresh?state!.assessment:[];
 const fields=fieldReadiness(answers,history,gaps,fresh);
 return {schemaVersion:"discovery.v1",evidenceRevision:evidenceHash(answers,history),fields,liveEvidence:liveEvidenceRecord(answers,history),deliverables:readinessSummary(fields),status:!state?"not_assessed":!fresh?"stale":gaps.length?"assessed":"assessment_required",
 research:gaps.filter(g=>g.owner==="research").map(g=>({field:g.field,questionId:g.questionId,note:g.reason,evidenceIds:g.evidenceIds,priority:g.priority})),
 unresolved:gaps.filter(g=>g.owner==="client"&&["partial","unclear","contradictory","unknown"].includes(g.status)),
 needsConsultant:!fresh||!gaps.length||gaps.some(g=>g.blocking),approved:false as const};
}


// A live decision is not a comprehensive assessment: keep assessment empty.
export async function saveLiveInterviewProposal(id:string,expected:number,answers:SavedAnswer[],followups:Followup[],current:SavedAnswer,raw:unknown,currentId:string,consentRevision:number,nextQuestion?:Prompt){
 if(!raw||typeof raw!=="object"||!Object.hasOwn(raw,"gap"))return false;
 const gap=liveDecisionGap(raw,interviewEvidence(answers,followups),current,followups,currentId);
 if((raw as {gap:unknown}).gap!==null&&!gap)return false;
 const c=nextQuestion&&followups.length<5?validateConfirmation((raw as {confirmation?:unknown}).confirmation,interviewEvidence(answers,followups),nextQuestion,[...answers.map(a=>a.presentedAsk),...followups.map(f=>f.prompt)]):null;
 const pending=gap?{questionId:gap.questionId,subKey:gap.questionId===10?(gap.field==="price"?"price":"channel"):"",gap}:c?{questionId:c.questionId,subKey:c.subKey,confirmation:c,gap:{field:c.field,questionId:c.questionId,status:"unclear",evidenceIds:c.claims.map(s=>s.evidenceId),claims:c.claims,reason:"Proposed contextual confirmation",owner:"client",priority:1,blocking:false,question:c.question}}:null;
 const hash=evidenceHash(answers,followups);
 const changed=await sql("insert into discovery_interview_state(session_id,revision,evidence_hash,pending,assessment) select $1,1,$3,$4::jsonb,'[]'::jsonb where exists(select 1 from sessions where id=$1 and semantic_consent=true and semantic_consent_revision=$5) and ($2=0 or exists(select 1 from discovery_interview_state where session_id=$1 and revision=$2)) on conflict(session_id) do update set revision=discovery_interview_state.revision+1,evidence_hash=excluded.evidence_hash,pending=excluded.pending,assessment=excluded.assessment,updated_at=now() where discovery_interview_state.revision=$2 and exists(select 1 from sessions where id=$1 and semantic_consent=true and semantic_consent_revision=$5) returning revision",[id,expected,hash,JSON.stringify(pending),consentRevision]);
 return changed.length===1;
}
