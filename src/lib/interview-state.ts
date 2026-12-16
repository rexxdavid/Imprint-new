import {sql} from "./db";
import {sha256} from "./http";
import {interviewEvidence,selectInterviewGap} from "./interview-intelligence";
import type {SavedAnswer,Followup} from "./adapt";
import {validateAssessment,type Gap} from "./followup";

export type PendingQuestion={questionId:number;subKey:string;gap:Gap};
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
