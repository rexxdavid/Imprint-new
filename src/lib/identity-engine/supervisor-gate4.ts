// Supervisor Gate 4: final Identity System readiness. Technical correctness
// and creative excellence stay separate. Technical invariants override any
// LLM or creative opinion. A technical pass never upgrades a creative verdict.

import { clientTesting } from "../client-testing";
import { keepLogoMustNotRedraw } from "./assets";
import { detectCrossBrandDeviceTransfer, fixtureForbidsSilentFontSubstitute } from "./calibration-fixtures";
import { findFabricatedPantone } from "./colour-math";
import { colourSchemaComplete } from "./colour-engine";
import { requireIdentitySystem } from "./flag";
import { lookupCatalogueFont } from "./font-catalogue";
import { auditNameInfluence, emptyInfluenceTrace } from "./influence";
import { typographySchemaComplete } from "./typography-engine";
import { recordFontLicence, validateSvg } from "./validators";
import { validateProductionSvg, verifyMonochromeVariants } from "./production-validator";
import { evaluateRenderProofs } from "./render-proofs";
import { validateVisualLanguageProfile } from "./visual-language";
import { hasAdminException, hasCustomerApproval, unclearedFamilies } from "./approvals";
import {
  GATE4_VERSION,
  type ApprovalLedger,
  type CalibrationFixture,
  type ColourArchitectureContract,
  type CreativeVerdict,
  type GateDefect,
  type HumanInspectionRecord,
  type IdentityVisualLanguageProfile,
  type NameInfluenceTrace,
  type NameIntelligenceProfile,
  type Phase3AssetStatus,
  type ReconstructionResult,
  type ReconstructionTrack,
  type SharedIdentityContext,
  type SupervisorGate4Report,
  type TargetedRefinementScope,
  type TypographyEngineContract,
} from "./types";

const REQUIRED_ENGINES: NameInfluenceTrace["engine"][] = ["research", "logo", "typography", "colour", "visual_language"];

export interface ProductionLogoAsset {
  track: ReconstructionTrack;
  svg: string;
  status: Phase3AssetStatus;
  human_inspection?: HumanInspectionRecord;
}

export interface Gate4Input {
  testProof?: boolean;
  context: SharedIdentityContext;
  profile: NameIntelligenceProfile;
  reconstruction?: ReconstructionResult;
  production_logos?: ProductionLogoAsset[];
  paper?: string;
  typography?: TypographyEngineContract;
  colour?: ColourArchitectureContract;
  visual_language?: IdentityVisualLanguageProfile;
  influence_traces?: NameInfluenceTrace[];
  approvals?: ApprovalLedger;
  devices?: string[];
  calibration?: CalibrationFixture[];
  keep_logo_redrawn?: boolean;
  creative_opinion?: CreativeVerdict;
  require_customer_approval?: boolean;
  env?: Record<string, string | undefined>;
}

function check(id: string, passed: boolean, detail: string) {
  return { id, passed, detail };
}

function defect(
  id: string,
  checkId: string,
  severity: GateDefect["severity"],
  element: string,
  detail: string,
  action: string,
): GateDefect {
  return { id, check: checkId, severity, element, detail, action };
}

export function visualLanguageInfluenceTrace(
  profile: NameIntelligenceProfile,
  language: IdentityVisualLanguageProfile,
): NameInfluenceTrace {
  const implied = profile.d01_literal_and_implied_meaning.value.implied[0] ?? profile.name.value;
  const letter = profile.d05_letterform_opportunities.value.distinctive_letters[0] ?? "letterforms";
  const trap = profile.d10_literal_traps_to_avoid.value.map((item) => item.trap).join(", ") || "literal traps";
  const wider = profile.d12_wider_identity_potential.value[0] ?? "wider identity";
  return {
    ...emptyInfluenceTrace("visual_language", profile),
    used: [
      { dimension: "d01_literal_and_implied_meaning", insight: implied, decision: "Visual language interprets implied meaning without illustrating the name." },
      { dimension: "d05_letterform_opportunities", insight: letter, decision: "Letterform character informs rhythm and hierarchy." },
      { dimension: "d10_literal_traps_to_avoid", insight: trap, decision: "Literal traps stay out of supporting graphics and photography direction." },
      { dimension: "d11_influence", insight: profile.d11_influence.value.art_direction[0] ?? "name-led art direction", decision: "Art direction follows recorded name influence." },
      { dimension: "d12_wider_identity_potential", insight: wider, decision: language.supporting_graphic_devices.optional ? "Wider identity may use optional graphics only when they belong." : "Supporting graphics remain optional." },
    ],
  };
}

function productionLogos(input: Gate4Input): ProductionLogoAsset[] {
  if (input.production_logos?.length) return input.production_logos;
  if (!input.reconstruction) return [];
  return [{
    track: input.reconstruction.track,
    svg: input.reconstruction.svg,
    status: input.reconstruction.status,
    human_inspection: input.reconstruction.human_inspection,
  }];
}

function tracesOf(input: Gate4Input): NameInfluenceTrace[] {
  const traces = [...(input.influence_traces ?? [])];
  if (input.typography) traces.push(input.typography.name_influence);
  if (input.colour) traces.push(input.colour.name_influence);
  if (input.visual_language && !traces.some((trace) => trace.engine === "visual_language")) {
    traces.push(visualLanguageInfluenceTrace(input.profile, input.visual_language));
  }
  const seen = new Set<string>();
  return traces.filter((trace) => {
    const key = trace.engine + ":" + trace.profile.digest;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function gate4TechnicalWithoutApprovals(input: Gate4Input): SupervisorGate4Report["technical"] {
  const logos = productionLogos(input);
  const language = input.visual_language ?? input.context.visual_language;
  const traces = tracesOf(input);
  const missingEngines = REQUIRED_ENGINES.filter((engine) => !traces.some((trace) => trace.engine === engine && trace.used.length > 0));
  const influenceAudits = traces.map((trace) => auditNameInfluence(input.profile, trace));
  const influenceOk = missingEngines.length === 0 && influenceAudits.every((audit) => audit.status === "pass");

  // A separate symbol does not inherit the primary lettering's allowance.
  const spelling = (logo: ProductionLogoAsset) => logo.svg === input.reconstruction?.svg
    ? input.context.approved_name.value : undefined;
  const svgReports = logos.map((logo) => validateSvg(logo.svg, "production", spelling(logo)));
  const productionReports = logos.map((logo) => validateProductionSvg(logo.svg, spelling(logo)));
  const liveText = logos.some((logo) => /<\s*text[\s>]/i.test(logo.svg));
  const embedded = logos.some((logo) => /<\s*image[\s>]/i.test(logo.svg));
  const hygieneOk = logos.length > 0 && svgReports.every((report) => report.status === "pass")
    && productionReports.every((report) => report.status === "pass") && !liveText && !embedded;
  const tracksCovered = (["A", "B", "C", "D"] as ReconstructionTrack[]).every((track) => logos.some((logo) => logo.track === track))
    || logos.length > 0;
  const testProof = input.testProof === true && clientTesting();
  const draftOnly = logos.length > 0 && logos.every(logo =>
    logo.track === "C" && logo.status === "reconstructed_draft" && !logo.human_inspection);
  const productionReady = logos.length > 0 && logos.every((logo) => logo.status === "production_ready" || logo.status === "approved");

  const keepLock = input.context.asset_locks.find((lock) => lock.asset === "logo" && lock.disposition === "keep");
  const keep = keepLock
    ? keepLogoMustNotRedraw(keepLock, { redrew: !!input.keep_logo_redrawn, regenerated: !!input.keep_logo_redrawn })
    : { passed: true, detail: "not_a_kept_logo" };
  const rasterKeep = keepLock?.original_ref?.integrity === "raster_only";
  const rasterCleared = !rasterKeep || hasAdminException(input.approvals, "raster_only_keep_logo");

  const trackC = logos.filter((logo) => logo.track === "C");
  const trackCOk = trackC.every((logo) => logo.human_inspection?.approved || hasAdminException(input.approvals, "track_c_human_inspection"));

  const licenceOk = !!input.typography && input.typography.roles.every((role) => {
    const listed = lookupCatalogueFont(role.face.family);
    if (listed?.commercial || role.face.availability === "commercial_licence_required" ||
        role.face.commercial_clearance_required || role.face.licence.type === "commercial") {
      return hasAdminException(input.approvals, "commercial_font_licence", { family: role.face.family });
    }
    return recordFontLicence(role.face.licence).passed;
  });
  const commercialHandled = !input.typography || !unclearedFamilies(input.typography, input.approvals).length;
  const silent = input.typography?.rendered_verification.filter((row) => row.silent_substitution || !row.rendered_matches) ?? [{ role: "missing" }];
  const antiHabitOk = !!input.typography && !input.typography.anti_habit.flagged && !!input.colour && !input.colour.anti_habit.flagged;

  const textPairs = input.colour?.approved_pairs.filter((pair) => /text|label|body|caption|heading/i.test(pair.use)) ?? [];
  const contrastOk = textPairs.length > 0 && textPairs.every((pair) => pair.wcag_normal !== "fail" || pair.wcag_large !== "fail");
  const matrixOk = !!input.colour && input.colour.contrast_matrix.length > 0;
  const cmykOk = !!input.colour && input.colour.roles.every((role) => role.cmyk_approximate === true && role.cmyk_approx.length === 4)
    && input.colour.cmyk_conversion.approximate === true;
  const pantoneHits = findFabricatedPantone([input.colour ?? {}, input.typography ?? {}]);
  const pantoneOk = pantoneHits.length === 0 && input.colour?.pantone.status === "not_provided";

  const languageCheck = validateVisualLanguageProfile(language);
  const optionalGraphics = language.supporting_graphic_devices.optional === true;
  const schemaOk = !!input.typography && !!input.colour && typographySchemaComplete(input.typography) && colourSchemaComplete(input.colour) && languageCheck.ok;

  const selected = input.context.selected_logo?.digest;
  const versionOk = !!selected
    && input.typography?.selected_logo.digest === selected
    && input.colour?.selected_logo.digest === selected
    && input.profile.profile.digest === input.context.name_profile.digest;

  const proofSuites = logos.map((logo) => {
    try {
      return evaluateRenderProofs(logo.svg, input.paper, "strict", spelling(logo));
    } catch {
      return null;
    }
  });
  const smallSizeOk = hygieneOk && proofSuites.every((suite) => !!suite && suite.proofs
    .filter((proof) => proof.kind === "px16" || proof.kind === "px32")
    .every((proof) => proof.verdict !== "fail"));
  const monoDerived = logos.every((logo) => {
    try {
      return verifyMonochromeVariants(logo.svg, spelling(logo)).status === "pass";
    } catch {
      return false;
    }
  });
  const monoOk = !!input.colour?.accessibility.mono_ok && hygieneOk && monoDerived && proofSuites.every((suite) => !!suite && suite.proofs
    .filter((proof) => proof.kind === "mono_black_on_white" || proof.kind === "mono_white_on_black")
    .every((proof) => proof.verdict !== "fail"));

  const checks = [
    check("schema_completeness", schemaOk, schemaOk ? "schema_ok" : "schema_incomplete"),
    check("name_intelligence_influence_trace", influenceOk, influenceOk ? "all_engines_traced" : "missing_or_failed:" + missingEngines.join(",")),
    check("svg_allowlist_hygiene", hygieneOk && tracksCovered, hygieneOk ? "production_svg_hygiene_ok" : "svg_hygiene_failed"),
    check("no_live_text_in_production", !liveText && logos.length > 0, liveText ? "live_text_forbidden" : "no_live_text"),
    check("no_embedded_image", !embedded && logos.length > 0, embedded ? "embedded_image" : "no_embedded_image"),
    check("keep_invariants", keep.passed && rasterCleared, !keep.passed ? keep.detail : rasterCleared ? "keep_ok" : "raster_only_keep_requires_admin"),
    testProof ? check("test_proof_draft", draftOnly, "client_testing_only_no_human_inspection") :
    check("track_c_human_inspection", trackCOk, trackCOk ? "track_c_cleared_or_absent" : "track_c_requires_human_inspection"),
    check("font_licence_recorded", licenceOk && commercialHandled, licenceOk && commercialHandled ? "licences_recorded" : "licence_or_commercial_clearance_missing"),
    check("rendered_font_verification", silent.length === 0, silent.length ? "rendered_font_mismatch" : "rendered_fonts_match"),
    check("anti_habit_monitor", antiHabitOk, antiHabitOk ? "anti_habit_clear" : "habitual_choice_unjustified"),
    check("wcag_contrast_matrix", contrastOk && matrixOk, contrastOk && matrixOk ? "wcag_matrix_ok" : "wcag_or_matrix_failed"),
    check("approximate_cmyk", cmykOk, cmykOk ? "cmyk_approximate" : "cmyk_missing_or_unmarked"),
    check("fabricated_pantone", pantoneOk, pantoneOk ? "no_fabricated_pantone" : "fabricated_pantone"),
    check("visual_language_optional_graphics", languageCheck.ok && optionalGraphics, optionalGraphics ? "supporting_graphics_optional" : "supporting_graphics_forced_required"),
    check("version_reference_match", versionOk, versionOk ? "version_refs_match" : "stale_or_mismatched_refs"),
    check("small_size_render_proof", smallSizeOk, smallSizeOk ? "viewbox_and_hygiene_ok" : "small_size_proof_failed"),
    check("monochrome_render_proof", monoOk, monoOk ? "mono_ok" : "mono_proof_failed"),
    testProof ? check("test_proof_only", draftOnly, "not_production_ready") :
    check("production_status", productionReady, productionReady ? "logo_reviewed_or_ready" : "logo_not_ready"),
  ];
  return { status: checks.every((item) => item.passed) ? "pass" : "fail", checks };
}

export function runSupervisorGate4(input: Gate4Input): SupervisorGate4Report {
  requireIdentitySystem(input.env);
  const language = input.visual_language ?? input.context.visual_language;
  const technicalCore = gate4TechnicalWithoutApprovals(input);
  const requireApproval = input.require_customer_approval !== false;
  const logoApproved = hasCustomerApproval(input.approvals, "logo_direction");
  const systemApproved = hasCustomerApproval(input.approvals, "identity_system");
  const approvalChecks = requireApproval
    ? [
      check("customer_logo_direction_approval", logoApproved, logoApproved ? "logo_direction_approved" : "logo_direction_approval_missing"),
      check("customer_identity_system_approval", systemApproved, systemApproved ? "identity_system_approved" : "identity_system_approval_missing"),
    ]
    : [];
  const technicalChecks = [...technicalCore.checks, ...approvalChecks];
  const technical = { status: technicalChecks.every((item) => item.passed) ? "pass" as const : "fail" as const, checks: technicalChecks };

  const defects: GateDefect[] = [];
  const traces = tracesOf(input);
  for (const engine of REQUIRED_ENGINES) {
    const trace = traces.find((item) => item.engine === engine);
    if (!trace) {
      defects.push(defect("missing_influence:" + engine, "name_intelligence_used", "blocking", engine, "No Name Intelligence influence trace.", "Record how Name Intelligence shaped " + engine + "."));
      continue;
    }
    const audit = auditNameInfluence(input.profile, trace);
    if (audit.status !== "pass") {
      defects.push(defect("influence_audit:" + engine, "name_intelligence_used", "blocking", engine, audit.reasons.join(","), "Use Name Intelligence without literal illustration or ignored insights."));
    }
  }

  const targetFixture = (input.calibration ?? []).find((fixture) =>
    fixture.brand.toLowerCase() === input.profile.name.value.toLowerCase()
    || fixture.brand.toLowerCase() === input.context.approved_name.value.toLowerCase());
  const devices = input.devices ?? language.supporting_graphic_devices.devices;
  if (targetFixture) {
    const transfer = detectCrossBrandDeviceTransfer({ target: targetFixture, devices });
    if (transfer.transferred) {
      defects.push(defect("cross_brand_device_transfer", "no_cross_brand_device_transfer", "blocking", "visual_language", transfer.devices.join(","), "Never transfer graphic devices between brands without a brand-specific justification."));
    }
    if (targetFixture.approved_visual_language.supporting_graphics === "restrained_none_forced" && devices.some((device) => /forced|checkerboard|oval|symbol|underline|divider/i.test(device))) {
      defects.push(defect("forced_supporting_graphics", "never_force_supporting_graphics", "blocking", "visual_language", "Supporting graphics were forced onto a restrained identity.", "Supporting graphics remain optional."));
    }
    if (targetFixture.brand === "Early Club" && input.typography) {
      const families = input.typography.roles.map((role) => role.face.family);
      if (!families.includes("Bricolage Grotesque ExtraBold") || !families.includes("DM Sans")) {
        defects.push(defect("early_club_type_drift", "calibration_fidelity", "blocking", "typography", families.join(","), "Keep Early Club on Bricolage Grotesque ExtraBold and DM Sans."));
      }
      for (const role of input.typography.roles) {
        if (fixtureForbidsSilentFontSubstitute(targetFixture, role.face.family)) {
          defects.push(defect("silent_font_substitute", "prevent_habitual_bias", "blocking", "typography", role.face.family, "Do not silently substitute Newsreader or Inter."));
        }
      }
    }
    if (targetFixture.brand === "SIDESTEP") {
      if (input.typography && input.typography.calibration_typography_verification !== "unspecified") {
        defects.push(defect("sidestep_fonts_invented", "calibration_fidelity", "blocking", "typography", input.typography.calibration_typography_verification, "Leave SIDESTEP fonts unspecified."));
      }
      if (input.colour && input.colour.calibration_colour_verification !== "unspecified") {
        defects.push(defect("sidestep_colours_invented", "calibration_fidelity", "blocking", "colour", input.colour.calibration_colour_verification, "Leave SIDESTEP colours unspecified."));
      }
    }
    if (targetFixture.brand === "Early Club" && input.colour && input.colour.calibration_colour_verification !== "unverified") {
      defects.push(defect("early_club_hex_claimed_verified", "calibration_fidelity", "blocking", "colour", input.colour.calibration_colour_verification, "Keep Early Club HEX provenance unverified."));
    }
  }

  if (input.creative_opinion && input.creative_opinion !== "strong" && technical.status === "pass") {
    defects.push(defect("creative_opinion", "creative_verdict", "blocking", "system", input.creative_opinion, "Creative excellence is judged separately from technical checks."));
  }

  const blocking = defects.filter((item) => item.severity === "blocking");
  let verdict: CreativeVerdict = "strong";
  if (input.creative_opinion === "off_brand" || blocking.some((item) => /off_brand|invented/.test(item.id))) verdict = "off_brand";
  else if (input.creative_opinion === "weak" || blocking.length) verdict = "weak";
  else if (input.creative_opinion === "promising_needs_refinement") verdict = "promising_needs_refinement";

  const missingCore = !input.typography || !input.colour || productionLogos(input).length === 0;
  const missingApproval = requireApproval && technicalCore.status === "pass" && (!logoApproved || !systemApproved);
  let decision: SupervisorGate4Report["supervisor"]["decision"] = "pass";
  if (missingCore) decision = "blocked_missing_info";
  else if (technicalCore.status === "fail" || verdict !== "strong" || blocking.length) decision = "targeted_refinement";
  else if (missingApproval) decision = "blocked_missing_info";

  // Technical invariants strictly override a strong creative opinion.
  if (technicalCore.status === "fail" && input.creative_opinion === "strong") {
    decision = missingCore ? "blocked_missing_info" : "targeted_refinement";
  }

  const firstFail = technicalCore.checks.find((item) => !item.passed);
  const refinement: TargetedRefinementScope | undefined = decision === "targeted_refinement"
    ? {
      engine: firstFail?.id.includes("font") || firstFail?.id.includes("habit") ? "typography"
        : firstFail?.id.includes("wcag") || firstFail?.id.includes("cmyk") || firstFail?.id.includes("pantone") ? "colour"
        : firstFail?.id.includes("svg") || firstFail?.id.includes("keep") || firstFail?.id.includes("track_c") ? "logo"
        : blocking[0]?.element === "colour" ? "colour"
        : blocking[0]?.element === "typography" ? "typography"
        : blocking[0]?.element === "visual_language" ? "visual_language"
        : "system",
      element: blocking[0]?.element ?? firstFail?.id ?? "system",
      must_change: blocking[0]?.action ?? firstFail?.detail ?? "Restore technical invariants and brand-specific coherence.",
      must_stay_intact: ["approved assets", "kept logo geometry", "kept fonts", "kept colours", "unselected alternatives"],
    }
    : undefined;

  return {
    schema: GATE4_VERSION,
    gate: 4,
    technical,
    creative: {
      verdict,
      notes: verdict === "strong" && technical.status === "pass"
        ? "The final system matches the approved creative direction. Technical checks are reported separately."
        : "Gate 4 keeps technical correctness and creative excellence as separate verdicts.",
      defects,
    },
    supervisor: {
      decision,
      reasons: [
        "technical:" + technical.status,
        "creative:" + verdict,
        "technical_overrides_creative",
        ...blocking.map((item) => item.id),
        ...technical.checks.filter((item) => !item.passed).map((item) => item.id),
      ],
      refinement,
    },
    technical_overrides_creative: true,
  };
}

export function gate4SeparatesVerdicts(report: SupervisorGate4Report): boolean {
  return report.technical.status !== undefined && report.creative.verdict !== undefined
    && report.technical_overrides_creative === true
    && !("score" in report) && report.creative.verdict !== ("pass" as never);
}

export function technicalOverridesCreative(report: SupervisorGate4Report, creativeOpinion: CreativeVerdict): boolean {
  if (report.technical.status === "fail" && creativeOpinion === "strong") {
    return report.supervisor.decision !== "pass" && report.creative.verdict !== ("pass" as never);
  }
  return report.technical_overrides_creative;
}
