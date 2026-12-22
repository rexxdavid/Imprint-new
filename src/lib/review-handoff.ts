import {createHash} from "node:crypto";

// Read-only projection of stored discovery evidence. This module cannot approve
// a brief, change a source answer, call a model, or start creative production.
type Row = Record<string, unknown>;
const object = (value: unknown): Row => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Row : {};
const rows = (value: unknown): Row[] => Array.isArray(value) ? value.map(object) : [];
const text = (value: unknown): string => typeof value === "string" ? value : "";
const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value !== null && typeof value === "object") return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonical((value as Row)[key])).join(",") + "}";
  return JSON.stringify(value ?? null);
}
export type ReviewHandoff = {
  schema: "imprint.review-handoff.v1";
  revision: string;
  sessionId: string;
  approved: false;
  productionAllowed: false;
  approvalStatus: "explicit_brief_approval_not_recorded";
  wording: {
    state: "missing" | "stale" | "unmatched" | "current";
    confirmed: number;
    pending: number;
    items: {key: string; questionId: number; question: string; original: string; reviewed: string; source: string; state: "pending" | "wording_confirmed"}[];
  };
  clientClarifications: string[];
  assessment: {
    origin: "final" | "original" | "none";
    state: string;
    usableForReview: boolean;
    client: {field: string; note: string; question: string; blocking: boolean; evidenceIds: string[]}[];
    research: {field: string; note: string; evidenceIds: string[]}[];
  };
  retainedAssets: {key: string; label: string; detail: string; verifiedFile: false}[];
  gates: string[];
};

export function buildReviewHandoff(record: Record<string, unknown>): ReviewHandoff {
  const draft = object(record.review_draft);
  const source = rows(record.raw_answers).filter(row => Number.isInteger(row.questionId) && typeof row.subKey === "string" && typeof row.answer === "string" && row.source !== "deferred" && text(row.answer).trim());
  const supplied = rows(draft.items);
  const sourceKeys = source.map(row => `${row.questionId}:${row.subKey}`);
  const unique = new Set(sourceKeys).size === source.length && new Set(supplied.map(row => row.key)).size === supplied.length;
  const matches = unique && supplied.length === source.length && source.every(row => {
    const item = supplied.find(item => item.key === `${row.questionId}:${row.subKey}`);
    return !!item && item.original === row.answer && typeof item.reviewed === "string" && item.reviewed.length <= 8000 &&
      (item.status === "pending" || (item.status === "confirmed" && item.reviewed.trim().length > 0));
  });
  const state: ReviewHandoff["wording"]["state"] = !record.review_draft ? "missing" : draft.stale === true ? "stale" : matches ? "current" : "unmatched";
  const exportedQuestions = rows(record.answers);
  const items: ReviewHandoff["wording"]["items"] = source.map((row, index) => {
    const key = `${row.questionId}:${row.subKey}`;
    const saved = state === "current" ? supplied.find(item => item.key === key) : undefined;
    return {key: unique ? key : `${key}:${index}`, questionId: Number(row.questionId),
      question: text(row.presentedAsk) || text(exportedQuestions.find(q => q.id === row.questionId)?.question),
      original: text(row.answer), reviewed: saved ? text(saved.reviewed) : text(row.answer), source: text(row.source),
      state: saved?.status === "confirmed" ? "wording_confirmed" : "pending"};
  });
  // A stale/incomplete final assessment must never fall back to an older one.
  const hasFinal = record.discovery_final !== null && record.discovery_final !== undefined;
  const hasOriginal = record.discovery_semantic_handover !== null && record.discovery_semantic_handover !== undefined;
  const assessment = object(hasFinal ? record.discovery_final : record.discovery_semantic_handover);
  const origin = hasFinal ? "final" : hasOriginal ? "original" : "none";
  const assessmentState = text(assessment.status) || "assessment_required";
  const usableForReview = typeof assessment.evidenceRevision === "string" && assessment.evidenceRevision.length > 0 &&
    (hasFinal ? ["review", "active"].includes(assessmentState) : assessmentState === "assessed");
  const client = usableForReview ? rows(assessment.unresolved).map(row => ({field: text(row.field), note: text(row.reason), question: text(row.question), blocking: row.blocking === true, evidenceIds: strings(row.evidenceIds)})) : [];
  const research = usableForReview ? rows(assessment.research).map(row => ({field: text(row.field), note: text(row.reason) || text(row.note), evidenceIds: strings(row.evidenceIds)})) : [];
  // "Keep" records the requested disposition, not proof that uploaded bytes exist.
  const retainedAssets = rows(object(record.brand_status).assets).filter(asset => asset.exists === true && asset.disposition === "keep").map(asset => ({key: text(asset.key), label: text(asset.label), detail: text(asset.detail), verifiedFile: false as const}));
  const confirmed = items.filter(item => item.state === "wording_confirmed").length;
  const gates = ["Explicit approval of the exact discovery brief is still required."];
  if (!source.length) gates.push("No source answers are available for wording review.");
  if (state !== "current") gates.push(`Wording review is ${state}; reconcile it with the current source answers.`);
  if (items.length > confirmed) gates.push("Some source answers still need wording review.");
  if (!usableForReview) gates.push("A current assessment is unavailable; empty task lists do not mean there are no gaps.");
  if (client.some(item => item.blocking)) gates.push("The assessment proposes unresolved blocking client clarifications.");
  if (retainedAssets.length) gates.push("Retrieve and audit the exact retained asset files before creative use.");
  if (record.discovery_continuation) gates.push("Review the separate continuation evidence before consolidating the brief.");
  const snapshot = {
    session: record.session_id ?? record.client_id ?? null,
    answers: record.raw_answers ?? [], followups: record.raw_followups ?? [],
    review: record.review_draft ?? null, assets: record.brand_status ?? null,
    identity: record.identity ?? "", scope: record.scope ?? "", freedom: record.creative_freedom ?? "",
    final: record.discovery_final ?? null, original: record.discovery_semantic_handover ?? null,
    guided: record.discovery_followup ?? null, continuation: record.discovery_continuation ?? null,
  };
  return {schema: "imprint.review-handoff.v1", revision: createHash("sha256").update(canonical(snapshot)).digest("hex"),
    sessionId: text(record.session_id) || text(record.client_id), approved: false, productionAllowed: false,
    approvalStatus: "explicit_brief_approval_not_recorded", wording: {state, confirmed, pending: items.length - confirmed, items},
    clientClarifications: strings(draft.gaps), assessment: {origin, state: assessmentState, usableForReview, client, research}, retainedAssets, gates};
}

export function reviewHandoffText(packet: ReviewHandoff): string {
  const lines = ["Discovery review handoff — NOT an approved brief", `Source/review fingerprint: ${packet.revision}`,
    "This fingerprint identifies the exported evidence snapshot; it is not an approval or signature.",
    `Wording: ${packet.wording.confirmed} confirmed in draft; ${packet.wording.pending} pending. Review state: ${packet.wording.state}.`,
    ...packet.gates, "Client clarification notes", ...packet.clientClarifications,
    `Assessment: ${packet.assessment.origin} / ${packet.assessment.state}. Findings below are proposals, not verified facts.`];
  for (const task of packet.assessment.client) lines.push(`Client — ${task.field}: ${task.note}${task.question ? " Question: " + task.question : ""}${task.blocking ? " [Proposed blocker]" : ""} Evidence: ${task.evidenceIds.join(", ")}`);
  for (const task of packet.assessment.research) lines.push(`Research queue — ${task.field}: ${task.note} Evidence: ${task.evidenceIds.join(", ")}`);
  for (const asset of packet.retainedAssets) lines.push(`Retain as requested — ${asset.label}${asset.detail ? ": " + asset.detail : ""}. Exact file audit still required.`);
  return lines.join("\n\n");
}
