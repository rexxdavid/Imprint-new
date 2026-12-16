import {assessDiscoveryFollowups} from "./llm";
import {followupEvidence,type Evidence} from "./followup";
import type {SavedAnswer} from "./adapt";
import {randomBytes} from "node:crypto";
import {sql} from "./db";
import {sha256} from "./http";
import {TOPICS} from "./followup";
type Question={field:string;question:string};
type Turn=Question&{answer:string;deferred:boolean;source:string};
export function validateQuestions(raw:unknown):Question[]|null{
 if(!Array.isArray(raw)||raw.length<1||raw.length>6)return null;
 const seen=new Set<string>();const out:Question[]=[];
 for(const q of raw){if(!q||typeof q.field!=="string"||!Object.hasOwn(TOPICS,q.field)||q.field==="competitors"||seen.has(q.field)||typeof q.question!=="string"||!q.question.trim()||q.question.length>450)return null;seen.add(q.field);out.push({field:q.field,question:q.question.trim()});}return out;
}
async function sourceHash(id:string){
 const [s]=await sql<{phase:string;brand_status:unknown;followups:unknown;identity_notes:string;scope_notes:string;creative_freedom:string}>("select phase,brand_status,followups,identity_notes,scope_notes,creative_freedom from sessions where id=$1",[id]);
 if(!s||s.phase!=="review")return null;
 const answers=await sql("select question_id,sub_key,answer,source from answers where session_id=$1 order by question_id,sub_key",[id]);
 return sha256(JSON.stringify([s,answers]));
}
export async function createContinuation(id:string,raw:unknown,expectedHash?:unknown){
 const questions=validateQuestions(raw),hash=await sourceHash(id);
 if(!questions||!hash||(expectedHash!==undefined&&expectedHash!==hash))return null;
 const code=randomBytes(32).toString("hex");
 // Never overwrite a previous invitation or its submitted evidence.
 const rows=await sql("insert into discovery_continuations(session_id,code_hash,expires_at,questions,evidence_hash) values($1,$2,now()+interval '7 days',$3::jsonb,$4) on conflict(session_id) do nothing returning session_id",[id,sha256(code),JSON.stringify(questions),hash]);
 return rows.length?{path:"/followup#"+code}:null;
}
export async function claimContinuation(code:string){
 if(!/^[a-f0-9]{64}$/.test(code))return null;
 const token=randomBytes(32).toString("hex");
 const rows=await sql("update discovery_continuations set claimed_at=now(),access_hash=$2,access_expires_at=now()+interval '30 days' where code_hash=$1 and claimed_at is null and expires_at>now() returning session_id",[sha256(code),sha256(token)]);
 return rows.length?token:null;
}
type Row={session_id:string;questions:Question[];turns:Turn[];revision:number;evidence_hash:string};
async function authorized(token:string){
 if(!/^[a-f0-9]{64}$/.test(token))return null;
 return (await sql<Row>("select session_id,questions,turns,revision,evidence_hash from discovery_continuations where access_hash=$1 and access_expires_at>now()",[sha256(token)]))[0]??null;
}
async function view(r:Row){
 const stale=await sourceHash(r.session_id)!==r.evidence_hash;
 return {revision:r.revision,turns:r.turns,next:stale?null:r.questions[r.turns.length]??null,state:stale?"stale":r.turns.length>=r.questions.length?"review":"active",total:r.questions.length,approved:false};
}
export async function getContinuation(token:string){const r=await authorized(token);return r?view(r):null;}
export async function answerContinuation(token:string,body:Record<string,unknown>){
 const r=await authorized(token);if(!r||body.revision!==r.revision)return null;
 const v=await view(r),q=v.next;if(!q||body.field!==q.field)return null;
 const deferred=body.defer===true,answer=typeof body.text==="string"?body.text:"";
 if(answer.length>8000||(!deferred&&!answer.trim()))return null;
 const turn={...q,answer:deferred?"":answer,deferred,source:deferred?"deferred":body.source==="voice"?"voice":body.source==="voice + edited"?"voice + edited":"typed"};
 const rows=await sql("update discovery_continuations set turns=turns || $3::jsonb,revision=revision+1 where session_id=$1 and revision=$2 and access_hash=$4 and access_expires_at>now() returning session_id",[r.session_id,r.revision,JSON.stringify([turn]),sha256(token)]);
 return rows.length?getContinuation(token):null;
}
export async function continuationRecord(id:string){
 const [r]=await sql("select questions,turns,revision,created_at,claimed_at,expires_at,access_expires_at from discovery_continuations where session_id=$1",[id]);return r??null;
}

export async function proposeContinuation(id:string){
 const hash=await sourceHash(id);if(!hash)return null;
 const rows=await sql<SavedAnswer>('select question_id as "questionId",sub_key as "subKey",answer,source,presented_lead as "presentedLead",presented_ask as "presentedAsk" from answers where session_id=$1 order by question_id,sub_key',[id]);
 const evidence:Evidence[]=followupEvidence(rows);
 const [prior]=await sql<{followups:{questionId:number;subKey:string;answer:string;source?:string}[]}>("select followups from sessions where id=$1",[id]);
 for(const [i,f] of (prior?.followups??[]).entries())if(f.answer.trim()&&f.source!=="deferred")evidence.push({id:"prior:"+i,questionId:f.questionId,subKey:f.subKey,text:f.answer,source:f.source??"typed"});
 const result=await assessDiscoveryFollowups(evidence);
 if(await sourceHash(id)!==hash)return null;
 return {gaps:result.gaps,provider:result.provider,evidenceHash:hash,approved:false};
}
export async function revokeContinuation(id:string){
 await sql("update discovery_continuations set expires_at=now(),access_expires_at=now() where session_id=$1",[id]);
 return continuationRecord(id);
}
