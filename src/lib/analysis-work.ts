import {sql} from "./db";
import {sha256} from "./http";
import type {SavedAnswer} from "./adapt";
export type Work={question_id:number;sub_key:string;evidence_key:string;state:string;attempts:number};
export function answerWorkKey(a:SavedAnswer){return sha256([String(a.questionId),a.subKey,a.answer,a.source,a.presentedAsk].map(v=>Buffer.byteLength(v,"utf8")+":"+v).join(""));}
// No answer text is duplicated in this ledger. The current accepted answer is reloaded before use.
export async function enqueueAnalysis(id:string,a:SavedAnswer){
 if(a.source==="deferred"||!a.answer.trim())return;
 await sql(`insert into discovery_analysis_work(session_id,question_id,sub_key,evidence_key,state)
 select id,$2,$3,$4,'pending' from sessions where id=$1 and semantic_consent=true
 on conflict do nothing`,[id,a.questionId,a.subKey,answerWorkKey(a)]);
}
export async function readAnalysisWork(id:string):Promise<Work[]>{
 await sql("update discovery_analysis_work set state='unavailable',lease_until=null,updated_at=now() where session_id=$1 and state='running' and attempts>=2 and lease_until<=now()",[id]);
 return sql<Work>("select question_id,sub_key,evidence_key,state,attempts from discovery_analysis_work where session_id=$1 order by question_id,case sub_key when 'price' then 0 when 'channel' then 1 else 2 end,updated_at",[id]);
}
export async function claimAnalysis(id:string,w:Work){
 const rows=await sql<{attempts:number}>(`update discovery_analysis_work set state='running',attempts=attempts+1,lease_until=now()+interval '30 seconds',updated_at=now()
 where session_id=$1 and question_id=$2 and sub_key=$3 and evidence_key=$4 and attempts<2
 and (state='pending' or (state='running' and lease_until<now()))
 and exists(select 1 from sessions where id=$1 and semantic_consent=true) returning attempts`,[id,w.question_id,w.sub_key,w.evidence_key]);
 return rows[0]?.attempts??null;
}
export async function finishAnalysis(id:string,w:Work,attempt:number,state:"complete"|"unavailable"|"cancelled"|"pending"){
 await sql("update discovery_analysis_work set state=$6,lease_until=null,updated_at=now() where session_id=$1 and question_id=$2 and sub_key=$3 and evidence_key=$4 and attempts=$5 and state='running'",[id,w.question_id,w.sub_key,w.evidence_key,attempt,state]);
}
export async function cancelAnalysis(id:string){
 await sql("update discovery_analysis_work set state='cancelled',lease_until=null,updated_at=now() where session_id=$1 and state in ('pending','running','unavailable')",[id]);
}
