import type {Evidence,ClaimSpan} from "./followup";
import {validateClaimSpans,TOPICS} from "./followup";
import type {Prompt} from "./adapt";
export type Confirmation={field:string;questionId:number;subKey:string;claims:ClaimSpan[];question:string;action?:"confirm_covered"|"clarify"|"confirm_not_applicable"};
const norm=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
// Confirmation replaces the wording of the next unanswered question only.
// Never treat model interpretation, citation membership or affirmative polarity
// as independently established sufficiency.
export function validateConfirmation(raw:unknown,evidence:Evidence[],next:Pick<Prompt,"phase"|"questionId"|"subKey"|"input">,asked:string[]):Confirmation|null{
 if(next.phase!=="question"||next.input!=="text"||next.questionId===1||next.questionId>=15||!raw||typeof raw!=="object")return null;
 const c=raw as Partial<Confirmation>;
 if(typeof c.field!=="string"||!Object.hasOwn(TOPICS,c.field)||TOPICS[c.field as keyof typeof TOPICS]!==next.questionId||c.questionId!==next.questionId||c.subKey!==next.subKey)return null;
 if(next.questionId===10&&c.field!==(next.subKey==="price"?"price":"channels"))return null;
 if(!Array.isArray(c.claims)||!c.claims.length)return null;
 const ids=[...new Set(c.claims.map(x=>x?.evidenceId))];
 const spans=validateClaimSpans(c.claims,evidence,ids);
 if(!spans||!spans.length||spans.some(s=>s.polarity!=="affirmed"||!evidence.some(e=>e.id===s.evidenceId&&e.questionId<next.questionId&&e.source!=="deferred")))return null;
 if(typeof c.question!=="string"||!c.question.trim().endsWith("?")||c.question.length>220||c.question.trim().split(/\s+/).length>30||(c.question.match(/\?/g)||[]).length!==1||asked.some(q=>norm(q)===norm(c.question!)))return null;
 const action=c.action==="confirm_covered"?"confirm_covered":c.action==="confirm_not_applicable"?"confirm_not_applicable":"clarify";
 // Yes/no confirmation is limited to one complete excerpt and single-field topics.
 const distinctPart=next.questionId===10&&["price","channel"].includes(next.subKey);
 if(action!=="clarify"&&(spans.length!==1||(!distinctPart&&Object.values(TOPICS).filter(q=>q===next.questionId).length!==1)||spans[0].quote.length>160||!["current","unspecified"].includes(spans[0].temporal)))return null;
 // Applicability confirmation is restricted to optional personal-history fields.
 if(action==="confirm_not_applicable"&&![3,4].includes(next.questionId)&&!(next.questionId===10&&next.subKey==="price"))return null;
 return {field:c.field,questionId:c.questionId,subKey:c.subKey,claims:spans,question:c.question.trim(),action};
}
export function applyConfirmation(base:Prompt,c:Confirmation):Prompt{
 if(base.phase!=="question"||base.questionId!==c.questionId||base.subKey!==c.subKey||base.input!=="text")return base;
 // The quote is immutable evidence. Punctuate only the surrounding sentence.
 const quote=c.claims[0]?.quote ?? "";
 const intro=`You said “${quote}”${/[.!?…]$/u.test(quote.trimEnd())?"":"."}`;
 const ask=c.action==="confirm_covered"
   ? `${intro} Is that your complete answer to this topic, or would you change anything?`
   : c.action==="confirm_not_applicable"
     ? `${intro} Can you confirm this topic does not apply? If it does, answer: ${base.ask}`
     : c.question;
 return {...base,lead:"",ask,spoken:ask,steps:[{say:ask}]};
}

// Only an explicit affirmative answer to a revision-bound confirmation may
// reuse the source text. All other responses retain their original meaning.
export function confirmedAnswer(c:Confirmation,text:string):string|null{
 if((c.action!=="confirm_covered"&&c.action!=="confirm_not_applicable")||c.claims.length!==1)return null;
 if(c.action==="confirm_not_applicable"&&/^(not applicable|does not apply|n\/a)[.!]?$/i.test(text.trim()))return "Not applicable";
 return /^(yes|yes,? (that is|that's) (correct|right|complete)|correct|exactly|that is correct|that's correct)[.!]?$/i.test(text.trim())?(c.action==="confirm_not_applicable"?"Not applicable":c.claims[0].quote):null;
}

export function needsOriginalQuestion(c:Confirmation,text:string):boolean{
 if(c.action!=="confirm_covered"&&c.action!=="confirm_not_applicable")return false;
 if(confirmedAnswer(c,text)!==null)return false;
 // Short replies that reject or fail to resolve the proposal must not advance.
 return text.trim().split(/\s+/).length<=4 || /^(?:no\b|not quite\b|actually no\b|i disagree\b|that is wrong\b|that's wrong\b)/i.test(text.trim());
}
