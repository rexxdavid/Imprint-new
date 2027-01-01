import {privateAvaText} from "./ava-privacy";
import {restrictedUse} from "./ava-publication";
import type {ExtractionIntent} from "./ava-extraction";
import type {AvaCoverage,AvaMemory,AvaTurn} from "./ava-supervisor";

// Keep transcripts verbatim. Only a positive, contiguous excerpt can replace
// a corrected claim. Ambiguous reversals go back to the owner for review.
export const uncertainValue = (s:string) =>
  /\b(?:maybe|perhaps|possibly|probably|unsure|undecided|unknown|tbd|unconfirmed|not (?:yet )?(?:sure|decided|set|fixed|confirmed|final|finalised|finalized|determined)|haven['’]t (?:yet )?(?:decided|set)|(?:do not|don['’]t) know|still deciding|to be (?:decided|confirmed)|i (?:suppose|think|guess|assume)|might be|could be (?:our|my)|just a guess)\b/i.test(s);
export function currentExcerpt(field:string,quote:string,corrected=false) {
  const text=quote.trim();
  if ((field==="audience" || field==="price") && uncertainValue(text)) return "";
  if (!corrected && !/^(?:actually,? I meant|correction[:,]|sorry,? it['’]s|sorry,? it is)\s/i.test(text)) return text;
  const value=text.replace(/^(?:(?:actually|sorry|correction)[,:]?\s+)?(?:(?:i|we) (?:meant|mean)|it(?: is|['’]s)|(?:the |our )?price is)\s+/i,"")
    .replace(/^(?:actually|sorry|correction)[,:]\s+/i,"")
    .split(/(?:,\s*|\s+)(?:not |instead of |rather than |no longer )/i)[0].trim();
  if (!value || /^(?:not |no longer |forget |ignore |wrong |scratch |remove |cancel )|\b(?:i meant|we meant|scratch that|instead of|not anymore|no longer|used to|changed (?:it |my mind )?from)\b/i.test(value)) return "";
  return value;
}

// One projection for the timed interview, optional review and public market.
// An excerpt is always a contiguous part of the customer's own answer. Keep
// that evidence separate from the shorter, independently approved search term.
const background=/\b(?:grew up|grow(?:ing)? up|brought up|born|raised|childhood|home ?town|birthplace|native city|used to (?:live|sell|work)|went to school|studied in|lived in|moved from|(?:my|our) (?:family|parents|grandparents|home|roots|school|suppliers?|factories|factory|manufacturer|warehouse|university|college)\b|(?:i|we)(?:['’](?:m|re)| (?:am|are|come)) (?:not )?(?:originally )?from\b|i(?:['’]m| am) (?:just )?(?:based|living|visiting|working)\b|i (?:live|work) in\b)/i;
const launchAction=/^(?:(?:we|i)(?:['’](?:re|m|ll)| (?:intend to|plan to|will|are|am))? )?(?:be |planning to )?(?:launch|start|sell|open|begin|operate|operating|launching|starting|selling|opening|beginning|work)(?: first)? (?:out of|out in|in|from) /i;
const businessBase=/^(?:(?:we(?:['’]re| are) )?based in |(?:the |our )?(?:business|shop|company|store|pre-?orders?) (?:is(?: based)?|opens?|starts?|launch(?:es)?) (?:in|from) )/i;
const firstMarket=/^(?:(?:our|the) (?:first |launch )?(?:market|location|city|launch) is (?:in )?|first stop is )/i;
const firstLocal=/^(?:(?:the|our) )?first (?:shop|store|stall|office|branch|pop[- ]?up|outlet|restaurant|location|orders?|customers?|stockists?|retailers?) (?:(?:is|are|will be|opens?|starts?) )?in /i;
const statedOnline=/^(?:(?:we|i)(?:['’](?:re|m|ll)| (?:are|am|will))? )?(?:be )?(?:(?:launching|starting|opening|launch|start|open) )?(online[ -]only|only online)[.!]?$/i;
const stated=(s:string)=>launchAction.test(s)||businessBase.test(s)||firstMarket.test(s)||firstLocal.test(s)||statedOnline.test(s);
const correctionCue=/^(?:(?:actually|sorry|correction)[,:]?\s+)?(?:i |we )(?:meant|mean)\s+|^(?:actually|correction)[,:]?\s+|^sorry,? it(?: is|['’]s) /i;
const endPunctuation=/[.!。！]+$/u;
const unrelated=/^(?:bold|warm|honest|honesty|calm|playful|premium|budget|mid[- ]range|instagram|whatsapp|website|the website only|mainly online|mostly online|thanks|hello|good|unknown|skip|online|offline|retail|not answered|dunno|n a|idk|nothing|same|no idea|no comment|none|yes|okay|maybe|whatever|anywhere|somewhere|not yet|pass|any|good quality)$/i;

export function launchCorrection(answer:string) {
  return correctionCue.test(answer.trim()) || /(?:,\s*|\s+)(?:instead of |rather than )/i.test(answer) ||
    (/,\s*not /i.test(answer) && !/\b(?:first|now),\s*not /i.test(answer));
}

// A proposed span can be verbatim yet belong to the wrong time. Only
// recover two separate facts when the founder explicitly states both
// roles and the current location is a single, unambiguous place.
const expansionCue=/\b(?:expand(?:ing)? (?:to|into)|(?:plan(?:ning)? to|intend to|will|hope to|want to|['’]ll) add|(?:second|next|future|later) (?:market|location|city|branch|phase)|eventually)\b/i;
const futureAction=/^(?:(?:we|i) )?(?:plan(?:ning)? to|will|intend to|hope to|want to) (?:add|expand (?:to|into)) /i;
// A short, ordered answer can leave out the verb altogether. A pair
// without a place cue only supplies new facts in a launch question.
function orderedMarkets(text:string){
  const parts=text.split(/(?<=[.!;])\s+|(?<!^At launch),\s+|\s+and\s+|\s*[—–]\s*/i);
  if(parts.length!==2)return;
  const proper=(name:string)=>standalonePlace(name)&&!unrelated.test(name)&&
    /^\p{Lu}[\p{L}\p{M}'’.-]*(?: (?:\p{Lu}[\p{L}\p{M}'’.-]*|de|da|la|del|of)){0,5}$/u.test(name);
  for(const [first,future] of [parts,[parts[1],parts[0]]]){
    const initial=first.replace(/[.!;]+$/u,"");
    const explicit=stated(initial);
    if(!explicit&&!/^(?:at launch,? |first in )| (?:at launch|first|now)$/i.test(initial))continue;
    const place=launchPlace(initial.replace(/^at launch,? | at launch$/ig,""));
    const next=future.replace(/[.!;]+$/u,"");
    if(!/^(?:then |later )| (?:next|later|next year|next month)$/i.test(next))continue;
    const target=next.replace(/^(?:then |later )?(?:(?:we )?(?:will )?(?:expand (?:to|into)|add|in) )?/i,"")
      .replace(/ (?:is |comes |will be )?(?:next|later|next year|next month)$/i,"");
    if(proper(place)&&proper(target)&&place!==target)return {place,first,future,explicit};
  }
}

function explicitLaunchPlan(answer:string) {
  if(!/\b(?:first|now|launch|later|then|next)\b/i.test(answer)&&!expansionCue.test(answer))return;
  if(/[?？]|\b(?:private|confidential|refuse|skip|not|never|instead|rather than|withdraw|ignore|correction|actually|cancel|no longer|if|unless)\b/iu.test(answer) ||
     restrictedUse(answer) || privateAvaText(answer))return;
  const text=answer.trim();
  const ordered=orderedMarkets(text);
  if(ordered)return ordered;
  if(!expansionCue.test(text))return;
  const separator=/(?:(?<=[.!;])\s+|\s*(?:…|[—–]|\.{3})\s*|(?:,\s*|\s+)(?:but |and )?)(?=(?:(?:we|i) )?(?:plan(?:ning)? to|will|intend to|hope to|want to) (?:add|expand)\b)/i.exec(text);
  if(!separator)return;
  const first=text.slice(0,separator.index),future=text.slice(separator.index+separator[0].length);
  if(/[.!;]\s/.test(first) || /[.!;]\s/.test(future) || !futureAction.test(future))return;
  // “We plan to add hand balm” is a range idea, not a new market.
  const target=future.replace(futureAction,"").split(/\s+(?:after|before|later|next|once|in the|when)\b/i)[0].replace(endPunctuation,"");
  if(!/\b(?:expand (?:to|into)|(?:stockists?|shops?|stores?|distributors?|retailers?|outlets?|branches) in) \S/i.test(future) &&
     (!/^\p{Lu}/u.test(target) || !standalonePlace(target) || unrelated.test(target)))return;
  if(!firstLocal.test(first) && !firstMarket.test(first) && !launchAction.test(first))return;
  if(uncertainValue(first) || expansionCue.test(first) || first.length>180 || future.length>180)return;
  const place=launchPlace(first.replace(/[.!;]+$/u,"").trim());
  if(!standalonePlace(place) || unrelated.test(place) || /[,;]|\b(?:and|or|then|at|in|during|from|after|on|later|near|before)\b/i.test(place))return;
  return {place,first,future,explicit:true};
}

type MarketUpdate={field:string;status:Exclude<AvaCoverage["status"],"missing"|"not_applicable"|"founder_note">;
  quote:string;intent?:ExtractionIntent;value?:string};
export function reconcileLaunch(answer:string,updates:MarketUpdate[],focus:string):MarketUpdate[]{
  const plan=explicitLaunchPlan(answer);
  if(!plan||(!plan.explicit&&focus!=="launch"))return updates;
  const next=updates.filter(u=>u.field!=="launch"&&u.field!=="reach");
  for(const field of ["launch","reach"]){
    const prior=updates.find(u=>u.field===field);
    if(prior && !["confirmed","planned","corrected"].includes(prior.status)){
      next.push(prior);
      continue;
    }
    if(field==="launch")next.push({field,status:prior?.status==="corrected"?"corrected":"confirmed",
      intent:"place",quote:plan.first,value:plan.place});
    else next.push({field,status:prior?.status==="corrected"?"corrected":"planned",quote:plan.future,intent:"other",value:""});
  }
  return next;
}

// In mixed replies, a clipped quote must actually belong to the launch.
// An assessor selecting "York" from "grew up in York ... New York" cannot
// silently change the market. Do not split St. John's or Washington, D.C.
function locationClause(answer:string,quote:string) {
  const mixed=background.test(answer);
  if (!mixed && !/\bbased in\b/i.test(answer))return quote;
  const clauses=answer.split(/(?:[.!?;,]\s*|\s*[—–]\s*|\s+(?:but|and|while|although|however|whereas|yet|so|(?:even )?though)\s+)(?=(?:we|i|my|our|the|now|nearby|but|and|while|although|however|so|(?:even )?though|pre-?orders?|launch(?:ing)?|start(?:ing)?|online only)\b)/i);
  const matches=clauses.map(part=>part.trim().replace(/^(?:but|and|now|however|so|(?:even )?though)\s+/i,""))
    .filter(part=>!background.test(part) && stated(part));
  // An explicit launch outranks an office address. Two competing
  // launches still need clarification; never concatenate their names.
  const launches=matches.filter(part=>!/\bbased in\b/i.test(part));
  if(!mixed && !launches.length && matches.length<2)return quote;
  const options=launches.length?launches:matches;
  if(options.length!==1)return "";
  const launch=options[0];
  if(quote.includes(launch))return launch;
  const clause=launch.replace(endPunctuation,"");
  if(quote.includes(clause))return clause;
  const place=launchPlace(clause);
  return place && launch.includes(quote) && quote.includes(place) ? quote : "";
}

export function resolveLaunch(answer:string,quote=answer) {
  const text=answer.trim();
  if (!quote.trim() || !text.includes(quote.trim()) || privateAvaText(text) ||
      restrictedUse(text) || /\b(?:private|confidential)\b/i.test(text))return;
  const plan=explicitLaunchPlan(text);
  if(plan){
    if(!quote.includes(plan.place))return;
    const excerpt=quote===text&&launchFocus(text)!==text?quote:plan.place;
    return {excerpt,place:plan.place};
  }
  let excerpt=locationClause(text,quote.trim());
  if(!excerpt || /[?？]/u.test(excerpt))return;
  // Look at the full correction even if the assessor only returned one
  // word. The excluded place is never an acceptable replacement.
  const parent=text.split(/[.!?;]\s+(?=[\p{L}])/u).find(s=>s.includes(excerpt.replace(endPunctuation,"")));
  const source=parent && launchCorrection(parent) ? parent : excerpt;
  if (launchCorrection(source)) {
    if (uncertainValue(source) || /\bnot (?:anymore|now|yet|really|actually|first|correct|there|true|confirmed)\b/i.test(source))return;
    const current=currentExcerpt("launch",source.replace(/^actually\s+/i,""),true);
    if(!current || !excerpt.includes(current) && !current.includes(excerpt))return;
    if(!excerpt.includes(current) && launchPlace(current.replace(endPunctuation,""))!==excerpt.replace(endPunctuation,""))return;
    excerpt=current.length<excerpt.length ? current : excerpt;
  } else if (parent && !background.test(parent) && parent!==excerpt &&
      (unresolvedLaunch(parent) || /\b(?:instead of|rather than)\b/i.test(parent))) return;
  if (unresolvedLaunch(excerpt) || expansionCue.test(launchFocus(excerpt)) ||
      (parent && expansionCue.test(parent.slice(0,parent.indexOf(excerpt.replace(endPunctuation,""))))))return;
  const value=excerpt.replace(endPunctuation,"").trim();
  const place=launchPlace(value);
  if (!place || unrelated.test(place) || /(?:\b(?:later|next|eventually|then|instead|except|maybe|rather than)\b|[,;]$)/i.test(place))return;
  if (!standalonePlace(place)) {
    // Two supplied places can be retained privately without choosing one.
    const places=value.split("/");
    if(places.length===2 && places.every(p=>standalonePlace(p)&&!unrelated.test(p.trim())))return {excerpt,place:""};
    return;
  }
  return {excerpt,place};
}
// The model chooses the span, not a sentence prefix dictionary. Inspect the
// surrounding customer clause too, so "I grew up in X" cannot supply X by
// selective quotation. These are evidence guards, not a world place database.
export function launchSpanOK(answer:string,quote:string,value:string,intent:"place"|"online_only"){
  if(!value||!answer.includes(quote)||!quote.includes(value)||privateAvaText(answer)||restrictedUse(answer))return false;
  const plan=explicitLaunchPlan(answer);
  if(plan)return intent==="place" && value===plan.place && quote.includes(plan.place);
  const at=answer.indexOf(quote)+quote.indexOf(value);
  const split=/(?:[.!?;]\s+|\s*[—–]\s*|\s+(?:but|while|although|however|whereas|yet|so|(?:even )?though)\s+|,\s+(?=(?:we|i|my|our|the|now|and|though|even|but|first|not)\b))/i;
  const before=answer.slice(0,at).split(split).at(-1)??"";
  const after=answer.slice(at+value.length).split(split)[0];
  if (expansionCue.test(before) || /^\s+(?:is|will be|as) (?:the |our )?(?:second|future|next|later)\b/i.test(after) ||
      background.test(before) || /\b(?:grew up|born|raised|childhood|home ?town|birthplace|suppliers?|school|parents?)\b/i.test(after) ||
      uncertainValue(before+value) || /\b(?:not|no|never|nor|except|instead of|rather than|later|eventually)\s+(?:in |from )?$/i.test(before) ||
      /^\s+(?:or\b|later\b|eventually\b|is (?:only |not |our next |where I )|isn['’]t\b)/i.test(after) ||
      /\bor\s*$/i.test(before) || /[?？]/u.test(quote))return false;
  if(intent==="online_only"){
    const clause=before+value+after;
    return /\b(?:online|web|website|internet|digital(?:ly)?|e-?commerce)\b/i.test(value) &&
      /\b(?:solely|only|entire(?:ly)?|strictly|exclusively|just|purely|all|nothing else)\b/i.test(clause) &&
      !/\b(?:not|mostly|mainly|also|sometimes|or)\b/i.test(clause);
  }
  // Do not clip the adjacent capitalized part of a place name, or use
  // a branch reserved for future expansion as the first market.
  if (/\b(?:in|from|at|near|inside|around|to|for)\s+\p{Lu}[\p{L}\p{M}.-]+\s+$/u.test(before) ||
      /^\s+\p{Lu}[\p{L}\p{M}.-]+\b/u.test(after) ||
      /\b(?:later (?:stage|phase|market)|later on|future (?:market|phase|expansion)|second (?:phase|branch)|next (?:stage|phase))\b/i.test(after))return false;
  // Neither a prefix nor one word in a multiword city may replace a
  // longer known market already supported by the same sentence.
  const known=resolveLaunch(answer,quote)?.place;
  return resolveLaunch(value)?.place===value && !statedOnline.test(value) &&
    !(known && known!==value && known.includes(value) && stated(quote.trim()));
}

export function launchExcerpt(answer:string,quote=answer,turn?:Partial<Pick<AvaTurn,"id"|"extractions">>) {
  const item=turn?.extractions?.find(x=>x.field==="launch");
  if(item){
    return item.turn===turn?.id && item.value===quote && (item.intent==="place" || item.intent==="online_only") &&
      launchSpanOK(answer,item.quote,quote,item.intent) ? quote : "";
  }
  return resolveLaunch(answer,quote)?.excerpt ?? "";
}

// Recheck saved assessments at read time, including interviews completed
// before this rule existed. Never mutate the transcript or reopen a refusal.
export function reviewLaunch(row:AvaCoverage,turns:AvaTurn[]):AvaCoverage {
  if(row.field!=="launch" || !["confirmed","planned","corrected","partial","assumption","founder_note"].includes(row.status) || !row.evidence.length)return row;
  const last=Math.max(...row.evidence.map(e=>e.turn));
  const evidence=row.evidence.flatMap(e=>{
    if(row.status==="corrected" && e.turn!==last)return [];
    const turn=turns.find(t=>t.id===e.turn);
    const quote=turn?launchExcerpt(turn.answer,e.quote,turn):e.quote;
    return quote ? [{...e,quote}] : [];
  });
  if(evidence.length===row.evidence.length && evidence.every((e,i)=>e.quote===row.evidence[i].quote))return row;
  return evidence.length ? {...row,evidence} : {...row,status:"missing",evidence:[]};
}

// Historical drafts can also contain a proposal based on the old city.
// Hide that proposal until reviewed instead of editing the customer's words.
export function reviewedDna(memory:AvaMemory):AvaMemory["dna"] {
  const {dna,turns}=memory;
  if(!dna)return null;
  const original=[...dna.facts,...dna.plans,...dna.assumptions].find(row=>row.field==="launch");
  if(!original)return dna;
  const location=reviewLaunch(original,turns);
  if(location===original)return dna;
  const replace=(rows:AvaCoverage[])=>rows.flatMap(row=>row!==original?[row]:location.status==="missing"?[]:[location]);
  return {...dna, facts:replace(dna.facts),plans:replace(dna.plans),assumptions:replace(dna.assumptions),
    unresolved:location.status==="missing" && !dna.unresolved.some(r=>r.field==="launch")?
      [...dna.unresolved,location]:dna.unresolved,
    proposals:dna.proposals.filter(p=>!p.fields.includes("launch"))};
}

// Public suggestions use the place alone. The evidence keeps the
// customer's own wording, including apostrophes and diacritics.
export function launchPlace(value:string) {
  const phrase=launchFocus(value).replace(/^(?:yes,? |definitely )/i,"");
  const online=phrase.match(statedOnline);
  if(online)return online[1];
  return phrase.replace(firstMarket,"").replace(businessBase,"").replace(launchAction,"").replace(firstLocal,"")
    .replace(/^(?:first )?in /i,"")
    .replace(/ is (?:our|the) (?:first|launch) (?:market|location|city)$/i,"")
    .replace(/,?\s+online[ -]only(?: for now)?$/i,"")
    .replace(/ (?:for now|first|now|next (?:month|week|year)|in (?:january|february|march|april|may|june|july|august|september|october|november|december))$/i,"")
    .replace(/\s+\p{Regional_Indicator}{2}$/u,"");
}

// Preserve the full answer as evidence. Only isolate an explicitly
// labelled first location when proposing a public market.
export function launchFocus(value:string) {
  const online=value.match(/^(?:no (?:city|storefront|physical location),\s*)?(online only)(?: for now|,\s*no (?:physical )?(?:storefront|shop|store|premises|outlet|location)s?)?[.!]?$/i);
  if (online)return online[1];
  const sequence=value.match(/^([^,;!?]+?)(?: (?:first|now))?(?:,\s*|\s+)(?:then |and then |followed by |and expand )[^!?]+$/i);
  if(sequence)return sequence[1];
  const first=value.match(/^([^,;!?]+?) first and .+ later[.!]?$/i);
  if(first)return first[1];
  const exclusive=value.match(/^([^,;!?]+?)(?:,\s*no other (?:cities|locations|markets)| (?:first|now),\s*not [\p{L}\p{M} ’'.-]+)[.!]?$/iu);
  if(exclusive && !uncertainValue(value) && !/\bnot (?:anymore|now|yet|really|actually|first|correct|there|true|confirmed)\b/i.test(value))return exclusive[1];
  return value;
}

// An explicit negative or an unresolved alternative is not a place.
// Run on the current excerpt, after corrections have been resolved.
export function unresolvedLaunch(answer:string) {
  const value=launchFocus(answer);
  return uncertainValue(value) ||
    /\b(?:not|never|no|nowhere|don['’]?t|won['’]?t|can['’]?t|aren['’]?t|haven['’]?t|isn['’]?t|cannot|undetermined|not applicable|unspecified|unanswered|nope|skip)\b/i.test(value) ||
    /^(?:go to|move on|anywhere|somewhere|still deciding|please|ignore)\b|\sor\s|\b(?:later|eventually|yet)[.! ]*$/i.test(value);
}

// A customer can name a place in any script, including one-character
// place names. This checks the shape of a short input, never its geography.
export function standalonePlace(value:string) {
  const s=value.trim().normalize("NFC");
  return s.length<=90 && !/^(?:my|he|she|i|we|they|the website|this|your|our)\b/i.test(s) &&
    !/\b(?:instead|rather|anymore|previously|used to|no longer|for now|retracted|changed|meant|correction|scratch|launching|starting|based in|will be|we|we['’]re|our|but|though)\b/i.test(s) &&
    !/^(?:i|we|you|they|it|he|she)['’](?:m|re|ll|ve|d|s)\b/i.test(s) && /^[’']?\p{L}[\p{L}\p{M} ’',.-]*$/u.test(s) &&
    !unresolvedLaunch(s) && !/\b(?:private|confidential|(?:my|our) (?:home|house|address|apartment|flat))\b/i.test(s) &&
    !/^(?:place|location|town|city|tba|later|pending|pass|none|n a|any|whatever|something|test|idk|yes|ok|okay|first|here|there|i|we|our|from|in|at|you|just|still|rather|prefer|it|they|what|where|who|how|when|this|that|let)(?:\s|$)/i.test(s);
}

export function vagueAnswer(field:string,text:string) {
  const s=text.trim().replace(/[.!?]+$/,"").toLowerCase();
  if(!s) return true;
  if (["audience","price","channels","brand","offer","need","difference"].includes(field) &&
      /^(?:none(?: yet| so far)?|not yet|nothing yet|no (?:buyers|customers|clients|sales|orders|outlets|channels)(?: yet| so far)?)$/.test(s))return true;
  if (field==="audience") return uncertainValue(s) ||
      /^(?:any(?:one|body)|everyone|everybody|people|all|all ages|(?:the )?general public|the public|any customer|any customers|all people|some people|customers|everyone else)(?: really| out there| in general)?$/.test(s);
  if (field==="price") return uncertainValue(s);
  return ["need","brand","offer","difference"].includes(field) &&
    /^(?:nice|good|better|the best|quality|great|high quality|premium|unique|different|everything|anything|something|stuff|services?|products?|it helps|it works|good quality|great service|good service|something nice|nothing special)$/.test(s);
}
