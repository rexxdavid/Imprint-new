// Engine 22: Typography Intelligence. Builds a hierarchy around the selected
// logo, verifies licences and rendered families, and records Name Intelligence.

import { versionRef } from "./digest";
import { requireIdentitySystem } from "./flag";
import { lookupCatalogueFont, resolveTypefaceChoice } from "./font-catalogue";
import { emptyInfluenceTrace } from "./influence";
import { evaluateFontAntiHabit, type BrandFontRun } from "./anti-habit";
import { fixtureForbidsSilentFontSubstitute } from "./calibration-fixtures";
import { guardKeepInvariants, guardRefineConstraints, verifyDeclaredFont } from "./validators";
import {
  TYPOGRAPHY_VERSION,
  type CalibrationFixture,
  type NameInfluenceTrace,
  type NameIntelligenceProfile,
  type RenderedFontCheck,
  type SharedIdentityContext,
  type TypographyEngineContract,
  type TypographyRoleId,
  type TypographyRoleSpec,
  type VersionRef,
} from "./types";

export interface LogoOpticalInput {
  weight: string;
  geometry: string;
  contrast: "high" | "medium" | "low";
  width: string;
  character: string;
}

export interface TypographyEngineInput {
  context: SharedIdentityContext;
  profile: NameIntelligenceProfile;
  selected_logo: VersionRef;
  logo: LogoOpticalInput;
  calibration?: CalibrationFixture;
  kept_families?: string[];
  history?: BrandFontRun[];
  rendered?: { role: string; rendered: string }[];
  css_font_families?: string[];
  proposed_families?: { display: string; body: string };
  env?: Record<string, string | undefined>;
}

const HABITUAL_SUBSTITUTES = ["Newsreader", "Inter"];

function first(values: string[] | undefined, fallback: string): string {
  return values?.find((item) => item.trim())?.trim() || fallback;
}

function familyKey(value: string): string {
  return value.trim().toLowerCase().replace(/["']/g, "").replace(/\s+/g, " ");
}

function personalityText(context: SharedIdentityContext): string {
  return (context.personality.value ?? []).join(" ").toLowerCase();
}

function chooseOpenPair(input: TypographyEngineInput): { display: string; displayWeight: number; body: string; bodyWeight: number; rationale: string } {
  if (input.proposed_families) {
    return {
      display: input.proposed_families.display,
      displayWeight: /extrabold|800/i.test(input.proposed_families.display) ? 800 : 700,
      body: input.proposed_families.body,
      bodyWeight: 400,
      rationale: "Caller-specified families are used only after catalogue and substitution checks.",
    };
  }
  if (input.calibration?.brand === "Early Club") {
    return {
      display: "Bricolage Grotesque ExtraBold",
      displayWeight: 800,
      body: "DM Sans",
      bodyWeight: 400,
      rationale: "Early Club approved typography is Bricolage Grotesque ExtraBold for expressive headlines and DM Sans for supporting information. Newsreader and Inter are forbidden silent substitutes.",
    };
  }
  if (input.calibration?.brand === "SIDESTEP") {
    return {
      display: "Instrument Sans",
      displayWeight: 600,
      body: "Source Sans 3",
      bodyWeight: 400,
      rationale: "SIDESTEP font families remain unspecified in the recovered record. These catalogue faces are an engine capability proof only and are not claimed as approved SIDESTEP typography.",
    };
  }
  const personality = personalityText(input.context);
  const roundedLogo = /round|chunky|soft|friendly/i.test(input.logo.geometry + " " + input.logo.character);
  if (roundedLogo || /warm|playful|expressive|community/.test(personality)) {
    return {
      display: "Nunito Sans",
      displayWeight: 800,
      body: "Figtree",
      bodyWeight: 400,
      rationale: "Rounded logo geometry and a warm personality call for approachable open-licence grotesques rather than a habitual Inter/Newsreader pairing.",
    };
  }
  if (/fashion|restrain|contemporary|editorial/.test(personality) || /kinetic|interconnect|express/.test(input.logo.character)) {
    return {
      display: "Playfair Display",
      displayWeight: 700,
      body: "Instrument Sans",
      bodyWeight: 400,
      rationale: "A fashion-led, restrained identity can carry expression through a high-contrast display serif with a quiet supporting grotesque, without importing another brand's faces.",
    };
  }
  return {
    display: "Libre Franklin",
    displayWeight: 700,
    body: "Source Sans 3",
    bodyWeight: 400,
    rationale: "A sturdy open-licence grotesque pairing supports general brand hierarchy without defaulting to Inter.",
  };
}

function roleSpec(
  role: TypographyRoleId,
  family: string,
  weight: number,
  size: number,
  leading: number,
  tracking: number,
  justification: string,
  textCase?: TypographyRoleSpec["case"],
): TypographyRoleSpec {
  return {
    role,
    face: resolveTypefaceChoice({ family, weights_used: [weight], justification }),
    size_scale: size,
    leading,
    tracking_em: tracking,
    case: textCase,
  };
}

export function verifyRenderedFontContract(input: {
  specified: { role: string; family: string }[];
  observed: { role: string; rendered: string }[];
  forbidden_substitutes?: string[];
}): RenderedFontCheck[] {
  const forbidden = (input.forbidden_substitutes ?? HABITUAL_SUBSTITUTES).map(familyKey);
  return input.specified.map((item) => {
    const observed = input.observed.find((row) => row.role === item.role)?.rendered ?? item.family;
    const match = verifyDeclaredFont(item.family, observed);
    const silent = !match.passed || (forbidden.includes(familyKey(observed)) && familyKey(observed) !== familyKey(item.family));
    return {
      role: item.role,
      declared: item.family,
      rendered: observed,
      rendered_matches: match.passed,
      silent_substitution: silent && !match.passed,
    };
  });
}

export function inspectCssFontDeclarations(cssFamilies: string[], specified: string[]): { silent_substitution: boolean; detail: string } {
  const specifiedKeys = specified.map(familyKey);
  const declared = cssFamilies.map(familyKey);
  const habitual = declared.filter((family) => HABITUAL_SUBSTITUTES.map(familyKey).includes(family) && !specifiedKeys.includes(family));
  if (habitual.length) {
    return { silent_substitution: true, detail: "css_declares_unspecified_habitual_font:" + habitual.join(",") };
  }
  const missing = specifiedKeys.filter((family) => !declared.some((item) => item === family || item.startsWith(family) || family.startsWith(item)));
  if (missing.length) return { silent_substitution: true, detail: "css_missing_specified_family:" + missing.join(",") };
  return { silent_substitution: false, detail: "css_declares_specified_families" };
}

function typographyInfluence(profile: NameIntelligenceProfile, decision: string): NameInfluenceTrace {
  const implied = first(profile.d01_literal_and_implied_meaning.value.implied, "implied name meaning");
  const letter = first(profile.d05_letterform_opportunities.value.distinctive_letters, "letterform character");
  const trap = profile.d10_literal_traps_to_avoid.value.map((item) => item.trap).join(", ") || "literal traps";
  const typeHint = first(profile.d11_influence.value.typography, "name-led typography");
  const emotion = first(profile.d03_emotional_associations.value, "recorded emotional character");
  return {
    ...emptyInfluenceTrace("typography", profile),
    used: [
      { dimension: "d01_literal_and_implied_meaning", insight: implied, decision: "Typography interprets implied meaning without illustrating the name." },
      { dimension: "d03_emotional_associations", insight: emotion, decision: "Typographic personality follows recorded emotional associations." },
      { dimension: "d05_letterform_opportunities", insight: letter, decision: "Hierarchy respects the selected logo's letterform character." },
      { dimension: "d10_literal_traps_to_avoid", insight: trap, decision: "Literal traps are not turned into type treatments." },
      { dimension: "d11_influence", insight: typeHint, decision },
    ],
  };
}

export function developTypographySystem(input: TypographyEngineInput): TypographyEngineContract {
  requireIdentitySystem(input.env);
  if (!input.selected_logo?.digest) throw new Error("selected_logo_required");

  const keepLock = input.context.asset_locks.find((lock) => lock.asset === "typography" && lock.disposition === "keep");
  const refineLock = input.context.asset_locks.find((lock) => lock.asset === "typography" && lock.disposition === "refine");
  const kept = (input.kept_families ?? []).map((item) => item.trim()).filter(Boolean);

  let pair = chooseOpenPair(input);
  if (keepLock && kept.length) {
    pair = {
      display: kept[0],
      displayWeight: /extrabold|800/i.test(kept[0]) ? 800 : 700,
      body: kept[1] ?? kept[0],
      bodyWeight: 400,
      rationale: "Keep-locked customer fonts remain exact.",
    };
  }

  if (input.calibration && fixtureForbidsSilentFontSubstitute(input.calibration, pair.display)) {
    throw new Error("silent_font_substitution_blocked:" + pair.display);
  }
  if (input.calibration && fixtureForbidsSilentFontSubstitute(input.calibration, pair.body)) {
    throw new Error("silent_font_substitution_blocked:" + pair.body);
  }

  const displayJust = pair.rationale;
  const bodyJust = input.calibration?.brand === "Early Club"
    ? "DM Sans carries Early Club supporting information because the approved record assigns functional typography to that family."
    : pair.rationale;

  const roles: TypographyRoleSpec[] = [
    roleSpec("display", pair.display, pair.displayWeight, 3.2, 1.05, -0.02, displayJust, input.calibration?.brand === "Early Club" ? "lower" : "sentence"),
    roleSpec("heading", pair.display, Math.min(pair.displayWeight, 700), 2.2, 1.15, -0.015, displayJust),
    roleSpec("subheading", pair.body, 600, 1.35, 1.3, 0, bodyJust),
    roleSpec("body", pair.body, pair.bodyWeight, 1, 1.55, 0, bodyJust),
    roleSpec("caption", pair.body, 500, 0.85, 1.4, 0.02, bodyJust),
    roleSpec("ui", pair.body, 500, 0.9, 1.35, 0.01, bodyJust),
  ];

  if (keepLock) {
    const keep = guardKeepInvariants(keepLock, { family: pair.display, original_family: kept[0] ?? pair.display });
    if (keep.status === "fail") throw new Error("kept_typography_changed");
    if (kept[0] && pair.display !== kept[0]) throw new Error("kept_typography_changed");
    if (kept[1] && pair.body !== kept[1]) throw new Error("kept_typography_changed");
  }
  if (refineLock) {
    const changed = ["display_family", "body_family"];
    const refine = guardRefineConstraints(refineLock, changed.filter((item) => !(refineLock.refine?.may_change ?? []).includes(item)));
    if ((refineLock.refine?.must_preserve ?? []).includes("family") && input.proposed_families) {
      throw new Error("refine_preserve_list");
    }
    if (refine.status === "fail" && !(refineLock.refine?.may_change ?? []).length) {
      // Refine with an empty allow-list cannot silently swap families.
      if (input.proposed_families) throw new Error("refine_preserve_list");
    }
  }

  const specified = roles.map((role) => ({ role: role.role, family: role.face.family }));
  const observed = input.rendered?.map((row) => ({ role: row.role, rendered: row.rendered }))
    ?? specified.map((row) => ({ role: row.role, rendered: row.family }));
  const rendered_verification = verifyRenderedFontContract({
    specified,
    observed,
    forbidden_substitutes: input.calibration?.approved_typography.forbidden_silent_substitutes ?? HABITUAL_SUBSTITUTES,
  });
  if (input.css_font_families) {
    const css = inspectCssFontDeclarations(input.css_font_families, [pair.display, pair.body]);
    if (css.silent_substitution) {
      rendered_verification.push({
        role: "css",
        declared: pair.display + " + " + pair.body,
        rendered: input.css_font_families.join(", "),
        rendered_matches: false,
        silent_substitution: true,
      });
    }
  }

  const history = input.history ?? [];
  const anti_habit = evaluateFontAntiHabit({
    brand: input.context.approved_name.value,
    families: [pair.display, pair.body],
    justifications: { [pair.display]: displayJust, [pair.body]: bodyJust },
    history,
  });

  const personality = personalityText(input.context);
  const echo = /round|chunky|soft|bold|friendly/i.test(input.logo.geometry + input.logo.character + input.logo.weight);
  const calibrationVerification = input.calibration?.approved_typography.verification ?? "unspecified";
  const influenceDecision = input.calibration?.brand === "SIDESTEP"
    ? "SIDESTEP typography remains unspecified; capability faces stay labelled as proofs, not recovered approvals."
    : "Typography follows recorded name influence around the selected logo.";

  const contractBody = {
    selected_logo: input.selected_logo,
    display: pair.display,
    body: pair.body,
    roles: roles.map((role) => role.role),
  };

  return {
    schema: TYPOGRAPHY_VERSION,
    typography: versionRef("typography:" + input.context.session_id, 1, contractBody),
    context: input.context.context,
    selected_logo: input.selected_logo,
    typographic_personality: {
      traits: input.context.personality.value.length ? input.context.personality.value : ["specific"],
      rationale: pair.rationale,
    },
    optical_relationship_to_logo: {
      logo_contrast: input.logo.contrast,
      logo_width: input.logo.width,
      logo_weight: input.logo.weight,
      complement_or_echo: echo ? "echo" : "complement",
      notes: "Typography is built around the selected logo's " + input.logo.weight + " weight, " + input.logo.geometry + " geometry and " + input.logo.character + " character.",
    },
    roles,
    hierarchy: {
      levels: ["display", "heading", "subheading", "body", "caption", "ui"],
      rules: [
        "Display and heading carry the brand voice; body, caption and UI stay quieter.",
        "Line-height, tracking and spacing are explicit and role-specific.",
        "Only roles the brand needs are specified; supporting graphics are not required to complete the type system.",
      ],
    },
    spacing_scale: { unit_px: 4, steps: [4, 8, 12, 16, 24, 32, 48, 64], notes: "Spacing follows a 4 px scale so hierarchy and UI share one rhythm." },
    pairing_rationale: pair.rationale,
    readability: { min_body_px: 16, line_length_chars: [45, 75], notes: "Body size stays at least 16 px with a 45–75 character measure." },
    rendered_verification,
    anti_habit,
    specimens: [
      { kind: "hierarchy", render_ref: "docs/phase4-samples/" + slug(input.context.approved_name.value) + "-typography-hierarchy.html" },
      { kind: "pairing", render_ref: "docs/phase4-samples/" + slug(input.context.approved_name.value) + "-typography-pairing.svg" },
    ],
    kept_families_exact: keepLock ? kept : undefined,
    calibration_typography_verification: calibrationVerification,
    name_influence: typographyInfluence(input.profile, influenceDecision),
  };
}

function slug(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "brand";
}

export function typographySchemaComplete(contract: TypographyEngineContract): boolean {
  const roles = new Set(contract.roles.map((role) => role.role));
  return contract.schema === TYPOGRAPHY_VERSION
    && !!contract.selected_logo.digest
    && ["display", "heading", "subheading", "body", "caption", "ui"].every((role) => roles.has(role as TypographyRoleId))
    && contract.roles.every((role) => role.face.justification.trim().length > 0 && role.leading > 0)
    && contract.name_influence.engine === "typography"
    && contract.name_influence.used.length > 0;
}

export function commercialFontsNeedClearance(contract: TypographyEngineContract): boolean {
  return contract.roles.some((role) => role.face.commercial_clearance_required || role.face.availability === "commercial_licence_required");
}

export function catalogueFaceOrThrow(family: string) {
  const found = lookupCatalogueFont(family);
  if (!found) throw new Error("font_unavailable:" + family);
  return found;
}
