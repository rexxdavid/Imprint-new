// Supervisor Gate 3: logo + typography + colour coherence. Technical
// correctness and creative excellence stay separate verdicts.

import { requireIdentitySystem } from "./flag";
import { auditNameInfluence } from "./influence";
import { catalogueIntegrity, lookupCatalogueFont } from "./font-catalogue";
import { findFabricatedPantone } from "./colour-math";
import { colourSchemaComplete } from "./colour-engine";
import { typographySchemaComplete } from "./typography-engine";
import { detectCrossBrandDeviceTransfer, fixtureForbidsSilentFontSubstitute } from "./calibration-fixtures";
import { recordFontLicence } from "./validators";
import {
  GATE3_VERSION,
  type CalibrationFixture,
  type ColourArchitectureContract,
  type NameIntelligenceProfile,
  type SharedIdentityContext,
  type SupervisorGate3Report,
  type TypographyEngineContract,
} from "./types";

export interface Gate3Input {
  context: SharedIdentityContext;
  profile: NameIntelligenceProfile;
  typography?: TypographyEngineContract;
  colour?: ColourArchitectureContract;
  selected_logo_present?: boolean;
  devices?: string[];
  calibration?: CalibrationFixture[];
  env?: Record<string, string | undefined>;
}

function check(id: string, passed: boolean, detail: string) {
  return { id, passed, detail };
}

export function runSupervisorGate3(input: Gate3Input): SupervisorGate3Report {
  requireIdentitySystem(input.env);
  const missing = !input.typography || !input.colour || !input.context.selected_logo && input.selected_logo_present !== true;
  const typography = input.typography;
  const colour = input.colour;

  const licenceOk = !!typography && typography.roles.every((role) => recordFontLicence(role.face.licence).passed || role.face.availability === "commercial_licence_required");
  const commercialHandled = !!typography && typography.roles.every((role) => {
    const listed = lookupCatalogueFont(role.face.family);
    if (listed?.commercial) return role.face.commercial_clearance_required === true && role.face.licence.type === "commercial";
    return role.face.licence.type !== "commercial" || role.face.commercial_clearance_required;
  });
  const silent = typography?.rendered_verification.filter((row) => row.silent_substitution || !row.rendered_matches) ?? [];
  const keepFonts = input.context.asset_locks.find((lock) => lock.asset === "typography" && lock.disposition === "keep");
  const keepColours = input.context.asset_locks.find((lock) => lock.asset === "colours" && lock.disposition === "keep");
  const keptFontsExact = !keepFonts || (!!typography?.kept_families_exact?.length && typography.roles.some((role) => typography.kept_families_exact?.includes(role.face.family)));
  const keptColoursExact = !keepColours || (!!colour?.kept_colours_exact?.length && JSON.stringify(colour.roles.map((role) => role.hex)) === JSON.stringify(colour.kept_colours_exact));
  const textPairs = colour?.approved_pairs.filter((pair) => /text|label|body|caption|heading/i.test(pair.use)) ?? [];
  const contrastOk = textPairs.length > 0 && textPairs.every((pair) => pair.wcag_normal !== "fail" || pair.wcag_large !== "fail");
  const pantoneHits = findFabricatedPantone([colour ?? {}, typography ?? {}]);
  const schemaOk = !!typography && !!colour && typographySchemaComplete(typography) && colourSchemaComplete(colour) && catalogueIntegrity().ok;

  const technicalChecks = [
    check("schema_completeness", schemaOk, schemaOk ? "schema_ok" : "schema_incomplete"),
    check("wcag_contrast_matrix", contrastOk, contrastOk ? "approved_text_pairs_meet_wcag" : "approved_text_pair_fails_wcag"),
    check("font_licence_recorded", licenceOk && commercialHandled, licenceOk && commercialHandled ? "licences_recorded" : "licence_or_commercial_flag_missing"),
    check("rendered_font_verification", silent.length === 0, silent.length ? "silent_substitution:" + silent.map((row) => row.declared + "->" + row.rendered).join(",") : "rendered_fonts_match"),
    check("keep_invariants", keptFontsExact && keptColoursExact, keptFontsExact && keptColoursExact ? "kept_assets_exact" : "kept_fonts_or_colours_changed"),
    check("fabricated_pantone", pantoneHits.length === 0 && colour?.pantone.status === "not_provided", pantoneHits.length ? "fabricated_pantone:" + pantoneHits.join(",") : "no_fabricated_pantone"),
    check("selected_logo_cited", !!typography?.selected_logo.digest && !!colour?.selected_logo.digest, "selected_logo_required"),
  ];
  const technical = { status: technicalChecks.every((item) => item.passed) ? "pass" as const : "fail" as const, checks: technicalChecks };

  const defects: SupervisorGate3Report["creative"]["defects"] = [];
  if (typography) {
    const audit = auditNameInfluence(input.profile, typography.name_influence);
    if (audit.status !== "pass") {
      defects.push({ id: "typography_name_intelligence", check: "name_intelligence_used", severity: "blocking", element: "typography", detail: audit.reasons.join(","), action: "Record how Name Intelligence shaped typography without literal illustration." });
    }
    if (typography.anti_habit.flagged) {
      defects.push({ id: "typography_anti_habit", check: "prevent_habitual_bias", severity: "blocking", element: "typography", detail: typography.anti_habit.reasons.join(","), action: "Justify repeated fonts for this brand or choose a more specific pairing." });
    }
    if (!typography.optical_relationship_to_logo.notes.trim()) {
      defects.push({ id: "optical_relationship_missing", check: "optical_harmony", severity: "blocking", element: "typography", detail: "Typography does not describe its optical relationship to the selected logo.", action: "Rebuild type around logo weight, geometry and character." });
    }
  }
  if (colour) {
    const audit = auditNameInfluence(input.profile, colour.name_influence);
    if (audit.status !== "pass") {
      defects.push({ id: "colour_name_intelligence", check: "name_intelligence_used", severity: "blocking", element: "colour", detail: audit.reasons.join(","), action: "Record how Name Intelligence shaped colour without literal illustration." });
    }
    if (colour.anti_habit.flagged) {
      defects.push({ id: "colour_anti_habit", check: "prevent_habitual_bias", severity: "blocking", element: "colour", detail: colour.anti_habit.reasons.join(","), action: "Justify a repeated palette or rebuild colour for this brand." });
    }
  }

  const targetFixture = (input.calibration ?? []).find((fixture) => fixture.brand.toLowerCase() === input.profile.name.value.toLowerCase() || fixture.brand.toLowerCase() === input.context.approved_name.value.toLowerCase());
  if (targetFixture && typography) {
    for (const role of typography.roles) {
      if (fixtureForbidsSilentFontSubstitute(targetFixture, role.face.family)) {
        defects.push({ id: "silent_font_substitute", check: "prevent_habitual_bias", severity: "blocking", element: "typography", detail: role.face.family, action: "Do not silently substitute Newsreader or Inter for the approved Early Club families." });
      }
    }
    if (targetFixture.brand === "Early Club") {
      const families = typography.roles.map((role) => role.face.family);
      if (!families.includes("Bricolage Grotesque ExtraBold") || !families.includes("DM Sans")) {
        defects.push({ id: "early_club_type_drift", check: "calibration_fidelity", severity: "blocking", element: "typography", detail: families.join(","), action: "Keep Early Club on Bricolage Grotesque ExtraBold and DM Sans." });
      }
    }
    if (targetFixture.brand === "SIDESTEP") {
      if (typography.calibration_typography_verification !== "unspecified") {
        defects.push({ id: "sidestep_fonts_invented", check: "calibration_fidelity", severity: "blocking", element: "typography", detail: typography.calibration_typography_verification, action: "Leave SIDESTEP fonts unspecified; do not invent recovered families." });
      }
      if (colour && colour.calibration_colour_verification !== "unspecified") {
        defects.push({ id: "sidestep_colours_invented", check: "calibration_fidelity", severity: "blocking", element: "colour", detail: colour.calibration_colour_verification, action: "Leave SIDESTEP colours unspecified; do not invent recovered HEX values." });
      }
    }
    if (targetFixture.brand === "Early Club" && colour && colour.calibration_colour_verification !== "unverified") {
      defects.push({ id: "early_club_hex_claimed_verified", check: "calibration_fidelity", severity: "blocking", element: "colour", detail: colour.calibration_colour_verification, action: "Keep Early Club HEX provenance unverified until original artwork is checked." });
    }
    const transfer = detectCrossBrandDeviceTransfer({ target: targetFixture, devices: input.devices ?? [] });
    if (transfer.transferred) {
      defects.push({ id: "cross_brand_device_transfer", check: "no_cross_brand_device_transfer", severity: "blocking", element: "visual_language", detail: transfer.devices.join(","), action: "Never transfer graphic devices between brands without a brand-specific justification." });
    }
    if (targetFixture.approved_visual_language.supporting_graphics === "restrained_none_forced" && (input.devices ?? []).some((device) => /forced|checkerboard|oval|symbol|underline|divider/i.test(device))) {
      defects.push({ id: "forced_supporting_graphics", check: "never_force_supporting_graphics", severity: "blocking", element: "visual_language", detail: "Supporting graphics were forced onto a restrained identity.", action: "Supporting graphics remain optional and are never required to complete typography or colour." });
    }
  }

  if (typography && colour && typography.selected_logo.digest !== colour.selected_logo.digest) {
    defects.push({ id: "logo_citation_mismatch", check: "optical_harmony", severity: "blocking", element: "system", detail: "Typography and colour cite different selected logos.", action: "Rebuild both engines around the same selected logo." });
  }

  const blocking = defects.filter((item) => item.severity === "blocking");
  let verdict: SupervisorGate3Report["creative"]["verdict"] = "strong";
  if (blocking.some((item) => /off_brand|invented/.test(item.id))) verdict = "off_brand";
  else if (blocking.length) verdict = "weak";

  let decision: SupervisorGate3Report["supervisor"]["decision"] = "pass";
  if (missing) decision = "blocked_missing_info";
  else if (technical.status === "fail" || verdict !== "strong" || blocking.length) decision = "targeted_refinement";

  return {
    schema: GATE3_VERSION,
    gate: 3,
    technical,
    creative: {
      verdict,
      notes: verdict === "strong"
        ? "Logo, typography and colour read as one brand-specific system. Technical checks are reported separately."
        : "Gate 3 requires targeted refinement of typography, colour or coherence.",
      defects,
    },
    supervisor: {
      decision,
      reasons: ["technical:" + technical.status, "creative:" + verdict, ...blocking.map((item) => item.id)],
      refinement: decision === "targeted_refinement"
        ? {
          engine: blocking[0]?.element === "colour" ? "colour" : "typography",
          element: blocking[0]?.element ?? "system",
          must_change: blocking[0]?.action ?? "Restore coherence around the selected logo.",
          must_stay_intact: ["selected logo", "kept fonts", "kept colours"],
        }
        : undefined,
    },
  };
}

export function gate3SeparatesVerdicts(report: SupervisorGate3Report): boolean {
  return report.technical.status !== undefined && report.creative.verdict !== undefined
    && !("score" in report) && report.creative.verdict !== ("pass" as never);
}
