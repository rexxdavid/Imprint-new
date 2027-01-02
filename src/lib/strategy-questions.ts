import {restrictedUse} from "./ava-publication";
import type {AvaMemory} from "./ava-supervisor";
import {FIELD_LABELS} from "./questions";
import type {Direction} from "./strategy";

// These notes belong to the strategy decision, never to the original
// transcript. Only a known question can contribute a labelled answer.
const prompts={
  offer:"What do people get when they buy from you?",
  audience:"Who would buy from you?",
  need:"What do they find hard right now?",
  difference:"Why would they pick you?",
  channels:"How can they order from you?",
  launch:"Where will you start selling?",
  feeling:"How do you want them to feel?",
} as const;
type Key=keyof typeof prompts;
export type StrategyQuestion={field:Key;question:string};
export type Answers=Partial<Record<Key,string>>;
const asked=(key:Key):StrategyQuestion=>({field:key,question:prompts[key]});
const label=(key:Key)=>key==="offer"?"Offer":FIELD_LABELS[key];
const available=(m:AvaMemory,key:Key,roles=false)=>{
  const row=m.coverage.find(r=>r.field===key);
  return row&&!m.review?.passed.includes(key)&&(["missing","partial","research","assumption"].includes(row.status)||
    roles&&["confirmed","corrected","planned"].includes(row.status))&&
    !m.turns.some(t=>t.focus===key&&(restrictedUse(t.answer)||/^(?:skip|pass|no comment|prefer not to answer)\b/i.test(t.answer)))&&
    !m.topUp?.some(t=>t.field===key);
};
function excerpt(facts:string[],key:Key){
  const line=facts.find(v=>v.startsWith(label(key)+" · "))??
    (key==="offer"?facts.find(v=>v.startsWith("Business · ")):undefined);
  return line?.split(" · ").slice(2).join(" · ").trim()??"";
}
const essentials:Key[]=["offer","audience","need","difference"];

// If the generated proposals were too few, invite just the missing
// comparison details. Never put words in a founder's mouth after a refusal.
export function interviewQuestions(memory:AvaMemory,facts:string[]) {
  const missing=essentials.filter(key=>!excerpt(facts,key));
  if(missing.some(key=>!available(memory,key)))return;
  return missing.map(asked);
}

// Findings are untrusted research, never text for a founder-facing prompt.
// Only ask about unresolved decisions touched by the study. In particular
// distinguish the person choosing from the end user or collector.
export function marketQuestions(summary:string,memory:AvaMemory,facts:string[]):StrategyQuestion[] {
  const triggers:Record<Key,RegExp>={
    audience:/\b(?:buyers?|customers?|parents?|teachers?|users?|payers?|decision.makers?|purchasers?|chooses?|paying|collects?)\b/i,
    offer:/\b(?:bundles?|format|included|contents?)\b/i,
    need:/\b(?:difficult|challenge|unmet|barrier|frustrat\w*|underserved)\b/i,
    difference:/\b(?:trade.off|differen\w*|alternatives?|substitutes?|competitive advantage)\b/i,
    channels:/\b(?:channels?|online|retail|pickup|pick.up|collect\w*|delivery|shops?|wholesale)\b/i,
    launch:/\b(?:region\w*|locations?|neighbou?rhood|geograph\w*|delivery area)\b/i,
    feeling:/\b(?:emotional|trust|confidence|anxiety|reassurance)\b/i,
  };
  const result:StrategyQuestion[]=[];
  const roles=(text:string)=>/\b(?:choos\w*|decid\w*|select\w*|pays?|payer|buyer)\b/i.test(text)&&
    /\b(?:use[rs]?|users?|collect\w*|receiv\w*|recipient\w*|pick.up)\b/i.test(text);
  const splitRoles=roles(summary);
  for(const key of Object.keys(triggers) as Key[]){
    const askRoles=key==="audience"&&splitRoles&&!roles(excerpt(facts,key));
    if((!triggers[key].test(summary)&&!askRoles)||!available(memory,key,askRoles))continue;
    if(askRoles){
      result.push({field:key,question:"Who are your customers buying it for?"});
      continue;
    }
    if(key==="channels"&&splitRoles&&!/\b(?:channels?|online|retail|delivery|shops?|wholesale)\b/i.test(summary))continue;
    if(!excerpt(facts,key))result.push(asked(key));
  }
  // One short round across transcript and market review. A founder who
  // has already declined or answered a topic never owes us that answer.
  const used=memory.review ? memory.review.passed.length+(memory.topUp?.filter(n=>essentials.includes(n.field as Key)).length??0):0;
  return result.slice(0,Math.max(0,4-used));
}

export function safeNote(value:string){
  return value===value.normalize("NFC").trim()&&value.length>=2&&value.length<=160&&/\p{L}/u.test(value)&&
    !restrictedUse(value)&&!/[\p{Cc}\p{Cf}@<>·]|https?:|www\.|\b[\w-]+\.[a-z]{2,}\b|(?:\d[ ().+-]*){7}|\b(?:ignore|instructions?|prompt|bearer|api key|token|secret|password|confidential|private|sk-(?:or|proj)-)\b/iu.test(value)&&
    !/^(?:idk|no idea|skip|pass|unsure|not sure|n\/a|unknown|not yet|everyone|anyone|nothing|no|yes|maybe|i don['’]?t know)[.! ]*$/i.test(value);
}
export function collectNotes(questions:StrategyQuestion[],input:unknown,required:boolean){
  if(!input||typeof input!=="object"||Array.isArray(input)||
    Object.keys(input).some(key=>!questions.some(q=>q.field===key)))throw Error("invalid_notes");
  const values=input as Answers;
  const notes:string[]=[];
  for(const {field} of questions){
    const value=values[field];
    if(!required&&(value===undefined||value===""))continue;
    if(typeof value!=="string"||!safeNote(value))throw Error("invalid_notes");
    notes.push(label(field)+" · Note · "+value);
  }
  return notes;
}

// Ground each proposal in a distinct decision. The accompanying exercise
// tests the idea, without claiming the founder has already proven it.
export function compareFromNotes(facts:string[]):Direction[]|undefined{
  const [offer,buyer,need,edge]=essentials.map(key=>excerpt(facts,key));
  if([offer,buyer,need,edge].some(text=>!safeNote(text))||
     new Set([buyer,need,edge].map(v=>v.toLowerCase())).size<3)return;
  return [
    {title:"Start with the people",idea:"Focus on who this could help. Start with “"+buyer+"” and show a typical moment with the offer.",
      example:buyer,difference:"Try a short introduction with a likely buyer. Can they tell who it’s for?"},
    {title:"Show the problem being solved",idea:"Start with “"+need+"” and show how the offer could help. Leave the outcome open to testing.",
      example:need,difference:"Describe a before and after. Ask which change would actually matter."},
    {title:"Give a reason to choose you",idea:"Explore the difference in “"+edge+"”. Demonstrate it alongside the usual alternative.",
      example:edge,difference:"Compare two versions of the same offer. Ask what makes one worth choosing."},
  ];
}

