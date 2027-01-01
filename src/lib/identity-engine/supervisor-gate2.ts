// Supervisor Gate 2: logo concept and sketch gate. Technical correctness and
// creative quality stay separate. Keep logos are never redrawn. Sketches stay
// labelled sketch. Calibration rules block cross-brand device transfer.

import { keepLogoMustNotRedraw } from "./assets";
import { requireIdentitySystem } from "./flag";
import { auditNameInfluence } from "./influence";
import {
  CROSS_FIXTURE_CALIBRATION_RULES,
  detectCrossBrandDeviceTransfer,
  fixtureForbidsSilentFontSubstitute,
} from "./calibration-fixtures";
import { clientTesting } from "../client-testing";
import { PHASE3_STATUS_LADDER } from "./status-ladder";
import { validateSvg } from "./validators";
import {
  GATE2_VERSION,
  type BlindCritique,
  type CalibrationFixture,
  type ExperimentationLog,
  type LogoConcept,
  type NameInfluenceTrace,
  type NameIntelligenceProfile,
  type OcrSpellingResult,
  type Phase3AssetStatus,
  type SharedIdentityContext,
  type SketchArtifact,
  type SupervisorGate2Report,
} from "./types";

export interface Gate2Input {
  context: SharedIdentityContext;
  profile: NameIntelligenceProfile;
  concepts: LogoConcept[];
  sketches: SketchArtifact[];
  log: ExperimentationLog;
  ocr: OcrSpellingResult[];
  testProofName?: string;
  critiques: BlindCritique[];
  influence: NameInfluenceTrace;
  reconstructed_svg?: string;
  asset_status?: Phase3AssetStatus;
  devices?: string[];
  proposed_font?: string;
  calibration?: CalibrationFixture[];
  env?: Record<string, string | undefined>;
}

function check(id: string, passed: boolean, detail: string) {
  return { id, passed, detail };
}

export function runSupervisorGate2(input: Gate2Input): SupervisorGate2Report {
  requireIdentitySystem(input.env);
  const keepLock = input.context.asset_locks.find((lock) => lock.asset === "logo" && lock.disposition === "keep");
  const redrawAttempt = input.concepts.some((concept) => /redraw|new logo mark|replace the kept logo/i.test(concept.story + concept.name));
  const keep = keepLock ? keepLogoMustNotRedraw(keepLock, { redrew: redrawAttempt, regenerated: redrawAttempt }) : { passed: true, detail: "not_a_kept_logo" };

  const unlabelled = input.sketches.filter((sketch) => sketch.status !== "sketch" || sketch.label !== "sketch");
  const ocrFail = input.ocr.filter((item) => item.blocked || !item.matches_name);
  const svg = input.reconstructed_svg ? validateSvg(input.reconstructed_svg, "production", input.context.approved_name.value) : { status: "pass" as const, checks: [] };
  const liveText = input.reconstructed_svg ? /<\s*text[\s>]/i.test(input.reconstructed_svg) : false;
  const embedded = input.reconstructed_svg ? /<\s*image[\s>]/i.test(input.reconstructed_svg) : false;
  const ladderOk = !input.asset_status || PHASE3_STATUS_LADDER.includes(input.asset_status);
  const skipped = input.asset_status === "production_ready" && input.sketches.some((sketch) => sketch.status === "sketch") && !input.reconstructed_svg;

  const technicalChecks = [
    input.testProofName!==undefined
      ? check("test_proof_name", clientTesting() && input.ocr.length===0 && input.asset_status==="reconstructed_draft" &&
          input.testProofName===input.context.approved_name.value, "selected_name_only_no_human_transcription")
      : check("ocr_spelling", ocrFail.length === 0, ocrFail.length ? ocrFail.map((item) => item.reason).join(",") : "ocr_ok"),
    check("keep_invariants", keep.passed, keep.detail),
    check("sketch_labelling", unlabelled.length === 0, unlabelled.length ? "sketch_label_missing" : "sketches_labelled"),
    check("svg_allowlist_hygiene", svg.status === "pass" && !liveText && !embedded, svg.status === "pass" ? "hygiene_ok" : "svg_hygiene_failed"),
    check("status_ladder", ladderOk && !skipped, skipped ? "status_skipped_rung" : "status_ladder_ok"),
    check("name_influence_present", input.influence.used.length > 0, input.influence.used.length ? "influence_recorded" : "influence_missing"),
  ];
  const technical = { status: technicalChecks.every((item) => item.passed) ? "pass" as const : "fail" as const, checks: technicalChecks };

  const defects: SupervisorGate2Report["creative"]["defects"] = [];
  const stories = input.concepts.map((concept) => concept.story.trim().toLowerCase());
  if (input.concepts.length >= 2 && new Set(stories).size < input.concepts.length) {
    defects.push({ id: "style_only_variants", check: "distinct_concepts", severity: "blocking", element: "concepts", detail: "Concepts differ only by colour or style.", action: "Return to divergence and write distinct stories." });
  }
  if (input.concepts.some((concept) => !concept.story.trim())) {
    defects.push({ id: "story_missing", check: "stories_first", severity: "blocking", element: "concepts", detail: "A concept is missing its story.", action: "Write the concept story before any sketch." });
  }
  const audit = auditNameInfluence(input.profile, input.influence);
  if (audit.status !== "pass") {
    defects.push({ id: "name_intelligence_audit", check: "name_intelligence_used", severity: "blocking", element: "name_influence", detail: audit.reasons.join(","), action: "Record how Name Intelligence shaped the logo decisions without literal illustration." });
  }
  for (const critique of input.critiques) {
    if (critique.saw_generator_rationale) {
      defects.push({ id: "critic_saw_rationale", check: "blind_critic", severity: "blocking", element: critique.artifact_id, detail: "Blind critic received generator rationale.", action: "Strip rationale and recritique." });
    }
    if (critique.verdict === "weak" || critique.verdict === "off_brand") {
      defects.push({ id: "weak_critique:" + critique.artifact_id, check: "creative_verdict", severity: "blocking", element: critique.artifact_id, detail: critique.verdict, action: "Eliminate or refine the weak direction." });
    }
    if (critique.swap_test.could_belong_to_other_brand) {
      defects.push({ id: "swap_test:" + critique.artifact_id, check: "non_transferability", severity: "blocking", element: critique.artifact_id, detail: critique.swap_test.explanation, action: "Make the mark specific to this brand." });
    }
  }

  const targetFixture = (input.calibration ?? []).find((fixture) => fixture.brand.toLowerCase() === input.profile.name.value.toLowerCase() || fixture.brand.toLowerCase() === input.context.approved_name.value.toLowerCase());
  if (targetFixture) {
    const transfer = detectCrossBrandDeviceTransfer({ target: targetFixture, devices: input.devices ?? [] });
    if (transfer.transferred) {
      defects.push({ id: "cross_brand_device_transfer", check: "no_cross_brand_device_transfer", severity: "blocking", element: "visual_language", detail: transfer.devices.join(","), action: CROSS_FIXTURE_CALIBRATION_RULES[0].rule });
    }
    if (targetFixture.approved_visual_language.supporting_graphics === "restrained_none_forced" && (input.devices ?? []).some((device) => /forced|checkerboard|oval|symbol|underline|divider/i.test(device))) {
      defects.push({ id: "forced_supporting_graphics", check: "never_force_supporting_graphics", severity: "blocking", element: "visual_language", detail: "Supporting graphics were forced onto a restrained identity.", action: CROSS_FIXTURE_CALIBRATION_RULES[1].rule });
    }
    if (input.proposed_font && fixtureForbidsSilentFontSubstitute(targetFixture, input.proposed_font)) {
      defects.push({ id: "silent_font_substitute", check: "prevent_habitual_bias", severity: "blocking", element: "typography", detail: input.proposed_font, action: "Do not silently substitute Newsreader or Inter for the approved Early Club families." });
    }
    if (keepLock && redrawAttempt) {
      defects.push({ id: "approved_artwork_altered", check: "approved_artwork_immutable", severity: "blocking", element: "logo", detail: "Approved artwork was treated as redrawable.", action: CROSS_FIXTURE_CALIBRATION_RULES[3].rule });
    }
  }

  const blocking = defects.filter((item) => item.severity === "blocking");
  let verdict: SupervisorGate2Report["creative"]["verdict"] = "strong";
  if (blocking.some((item) => item.check === "creative_verdict" && /off_brand/.test(item.detail))) verdict = "off_brand";
  else if (blocking.length) verdict = "weak";

  const missing = !input.concepts.length || !input.log.explorations.length;
  let decision: SupervisorGate2Report["supervisor"]["decision"] = "pass";
  if (missing) decision = "blocked_missing_info";
  else if (technical.status === "fail" || verdict !== "strong" || blocking.length) decision = "targeted_refinement";

  return {
    schema: GATE2_VERSION,
    gate: 2,
    technical,
    creative: {
      verdict,
      notes: verdict === "strong" ? "Concepts are distinct, stories came first, and calibration rules hold." : "Gate 2 requires targeted refinement before typography or colour.",
      defects,
    },
    supervisor: {
      decision,
      reasons: ["technical:" + technical.status, "creative:" + verdict, ...blocking.map((item) => item.id)],
    },
    status_ladder: input.asset_status ?? "sketch",
    keep_logo_redrawn: !keep.passed,
  };
}

export function gate2SeparatesVerdicts(report: SupervisorGate2Report): boolean {
  return report.technical.status !== undefined && report.creative.verdict !== undefined
    && !("score" in report) && report.creative.verdict !== ("pass" as never);
}
