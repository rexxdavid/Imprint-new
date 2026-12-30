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
  return s.length<=90 && /^[’']?\p{L}[\p{L}\p{M} ’',.-]*$/u.test(s) &&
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
