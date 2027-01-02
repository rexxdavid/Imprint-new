import { launchExcerpt, reviewLaunch, reviewedDna } from "./ava-current";
import { briefGroups, refinedBrief } from "./ava-refinement";
import { invitedFields, namingDetailsOpen } from "./ava-examples";
import type { AvaCoverage, AvaMemory, AvaTurn } from "./ava-supervisor";
import { FIELD_LABELS } from "./questions";

// Projection of the saved consultation. No new inference or database writes during review.
type Reading = {
  model?: string; provider?: string; requestedProvider?: string; upstreamProvider?: string | null;
  transport?: string; voice?: string; transcriptionModel?: string; transcriptionProvider?: string | null;
  inputTokens?: number | null; outputTokens?: number | null;
  latencyMs?: number; firstAudioMs?: number; transcriptMs?: number; sessionReadyMs?: number;
  estimatedUsd?: number | null; costUSD?: number | null; transcriptionCostUsd?: number | null;
  realtimeCostUsd?: number | null; transcriptionSeconds?: number; matchedScript?: boolean;
};
export type AvaReceipt = {
  mode: string; outcome: string; revision: number; started_at: string; ended_at: string | null; usage: Reading[];
};
export type AvaReport = {
  memory: AvaMemory; receipts: AvaReceipt[]; spoken: Record<string,string>;
  attempts: number; voice_attempts: number; updated_at: string; approval: string;
  audit: { time: string; semantic: boolean; audio: boolean; audioScope?: string | null }[];
  simulated?: boolean;
};

type Outline = {
  done: boolean; turns: Pick<AvaTurn,"mode">[];
  coverage: Pick<AvaCoverage,"area"|"status">[];
};
export function avaSummary(memory: Outline) {
  // A discovery area can have several fields. Count it once, and distinguish
  // an answered question from a fully resolved strategic decision.
  const supported = new Set(memory.coverage.filter(c => ["confirmed","planned","corrected","founder_note"].includes(c.status)).map(c=>c.area));
  const applicable = new Set(memory.coverage.filter(c=>c.status!=="not_applicable").map(c=>c.area));
  const voices = memory.turns.filter(t=>t.mode==="voice").length;
  return {
    turns: memory.turns.length, voices, done: memory.done, supported: supported.size,
    applicable: applicable.size, areas: new Set(memory.coverage.map(c=>c.area)).size,
    channel: voices ? voices===memory.turns.length ? "Voice" : "Voice and text" : memory.turns.length ? "Text" : "Preparation",
  };
}
// Topic exploration and supported evidence answer different questions.
// A saved invitation counts even on a detour. A volunteered topic counts
// without a separate question. Never award extra points or mutate the brief.
export function discoveryReach(m: Pick<AvaMemory,"coverage"|"turns"|"voiceChecks"|"startingFromScratch">) {
  const invited = invitedFields(m.turns,m.voiceChecks);
  const open = namingDetailsOpen(m.coverage,m.startingFromScratch);
  // Keep the original evidence score and every stored row intact. Distinguish
  // a missed decision about naming from unneeded work on a new name.
  const conditional = new Set(m.coverage.filter(row=>!open && row.area>15 &&
    row.status==="missing" && !invited.has(row.field)).map(row=>row.field));
  const rows = m.coverage.filter(row=>row.status!=="not_applicable" && !conditional.has(row.field));
  const intakeNaming = !!m.startingFromScratch && open &&
    rows.some(r=>r.field==="naming" && r.status==="missing");
  const available = new Set(rows.map(row=>row.area));
  const explored = new Set(rows.filter(row=>invited.has(row.field) || row.status!=="missing")
    .map(row=>row.area));
  if (intakeNaming) explored.add(15);
  const untouched = rows.filter(row=>!explored.has(row.area)).map(row=>row.field);
  return {invited, conditional, intakeNaming, explored:explored.size, total:available.size, untouched};
}

type ScoreRow = Pick<AvaCoverage,"field"|"status"> & { verified?: boolean; evidence?: AvaCoverage["evidence"] };
type ScoreInput = {
  turns: (Pick<AvaTurn,"mode"> & Partial<Pick<AvaTurn,"id"|"answer"|"extractions">>)[];
  coverage: ScoreRow[];
};

// Same eight practical fields and one identity signal as Ava's discovery review.
// One answer can cover many fields. Repeats never add points.
export function briefReadiness(memory: ScoreInput) {
  const groups = briefGroups;
  const backed = (row: ScoreRow) => row.verified ?? !!row.evidence?.some(e=>
    typeof e.quote === "string" && e.quote.trim() && memory.turns.some(t=>t.id===e.turn && t.answer?.includes(e.quote) &&
      (row.field!=="launch" || !!launchExcerpt(t.answer,e.quote,t))));
  const conflict = memory.coverage.some(row=>row.status==="contradiction");
  const gaps: string[] = [], plans: string[] = [];
  let confirmed=0;
  for (const keys of groups) {
    const label = keys.length>1 ? "Brand character" : fieldName(keys[0]);
    const rows = memory.coverage.filter(row=>keys.includes(row.field));
    if (!rows.some(r=>r.status==="contradiction") && memory.turns.length) {
      if (rows.some(r=>(r.status==="confirmed" || r.status==="corrected") && backed(r))) {
        confirmed++;
        continue;
      }
      if (rows.some(r=>r.status==="planned" && backed(r))) {
        plans.push(label);
        continue;
      }
    }
    gaps.push(label);
  }
  const score = memory.turns.length ? Math.round(100 * (confirmed + .5*plans.length) / groups.length) : null;
  return {score,confirmed,plans,gaps,conflict};
}
export function studioSummary(memory: Outline & ScoreInput) {
  const {score}=briefReadiness(memory);
  return {...avaSummary(memory),score};
}
export type AvaSummary = ReturnType<typeof studioSummary>;
export const fieldName = (field: string) => Object.hasOwn(FIELD_LABELS,field) ? FIELD_LABELS[field] : field.replaceAll("_"," ");
export const readingLabel = (s: string) => ({
  missing:"Not discussed", partial:"Needs detail", contradiction:"Conflicting answers", declined:"Declined",
  assumption:"Assumption", confirmed:"Confirmed", planned:"Planned", corrected:"Corrected",
  founder_note:"Founder note", not_applicable:"Outside scope", unknown:"Unknown", research:"To research",
} as Record<string,string>)[s] || s.replaceAll("_"," ");
export function supportedQuote(memory: AvaMemory, turn: number, quote: string) {
  return typeof quote==="string" && !!quote.trim() && memory.turns.some(t=>t.id===turn && t.answer.includes(quote));
}
const present = (value: unknown): value is number => typeof value==="number" && Number.isFinite(value) && value>=0;
export const money = (value: number) => "$" + value.toFixed(6);
export function activity(receipts: AvaReceipt[]) {
  let subtotal = 0, estimates = 0, priced = 0, unpriced = 0, input = 0, output = 0, incompleteTokens = false;
  const rows = receipts.flatMap(receipt=>{
    if (!receipt.usage.length || receipt.outcome!=="complete") {
      unpriced++; incompleteTokens=true;
    }
    return receipt.usage.map(reading=>{
      // Voice estimate already includes transcription. Do not add its component cost again.
      const audio = !!reading.transcriptionModel || reading.transport==="realtime-alpha";
      const cost = audio ? reading.estimatedUsd : reading.costUSD;
      if (present(cost)) { subtotal+=cost; priced++; if (audio) estimates++; } else unpriced++;
      if (present(reading.inputTokens)) input+=reading.inputTokens;
      if (present(reading.outputTokens)) output+=reading.outputTokens;
      if (!present(reading.inputTokens) || !present(reading.outputTokens)) incompleteTokens=true;
      return { reading, receipt, audio, cost: present(cost)?cost:null };
    });
  });
  return {rows,subtotal,estimates,priced,unpriced,input,output,incompleteTokens};
}

// The TXT export uses the same evidence as the screen. Keep machine receipts
// in the separate JSON export. No raw audio is stored or offered as playback.
export function reportText(report: AvaReport) {
  const { memory:m }=report, dna=reviewedDna(m);
  const coverage=m.coverage.map(row=>reviewLaunch(row,m.turns));
  const summary=avaSummary({...m,coverage});
  const lines = ["IMPRINT  /  AVA","Brand DNA  ·  "+(m.done?"Draft for consultant review":"Interview in progress"),
    summary.channel+"  ·  "+summary.turns+" answers  ·  "+summary.supported+" of "+summary.applicable+" relevant areas with evidence"];
  const reach=discoveryReach(m);
  if (m.startingFromScratch) lines.push("Intake · Started from scratch. Any initial name ideas are tentative.");
  lines.push("Discovery · "+reach.explored+" of "+reach.total+" topics explored through questions or volunteered information.");
  if (reach.conditional.size) lines.push("Only if a new name is needed · "+[...reach.conditional].map(fieldName).join(", "));
  if (reach.untouched.length) lines.push("Not explored · "+reach.untouched.map(fieldName).join(", "));
  const readiness=briefReadiness(m);
  lines.push("Brand brief readiness  ·  "+(readiness.score===null?"Not assessed":readiness.score+"/100"));
  if (readiness.plans.length) lines.push("Planned  ·  "+readiness.plans.join(", "));
  if (readiness.gaps.length) lines.push("Missing support  ·  "+readiness.gaps.join(", "));
  if (readiness.conflict) lines.push("Resolve conflicting answers before using the draft.");
  if (report.simulated) lines.push("Simulated providers. No billable activity.");
  if(m.review?.previous.length){
    lines.push("","CORRECTIONS · EARLIER WORDING");
    for(const e of m.review.previous)lines.push("Answer "+e.turn+" · "+e.answer);
  }
  if (m.topUp?.length) {
    lines.push("", "AFTER THE INTERVIEW · FOUNDER NOTES", "Review these details before revising the draft. The original score reflects the interview alone.");
    for (const [i,item] of m.topUp.entries()) lines.push("Follow-up "+(i+1)+" · "+fieldName(item.field)+"  ·  "+item.question, "Founder  ·  "+item.answer);
  }
  if (m.spellings?.length) {
    lines.push("", "SPELLING REVIEW", "Use confirmed spellings when reviewing the original draft. Plans and suggestions remain provisional.");
    for (const s of m.spellings) lines.push("#"+s.turn+"  ·  "+s.kind+"  ·  Heard “"+s.heard+"”  ·  "+(s.value?"Confirmed “"+s.value+"”":"Unconfirmed"));
    lines.push("");
  }
  if (dna) for (const p of dna.proposals) {
    lines.push("",p.title,p.proposal);
    for (const e of p.evidence) lines.push(supportedQuote(m,e.turn,e.quote) ? "Answer "+e.turn+"  “"+e.quote+"”" : "Source needs review");
  }
  const refined=refinedBrief(m);
  if(refined) {
    lines.push("", "REFINED BRAND DNA · WORKING DRAFT", "Original "+readiness.score+"/100 · Refined "+refined.score+"/100",
      "Direct answers · "+refined.confidence.direct+" of "+refined.confidence.total,
      ...(refined.confidence.review.length?["Check missing or brief answers · "+refined.confidence.review.join(" · ")]:[]),
      "Different measures. For drafting, each direct answer counts 1, each plan 0.75 and a useful clue or follow-up 0.5. One source per decision. Suggestions add nothing.",
      ...refined.rows.map(r=>r.title+" · "+r.value+"/1 · "+r.reason));
    for(const d of refined.directions) lines.push("",d.title,d.idea,"Try it · "+d.test,
      "Based on · "+[...new Set(d.sources.map(x=>x.turn?"Answer "+x.turn:"Follow-up "+x.note))].join(", "));
    if(refined.unresolved.length) lines.push("Still to check · "+refined.unresolved.join(", "));
    if(refined.conflicts.length) lines.push("Resolve first · "+refined.conflicts.join(", "));
    lines.push("Suggestions for strategist review. The original draft and transcript remain unchanged.");
  }
  lines.push("", "DISCOVERY EVIDENCE");
  for (const row of coverage) {
    const quick=m.done && ["price","channels","launch"].includes(row.field) && row.status==="missing";
    const reviewed=(quick || row.field==="launch") && refined?.sections.some(s=>s.sources.some(x=>x.field===row.field && x.kind==="Note"));
    const status=reviewed?"Founder note for review":quick?"Not answered":
      reach.intakeNaming && row.field==="naming"?"New name requested at intake":
      reach.conditional.has(row.field)?"Only if naming is requested":
      row.status==="missing" && reach.invited.has(row.field)?"Asked, no recorded detail":readingLabel(row.status);
    lines.push(fieldName(row.field)+"  ·  "+status);
    if (!reviewed && row.status !== "declined") for (const e of row.evidence) {
      lines.push(supportedQuote(m,e.turn,e.quote)?"  #"+e.turn+"  “"+e.quote+"”":"  Source needs review");
    }
  }
  for (const c of m.voiceChecks??[]) lines.push("Voice check #"+c.turn+"  ·  "+c.status+"  ·  "+c.question+(c.replyTurn?"  See #"+c.replyTurn:""));
  const materials=m.materials;
  if (materials) {
    lines.push("", "MATERIALS",materials.business,"Keep  ·  "+materials.keep,"Change  ·  "+materials.change);
    const list=[...materials.assets,...materials.uploads];
    for(const [i,a] of list.entries()){
      const decision=dna?.assetDecisions?.[i];
      const file=materials.uploads[i-materials.assets.length];
      lines.push(a.kind+"  ·  "+(decision?.disposition??a.disposition??"undecided")+"  ·  "+a.note);
      if(decision)lines.push(decision.action,decision.openQuestion??"");
      if(file)lines.push(file.reviewFailed?"Review failed":file.review?"Provisional observations  ·  "+file.review.observations.join(" "):"File not reviewed");
    }
    for(const ref of materials.references)lines.push("Reference only  ·  "+ref.url,"Admire  ·  "+ref.admire,"Avoid  ·  "+ref.avoid);
  }
  lines.push("", "TRANSCRIPT");
  for(const t of m.turns){
    lines.push("", "#"+t.id+"  ·  "+t.mode+"  "+(t.timestamp??""),"Ava  ·  "+t.question,"Founder  ·  "+t.answer);
    if(t.reviewRequired)lines.push("Transcript only · No assessment. Review this answer before using it in the brief.");
    if(report.spoken[t.id])lines.push("Spoken reply  ·  "+report.spoken[t.id]);
  }
  if(!m.done && m.question)lines.push("Next question  ·  "+m.question);
  const meter=activity(report.receipts);
  lines.push("", "ACTIVITY",meter.priced? (meter.unpriced?"Partial ":"")+(meter.estimates?"estimate ":"reported subtotal ")+money(meter.subtotal):"Cost unavailable");
  for (const r of report.receipts) lines.push([r.started_at,r.mode,r.outcome,...r.usage.map(u=>u.model??"")].join("  ·  "));
  return lines.join("\n")+"\n";
}
