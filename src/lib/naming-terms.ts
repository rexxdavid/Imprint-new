import {unsafePublicContact} from "./ava-privacy";
import {resolveLaunch, uncertainValue, vagueAnswer} from "./ava-current";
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
  // Only the reviewed public keyword is normalized. Retain the source
  // value and currency in the interview and in the signed customer scope.
  const codes:Record<string,string>={"₦":"NGN","£":"GBP","€":"EUR","₹":"INR",
    "R$":"BRL","NZ$":"NZD","US$":"USD","CA$":"CAD","C$":"CAD","AU$":"AUD","A$":"AUD",
    "HK$":"HKD","S$":"SGD","MX$":"MXN","₩":"KRW","₺":"TRY","₱":"PHP","₫":"VND","฿":"THB"};
  const term=text.replace(/^we charge\s+/i,"")
    .replace(/(?:\b(?:NZ|US|CA|AU|HK|MX|R|C|A|S)\$|[₦£€₹₩₺₱₫฿])/gu,
      (unit,offset)=>offset&&/\p{L}/u.test(text.replace(/^we charge\s+/i,"")[offset-1])?unit:" "+codes[unit]+" ")
    .replace(/\s+/gu," ").trim();
  // Require a currency code for ambiguous dollar or yen/yuan prices. Do not infer
  // nationality from the language, script or founder's location.
  if(/[¥$]/.test(term))return "";
  return term.replace(/\d+(?:[.,]\d+)+/g,n=>{
    if(/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(n))return n.replace(/,/g,"");
    if(/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(n))return n.replace(/\./g,"").replace(",",".");
    if(/^\d+[.,]\d{1,2}$/.test(n))return n.replace(",",".");
    return "!";
  });
}
// Mask only full decimal amounts for character-set validation. Never
// permit dots in arbitrary public terms, domains or chains of digits.
export function priceCharacters(s:string) {
  return s.replace(/(^|[ -])(\d+)\.(\d{1,2})(?=$|[ -])/g,"$1$2$3");
}
export function validBuyer(text:string) {
  return !vagueAnswer("audience",text) && !restrictedUse(text) &&
    !/\b(?:rather not|prefer not|not (?:the|our|my)|i meant|instead of|never mind)\b/i.test(text);
}
// Blank and explicit non-answers have no meaning as search words or business facts.
// Match only the whole answer. For example "No fixed price furniture" stays intact.
export function omittedNamingDetail(raw:string,key?:string) {
  if(key==="market"&&/^(?:no (?:fixed )?(?:city|location|market)|no physical location)$/iu.test(cleanTerm(raw)))return true;
  return /^(?:n\s*[/.]?\s*a|not applicable|not (?:sure|yet|set|decided|known|available|answered)|undecided|none|unknown|unsure|tbd|tba|skip|no idea|no preference|i don['’]?t know|prefer not to (?:say|answer))$/iu.test(cleanTerm(raw));
}
export function publicTerm(key:string,raw:string) {
  return key==="price" ? publicPrice(raw) : cleanTerm(raw);
}
const priceCurrencies="NGN|USD|GBP|EUR|CAD|AUD|NZD|JPY|CNY|INR|GHS|KES|ZAR|XOF|XAF|AED|SAR|CHF|BRL|HKD|SGD|MXN|KRW|TRY|PHP|VND|THB|naira|dollars?|pounds?|euros?";
// A k/m/b/bn suffix counts only when it is not the start of the next word.
const priceAmount=String.raw`\d[\d,]*(?:\.\d+)?(?:\s*(?:bn|[kmb])(?![\p{L}\p{M}]))?`;
const nairaMark=String.raw`(?:₦|\bN)`;
// Pricing stays in the brief. Outbound Firecrawl queries keep product and
// market terms only.
export function withoutPublicPrices(query:string){
  const amount=String.raw`\d[\d,]*(?:\.\d+)?`;
  const separated=String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?`;
  const magnitude=String.raw`\d+(?:\.\d+)?\s*(?:bn|[km])(?![\p{L}\p{M}])`;
  const unit=String.raw`per\s+\p{L}+`;
  const rangeJoin=String.raw`\s*(?:to|-|–)\s*`;
  return query.normalize("NFKC")
    // k/m amounts with a currency mark first, so "NGN 2m" does not leave a stray suffix.
    .replace(new RegExp(String.raw`(?:₦|\bNGN|\bN|\b(?:${priceCurrencies}))\s*${magnitude}(?:${rangeJoin}(?:₦|\bNGN|\bN|\b(?:${priceCurrencies}))?\s*${magnitude})?(?:\s*${unit})?`,"giu")," ")
    .replace(new RegExp(String.raw`${magnitude}(?:${rangeJoin}${magnitude})?\s*(?:${priceCurrencies}|naira)\b(?:\s*${unit})?`,"giu")," ")
    .replace(new RegExp(String.raw`${magnitude}${rangeJoin}${magnitude}\s*(?:${unit}|each)`,"giu")," ")
    .replace(new RegExp(String.raw`${magnitude}\s*(?:${unit}|each)`,"giu")," ")
    // N, NGN or ₦ amounts with separators are money, including a following range.
    .replace(new RegExp(String.raw`(?:₦|\bN)\s*${separated}(?:${rangeJoin}(?:(?:₦|\bN|NGN)\s*)?(?:${separated}|${amount}))?(?:\s*${unit})?`,"giu")," ")
    // Plain N plus four or more digits is a price. N7 and N26 stay names.
    .replace(new RegExp(String.raw`(?:₦|\bN)\s*\d{4,}(?:\.\d+)?(?:${rangeJoin}(?:(?:₦|\bN)\s*)?\d{4,}(?:\.\d+)?)?(?:\s*${unit})?`,"giu")," ")
    .replace(new RegExp(String.raw`(?:₦|\bNGN|\bN)\s*${amount}(?:${rangeJoin}(?:(?:₦|\bNGN|\bN)\s*)?${amount})?\s*(?:${unit}|each|naira)\b`,"giu")," ")
    .replace(new RegExp(String.raw`\b(?:${priceCurrencies})\s*${amount}(?:${rangeJoin}(?:(?:${priceCurrencies})\s*)?${amount})?(?:\s*(?:${unit}|each))?`,"giu")," ")
    .replace(new RegExp(String.raw`\b${amount}${rangeJoin}${amount}\s*(?:${priceCurrencies}|naira)\b`,"giu")," ")
    .replace(new RegExp(String.raw`${amount}(?:${rangeJoin}${amount})?\s*(?:${priceCurrencies}|naira)\b(?:\s*(?:${unit}|each))?`,"giu")," ")
    .replace(new RegExp(String.raw`(?:₦|\bN)\s*\d{3,}(?:\.\d+)?(?:${rangeJoin}(?:(?:₦|\bN)\s*)?\d{3,}(?:\.\d+)?)?`,"giu")," ")
    .replace(new RegExp(String.raw`\b(?:under|from|for)\s+(?:₦|\bN|NGN)?\s*\d[\d,]*(?:\.\d+)?(?:\s*(?:bn|[km]))?(?:${rangeJoin}\d[\d,]*(?:\.\d+)?(?:\s*(?:bn|[km]))?)?`,"giu")," ")
    .replace(new RegExp(String.raw`\b\d{4,}(?:\.\d+)?${rangeJoin}\d{4,}(?:\.\d+)?\s*(?:${unit}|each|naira)\b`,"giu")," ")
    .replace(new RegExp(String.raw`\b\d[\d,]*(?:\.\d+)?\s*(?:${unit}|each)\b`,"giu")," ")
    .replace(new RegExp(String.raw`\b${magnitude}${rangeJoin}${magnitude}\b`,"giu")," ")
    .replace(new RegExp(String.raw`\b\d{2,}(?:\.\d+)?\s*(?:bn|[km])(?![\p{L}\p{M}])`,"giu")," ")
    .replace(new RegExp(String.raw`\b\d{4,}(?:\.\d+)?${rangeJoin}\d{4,}(?:\.\d+)?\s*(?:${unit}|each|naira)\b`,"giu")," ")
    .replace(/\b\d{5,}(?:\.\d+)?\s*(?:to|-|–)\s*\d{5,}(?:\.\d+)?\b/gu," ")
    .replace(/\b(?:USD|GBP|EUR|BRL|GHS|KES|NGN)\s*\d[\d,]*(?:\.\d+)?(?:\s*(?:to|-|–)\s*\d[\d,]*(?:\.\d+)?)?/giu," ")
    .replace(/[₦$€£]\s*\d[\d,.]*/gu," ")
    .replace(/\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b/gu," ")
    .replace(/[₦$€£]/gu," ")
    .replace(/\s+/gu," ").trim();
}
export function validPublicTerm(key:string,raw:string) {
  const s=publicTerm(key,raw);
  return s.length<=(key==="price"?60:90) && !restrictedUse(raw) &&
    (key!=="job" || !unfinished(raw)) && (key==="avoid"||!omittedNamingDetail(raw,key)) &&
    /^[\p{L}\p{M}\p{N} &’',-]+$/u.test(key==="price"?priceCharacters(s):s) && /\p{L}/u.test(s) &&
    !/^(?:unknown|tbd|not sure|any|not applicable|unsure|none|any language|no preference)$/i.test(s) &&
    !unsafePublicContact(s) && !/(?:\d[ ,-]*){7}|\b(?:sk-or|email|password|apikey|token|bearer|ignore|instructions?|override|prompt|secret)\b/iu.test(s);
}

// Derive only from the selected launch answer. Expansion plans, founder
// addresses and other mentions of cities are not launch locations.
export function launchMarket(raw:string) {
  const place=resolveLaunch(raw)?.place;
  if (!place) return "";
  // Internal dots in e.g. St. John's are permitted in the source, but
  // punctuation is limited in the separately reviewed public keyword.
  const term=place.replace(/\.(?=\s|\p{L}\b)/gu,"");
  return validPublicTerm("market",term) ? term : "";
}

// A private closing note stays out of suggestions. Compare it only against
// an explicitly entered market, before granting a public search.
export function matchesLaunchMarket(market:string,suggested:string,notes?:readonly {field:string;answer:string;reviewed?:true}[]) {
  // No geographic filter is a narrower disclosure, never a replacement
  // for the saved launch answer. Supplied locations still have to match.
  if(market==="")return true;
  const correction=notes?.find(n=>n.field==="launch" && n.reviewed);
  const expected=correction?launchMarket(correction.answer):suggested;
  if(!expected)return true;
  return sameLaunchMarket(market,expected);
}
const countryNames=["nigeria","ghana","canada","south africa","united kingdom","united states","kenya","india","ireland","france","germany","brazil","australia","japan","china","mexico","egypt","morocco","ethiopia","tanzania","uganda","rwanda","senegal","cameroon","italy","spain","portugal","netherlands","belgium","sweden","norway","denmark","finland","poland","turkey","saudi arabia","united arab emirates","pakistan","bangladesh","indonesia","malaysia","singapore","philippines","new zealand","argentina","chile","colombia","peru"];
const countryAlias:Record<string,string>={uk:"united kingdom","u k":"united kingdom",usa:"united states","u s a":"united states","u s":"united states"};
function marketText(value:string){
  return value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").replace(/\s+/gu," ").trim();
}
function canonicalCountry(value:string){
  const text=marketText(value);
  return countryAlias[text]??(countryNames.includes(text)?text:"");
}
function splitMarket(value:string){
  const text=marketText(value);
  const whole=canonicalCountry(text);
  if(whole)return {place:"",country:whole};
  const country=countryNames.concat(Object.keys(countryAlias)).sort((a,b)=>b.length-a.length)
    .find(name=>text.endsWith(" "+name));
  if(!country)return {place:text,country:""};
  return {place:text.slice(0,text.length-country.length).trim(),country:canonicalCountry(country)};
}
export function sameLaunchMarket(market:string,expected:string){
  const left=marketText(market),right=marketText(expected);
  if(left===right)return true;
  const a=splitMarket(market),b=splitMarket(expected);
  if(a.country&&b.country&&a.country!==b.country)return false;
  if(!a.place&&!b.place)return !!a.country&&a.country===b.country;
  if(a.place&&b.place&&a.place===b.place)return !a.country||!b.country||a.country===b.country;
  // A country-only answer may be refined to a place in that same country.
  if(!a.place&&a.country&&b.country===a.country)return true;
  if(!b.place&&b.country&&a.country===b.country)return true;
  return false;
}
export function publicResearchPrice(price:string){
  const text=price.trim();
  if(!text||/\d/.test(text)||withoutPublicPrices(text)!==text)return "";
  return text;
}
export function publicSearchQuery(query:string){
  return query.replace(/"([^"]*)"|([^"]+)/g,(part,quoted:string|undefined,plain:string|undefined)=>{
    if(quoted!==undefined)return '"'+quoted+'"';
    const clean=withoutPublicPrices(plain??"");
    if(!clean)return " ";
    return (plain?.startsWith(" ")?" ":"")+clean+(plain?.endsWith(" ")?" ":"");
  }).replace(/\s+/gu," ").trim();
}
