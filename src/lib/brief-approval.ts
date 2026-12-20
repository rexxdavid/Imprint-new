import type { ReviewHandoff } from "./review-handoff";

// Pure server-side eligibility check. This does not authenticate or persist approval.
export function briefApprovalBlockers(packet: ReviewHandoff): string[] {
  const blockers: string[] = [];
  if (!packet.sessionId || !/^[a-f0-9]{64}$/.test(packet.revision)) blockers.push("invalid_snapshot");
  if (packet.wording.state !== "current" || !packet.wording.items.length || packet.wording.items.some(item => item.state !== "wording_confirmed")) blockers.push("wording_incomplete");
  if (!packet.assessment.usableForReview) blockers.push("assessment_required");
  if (packet.assessment.client.some(task => task.blocking)) blockers.push("client_clarification_required");
  if (packet.clientClarifications.some(note => note.trim())) blockers.push("review_gaps_unresolved");
  if (packet.gates.some(gate => gate.includes("continuation evidence"))) blockers.push("continuation_unconsolidated");
  return blockers;
}

export function checkBriefApprovalRequest(packet: ReviewHandoff, request: {sessionId: string; revision: string; explicitlyApproved: boolean}): {eligible: boolean; blockers: string[]} {
  const blockers = briefApprovalBlockers(packet);
  if (request.sessionId !== packet.sessionId || request.revision !== packet.revision) blockers.push("snapshot_mismatch");
  if (request.explicitlyApproved !== true) blockers.push("explicit_approval_required");
  return {eligible: blockers.length === 0, blockers};
}
