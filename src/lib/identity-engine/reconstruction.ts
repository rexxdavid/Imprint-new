// Sketch-to-production-vector reconstruction. Preview thumbnails are rejected
// as a reconstruction source. OCR spelling must pass. Track C stays a draft
// until human inspection. Kept logos are never redrawn.

import { keepLogoMustNotRedraw } from "./assets";
import { requireIdentitySystem } from "./flag";
import { assertOcrAllowsReconstruction, checkOcrSpelling } from "./ocr-check";
import { assertReconstructionSource } from "./sketch-storage";
import { assertProductionPromotion } from "./production-validator";
import { advanceStatus } from "./status-ladder";
import {
  assertProductionHygiene,
  buildTrackAWordmark,
  buildTrackBMark,
  buildTrackCOrganic,
  buildTrackDLockup,
} from "./vector-tracks";
import {
  RECONSTRUCTION_VERSION,
  type AssetLock,
  type HumanInspectionRecord,
  type Phase3AssetStatus,
  type ReconstructionBlueprint,
  type ReconstructionResult,
  type ReconstructionTrack,
} from "./types";

export interface ReconstructInput {
  approved_name: string;
  track: ReconstructionTrack;
  source: { kind: "preview_thumbnail" | "original_full_resolution" | "vector_blueprint" };
  detected_text?: string;
  ocr_required?: boolean;
  exactCase?: boolean;
  style?: "rounded" | "kinetic" | "neutral";
  stacked?: boolean;
  fill?: string;
  mark_kind?: "six_petal" | "shared_table" | "kinetic_bar" | "geometric_ring";
  layout?: "horizontal" | "stacked";
  asset_locks?: AssetLock[];
  env?: Record<string, string | undefined>;
}

function keepBlocksRedraw(locks: AssetLock[] | undefined): void {
  for (const lock of locks ?? []) {
    if (lock.asset === "logo" && lock.disposition === "keep") {
      const guard = keepLogoMustNotRedraw(lock, { redrew: true, regenerated: true });
      if (!guard.passed) throw new Error("kept_logo_must_not_be_redrawn");
    }
  }
}

export function reconstructLogo(input: ReconstructInput): ReconstructionResult {
  requireIdentitySystem(input.env);
  keepBlocksRedraw(input.asset_locks);
  assertReconstructionSource(input.source);
  const ocr = checkOcrSpelling({
    approved_name: input.approved_name,
    exactCase: input.exactCase,
    detected_text: input.detected_text ?? input.approved_name,
    required: input.ocr_required !== false && input.track !== "B" && input.track !== "C",
  });
  if (input.track === "A" || input.track === "D") assertOcrAllowsReconstruction(ocr);

  const word = buildTrackAWordmark({
    name: input.approved_name,
    style: input.style,
    stacked: input.stacked,
    fill: input.fill,
  });
  const mark = buildTrackBMark({ kind: input.mark_kind ?? "geometric_ring", fill: input.fill });
  const organic = buildTrackCOrganic({ fill: input.fill });
  const built = input.track === "A" ? word
    : input.track === "B" ? mark
    : input.track === "C" ? organic
    : buildTrackDLockup({ wordmark: word, mark, layout: input.layout ?? "horizontal", fill: input.fill });

  const hygiene = assertProductionHygiene(built.svg);
  let status: Phase3AssetStatus = "sketch";
  status = advanceStatus({ from: "sketch", to: "reconstructed_draft", labelled_sketch: true, track: input.track });

  return {
    schema: RECONSTRUCTION_VERSION,
    blueprint: built.blueprint,
    svg: built.svg,
    status,
    track: input.track,
    spelling: input.approved_name,
    live_text: false,
    hygiene,
    fidelity_notes: input.track === "C"
      ? "Curve-fitting draft; human inspection required before reviewed or production_ready."
      : "Deterministic vector construction from the approved spelling and blueprint.",
  };
}

export function inspectTrackC(result: ReconstructionResult, inspection: HumanInspectionRecord): ReconstructionResult {
  if (result.track !== "C") throw new Error("inspection_only_required_for_track_c");
  if (result.status !== "reconstructed_draft" && result.status !== "reviewed") {
    throw new Error("track_c_inspection_requires_reconstructed_draft");
  }
  const reviewed = result.status === "reconstructed_draft"
    ? advanceStatus({ from: "reconstructed_draft", to: "reviewed", track: "C" })
    : result.status;
  if (!inspection.approved) {
    return { ...result, status: reviewed, human_inspection: inspection };
  }
  const production = advanceStatus({
    from: "reviewed",
    to: "production_ready",
    track: "C",
    human_inspection_passed: true,
  });
  assertProductionPromotion({ from: "reviewed", to: production, svg: result.svg, approvedName: result.spelling });
  return { ...result, status: production, human_inspection: inspection };
}

export function promoteReconstruction(result: ReconstructionResult, to: Phase3AssetStatus): ReconstructionResult {
  const next = advanceStatus({
    from: result.status,
    to,
    track: result.track,
    human_inspection_passed: result.human_inspection?.approved,
    labelled_sketch: true,
  });
  if (result.track === "C" && (next === "production_ready" || next === "approved") && !result.human_inspection?.approved) {
    throw new Error("track_c_requires_human_inspection");
  }
  assertProductionPromotion({ from: result.status, to: next, svg: result.svg, approvedName: result.spelling });
  return { ...result, status: next };
}

export function reconstructionUsesBlueprint(blueprint: ReconstructionBlueprint): boolean {
  return blueprint.track === "A" || blueprint.track === "B" || blueprint.track === "C" || blueprint.track === "D";
}
