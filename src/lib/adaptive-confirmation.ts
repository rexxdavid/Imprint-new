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
