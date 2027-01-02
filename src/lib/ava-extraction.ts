import type {AvaCoverage,AvaMemory,AvaTurn} from "./ava-supervisor";
import {launchSpanOK,uncertainValue} from "./ava-current";
import {privateAvaText} from "./ava-privacy";
import {restrictedUse} from "./ava-publication";
import {validCulture} from "./naming-culture";

const intents=["place","online_only","price","channels","culture","unrelated","uncertain","other"] as const;
export type ExtractionIntent=typeof intents[number];
type Input={field:string;quote:string;intent?:ExtractionIntent;value?:string};
export type AvaExtraction=Required<Input>&{turn:number;status:AvaCoverage["status"]};

// The existing single assessment request owns extraction. Never issue an
// extra provider call for a field, clarification or failed schema check.
export function assessmentFormat(fields:string[],statuses:readonly string[]) {
  const object=(properties:Record<string,unknown>)=>({
    type:"object",additionalProperties:false,required:Object.keys(properties),properties,
  });
  const list=(items:unknown)=>({type:"array",items});
  const text={type:"string"},field={...text,enum:fields};
  return {type:"json_schema",json_schema:{name:"ava_interview_v2",strict:true,schema:object({
    clarification:text,
    updates:list(object({field,status:{...text,enum:statuses},quote:text,intent:{...text,enum:intents},value:text})),
    questions:list(object({field,question:text})),
    strategy:list(object({title:text,proposal:text,fields:list(field)})),
  })}};
}

export const extractionInstructions=[
  "Classify the meaning of each answer, even if indirect, in any English style. In each update, quote a supporting clause including qualifications, and copy the smallest complete positive value exactly from that quote. Preserve punctuation inside amounts, currency, precision, spelling and accents. Never translate, complete, or invent the value.",
  "Use launch with intent place for the first or current market, or online_only for a stated exclusively online launch without a city. A shop website alone is not a launch. Choose the actual launch over a home, supplier, later goal or unrelated place. For price and channels use the matching intent with separate values. For an explicit naming language, community or cultural tradition use field roots, intent culture and the exact preferred label. Never infer a preference from a founder's identity, family, location or language spoken.",
  "Mark explicit replacements corrected and select only the new value. A withdrawal without replacement, refusal, unknown, contradiction or unresolved alternative has intent uncertain and empty value. A background mention alone has intent unrelated and empty value. For other topics use intent other with an empty value and exact quote as before.",
].join("\n");

const target:Record<string,readonly ExtractionIntent[]>={
  launch:["place","online_only"],price:["price"],channels:["channels"],roots:["culture"],
};
const positive=(status:string)=>["confirmed","corrected","planned"].includes(status);
const blocked=(s:string)=>privateAvaText(s)||restrictedUse(s)||/\b(?:private|confidential)\b/i.test(s);
const word=/[\p{L}\p{M}\p{N}]/u;
function span(answer:string,quote:string,value:string){
  if (!value || value!==value.trim())return;
  if(!quote.includes(value)){
    const found=originalSpan(quote,value);
    if(!found)return;
    value=found;
  }
  const start=answer.indexOf(quote)+quote.indexOf(value);
  const end=start+value.length;
  const before=answer.slice(0,start),after=answer.slice(end);
  // A substring can still be a fragment of a word, a decimal or a range.
  if(word.test(before.slice(-1))&&word.test(value[0]) || word.test(after[0]??"")&&word.test(value.slice(-1)))return;
  return {before,after};
}

// Structural malformed output rejects the assessment. An unsupported meaning
// instead holds just that field and does not discard a valid sibling answer.
export function validExtractionShape(u:Input,answer:string) {
  if(u.intent===undefined && u.value===undefined)return true; // pre-v2 assessments
  if(!u.intent||!intents.includes(u.intent)||typeof u.value!=="string")return false;
  if(["other","unrelated","uncertain"].includes(u.intent))return u.value==="";
  return target[u.field]?.includes(u.intent) && !!span(answer,u.quote,u.value);
}
export function supportedValue(u:Input,answer:string){
  if(!u.value||!u.intent||!answer.includes(u.quote)||blocked(answer))return false;
  const part=span(answer,u.quote,u.value);
  if(!part)return false;
  const left=part.before.split(/[.!?;]\s+|\s+(?:but|instead|however|though)\s+|,\s+/i).at(-1)??"";
  const right=part.after.split(/[.!?;,]|\s+(?:but|though|instead)\s+/i)[0];
  if(uncertainValue(left+u.value) || /^\s+or\s/i.test(right) ||
     /\b(?:not|never|no longer|without|rather than|instead of|avoid|exclude|except|don['’]t|do not|used to)\s+(?:(?:an?|the|in|via|using|through|to|use|on|want|include|list|mention|put)\s+)*$/i.test(left) ||
     /^\s+(?:is|was|would be)\s+(?:wrong|not|only a possibility)\b/i.test(right))return false;
  switch(u.intent){
    case "online_only": case "place": return launchSpanOK(answer,u.quote,u.value,u.intent);
    case "culture":
      return validCulture(u.value) && !/\b(?:speak|speaks|spoke|heritage|grew up|born|from|fluent in)\s*$/i.test(left) &&
        !/\b(?:or|neither|any|none|unknown|undecided|skip|no preference)\b/i.test(u.value);
    case "price":
      // A supplier charge is not the customer price.
      return !/\b(?:(?:we|i) (?:pay|paid|owe|spend|spent)|(?:our |my )?(?:supplier|vendor|manufacturer)\b|(?:wholesale|input|unit) cost)\b/i.test(left) &&
        u.value.length<=60 && !/(?:\p{Sc}|\d[.,])\s*$/u.test(part.before) &&
        !/^[.,]\d/u.test(part.after) && !/^\d+$/u.test(u.value) &&
        !/^(?:not|no|none|unknown|unsure|skip|pass)\b/i.test(u.value);
    case "channels":
      return !/\b(?:support|service|enquir(?:y|ies)|questions|photos|marketing|advertising)\s+only\b/i.test(right) &&
        u.value.length<=140 && /\p{L}/u.test(u.value) &&
        !/^(?:not|no|none|unknown|unsure|skip|pass)\b/i.test(u.value);
    default:return false;
  }
}

function current(m:AvaMemory,field:"roots"|"launch"){
  const row=m.coverage.find(r=>r.field===field);
  if(!row||!positive(row.status))return;
  const last=row.evidence.at(-1);
  const t=m.turns.find(t=>t.id===last?.turn);
  if(!t||t.reviewRequired||m.voiceChecks?.some(c=>c.turn===t.id||c.replyTurn===t.id&&c.status!=="clarified"))return;
  const item=t.extractions?.find(x=>x.field===field);
  if(!item||item.turn!==t.id||!positive(item.status)||item.value!==last?.quote ||
     !validExtractionShape(item,t.answer)|| !supportedValue(item,t.answer))return;
  return item;
}
export function verifiedMarket(m:AvaMemory){
  const item=current(m,"launch");
  if(!item || m.topUp?.some(n=>n.field==="launch" && n.answer.trim()))return;
  const place=item.intent==="online_only" && !/^online[ -]only$/i.test(item.value) ? "Online only" : item.value;
  return {place,turn:item.turn,value:item.value};
}

// undefined permits the old interview reader. "" deliberately suppresses
// fallback after a correction, a skip or an unconfirmed voice spelling.
export function cultureSource(m:AvaMemory){
  const events=m.turns.flatMap(t=>(t.extractions??[]).filter(x=>x.field==="roots"));
  const latest=events.at(-1);
  if(!latest)return undefined;
  const item=current(m,"roots");
  if(!item||item.intent!=="culture"||latest!==item||
     m.coverage.some(r=>["roots","style","naming"].includes(r.field)&&["declined","not_applicable","contradiction"].includes(r.status)))return null;
  return item;
}
export function currentCulture(m:AvaMemory):string|undefined{
  const item=cultureSource(m);
  if(item===undefined)return;
  if(!item)return "";
  const turn=m.turns.find(t=>t.id===item.turn);
  if(turn?.mode==="voice")return m.spellings?.find(s=>s.kind==="language"&&s.turn===item.turn&&s.heard===item.value)?.value??"";
  return item.value;
}

// Match only whole tokens. Their offsets always refer to the original string.
// Currency symbols, signs, and separators within a number are significant.
function tokens(text:string){
  return Array.from(text.matchAll(/\p{N}+(?:[.,]\p{N}+)*|[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*|\p{Sc}|[%+]|[-–—−](?=\s*[\p{Sc}\p{N}])/gu),match=>({
    key:match[0].normalize("NFD").replace(/\p{M}/gu,"").replace(/’/g,"'").replace(/[–—−]/g,"-").toLowerCase(),
    start:match.index!,end:match.index!+match[0].length,
  }));
}
export function originalSpan(answer:string,proposed:string){
  if(!proposed.trim() || proposed.length>MAX_SPAN)return;
  const hay=tokens(answer),needle=tokens(proposed);
  if(!needle.length)return;
  const matches=hay.filter((_,i)=>needle.every((part,j)=>part.key===hay[i+j]?.key));
  if(matches.length!==1){
    if(needle.length<2)return;
    const windows=hay.flatMap((_,i)=>{
      const slice=hay.slice(i,i+needle.length);
      if(slice.length<2)return [];
      const hit=slice.filter((part,j)=>part.key===needle[j]?.key||needle.some(item=>item.key===part.key)).length;
      return hit/needle.length>=0.8?[{start:slice[0].start,end:slice.at(-1)!.end}]:[];
    });
    if(windows.length!==1)return;
    const quote=answer.slice(windows[0].start,windows[0].end);
    if(quote.length<=MAX_SPAN)return quote;
    return;
  }
  const first=matches[0],last=hay[hay.indexOf(first)+needle.length-1];
  // Keep surrounding punctuation if it too is verbatim.
  const start=first.start-needle[0].start;
  const quote=start>=0&&answer.startsWith(proposed,start) ? proposed : answer.slice(first.start,last.end);
  if(quote.length<=MAX_SPAN)return quote;
}
const MAX_SPAN=180;
