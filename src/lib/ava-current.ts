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

// A customer can name a place in any script, including one-character
// place names. This checks the shape of a short input, never its geography.
export function standalonePlace(value:string) {
  const s=value.trim().normalize("NFC");
  return s.length<=90 && /^\p{L}[\p{L}\p{M} ’',.-]*$/u.test(s) &&
    !uncertainValue(s) && !/^(?:place|location|town|city|online or offline|no idea|no preference|anywhere|nowhere|somewhere|tba|unanswered|unspecified|later|pending|pass|skip|none|n a|not applicable|any|whatever|something|test|idk|yes|no|ok|okay|first|here|there|i|we|our|from|in|at|not|dont|do not|you|please|ignore|never|just|still|rather|prefer|it|they|what|where|who|how|when|this|that|let|no longer)(?:\s|$)/i.test(s);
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
