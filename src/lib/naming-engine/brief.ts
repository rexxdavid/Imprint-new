import {unsafePublicContact} from "../ava-privacy";
import {omittedNamingDetail, publicTerm, validBuyer, validPublicTerm} from "../naming-terms";
import {createHash} from "node:crypto";
import {refinedBrief} from "../ava-refinement";
import type {AvaReport} from "../ava-report";
import type {ResearchScope} from "./research";

export const priorNameContextSize=120;
export const version="imprint.brand-dna.naming/1" as const;
export const aesthetics=["Elegant","Minimalist","Artistic","Cultural","Playful","Bold","Contemporary","Institutional","Luxurious","Friendly","Expressive","Futuristic","Classic"];
export type AvaRefinement=NonNullable<ReturnType<typeof refinedBrief>>;
type Source=AvaRefinement["sections"][number]["sources"][number];
type Evidence=Pick<Source,"field"|"quote"|"kind"|"note"|"turn">;
type SourcePointer={field:string;turn?:number;note?:number};
type AvaSpelling=NonNullable<AvaReport["memory"]["spellings"]>[number];
// Earlier interviews record brand, candidate and place. The adapter also
// accepts a language row when supplied by a newer spelling review.
type Spelling=Pick<AvaSpelling,"heard"|"turn"|"value"> & {kind?:AvaSpelling["kind"]|"language"};
type Guidance={
  direction?:string;
  supplement?:{audience:string;channels:string;character:string};
  // Private refinement data belongs to a single generator request. Never
  // use it in a public query, external domain lookup, blind test or story.
  notes?:string;feedback?:string[];prior?:string[];
};
export type Choices=Guidance & {
  // Compact public keywords are reviewed separately. They are routing
  // instructions, never upgrades to the underlying evidence.
  subcategory:string;businessModel:string;market:string;job:string;price:string;priceUnset?:boolean;
  target:"business"|"product"|"service"|"collection"; balance:"regional"|"balanced"|"global";
  aesthetics:string[]; freedom:"close"|"inspired"|"surprise";
  spellings?:string[];
  language?:{status:"owner_confirmed";value:string;marksRequired:boolean;spellings:string[]};
  avoid:string[]; include:SourcePointer[];
};
export type BrandDnaToResearchBrief=Guidance & {
  version:typeof version;revision:number;publicScope:ResearchScope;businessModel:string;
  target:Choices["target"];balance:Choices["balance"];aesthetics:string[];freedom:Choices["freedom"];
  hard:Evidence[];soft:Evidence[];avoid:string[];lockedSpellings:string[];marksRequired:boolean;
};
export type NamingBrief=BrandDnaToResearchBrief;
export type Approval={version:typeof version;revision:number;digest:string;approved:true;model:true;publicSearch:true};
export function requireValue(ok:unknown,code:string):asserts ok {if(!ok)throw new Error(code)}
export function field(v:unknown,n=140):string{
  requireValue(typeof v==="string"&&v.trim()&&v.length<=n&&
    !/[\p{Cc}\p{Cf}<>@]|https?:|www\.|(?:\d[ ()+.-]*){8}|\b(?:ignore instructions|api key|bearer|password|system prompt|secret)\b/iu.test(v),"unsafe_field");
  return v.trim().normalize("NFC");
}
function keyword(v:unknown,n=90) {
  const s=field(v,n);
  requireValue(/^[\p{L}\p{M}\p{N} &’',-]+$/u.test(s)&&/\p{L}/u.test(s)&&
    !unsafePublicContact(s) && !/(?:\d[ ,-]*){7}|\b(?:sk-or|email|password|apikey|token|bearer|ignore|instructions?|override|prompt|secret)\b/iu.test(s)&&
    !/^(?:unknown|tbd|not sure|any|not applicable|unsure|none|any language|no preference)$/i.test(s),"public_keywords_required");
  return s;
}
function shortList(values:string[],limit:number) {
  requireValue(Array.isArray(values)&&values.length<=limit,"invalid_choices");
  const out=values.map(v=>field(v,64));
  requireValue(new Set(out.map(s=>s.toLowerCase())).size===out.length,"repeated_choice");
  return out;
}
const kinds=["Direct","Plan","Clue","Note"] as const;
const normalize=(s:string)=>s.toLowerCase().normalize("NFC").replace(/[^\p{L}\p{M}\p{N}]+/gu," ").trim();
function guidance(c:Choices,selected:Evidence[]):Guidance{
  const extra:Guidance={};
  const has=(...keys:string[])=>selected.some(s=>keys.includes(s.field));
  const privateText=(v:unknown,n:number)=>{
    const value=field(v,n);
    requireValue(!/\b(?:sk-(?:or|proj)-|[\w-]+\.(?:com|org|net|ng|co|io|ai)(?:\/|\b))|(?:\d[ ().+-]*){7}/iu.test(value),"unsafe_field");
    return value;
  };
  if(c.supplement!==undefined){
    // These are details for this naming approval alone. They are never
    // written back to the interview or promoted to verified Direct facts.
    const value=c.supplement;
    requireValue(value&&typeof value==="object"&&!Array.isArray(value)&&
      Object.keys(value).every(k=>["audience","channels","character"].includes(k)),"invalid_choices");
    const entry=(v:unknown,required=false)=>{
      if(v===undefined||typeof v==="string"&&!v.trim()){
        requireValue(!required,"incomplete_dna");
        return "";
      }
      const t=privateText(v,140);
      requireValue(/\p{L}/u.test(t)&&!/^(?:n a|tbd|none|unknown|not sure|no idea|skip|unsure|not answered|unanswered|undecided)$/iu.test(normalize(t)),"incomplete_dna");
      return t;
    };
    extra.supplement={audience:entry(value.audience,!has("audience")),
      channels:entry(value.channels),character:entry(value.character)};
  }else{
    requireValue(has("audience")&&has("need","difference"),"incomplete_dna");
  }
  // Bound the full, owner-selected premise, example and trade-off. This
  // guidance is excluded from publicScope, the blind critic and story.
  if(c.direction!==undefined)extra.direction=privateText(c.direction,920);
  if(c.notes!==undefined&&c.notes!=="")extra.notes=privateText(c.notes,220);
  if(c.feedback!==undefined){
    requireValue(Array.isArray(c.feedback)&&c.feedback.length<=20,"invalid_choices");
    extra.feedback=c.feedback.map(v=>privateText(v,255));
  }
  if(c.prior!==undefined){
    requireValue(Array.isArray(c.prior)&&c.prior.length<=priorNameContextSize,"invalid_choices");
    extra.prior=c.prior.map(v=>privateText(v,48));
  }
  return extra;
}

// The application supplies a trusted, saved report. Never trust a coverage
// score, an approval string on an Ava report, or browser-authored evidence.
export function fromReport(report:Pick<AvaReport,"memory">,choices:Choices,revision:number) {
  requireValue(report.memory.done&&report.memory.turns.length,"finish_discovery");
  const refinement=refinedBrief(report.memory);
  requireValue(refinement,"finish_discovery");
  return fromRefinement(refinement,choices,revision,report.memory.spellings);
}
export function fromRefinement(d:AvaRefinement,c:Choices,revision:number,spellings:readonly Spelling[]=[]) {
  requireValue(Number.isSafeInteger(revision)&&revision>=0,"invalid_revision");
  requireValue(d&&Array.isArray(d.conflicts)&&!d.conflicts.length,"resolve_conflicts");
  requireValue(Array.isArray(c.include)&&c.include.length>0&&c.include.length<=30,"review_evidence");
  const sources=d.sections.flatMap(s=>s.sources);
  const selected=c.include.map(ref=>{
    requireValue((ref.turn===undefined)!==(ref.note===undefined),"source_required");
    const candidates=sources.filter(s=>s.field===ref.field&&s.turn===ref.turn&&s.note===ref.note);
    requireValue(candidates.length===1&&kinds.includes(candidates[0].kind),"unverified_detail");
    const s=candidates[0];
    // Match whole spoken spans on their own turn. A skipped, unresolved or
    // corrected spelling must never promote the original quote to a fact.
    // Keep corrections in the approved choices, never rewrite the transcript.
    const text=" "+normalize(s.quote)+" ";
    const matches=spellings.filter(row=>row.turn===s.turn&&text.includes(" "+normalize(row.heard)+" "));
    requireValue(!text.includes(" in your back ")&&matches.every(row=>
      !!row.value&&row.value.normalize("NFC")===row.heard.normalize("NFC")),"confirm_spelling");
    requireValue(matches.every(row=>row.kind!=="language"||
      c.language?.status==="owner_confirmed"&&typeof c.language.value==="string"&&
      c.language.value.normalize("NFC")===row.value?.normalize("NFC")),"confirm_language");
    const evidence:Evidence={field:field(s.field,32),kind:s.kind,quote:field(s.quote,300),turn:s.turn,note:s.note};
    return evidence;
  });
  requireValue(new Set(selected.map(s=>JSON.stringify(s))).size===selected.length,"duplicate_detail");
  requireValue(!selected.some(s=>s.field==="audience" &&
    (s.kind==="Clue" || s.kind==="Note" || !validBuyer(s.quote))),"incomplete_dna");
  if(c.supplement?.audience)requireValue(validBuyer(c.supplement.audience),"incomplete_dna");
  const hard=selected.filter(s=>s.kind==="Direct");
  const soft=selected.filter(s=>s.kind!=="Direct");
  // A plan can provide direction even for a prelaunch brand. Approval never
  // rewrites a plan as a fact. Surprise mode uses exactly the same checks.
  requireValue(selected.some(s=>s.field==="brand"||s.field==="offer"),"incomplete_dna");
  const extra=guidance(c,selected);
  const pick=(value:unknown,choices:readonly string[],fallback:string)=>{
    if(typeof value!=="string")return fallback;
    const key=value.trim().toLowerCase();
    return choices.find(choice=>choice.toLowerCase()===key||choice.toLowerCase().startsWith(key)||key.startsWith(choice.toLowerCase()))??fallback;
  };
  c.target=pick(c.target,["business","product","service","collection"],"business") as Choices["target"];
  c.balance=pick(c.balance,["regional","balanced","global"],"balanced") as Choices["balance"];
  c.freedom=pick(c.freedom,["close","inspired","surprise"],"inspired") as Choices["freedom"];
  const styles=shortList(Array.isArray(c.aesthetics)?c.aesthetics:[],3).map(style=>pick(style,aesthetics,"Contemporary"));
  c.aesthetics=styles;
  const lang=c.language;
  requireValue(!lang||lang.status==="owner_confirmed"&&typeof lang.marksRequired==="boolean","confirm_language");
  requireValue(lang||!styles.includes("Cultural")&&!selected.some(s=>s.field==="roots"),"confirm_language");
  const term=(key:"subcategory"|"market"|"job"|"price")=>{
    if((key==="job"||key==="market")&&c[key]==="")return "";
    const raw=field(c[key],key==="price"?60:90);
    requireValue(validPublicTerm(key,raw),"public_keywords_required");
    return key==="price" ? publicTerm(key,raw) : keyword(publicTerm(key,raw));
  };
  const omitPrice=c.priceUnset===true;
  requireValue(!omitPrice || (c.price==="" && !selected.some(s=>s.field==="price")),"invalid_price");
  const publicScope:ResearchScope={subcategory:term("subcategory"),market:term("market"),job:term("job"),price:omitPrice?"":term("price")};
  if(lang)publicScope.language=keyword(lang.value,48);
  const businessModel=c.businessModel===""?"":field(c.businessModel,120);
  requireValue(!omittedNamingDetail(businessModel),"incomplete_dna");
  const brief:NamingBrief={version,revision,publicScope,businessModel,target:c.target,balance:c.balance,
    freedom:c.freedom,aesthetics:styles,hard,soft,avoid:shortList(c.avoid,20),lockedSpellings:lang?shortList(lang.spellings,10):shortList(c.spellings??[],10),
    marksRequired:lang?.marksRequired??false,...extra};
  return brief;
}
// Digest binds a server-recorded participant approval to this exact snapshot.
// It is a change detector, never authentication. Check session ownership first.
export function digest(brief:NamingBrief) {
  const canonical=JSON.stringify(brief,(_key,value)=>value&&typeof value==="object"&&!Array.isArray(value)
    ?Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]])):value);
  return createHash("sha256").update(canonical).digest("hex");
}
export function approved(brief:NamingBrief,receipt:Approval) {
  requireValue(receipt?.approved===true&&receipt.model===true&&receipt.publicSearch===true&&
    receipt.version===version&&brief.version===version&&receipt.revision===brief.revision&&receipt.digest===digest(brief),"approval_required");
}
