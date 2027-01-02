// Phase 3 asset status ladder. Sketches stay labelled sketch. Production
// readiness is never granted by skipping a rung, and Track C cannot reach
// production_ready without a recorded human inspection.

import type { Phase3AssetStatus, ReconstructionTrack } from "./types";

export const PHASE3_STATUS_LADDER: Phase3AssetStatus[] = [
  "sketch",
  "reconstructed_draft",
  "reviewed",
  "production_ready",
  "approved",
];

const ORDER = new Map(PHASE3_STATUS_LADDER.map((status, index) => [status, index]));

export function isPhase3Status(value: string): value is Phase3AssetStatus {
  return ORDER.has(value as Phase3AssetStatus);
}

export function canAdvanceStatus(from: Phase3AssetStatus, to: Phase3AssetStatus): boolean {
  const start = ORDER.get(from);
  const end = ORDER.get(to);
  return start !== undefined && end !== undefined && end === start + 1;
}

export function advanceStatus(input: {
  from: Phase3AssetStatus;
  to: Phase3AssetStatus;
  track?: ReconstructionTrack;
  human_inspection_passed?: boolean;
  labelled_sketch?: boolean;
}): Phase3AssetStatus {
  if (input.from === "sketch" && input.labelled_sketch === false) {
    throw new Error("sketch_must_be_labelled_sketch");
  }
  if (!canAdvanceStatus(input.from, input.to)) {
    throw new Error("invalid_status_transition:" + input.from + "->" + input.to);
  }
  if (input.track === "C" && (input.to === "production_ready" || input.to === "approved") && !input.human_inspection_passed) {
    throw new Error("track_c_requires_human_inspection");
  }
  return input.to;
}

export function trackCBlockedFromProduction(status: Phase3AssetStatus, inspection?: { approved: boolean }): boolean {
  if (status !== "production_ready" && status !== "approved") return false;
  return !inspection?.approved;
}
