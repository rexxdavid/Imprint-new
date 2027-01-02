import {
  declinedClosingAnswer, finalizeReviewedAva, initialMemory, reviewAvaEvidence, spellingReview,
  validReviewedAnswer, validateTopUp, type AvaMemory, type AvaTurn,
} from "./ava-supervisor";
import {closingReadiness} from "./ava-closing-review";
import {currentOffers,rangeMatchesOffers} from "./product-range";
import {refinedBrief} from "./ava-refinement";
import {currentExcerpt,uncertainValue,vagueAnswer,resolveLaunch} from "./ava-current";
import {restrictedUse} from "./ava-publication";
import {exampleEcho,exampleClaim} from "./ava-examples";

// The active transcript is the text the founder reviewed. Prior wording is
// retained for the transcript and admin only, never as new briefing evidence.
export type ReviewState={
  checked:boolean;
  previous:{turn:number;answer:string;replaces:string[]}[];
  passed:string[];
};
type Edit={turn:number;answer:string};

const essential=["offer","audience","need","difference"];
const questions:Record<string,string>={
  offer:"What can people buy or book with you?",
  audience:"Who do you picture buying from you?",
  need:"What do they find hard about buying something like this?",
  difference:"What do you do that would make someone come back?",
};

// Recheck the original cited span, including its qualifications, against this
// turn. Never copy an assessment from a different answer, even on a repeat.
function existing(t:AvaTurn) {
  if(t.reviewRequired)return [];
  return t.assessment.flatMap(row=>{
    const e=row.evidence.find(x=>x.turn===t.id);
    const extracted=t.extractions?.find(x=>x.field===row.field&&x.turn===t.id);
    if(extracted?.value&&e?.quote===extracted.value)return [{
      field:row.field,status:row.status,quote:extracted.quote,intent:extracted.intent,value:extracted.value,
    }];
    if(e)return [{field:row.field,status:row.status,quote:e.quote}];
    return [];
  });
}

// Prefer clear, standalone answers to their own question. A free association,
// a guess, a fragment from Ava's example or a business description by itself
// cannot prove a benefit or a distinct advantage.
function directAnswer(t:AvaTurn) {
  const field=t.focus;
  const quote=currentExcerpt(field,t.answer,true);
  if(!quote||!t.answer.includes(quote)||/\b(?:instead of|rather than|no longer|not )/i.test(t.answer))return [];
  if(!validReviewedAnswer(quote)||quote.length>180||declinedClosingAnswer(quote)||uncertainValue(quote)||
    vagueAnswer(field,quote)||exampleEcho(t.question,quote)||exampleClaim(t.question,quote)||
    /[?？]|\b(?:no|never|not|don't|don’t|might|maybe|if|unsure|instead|or|private|confidential|example|used to|will|plan to|hope to)\b/i.test(quote))return [];
  const patterns:Record<string,RegExp>={
    offer:/^(?:i|we) (?:sell|make|offer|repair|bake|design|produce|roast|provide|deliver) (?!to |at |from |in |across |through |via |on |for |by |online\b|more\b|less\b|only\b|sure\b|(?:a )?difference\b)[^.!?]+[.!]?$/i,
    audience:/^(?:(?:our|my) (?:customers|buyers) are |(?:we|i) (?:sell to|serve) )?(?:young |older |busy |working |office |local |small |first[- ]time )*(?:people|women|men|parents|families|students|workers|professionals|businesses|teams|shops|nurses|teachers|commuters|buyers|founders|designers|owners)\b.*$/i,
    need:/\b(?:struggle (?:with|to)|find it hard|difficult to|have trouble|can['’]t find|tired of|frustrated by)\b/i,
    difference:/^(?:i|we) (?:hand[- ]?\w+|customi[sz]e|tailor|personalise|make every|deliver within|roast to order)\b.{3,}/i,
    origin:/^(?:i|we) (?:started|created|began|grew up|learned|learnt)\b.{3,}/i,
    vision:/^(?:i|we) (?:want|hope|would love|aim) to .{3,}/i,
    launch:/^(?:we |i )?(?:launch|start|sell|open)(?:ing)? in .{2,}/i,
  };
  if(field==="launch"&&resolveLaunch(quote)?.place)return [{field,quote,status:"confirmed"}];
  if(field==="offer"&&/ for .+ who /i.test(quote))return []; // extract the distinct clauses instead
  if(!Object.hasOwn(patterns,field)||!patterns[field].test(quote))return [];
  return [{field,quote,status:field==="vision"?"planned":"confirmed"}];
}

export function reassessInterview(m:AvaMemory,edit?:Edit):AvaMemory|undefined {
  if(!m.done||!m.turns.length)return;
  const target=edit&&m.turns.find(t=>t.id===edit.turn);
  if(edit&&(!target||!validReviewedAnswer(edit.answer)||!edit.answer.trim()||edit.answer===target.answer))return;
  const previous=[...(m.review?.previous??[])];
  // A reviewed replacement supersedes the field even if the replacement
  // cannot yet be classified. Replaying it later must never reveal a retired
  // value from a different turn. Leave unrelated earlier facts intact.
  const changes=new Set<string>();
  if(target){
    changes.add(target.focus);
    for(const row of target.assessment)if(row.status==="corrected"||row.status==="contradiction"||
      row.evidence.some(e=>e.turn===target.id))changes.add(row.field);
    previous.push({turn:target.id,answer:target.answer,replaces:[...changes]});
  }
  let rebuilt=initialMemory(m.materials,undefined,m.startingFromScratch);
  for(const source of m.turns){
    const changed=edit&&target===source;
    const t=changed?{...source,answer:edit.answer.trim()}:source;
    const superseded=new Set(previous.filter(e=>e.turn===source.id).flatMap(e=>e.replaces));
    if(superseded.size)rebuilt.coverage=rebuilt.coverage.map(row=>
      superseded.has(row.field)&&row.status!=="declined"&&row.status!=="not_applicable"?
        {...row,status:"missing",evidence:[]}:row);
    const fresh=directAnswer(t);
    const cited=existing(source).filter(x=>!changed||(
      !fresh.some(y=>y.field===x.field)&&t.answer.includes(x.quote)&&
      !/\b(?:not|no|never|instead|rather than|used to|no longer|don't|don’t|actually|maybe)\b/i.test(t.answer)));
    const extra=cited.some(x=>x.field===t.focus)?[]:fresh;
    rebuilt=reviewAvaEvidence(rebuilt,t,[...cited,...extra]);
  }
  // A deliberate withdrawal in a later turn overrides earlier citations,
  // including when its original provider update had no usable quote.
  for(const prior of m.coverage){
    if(prior.status!=="declined"&&prior.status!=="unknown")continue;
    const at=[...m.turns].reverse().find(t=>t.assessment.some(x=>x.field===prior.field&&x.status===prior.status));
    if(target&&at===target)continue;
    const row=rebuilt.coverage.find(x=>x.field===prior.field);
    if(row)Object.assign(row,{status:prior.status,evidence:[]});
  }
  const finished=finalizeReviewedAva(rebuilt,edit?[]:m.dna?.proposals??[]);
  const next:AvaMemory={...finished,usage:m.usage,pacing:m.pacing,
    review:{checked:!edit,previous,passed:(m.review?.passed??[]).filter(field=>!changes.has(field))}};
  if(m.topUp)next.topUp=m.topUp.filter(n=>!changes.has(n.field));
  // Preserve spelling decisions only for the same source and heard phrase.
  next.spellings=spellingReview(next).map(s=>m.spellings?.find(old=>old.turn===s.turn&&old.kind===s.kind&&old.heard===s.heard)??s);
  if(m.range&&rangeMatchesOffers(m.range,currentOffers(next))&&
     JSON.stringify(currentOffers(next))===JSON.stringify(currentOffers(m)))next.range=m.range;
  return next;
}

export function nextReviewQuestion(m:AvaMemory) {
  if(!m.review?.checked||!m.done)return;
  const {missing,conflicts}=closingReadiness(m);
  const known=new Set(refinedBrief(m)?.sections.flatMap(s=>s.sources).filter(s=>s.kind!=="Clue").map(s=>s.field));
  for(const field of essential) {
    const row=m.coverage.find(r=>r.field===field);
    if(!row||["unknown","declined","not_applicable"].includes(row.status)||m.review.passed.includes(field)||
        m.topUp?.some(n=>n.field===field)||m.turns.some(t=>t.focus===field&&declinedClosingAnswer(t.answer)))continue;
    if(!missing.includes(field)&&!conflicts.includes(field)&&known.has(field))continue;
    if(field==="need"&&known.has("need"))continue;
    // An uploaded file's visual review can guide an inquiry, but it cannot
    // supply a verified answer. Let the founder confirm their own notes.
    const note=field==="offer"?m.materials?.business:undefined;
    const hint=note&&validReviewedAnswer(note)&&!restrictedUse(note)&&!declinedClosingAnswer(note)?note:undefined;
    return {field,question:questions[field],hint};
  }
}

export function answerReviewQuestion(m:AvaMemory,field:unknown,answer:unknown) {
  const current=nextReviewQuestion(m);
  if(!current||current.field!==field||!m.review)return;
  if(answer===null)return {...m,review:{...m.review,passed:[...m.review.passed,current.field]}};
  const saved=validateTopUp(m,[{field,answer}],[current]);
  if(!saved)return;
  const topUp=saved.map(n=>n.field===field?{...n,reviewed:true as const}:n);
  const next={...m,topUp};
  if(field==="offer")delete next.range;
  return next;
}
