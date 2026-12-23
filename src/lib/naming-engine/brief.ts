import {createHash} from "node:crypto";
import {refinedBrief} from "../ava-refinement";
import type {AvaReport} from "../ava-report";
import type {ResearchScope} from "./research";

export const version="imprint.brand-dna.naming/1" as const;
export const aesthetics=["Elegant","Minimalist","Artistic","Cultural","Playful","Bold","Contemporary","Institutional","Luxurious","Friendly","Expressive","Futuristic","Classic"];
export type AvaRefinement=NonNullable<ReturnType<typeof refinedBrief>>;
type Source=AvaRefinement["sections"][number]["sources"][number];
type Evidence=Pick<Source,"field"|"quote"|"kind"|"note"|"turn">;
type SourcePointer={field:string;turn?:number;note?:number};
export type Choices={
  // Compact public keywords are reviewed separately. They are routing
  // instructions, never upgrades to the underlying evidence.
  subcategory:string;businessModel:string;market:string;job:string;price:string;
  target:"business"|"product"|"service"|"collection"; balance:"regional"|"balanced"|"global";
  aesthetics:string[]; freedom:"close"|"inspired"|"surprise";
  language?:{status:"owner_confirmed";value:string;marksRequired:boolean;spellings:string[]};
  avoid:string[]; include:SourcePointer[];
};
export type BrandDnaToResearchBrief={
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

// The application supplies a trusted, saved report. Never trust a coverage
// score, an approval string on an Ava report, or browser-authored evidence.
export function fromReport(report:Pick<AvaReport,"memory">,choices:Choices,revision:number) {
  requireValue(report.memory.done&&report.memory.turns.length,"finish_discovery");
  const refinement=refinedBrief(report.memory);
  requireValue(refinement,"finish_discovery");
  const held=report.memory.spellings?.filter(s=>String(s.kind)==="language")??[];
  return fromRefinement(refinement,choices,revision,held);
}
export function fromRefinement(d:AvaRefinement,c:Choices,revision:number,held:{heard:string;turn:number}[]=[]) {
  requireValue(Number.isSafeInteger(revision)&&revision>=0,"invalid_revision");
  requireValue(d&&Array.isArray(d.conflicts)&&!d.conflicts.length,"resolve_conflicts");
  requireValue(Array.isArray(c.include)&&c.include.length>0&&c.include.length<=30,"review_evidence");
  const sources=d.sections.flatMap(s=>s.sources);
  const selected=c.include.map(ref=>{
    requireValue((ref.turn===undefined)!==(ref.note===undefined),"source_required");
    const candidates=sources.filter(s=>s.field===ref.field&&s.turn===ref.turn&&s.note===ref.note);
    requireValue(candidates.length===1&&kinds.includes(candidates[0].kind),"unverified_detail");
    const s=candidates[0];
    requireValue(!held.some(row=>row.turn===s.turn&&normalize(s.quote).includes(normalize(row.heard)))
      &&!/\bin your back\b/i.test(s.quote),"confirm_spelling");
    const evidence:Evidence={field:field(s.field,32),kind:s.kind,quote:field(s.quote,300),turn:s.turn,note:s.note};
    return evidence;
  });
  requireValue(new Set(selected.map(s=>JSON.stringify(s))).size===selected.length,"duplicate_detail");
  const hard=selected.filter(s=>s.kind==="Direct");
  const soft=selected.filter(s=>s.kind!=="Direct");
  // A plan can provide direction even for a prelaunch brand. Approval never
  // rewrites a plan as a fact. Surprise mode uses exactly the same checks.
  for(const group of [["brand","offer"],["audience"],["need","difference"],["launch","reach"],["channels"],["price"],["feeling","personality","values"]])
    requireValue(selected.some(s=>group.includes(s.field)),"incomplete_dna");
  requireValue(["business","product","service","collection"].includes(c.target)&&
    ["regional","balanced","global"].includes(c.balance)&&["close","inspired","surprise"].includes(c.freedom),"invalid_choices");
  const styles=shortList(c.aesthetics,3);
  requireValue(styles.every(s=>aesthetics.includes(s)),"invalid_style");
  const lang=c.language;
  requireValue(!lang||lang.status==="owner_confirmed"&&typeof lang.marksRequired==="boolean","confirm_language");
  requireValue(lang||!styles.includes("Cultural")&&!selected.some(s=>s.field==="roots"),"confirm_language");
  const publicScope:ResearchScope={subcategory:keyword(c.subcategory),market:keyword(c.market),job:keyword(c.job),price:keyword(c.price,60)};
  if(lang)publicScope.language=keyword(lang.value,48);
  const brief:NamingBrief={version,revision,publicScope,businessModel:field(c.businessModel,120),target:c.target,balance:c.balance,
    freedom:c.freedom,aesthetics:styles,hard,soft,avoid:shortList(c.avoid,20),lockedSpellings:lang?shortList(lang.spellings,10):[],
    marksRequired:lang?.marksRequired??false};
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
