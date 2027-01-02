import {refinedBrief} from "./ava-refinement";
import {namingEntry} from "./naming-access";
import {FIELD_LABELS} from "./questions";
import { declinedClosingAnswer, confirmSpellings, spellingReview, topUpQuestions, validateTopUp, type AvaMemory } from "./ava-supervisor";

// Older interview versions had no language slot. On resume, offer just
// the missing question. Preserve the original order, skips and spellings.
// No saved state changes until a consented user submits the form.
export function closingMemory(m:AvaMemory):AvaMemory {
  const saved=m.spellings??[];
  if (!m.done || saved.length>=5 || saved.some(s=>s.kind==="language")) return m;
  const language=spellingReview(m).find(s=>s.kind==="language");
  return language ? {...m,spellings:[...saved,language]} : m;
}

// Use the locked state and accept values only for the fields we showed.
export function savePendingSpellings(m:AvaMemory, values:unknown):AvaMemory["spellings"] {
  const rows=closingMemory(m).spellings??[];
  if (rows.length>5) return;
  const pending=rows.filter(s=>s.value===undefined);
  const saved=confirmSpellings({...m,spellings:pending},values);
  if (!saved) return;
  let index=0;
  return rows.map(row=>row.value===undefined ? saved[index++] : row);
}

// Count the same applicable fields before and after Closing Review. These
// counts describe evidence only. A score never grants permission to generate.
const essential=["offer","audience","difference","naming"];
export function closingReadiness(m:AvaMemory) {
  const route=namingEntry(m);
  const applicable=m.coverage.filter(r=>r.status!=="not_applicable" &&
    (r.area<=15 || route==="requested") && (essential.includes(r.field) ||
      r.status!=="declined" && !m.topUp?.some(n=>n.field===r.field && declinedClosingAnswer(n.answer))));
  const supported=(memory:AvaMemory)=>{
    const review=refinedBrief(memory);
    const fields=new Set(review?.sections.flatMap(s=>s.sources)
      .filter(x=>x.kind==="Direct" || x.kind==="Plan" || x.kind==="Note"&&!essential.includes(x.field))
      .map(x=>x.field));
    const entry=namingEntry(memory);
    if(entry==="requested" || entry==="closed" && memory.done && memory.turns.length &&
       !memory.coverage.some(r=>r.field==="naming" && ["declined","contradiction"].includes(r.status)))
      fields.add("naming");
    else fields.delete("naming");
    const count=applicable.filter(row=>fields.has(row.field)).length;
    const total=applicable.length;
    return {fields,score:{count,total,percent:total?Math.round(100*count/total):0},conflicts:review?.conflicts??[]};
  };
  const after=supported(m);
  const before=m.topUp?.length?supported({...m,topUp:undefined}):after;
  return {route,missing:essential.filter(field=>!after.fields.has(field)),conflicts:after.conflicts,
    before:before.score,after:after.score};
}

// Resolve the editable list again under the session lock on every save.
// Only offer a correction for a current detail or an unresolved essential.
// The original turn and any previous approved brief revisions remain intact.
const corrections:Record<string,string>={
  naming:"Do you want to keep your name or find a new one?",
  offer:"What can people buy or book with you?",
  audience:"Who would buy from you?",
  need:"What do they find hard about buying something like this?",
  difference:"Why would they choose you?",
  launch:"Where will you start selling?",
  price:"How would you describe your prices?",
  channels:"How can people order from you?",
};
export function closingCorrections(m:AvaMemory) {
  if(!m.done || !m.turns.length)return [];
  const pending=topUpQuestions(m);
  const missing=closingReadiness(m).missing;
  return m.coverage.flatMap(row=>{
    const {field,status}=row;
    if(field==="naming" && namingEntry(m)!=="optional")return [];
    if(field==="need"&&!m.topUp?.some(n=>n.field==="need"))return [];
    if(!Object.hasOwn(corrections,field) || ["declined","not_applicable"].includes(status) ||
        pending.some(q=>q.field===field))return [];
    const note=m.topUp?.find(n=>n.field===field);
    if(note && declinedClosingAnswer(note.answer))return [];
    if(!note && status==="missing" && !missing.includes(field))return [];
    return [{field,question:corrections[field],missing:missing.includes(field),label:FIELD_LABELS[field]}];
  });
}

export function saveClosingAnswers(m:AvaMemory,answers:unknown,confirm:boolean) {
  if(!Array.isArray(answers)||!answers.length||answers.length>7)return;
  const editable=confirm?closingCorrections(m):[];
  type Note=NonNullable<AvaMemory["topUp"]>[number];
  const changes=new Map<string,Note|null>();
  for(const entry of answers) {
    if(!entry || typeof entry.field!=="string")continue;
    // Use the same locked question set for every field. A rejected field
    // stays in the browser, never in the transcript or a diagnostic.
    const validated=validateTopUp(m,[entry],editable);
    const accepted=validated?.find(row=>row.field===entry.field);
    if(!accepted)continue;
    // Two different valid answers for the same field are ambiguous.
    // Keep that field unchanged without discarding unrelated answers.
    const prior=changes.get(entry.field);
    changes.set(entry.field,prior===undefined||prior?.answer===accepted.answer?accepted:null);
  }
  const notes=new Map((m.topUp??[]).map(n=>[n.field,n]));
  let changed=false;
  for(const [field,note] of changes){
    if(!note)continue;
    notes.set(field,confirm?{...note,reviewed:true}:note);
    changed=true;
  }
  return changed?[...notes.values()]:undefined;
}
