import type {SavedAnswer, Followup, Prompt} from "./adapt";
import {TOPICS,validateAssessment, type Evidence, type Gap} from "./followup";

export function interviewEvidence(answers:SavedAnswer[],followups:Followup[]):Evidence[]{
 const base=answers.filter(a=>a.source!=="deferred"&&a.answer.trim()).map(a=>({id:"answer:"+a.questionId+":"+a.subKey,questionId:a.questionId,subKey:a.subKey,text:a.answer,source:a.source}));
 return [...base,...followups.flatMap((f,i)=>f.source==="deferred"||!f.answer.trim()?[]:[{id:"follow:"+i,questionId:f.questionId,subKey:f.subKey,text:f.answer,source:f.source??"typed"}])];
}
const normalize=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
// Conservative first release: only clarify the just-answered question; never jump into future topics.
export function selectInterviewGap(raw:unknown,evidence:Evidence[],current:SavedAnswer,history:Followup[]):Gap|null{
 const gaps=validateAssessment(raw,evidence);
 if(!gaps||current.source==="deferred"||!current.answer.trim()||/^(not sure( yet)?|unsure|i (don't|do not) know|skip|no idea|prefer not to answer)[.!]?$/i.test(current.answer.trim()))return null;
 if(history.length>=6||history.filter(f=>f.questionId===current.questionId).length>=2||history.some(f=>f.questionId===current.questionId&&f.source==="deferred"))return null;
 const id="answer:"+current.questionId+":"+current.subKey;
 const asked=new Set([...history.map(f=>normalize(f.prompt)),normalize(current.presentedAsk)]);
 return gaps.filter(g=>g.questionId===current.questionId&&g.owner==="client"&&g.question&&g.evidenceIds.includes(id)&&!asked.has(normalize(g.question))&&["partial","unclear","contradictory","unknown"].includes(g.status))
 .sort((a,b)=>Number(b.blocking)-Number(a.blocking)||a.priority-b.priority||a.field.localeCompare(b.field))[0]??null;
}
export function interviewPrompt(base:Prompt,gap:Gap,subKey:string):Prompt{
 if(!gap.question||!Object.hasOwn(TOPICS,gap.field))return base;
 const ask=gap.question;
 return {...base,phase:"followup",questionId:gap.questionId,subKey,lead:"",ask,spoken:ask,steps:[{say:ask}],input:"text",choices:null,guide:null,hint:"",aside:"",playIntro:false,placeholder:"Your answer"};
}

// Offline, deliberately narrow clarification policy. No inference of client facts or external calls.
// The accepted answer and persisted follow-up history are the source of truth on every reload.
export function localInterviewClarification(current:SavedAnswer,answers:SavedAnswer[],history:Followup[]):string|null{
 const text=current.answer.trim();
 if(current.source==="deferred"||!text||/^(not sure( yet)?|unsure|i (don't|do not) know|skip|no idea|prefer not to answer|none|n\/?a)[.!]?$/i.test(text))return null;
 const prior=history.filter(f=>f.questionId===current.questionId);
 if(history.length>=6||prior.length>=2||prior.some(f=>f.source==="deferred"||/^(not sure|i don't know|skip|prefer not to answer)/i.test(f.answer.trim())))return null;
 const combined=[text,...prior.map(f=>f.answer)].join(" ");
 const other=answers.filter(a=>a.questionId!==current.questionId&&a.source!=="deferred").map(a=>a.answer).join(" ");
 let question:string|null=null;
 if(current.questionId===6&&/^(everyone|anyone|everybody|all people|all ages|people|customers)[.!]?$/i.test(combined.trim())&&!/\b(our (main|ideal|target) (customer|audience)|we target|we serve primarily)\b/i.test(other))
   question="Who is most likely to buy from you first, even if your brand could eventually serve everyone?";
 if(current.questionId===8&&/^(quality|good quality|better quality|unique|different|the best)[.!]?$/i.test(combined.trim()))
   question="What would a customer actually notice that makes your offer different?";
 if(current.questionId===14&&/^(grow|growth|expand|success|be successful)[.!]?$/i.test(combined.trim()))
   question="What would growth look like for your business in practical terms?";
 if(!question||[current.presentedAsk,...history.map(f=>f.prompt)].some(q=>normalize(q)===normalize(question!)))return null;
 return question;
}
