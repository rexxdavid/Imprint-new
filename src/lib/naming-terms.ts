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
// Match whole amounts before deciding whether a number is money. Consuming
// just the "m" in "500 ml" or the "k" in "4 kids" corrupts useful search terms.
const amount=String.raw`\p{Nd}+(?:[.,٫٬]\p{Nd}+|\s\p{Nd}{3})*(?:\s*(?:bn|[kmb]|thousand|million|billion)(?![\p{L}\p{M}]))?`;
const currency=String.raw`(?:[A-Z]{1,2}\$|\p{Sc}|${priceCurrencies})`;
const priceToken=new RegExp([
  String.raw`(?<![\p{L}\p{M}\p{N}])`,
  String.raw`(?:(?<cue>prices?|priced|costs?|costing|pays?|paid|charges?|charging|under|from|for|at|between)(?:\s+(?:is|of|at|about|around|just|only))?\s+)?`,
  String.raw`(?:(?<prefix>${currency}|N)\s*)?(?<first>${amount})`,
  String.raw`(?:\s*(?:to|[-–—]|and)\s*(?:(?<secondPrefix>${currency}|N)\s*)?(?<second>${amount}))?`,
  String.raw`(?:\s*(?<suffix>${currency}))?(?:\s*(?<rate>per\s+\p{L}+|each))?`,
  String.raw`(?![\p{L}\p{M}\p{N}])`,
].join(""),"giu");
const quantity=/^[\s-]*(?:ml|cl|dl|l|litres?|liters?|mg|kg|g|grams?|oz|lb|cm|mm|km|pcs|pieces?|units?|packs?|bottles?|servings?|people|kids|children|adults|minutes?|hours?|days?|weeks?|months?|years?)\b/iu;

type PriceToken={cue?:string;prefix?:string;first:string;secondPrefix?:string;second?:string;suffix?:string;rate?:string};
function isPrice({cue,prefix,first,secondPrefix,second,suffix,rate}:PriceToken,next:string){
  if(suffix||rate||cue&&/^(?:pric|cost|pay|paid|charg)/i.test(cue))return true;
  // The N in N1 highway, N7 Bikes or N26 isn't an unambiguous currency sign.
  const money=(mark:string|undefined,value:string)=>mark&&(!/^n$/i.test(mark)||!/^\p{Nd}{1,2}$/u.test(value));
  if(money(prefix,first)||second&&money(secondPrefix,second))return true;
  if(quantity.test(next))return false;
  if(cue&&/^(?:under|between)/i.test(cue))return true;
  // Don't strip product marks, race distances or short unmarked numbers.
  // Exact candidate names are separately quoted by publicSearchQuery.
  const keep=(value:string,mark?:string)=>/^[1-9]M$/.test(value)||
    /^\d+k$/i.test(value)&&/^\s+run\b/i.test(next)||
    /^\p{Nd}{1,2}$/u.test(value)&&(!!mark||!cue&&!second||/^[-–]\p{L}/u.test(next));
  return !(keep(first,prefix)&&(!second||keep(second,secondPrefix)));
}
export function withoutPublicPrices(query:string){
  return query.normalize("NFKC")
    .replace(priceToken,(token,...args)=>{
      const fields=args.at(-1) as PriceToken;
      const source=args.at(-2) as string,offset=args.at(-3) as number;
      return isPrice(fields,source.slice(offset+token.length))?" ":token;
    })
    .replace(/\p{Sc}/gu," ")
    .replace(/\s+/gu," ").trim();
}
// A job is optional. If it describes a price, omit the whole phrase so
// searches don't inherit a fragment like "Order a cake for" or "Meals under".
export function publicResearchJob(job:string){
  const text=job.normalize("NFKC").replace(/\s+/gu," ").trim();
  return withoutPublicPrices(text)===text?text:"";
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
const marketAlias:Record<string,string>={uk:"united kingdom","u k":"united kingdom",usa:"united states",us:"united states","u s":"united states","u s a":"united states",uae:"united arab emirates"};
function marketText(value:string){
  return value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu," ").replace(/\s+/gu," ").trim();
}
function marketPart(value:string){
  const text=marketText(value);
  return Object.hasOwn(marketAlias,text)?marketAlias[text]:text;
}
// A comma can introduce a country qualifier or a second (possibly future)
// market. Only accept the former. Use ICU's region names, not the much
// smaller set of markets for which we support a local domain registry.
let countries:Set<string>|undefined;
function isCountry(value:string){
  if(!countries){
    countries=new Set();
    const labels=new Intl.DisplayNames(["en"],{type:"region",fallback:"none"});
    const letters="ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    for(const a of letters)for(const b of letters){
      const region=labels.of(a+b);
      if(region) countries.add(marketText(region));
    }
  }
  return countries.has(value);
}
export function sameLaunchMarket(market:string,expected:string){
  const a=market.split(",").map(marketPart),b=expected.split(",").map(marketPart);
  if(a.includes("")||b.includes(""))return false;
  const [shorter,longer]=a.length<=b.length?[a,b]:[b,a];
  if(!shorter.every((place,index)=>place===longer[index]))return false;
  if(shorter.length===longer.length)return true;
  // Don't accept a second country, a second city or a swapped state.
  return longer.length===shorter.length+1 && !isCountry(shorter.at(-1)!) && isCountry(longer.at(-1)!);
}
export function publicResearchPrice(price:string){
  const text=price.trim();
  if(!text||/\p{N}/u.test(text)||withoutPublicPrices(text)!==text)return "";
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
