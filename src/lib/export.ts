import { fieldReport, type Derived, type SavedAnswer, type Followup } from "./adapt";
import { QUESTIONS } from "./questions";
import {buildReviewHandoff, reviewHandoffText} from "./review-handoff";
import { type BrandStatus, type RouteStep } from "./status";

export type ExportInput = {
  sessionId: string;
  revisions?: unknown[];
  followups?: Followup[];
  followupRevisions?: unknown[];
  reviewDraft?: unknown;
  name: string;
  email: string;
  identity: string;
  scope: string;
  freedom: string;
  status: BrandStatus;
  route: { steps: RouteStep[]; note: string };
  derived: Derived;
  answers: SavedAnswer[];
};

function answerFor(questionId: number, answers: SavedAnswer[], derived: Derived, includeFollowups = true): string {
  const rows = answers.filter((row) => row.questionId === questionId && row.source !== "deferred" && row.answer.trim());
  if (questionId === 10) {
    const price = rows.find((row) => row.subKey === "price")?.answer ?? "";
    const channel = rows.find((row) => row.subKey === "channel")?.answer ?? "";
    const whole = rows.find((row) => row.subKey === "")?.answer ?? "";
    if (price || channel) return [`Price: ${price}`.trim(), channel ? `Where they buy: ${channel}` : ""].filter(Boolean).join("\n");
    if (whole) return whole;
  }
  const main = rows.find((row) => row.subKey === "") ?? rows[0];
  if (!main) return "";
  if (!includeFollowups) return main.answer;
  const notes = derived.history.find((item) => item.questionId === questionId)?.followups ?? [];
  const extra = notes.map((item) => `Follow-up: ${item.prompt}\n${item.answer}`).join("\n\n");
  return [main.answer, extra].filter(Boolean).join("\n\n");
}

function sourceFor(questionId: number, answers: SavedAnswer[], derived: Derived): string {
  const rows = answers.filter((row) => row.questionId === questionId);
  const real = rows.filter((row) => row.source !== "deferred" && row.answer.trim());
  if (real.some((row) => row.source.includes("voice"))) return real.some((row) => row.source === "typed") ? "voice + edited" : real[0].source;
  if (real[0]) return real[0].source || "typed";
  if (rows.some((row) => row.source === "deferred")) return "deferred";
  if (derived.skips.some((item) => item.questionId === questionId)) return "skipped";
  return "unanswered";
}

export function buildExport(input: ExportInput): Record<string, unknown> {
  const answers = QUESTIONS.map((question) => {
    const report = fieldReport(question.id, input.derived.coverage);
    const rows = input.answers.filter((row) => row.questionId === question.id);
    const followups = input.derived.history.find((item) => item.questionId === question.id)?.followups ?? [];
    const price = rows.find((row) => row.subKey === "price")?.answer ?? "";
    const channel = rows.find((row) => row.subKey === "channel")?.answer ?? "";
    return {
      id: question.id,
      question: question.ask,
      answer: answerFor(question.id, input.answers, input.derived),
      primary_answer: answerFor(question.id, input.answers, input.derived, false),
      source: sourceFor(question.id, input.answers, input.derived),
      sub_answers: question.id === 10 ? { price, channel } : null,
      extracted_fields: report.fields,
      missing_fields: report.missing,
      follow_ups: followups,
      skip_reason: input.derived.skips.find((item) => item.questionId === question.id)?.reason ?? "",
    };
  });
  return {
    schema: "imprint.discovery.v2",
    client_id: input.sessionId,
    session_id: input.sessionId,
    prototype: "V151",
    questionnaire_version: "V145-live",
    raw_answers: input.answers,
    answer_revisions: input.revisions ?? [],
    raw_followups: input.followups ?? [],
    followup_revisions: input.followupRevisions ?? [],
    review_draft: input.reviewDraft ?? null,
    exported_at: new Date().toISOString(),
    status: "unapproved client responses",
    respondent: input.name,
    respondent_email: input.email,
    identity: input.identity,
    scope: input.scope,
    creative_freedom: input.freedom,
    naming_scope: input.derived.namingScope,
    name_locked: input.derived.nameLocked,
    brand_status: input.status,
    proposed_route: input.route.steps,
    route_note: input.route.note,
    research_flags: input.derived.research,
    suggestions: input.derived.suggestions,
    coverage: input.derived.coverage,
    answers,
  };
}

export function buildText(record: Record<string, unknown>): string {
  const answers = record.answers as { id: number; question: string; answer: string; primary_answer?: string; source: string; skip_reason: string; follow_ups: { prompt: string; answer: string }[] }[];
  const status = record.brand_status as { startingFromScratch?: boolean; assets?: { label: string; exists: boolean; approved: boolean; disposition: string | null; detail: string }[] };
  const route = (record.proposed_route as { label: string }[]) ?? [];
  const lines = [
    `IMPRINT / Client discovery ${record.client_id}`,
    "Unapproved client responses",
    `Respondent: ${record.respondent || ""}`,
    `Email: ${record.respondent_email || ""}`,
    `Identity: ${record.identity || ""}`,
    `Scope: ${record.scope || ""}`,
    `Creative freedom: ${record.creative_freedom || ""}`,
    "",
    "Brand status",
    status?.startingFromScratch ? "Starting from scratch" : "Existing pieces noted below",
    ...(status?.assets ?? []).map((item) =>
      item.exists
        ? `- ${item.label}: exists, ${item.approved ? "approved" : "not approved"}, ${item.disposition || "undecided"}${item.detail ? ` (${item.detail})` : ""}`
        : `- ${item.label}: not in place`,
    ),
    "",
    "Proposed route",
    ...route.map((step) => `- ${step.label}`),
    String(record.route_note || ""),
    "",
    ...(record.review_draft ? ["Consultant/client review draft (unapproved)", ...((record.review_draft as {items?: {question:string;reviewed:string;status:string}[]}).items??[]).map(item=>`${item.question}\n${item.reviewed}\nDraft status: ${item.status}`)] : []),
    ...answers.map((item) =>
      [
        `${item.id}. ${item.question}`,
        (item.primary_answer ?? item.answer) || (item.skip_reason ? `[Not asked] ${item.skip_reason}` : "[Unanswered]"),
        ...item.follow_ups.filter(follow => item.primary_answer !== undefined || !item.answer.includes(`Follow-up: ${follow.prompt}\n${follow.answer}`)).map((follow) => `Follow-up: ${follow.prompt}\n${follow.answer}`),
        `Source: ${item.source}`,
      ].join("\n"),
    ),
  ];
  for(const [key,title] of [["discovery_followup","Self-guided clarification"],["discovery_continuation","Consultant-approved continuation"]]){
    const section=record[key] as {state?:string;stale?:boolean;revision?:number;assessment_state?:string;turns?:{field:string;question:string;answer:string;deferred:boolean;source?:string}[];assessment?:{field:string;status:string;reason:string;owner:string;blocking:boolean;evidenceIds:string[]}[]|null;skipped?:string[];questions?:{field:string;question:string}[]}|null;
    if(!section)continue;
    lines.push(title+" (unapproved)", "Revision: "+(section.revision??0), "Status: "+(section.state??"unknown")+(section.stale?" — STALE; verify against current source":""));
    for(const t of section.turns??[])lines.push(t.question+"\n"+(t.deferred?"[Deferred]":t.answer)+"\nSource: "+(t.source??"unknown"));
    if(section.skipped?.length)lines.push("AI-proposed skips, not client answers: "+section.skipped.join(", "));
    const pending=section.questions?.filter(q=>!section.turns?.some(t=>t.field===q.field)&&!section.skipped?.includes(q.field))??[];
    for(const q of pending)lines.push("Pending approved question: "+q.question);
    lines.push("AI assessment proposals — not verified facts"+(section.stale?" (historical/stale)":""));
    if(!section.assessment?.length)lines.push("No validated assessment available; unresolved coverage requires consultant review.");
    for(const g of section.assessment??[])lines.push(g.field+": "+g.status+" | "+(g.owner==="research"?"Research queue":g.owner==="client"?"Client clarification":"Review")+" | "+g.reason+" | Evidence: "+g.evidenceIds.join(", ")+(g.blocking?" | Blocking":""));
  }
  if(record.discovery_followup||record.discovery_continuation)lines.push("Consolidated review is unapproved. Original answers remain unchanged. Do not initiate creative production without explicit brief approval.");
  return [lines.join("\n\n"), reviewHandoffText(buildReviewHandoff(record))].join("\n\n");
}
