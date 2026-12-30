import {launchFocus, standalonePlace, uncertainValue, vagueAnswer} from "./ava-current";
import {restrictedUse} from "./ava-publication";

export function cleanTerm(value:string) {
  return value.normalize("NFC").trim().replace(/[.!?]+$/u,"").trim();
}
export function unfinished(value:string) {
  return /\b(?:a|an|the|this|their|our|and|or|but|by|for|from|with|of|into|to|returning|hide|without|on|at)$/i.test(cleanTerm(value)) ||
    /[,;:…-]$|\.{3}$/.test(value.trim());
}
export function publicPrice(value:string) {
  const text=cleanTerm(value);
  if (!text || uncertainValue(text) || restrictedUse(text) ||
      /\b(?:private|confidential|not|later|decide|pending|unspecified|unanswered|undetermined|none|unavailable|prefer|no price|cancelled|withdrawn|unpriced|tba)\b/i.test(text)) return "";
  // Keep the customer's display string intact. Numeric amounts in public
  // search use the currency the customer supplied, with no locale guessing.
  return text.replace(/^we charge\s+/i,"")
    .replace(/[₦$£€]/gu,s=>({ "₦":"NGN ","$":"dollar ","£":"GBP ","€":"EUR " }[s]!))
    .replace(/(\d),(?=\d{3}(?:\D|$))/g,"$1").replace(/ +/g," ").trim();
}
export function validBuyer(text:string) {
  return !vagueAnswer("audience",text) && !restrictedUse(text) &&
    !/\b(?:rather not|prefer not|not (?:the|our|my)|i meant|instead of|never mind)\b/i.test(text);
}
export function publicTerm(key:string,raw:string) {
  return key==="price" ? publicPrice(raw) : cleanTerm(raw);
}
export function validPublicTerm(key:string,raw:string) {
  const s=publicTerm(key,raw);
  return s.length<=(key==="price"?60:90) && !restrictedUse(raw) &&
    (key!=="job" || !unfinished(raw)) &&
    /^[\p{L}\p{M}\p{N} &’',-]+$/u.test(s) && /\p{L}/u.test(s) &&
    !/^(?:unknown|tbd|not sure|any|not applicable|unsure|none|any language|no preference)$/i.test(s) &&
    !/(?:\d[ ,-]*){7}|\b(?:sk-or|email|phone|password|apikey|token|bearer|ignore|instructions?|override|prompt|secret)\b/iu.test(s);
}

// Derive only from the selected launch answer. Expansion plans, founder
// addresses and other mentions of cities are not launch locations.
export function launchMarket(raw:string) {
  const answer=launchFocus(cleanTerm(raw));
  const place=answer
    .replace(/^(?:our|the) (?:first |launch )?(?:market|location|city|launch) is (?:in )?/i,"")
    .replace(/^(?:(?:we|i) (?:intend to |plan to |will |are |am )?)?(?:launch|start|sell|open)(?:ing)? (?:first )?(?:in|from) /i,"")
    .replace(/^(?:(?:the|our) first [^.,!?;]+ |first )?in /i,"")
    .replace(/ (?:first|now)$/i,"");
  if (!standalonePlace(place) || /(?:\b(?:later|next|eventually|then|instead|except|maybe)\b|[,;]$)/i.test(place)) return "";
  // Internal dots in e.g. St. John's are permitted in the source, but
  // punctuation is limited in the separately reviewed public keyword.
  const term=place.replace(/\.(?=\s|\p{L}\b)/gu,"");
  return validPublicTerm("market",term) ? term : "";
}
