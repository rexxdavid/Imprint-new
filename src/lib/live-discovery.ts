import { nextFollowup, type Gap, type Attempt, type Evidence } from "./followup";

// Only clarify the topic currently being answered. Future unanswered topics
// belong to the base interview, not the live clarification queue.
export function liveClarification(gaps: Gap[], evidence: Evidence[], questionId: number, attempts: Attempt[], previousQuestions: string[] = []) {
  const ids = new Set(evidence.filter(e => e.text.trim() && e.source !== "deferred").map(e => e.id));
  const normalize = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const seen = new Set(previousQuestions.map(normalize));
  const candidates = gaps.filter(g =>
    g.questionId === questionId && g.owner === "client" &&
    g.field !== "competitors" && g.status !== "unknown" &&
    g.evidenceIds.some(id => ids.has(id)) &&
    typeof g.question === "string" && !seen.has(normalize(g.question))
  );
  return nextFollowup(candidates, attempts, {turns:6,perField:2}).next;
}

export function liveEvidenceHashInput(evidence: Evidence[]) {
  return JSON.stringify(evidence.map(({id,questionId,subKey,text,source})=>({id,questionId,subKey,text,source})));
}
