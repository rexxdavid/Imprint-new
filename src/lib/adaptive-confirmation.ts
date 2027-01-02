import type {SavedAnswer,Followup} from "./adapt";
// Conservative, deterministic cues change wording only. They cannot resolve a field,
// create an answer, or override explicit scope. Full semantic routing remains separate.
export function priorAudienceCue(answers:SavedAnswer[],history:Followup[]):boolean {
 const rows=[...answers,...history].filter(r=>r.questionId<6&&r.source!=="deferred");
 return rows.some(r=>/\b(?:our (?:main|ideal|target) (?:customers?|audience|buyers?) (?:are|is)|we (?:mainly |primarily )?(?:sell to|serve|target))\s+\S/i.test(r.answer)
 && !/\b(?:not|never|used to|might|maybe|unsure|don't|do not|plan to|hope to|if)\b/i.test(r.answer));
}
export function adaptiveAudienceAsk(answers:SavedAnswer[],history:Followup[]):string|null {
 return priorAudienceCue(answers,history)?"You mentioned your customers earlier. Who should we focus on first?":null;
}

// Explicit respondent routing instructions, not inferred sufficiency.
// Only optional personal/naming topics may be omitted this way.
const optionalTopics:Record<number,string>={3:"founder (?:story|background)",4:"origin story",16:"name (?:ideas|candidates)",18:"(?:heritage|roots) (?:question|story)"};
export function explicitOptionalSkip(questionId:number,answers:SavedAnswer[],history:Followup[]):string|null{
 const topic=optionalTopics[questionId];
 if(!topic)return null;
 const rows=[...answers,...history].filter(r=>r.questionId<questionId&&r.source!=="deferred");
 const exact=new RegExp("^(?:please skip|i prefer to skip|i do not want to discuss) (?:the |my )?(?:"+topic+")[.!]?$","i");
 const irrelevant=new RegExp("^(?:the |my )?(?:"+topic+") (?:is not applicable|does not apply to (?:us|my business|our business))[.!]?$","i");
 // A later substantive response could revise the preference. Only use the
 // latest earlier response; no historical keyword or model-only exemption.
 const latest=rows.at(-1);
 return latest&&(exact.test(latest.answer.trim())||irrelevant.test(latest.answer.trim()))?"Client explicitly requested omission or confirmed non-applicability of this optional topic.":null;
}
