import { isSkip, type SavedAnswer, type Coverage } from "./adapt";
import { QUESTIONS } from "./questions";

export type ReviewItem = { key: string; questionId: number; question: string; original: string; suggested: string; reviewed: string; status: "pending" | "confirmed"; note: string };
export function invalidateCoverage(coverage: Coverage, questionId: number): Coverage {
  return Object.fromEntries(Object.entries(coverage).filter(([, value]) => value.fromQuestion !== questionId));
}
// Conservative deterministic suggestion, not invented strategy or AI analysis.
export function reviewItems(answers: SavedAnswer[]): ReviewItem[] {
  return answers.filter(a => a.source !== "deferred" && a.answer.trim()).map(a => ({
    key: `${a.questionId}:${a.subKey}`, questionId: a.questionId,
    question: a.presentedAsk || QUESTIONS.find(q => q.id === a.questionId)?.ask || "Discovery answer",
    original: a.answer, suggested: a.answer.trim(), reviewed: a.answer.trim(), status: "pending",
    note: isSkip(a.answer) ? "Uncertain or not applicable — keep this explicit." : "Review the wording; no new facts have been added.",
  }));
}
export function reviewGaps(answers: SavedAnswer[], coverage: Coverage): string[] {
  // Do not treat model confidence as confirmation. Direct substantive answers are required for these basics.
  const has = (id: number) => answers.some(a => a.questionId === id && a.source !== "deferred" && a.answer.trim() && !isSkip(a.answer));
  const gaps = [1, 2, 5, 6].filter(id => !has(id)).map(id => `${QUESTIONS.find(q => q.id === id)?.ask ?? id} — confirm directly with the client; extracted fields are suggestions.`);
  return gaps;
}
export function sanitizeReview(items: ReviewItem[], raw: unknown): ReviewItem[] {
  const supplied = Array.isArray(raw) ? raw : [];
  return items.map(item => {
    const found = supplied.find(x => x && typeof x === "object" && x.key === item.key);
    if (!found) return item;
    // Never attach a confirmation to fallback or truncated wording.
    if (typeof found.reviewed !== "string" || found.reviewed.length > 8000) return item;
    const reviewed = found.reviewed;
    return {...item, reviewed, status: found.status === "confirmed" && reviewed.trim() ? "confirmed" : "pending"};
  });
}

// Validate a complete draft against current source evidence before writing anything.
export function validateReviewDraft(items: ReviewItem[], raw: unknown): ReviewItem[] | null {
  if (!Array.isArray(raw) || raw.length !== items.length) return null;
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== "object" || typeof entry.key !== "string" || seen.has(entry.key)) return null;
    const source = items.find(item => item.key === entry.key);
    if (!source || entry.original !== source.original || typeof entry.reviewed !== "string" || entry.reviewed.length > 8000) return null;
    if (entry.status !== "pending" && entry.status !== "confirmed") return null;
    if (entry.status === "confirmed" && !entry.reviewed.trim()) return null;
    seen.add(entry.key);
  }
  return sanitizeReview(items, raw);
}

export function reviewMatches(expected: ReviewItem[], actual: ReviewItem[]): boolean {
  return Array.isArray(actual) && expected.length === actual.length && expected.every(item => {
    const saved = actual.find(entry => entry.key === item.key);
    return saved && saved.original === item.original && saved.reviewed === item.reviewed && saved.status === item.status;
  });
}
