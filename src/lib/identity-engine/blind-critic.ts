// Blind critic: never sees generator rationale. Independently receives Brand
// DNA, approved name, Name Intelligence, visual discovery and Keep/Refine
// constraints. Creative verdicts are words, never numeric scores.

import { buildBlindCriticInput, criticSeesGeneratorRationale } from "./critic";
import { requireIdentitySystem } from "./flag";
import { textHitsTrap } from "./traps";
import {
  BLIND_CRITIQUE_VERSION,
  type AssetLock,
  type BlindCritique,
  type CalibrationFixture,
  type CreativeEvaluation,
  type DnaSnapshot,
  type NameIntelligenceProfile,
  type SwapTestResult,
  type VersionRef,
  type VisualDiscoveryRecord,
} from "./types";

export interface BlindCriticCandidate {
  artifact_id: string;
  digest: string;
  kind: "sketch" | "vector_draft" | "specimen";
  visible_text?: string;
  description: string;
  devices?: string[];
  generator_rationale?: string;
  story?: string;
}

export function runSwapTest(input: {
  candidate_id: string;
  description: string;
  devices?: string[];
  this_brand: string;
  other_briefs: { brand: string; category: string; notes: string }[];
}): SwapTestResult {
  const haystack = (input.description + " " + (input.devices ?? []).join(" ")).toLowerCase();
  const genericMarks = ["coffee cup", "sunrise", "generic badge", "any brand", "category icon", "swoosh"];
  const generic = genericMarks.some((mark) => haystack.includes(mark));
  const compared = input.other_briefs.map((brief) => brief.brand);
  const transferable = generic || input.other_briefs.some((brief) => {
    const notes = brief.notes.toLowerCase();
    return notes && haystack.includes(brief.category.toLowerCase()) && !haystack.includes(input.this_brand.toLowerCase());
  });
  return {
    candidate_id: input.candidate_id,
    compared_briefs: compared,
    could_belong_to_other_brand: transferable,
    generic,
    explanation: transferable
      ? "The mark could travel to another brand in the category; it is not specific enough."
      : "The candidate cites this brand's name, DNA or approved direction rather than a category default.",
  };
}

export function evaluateBlindCandidate(input: {
  candidate: BlindCriticCandidate;
  brand_dna: VersionRef;
  approved_name: string;
  name_intelligence: NameIntelligenceProfile;
  visual_discovery: VisualDiscoveryRecord | null;
  asset_constraints: AssetLock[];
  dna?: DnaSnapshot;
  traps?: string[];
  other_briefs?: { brand: string; category: string; notes: string }[];
  calibration?: CalibrationFixture[];
  env?: Record<string, string | undefined>;
}): BlindCritique {
  requireIdentitySystem(input.env);
  if (input.candidate.generator_rationale || input.candidate.story || criticSeesGeneratorRationale(input.candidate)) {
    throw new Error("blind_critic_must_not_see_generator_rationale");
  }
  const criticInput = buildBlindCriticInput({
    rendered_output: { artifact_id: input.candidate.artifact_id, kind: input.candidate.kind, digest: input.candidate.digest },
    brand_dna: input.brand_dna,
    approved_name: input.approved_name,
    name_intelligence: input.name_intelligence,
    visual_discovery: input.visual_discovery,
    asset_constraints: input.asset_constraints,
  });

  const description = input.candidate.description;
  const traps = input.traps ?? input.name_intelligence.d10_literal_traps_to_avoid.value.map((item) => item.trap);
  const trap = textHitsTrap(description + " " + (input.candidate.devices ?? []).join(" "), traps);
  const swap = runSwapTest({
    candidate_id: input.candidate.artifact_id,
    description,
    devices: input.candidate.devices,
    this_brand: input.approved_name,
    other_briefs: input.other_briefs ?? [],
  });

  const defects: CreativeEvaluation["defects"] = [];
  if (trap) {
    defects.push({ element: "mark", defect: "literal_or_cliche_trap:" + trap, severity: "blocker", must_stay_intact: ["approved name"] });
  }
  if (swap.could_belong_to_other_brand) {
    defects.push({ element: "distinctiveness", defect: "swap_test_generic", severity: "major", must_stay_intact: ["brand-specific idea"] });
  }
  if (input.candidate.visible_text && input.candidate.visible_text.replace(/\s+/g, "").toLowerCase() !== input.approved_name.replace(/\s+/g, "").toLowerCase()) {
    defects.push({ element: "spelling", defect: "visible_text_does_not_match_approved_name", severity: "blocker", must_stay_intact: ["exact spelling"] });
  }

  const calibration_notes: string[] = [];
  for (const fixture of input.calibration ?? []) {
    for (const device of input.candidate.devices ?? []) {
      const foreign = fixture.non_transferable_elements.find((item) => device.toLowerCase().includes(item.toLowerCase()) || item.toLowerCase().includes(device.toLowerCase()));
      if (foreign && fixture.brand.toLowerCase() !== input.approved_name.toLowerCase()) {
        defects.push({
          element: device,
          defect: "non_transferable_device_from_" + fixture.brand,
          severity: "blocker",
          must_stay_intact: ["brand-specific visual language"],
        });
        calibration_notes.push(fixture.brand + " device '" + foreign + "' must not leak without brand-specific justification.");
      }
    }
  }

  let verdict: CreativeEvaluation["verdict"] = "strong";
  if (defects.some((item) => item.severity === "blocker" && /trap|cliche|off/i.test(item.defect))) verdict = "off_brand";
  else if (defects.some((item) => item.severity === "blocker" || item.severity === "major")) verdict = "weak";
  else if (!description.toLowerCase().includes(input.approved_name.toLowerCase()) && !(input.dna?.personality ?? []).length) {
    verdict = "promising_needs_refinement";
  }

  return {
    schema: BLIND_CRITIQUE_VERSION,
    artifact_id: criticInput.rendered_output.artifact_id,
    saw_generator_rationale: false,
    received: {
      approved_name: true,
      brand_dna: true,
      name_intelligence: true,
      visual_discovery: !!input.visual_discovery,
      asset_constraints: true,
    },
    verdict,
    why_this_brand_not_another: verdict === "strong"
      ? input.approved_name + " is carried by this brand's name intelligence and constraints, not by a transferable category mark."
      : "The candidate does not yet prove why it belongs only to " + input.approved_name + ".",
    originality: {
      distinct_from_competitors: !swap.generic,
      cliches_avoided: trap ? [] : traps.slice(0, 4),
      notes: trap ? "A trap or cliché is visible in the candidate." : "No listed trap was detected in the candidate description.",
    },
    restraint: {
      unjustified_elements: (input.candidate.devices ?? []).filter((device) => /forced|arbitrary|borrowed/i.test(device)),
      decorative_additions: (input.candidate.devices ?? []).filter((device) => /underline|divider|rays|®/i.test(device)),
    },
    non_transferability: {
      could_belong_to_other_brand: swap.could_belong_to_other_brand,
      explanation: swap.explanation,
    },
    swap_test: swap,
    defects,
    calibration_notes,
  };
}
