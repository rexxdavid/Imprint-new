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

// A person's history isn't evidence of where the business will launch.
// Inspect the parent answer even when the assessor quoted just a city.
const personalPlace=/\b(?:grew up|grow(?:ing)? up|brought up|born|raised|childhood|home ?town|birthplace|native city|used to live|went to school|studied in|lived in|moved from|(?:my|our) (?:family|parents|grandparents|home|roots)\b|(?:i|we)(?:['’](?:m|re)| (?:am|are|come)) (?:originally )?from\b|i(?:['’]m| am) (?:based|living) in\b|i live in\b)/i;
const launchAction=/^(?:(?:we|i)(?:['’](?:re|m|ll)| (?:intend to|plan to|will|are|am))? )?(?:be )?(?:launch|start|sell|open|begin|operate|operating|launching|starting|selling|opening|beginning)(?: first)? (?:in|from) /i;
const firstMarket=/^(?:our|the) (?:first |launch )?(?:market|location|city|launch) is (?:in )?/i;
const firstLocal=/^(?:the|our) first [^.,!?;]+ in /i;
const statedOnline=/^(?:(?:we|i)(?:['’](?:re|m|ll)| (?:are|am|will))? )?(?:be )?(?:(?:launching|starting|launch|start) )?(online only)[.!]?$/i;

// Retain an exact substring for source tracing. A clipped quote must
// actually belong to the launch statement. Never substitute another city.
export function launchExcerpt(answer:string,quote=answer):string {
  if(!personalPlace.test(answer))return quote;
  // Split between clauses, not at the dots and commas inside a place
  // such as St. John's or Washington, D.C.
  const clauses=answer.split(/(?:[.!?;,]\s*|\s*[—–]\s*|\s+(?:but|and|while|although|however|whereas|yet|so)\s+)(?=(?:we|i|my|our|the|now|but|and|while|although|however|so|launch(?:ing)?|start(?:ing)?|online only)\b)/i);
  const matches=clauses.map(part=>part.trim().replace(/^(?:but|and|now|however|so)\s+/i,""))
    .filter(part=>!personalPlace.test(part) && !unresolvedLaunch(part) &&
      (launchAction.test(part)||firstMarket.test(part)||firstLocal.test(part)||statedOnline.test(part)));
  if(matches.length!==1)return "";
  const launch=matches[0];
  if(quote.includes(launch))return launch;
  // The assessment may omit the final punctuation. A clipped hometown
  // cannot stand in for a longer name such as York versus New York.
  const clause=launch.replace(/[.!?]+$/u,"");
  if(quote.includes(clause))return clause;
  if(!launch.includes(quote))return "";
  const place=launchPlace(clause);
  return place && quote.includes(place) ? quote : "";
}

export function launchBackgroundOnly(answer:string):boolean {
  return personalPlace.test(answer) && !launchExcerpt(answer);
}

// Recheck saved assessments at read time, including interviews completed
// before this rule existed. Never mutate the transcript or reopen a refusal.
export function reviewLaunch(row:AvaCoverage,turns:AvaTurn[]):AvaCoverage {
  if(row.field!=="launch" || !["confirmed","planned","corrected","partial","assumption","founder_note"].includes(row.status) || !row.evidence.length)return row;
  const last=Math.max(...row.evidence.map(e=>e.turn));
  const evidence=row.evidence.flatMap(e=>{
    if(row.status==="corrected" && e.turn!==last)return [];
    const turn=turns.find(t=>t.id===e.turn);
    const quote=turn?launchExcerpt(turn.answer,e.quote):e.quote;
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
  const phrase=launchFocus(value);
  const online=phrase.match(statedOnline);
  if(online)return online[1];
  return phrase.replace(firstMarket,"").replace(launchAction,"").replace(firstLocal,"")
    .replace(/^(?:first )?in /i,"").replace(/ (?:first|now)$/i,"");
}

// Preserve the full answer as evidence. Only isolate an explicitly
// labelled first location when proposing a public market.
export function launchFocus(value:string) {
  const online=value.match(/^(?:no (?:city|storefront|physical location),\s*)?(online only)(?: for now|,\s*no (?:physical )?(?:storefront|shop|store|premises|outlet|location)s?)?[.!]?$/i);
  if (online)return online[1];
  const sequence=value.match(/^([^,;!?]+?)(?: (?:first|now))?(?:,\s*|\s+)(?:then |and then |followed by |and expand )[^!?]+$/i);
  if(sequence)return sequence[1];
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
  return s.length<=90 && !/^(?:i|we|you|they|it|he|she)['’](?:m|re|ll|ve|d|s)\b/i.test(s) && /^[’']?\p{L}[\p{L}\p{M} ’',.-]*$/u.test(s) &&
    !unresolvedLaunch(s) && !/\b(?:private|confidential|(?:my|our) (?:home|house|address|apartment|flat))\b/i.test(s) &&
    !/^(?:place|location|town|city|tba|later|pending|pass|none|n a|any|whatever|something|test|idk|yes|ok|okay|first|here|there|i|we|our|from|in|at|you|just|still|rather|prefer|it|they|what|where|who|how|when|this|that|let)(?:\s|$)/i.test(s);
}

export function vagueAnswer(field:string,text:string) {
  const s=text.trim().replace(/[.!?]+$/,"").toLowerCase();
  if(!s) return true;
  if (field==="audience") return uncertainValue(s) ||
      /^(?:any(?:one|body)|everyone|everybody|people|all|all ages|general public|the public|any customer|any customers|all people|some people|customers|everyone else)(?: really| out there| in general)?$/.test(s);
  if (field==="price") return uncertainValue(s);
  return ["need","brand","offer","difference"].includes(field) &&
    /^(?:nice|good|better|the best|quality|great|high quality|premium|unique|different|everything|anything|something|stuff|services?|products?|it helps|it works|good quality|great service|good service|something nice|nothing special)$/.test(s);
}
