import type {SavedAnswer, Followup, Prompt} from "./adapt";
import {TOPICS,validateAssessment,validateClaimSpans, type Evidence, type Gap} from "./followup";

export function interviewEvidence(answers:SavedAnswer[],followups:Followup[]):Evidence[]{
 const base=answers.filter(a=>a.source!=="deferred"&&a.answer.trim()).map(a=>({id:"answer:"+a.questionId+":"+a.subKey,questionId:a.questionId,subKey:a.subKey,text:a.answer,source:a.source}));
 return [...base,...followups.flatMap((f,i)=>f.source==="deferred"||!f.answer.trim()?[]:[{id:"follow:"+i,questionId:f.questionId,subKey:f.subKey,text:f.answer,source:f.source??"typed"}])];
}
// Reserve the final question for material contradictions; never exceed six.
export function liveQuestionAllowed(count:number,status:string):boolean{
 return count<6&&(count<5||status==="contradictory");
}
const normalize=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
const declined=(text:string)=>/^(not sure( yet)?|unsure|i (don['’]t|do not) know|skip|no idea|prefer not to answer|i (would rather not|don['’]t want to|do not want to) (say|answer|share)( (that|this))?|none|n\/?a)[.!]?$/i.test(text.trim());
const samePart=(q:number,sub:string,otherQ:number,otherSub:string)=>q===otherQ&&(q!==10||sub===otherSub);
const fieldPart=(field:string)=>field==="price"?"price":field==="channels"?"channel":"";

// Conservative first release: only clarify the just-answered question; never jump into future topics.
export function selectInterviewGap(raw:unknown,evidence:Evidence[],current:SavedAnswer,history:Followup[]):Gap|null{
 const gaps=validateAssessment(raw,evidence);
 if(!gaps||current.source==="deferred"||!current.answer.trim()||declined(current.answer))return null;
 if(history.length>=6||history.filter(f=>samePart(current.questionId,current.subKey,f.questionId,f.subKey)).length>=2||history.some(f=>samePart(current.questionId,current.subKey,f.questionId,f.subKey)&&(f.source==="deferred"||declined(f.answer))))return null;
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
 if(current.source==="deferred"||!text||declined(text))return null;
 const prior=history.filter(f=>samePart(current.questionId,current.subKey,f.questionId,f.subKey));
 if(history.length>=6||prior.length>=2||prior.some(f=>f.source==="deferred"||declined(f.answer)))return null;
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


// Validate a compact live decision independently of the comprehensive report.
function oneQuestion(value:unknown) {
 if(typeof value!=="string" || !value.trim() || /[\r\n]/.test(value))return null;
 const clean=value.trim();
 const question=/[?？]$/.test(clean)?clean:clean+"?";
 return question.length<=220 && question.split(/\s+/).length<=25 && /^[^?？]+[?？]$/.test(question) ? question : null;
}

export function liveDecisionGap(raw:unknown,evidence:Evidence[],current:SavedAnswer,history:Followup[],currentId:string):Gap|null{
 if(!raw||typeof raw!=="object"||current.source==="deferred")return null;
 const latest=evidence.find(e=>e.id===currentId);
 if(!latest||!samePart(current.questionId,current.subKey,latest.questionId,latest.subKey)||!latest.text.trim()||declined(latest.text))return null;
 const g=(raw as {gap?:unknown}).gap;
 if(!g||typeof g!=="object")return null;
 const {field,status,evidenceIds,question,claims}=g as Partial<Gap>;
 if(typeof field!=="string"||!Object.hasOwn(TOPICS,field)||field==="competitors"||!status||!["partial","unclear","unknown","contradictory"].includes(status))return null;
 const q=TOPICS[field as keyof typeof TOPICS];
 if(!liveQuestionAllowed(history.length,status))return null;
 if(!Array.isArray(evidenceIds)||!evidenceIds.includes(currentId)||new Set(evidenceIds).size!==evidenceIds.length||evidenceIds.some(id=>!evidence.some(e=>e.id===id)))return null;
 const spans=claims===undefined?[]:validateClaimSpans(claims,evidence,evidenceIds);
 if(!spans)return null;
 if(status==="contradictory"&&spans.length&&new Set(spans.map(c=>c.evidenceId)).size<2)return null;
 if(status==="contradictory"&&(evidenceIds.length<2||!evidenceIds.some(id=>id!==currentId&&evidence.some(e=>e.id===id&&samePart(q,fieldPart(field),e.questionId,e.subKey)))))return null;
 if(q===10&&current.questionId===10&&status!=="contradictory"&&current.subKey!==fieldPart(field))return null;
 if(q!==current.questionId&&(status!=="contradictory"||!evidence.some(e=>e.questionId===q&&e.id!==currentId)))return null;
 if(evidence.some(e=>samePart(q,fieldPart(field),e.questionId,e.subKey)&&declined(e.text))||history.filter(f=>samePart(q,fieldPart(field),f.questionId,f.subKey)).length>=2||history.some(f=>(samePart(q,fieldPart(field),f.questionId,f.subKey)||samePart(current.questionId,current.subKey,f.questionId,f.subKey))&&(f.source==="deferred"||declined(f.answer))))return null;
 const asked=oneQuestion(question);
 if(!asked)return null;
 if([current.presentedAsk,...history.map(f=>f.prompt)].some(p=>normalize(p)===normalize(asked)))return null;
 // Attribute clarification to the actual field, not the question that triggered it.
 return {field,questionId:q,status,evidenceIds:[...evidenceIds],claims:spans,reason:"Live clarification proposal",owner:"client",priority:1,blocking:status==="contradictory",question:asked};
}

// Validate every provider attempt before allowing fallback to stop. This verifies
// structure and evidence linkage, not semantic entailment or strategic sufficiency.
export function validateLiveDecisionShape(raw:unknown,evidence:Evidence[],currentId:string,asked:string[]):boolean{
 if(!raw||typeof raw!=="object"||Array.isArray(raw)||!Object.hasOwn(raw,"gap"))return false;
 const latest=evidence.find(e=>e.id===currentId);
 if(!latest||!latest.text.trim())return false;
 const g=(raw as {gap:unknown}).gap;
 if(g===null)return true;
 if(!g||typeof g!=="object"||Array.isArray(g)||declined(latest.text))return false;
 const {field,status,evidenceIds,question}=g as Partial<Gap>;
 if(typeof field!=="string"||!Object.hasOwn(TOPICS,field)||field==="competitors"||!status||!["partial","unclear","unknown","contradictory"].includes(status))return false;
 if(!Array.isArray(evidenceIds)||!evidenceIds.includes(currentId)||new Set(evidenceIds).size!==evidenceIds.length||evidenceIds.some(id=>typeof id!=="string"||!evidence.some(e=>e.id===id)))return false;
 const q=TOPICS[field as keyof typeof TOPICS];
 const spans=(g as Partial<Gap>).claims;
 if(spans!==undefined&&!validateClaimSpans(spans,evidence,evidenceIds))return false;
 if(status==="contradictory"&&!evidenceIds.some(id=>id!==currentId&&evidence.some(e=>e.id===id&&samePart(q,fieldPart(field),e.questionId,e.subKey))))return false;
 if(q!==latest.questionId&&status!=="contradictory")return false;
 if(q===10&&latest.questionId===10&&status!=="contradictory"&&latest.subKey!==(field==="price"?"price":"channel"))return false;
 const single=oneQuestion(question);
 return !!single && !asked.some(p=>normalize(p)===normalize(single));
}
