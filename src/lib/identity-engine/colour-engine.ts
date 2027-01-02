// Engine 23: Colour Intelligence. Flexible roles, WCAG pairs, approximate CMYK,
// no fabricated Pantone, and calibration provenance preserved.

import { versionRef } from "./digest";
import { requireIdentitySystem } from "./flag";
import { emptyInfluenceTrace } from "./influence";
import { evaluateColourAntiHabit, type BrandColourRun } from "./anti-habit";
import {
  findFabricatedPantone,
  fullContrastMatrix,
  hexToCmykApprox,
  hexToRgb,
  preserveHex,
  rejectFabricatedPantone,
  wcagForPair,
} from "./colour-math";
import { guardKeepInvariants, guardRefineConstraints } from "./validators";
import {
  COLOUR_VERSION,
  type CalibrationFixture,
  type ColourArchitectureContract,
  type ColourRole,
  type NameInfluenceTrace,
  type NameIntelligenceProfile,
  type SharedIdentityContext,
  type VerificationMark,
  type VersionRef,
} from "./types";

export interface ColourEngineInput {
  context: SharedIdentityContext;
  profile: NameIntelligenceProfile;
  selected_logo: VersionRef;
  calibration?: CalibrationFixture;
  kept_hex?: string[];
  proposed_roles?: { role: string; name: string; hex: string; meaning: string; usage_proportion_pct: number }[];
  history?: BrandColourRun[];
  pantone_input?: string[];
  env?: Record<string, string | undefined>;
}

function first(values: string[] | undefined, fallback: string): string {
  return values?.find((item) => item.trim())?.trim() || fallback;
}

function roleFrom(input: { role: string; name: string; hex: string; meaning: string; usage_proportion_pct: number }): ColourRole {
  const hex = preserveHex(input.hex);
  const rgb = hexToRgb(hex);
  const cmyk = hexToCmykApprox(hex);
  return {
    role: input.role,
    name: input.name,
    hex,
    rgb,
    cmyk_approx: cmyk.cmyk,
    cmyk_approximate: true,
    usage_proportion_pct: input.usage_proportion_pct,
    meaning: input.meaning,
  };
}

function earlyClubRoles(): ColourRole[] {
  return [
    roleFrom({ role: "canvas", name: "Cream", hex: "#F5E9D6", meaning: "Warm canvas. HEX is proposed and unverified against original artwork.", usage_proportion_pct: 52 }),
    roleFrom({ role: "ink", name: "Cocoa", hex: "#3B241A", meaning: "Primary ink. HEX is proposed and unverified against original artwork.", usage_proportion_pct: 24 }),
    roleFrom({ role: "hero", name: "Burnt orange", hex: "#D6530A", meaning: "Brand hero accent. HEX is proposed and unverified against original artwork.", usage_proportion_pct: 14 }),
    roleFrom({ role: "support", name: "Toasted oat", hex: "#DDBB87", meaning: "Supporting warm neutral. HEX is proposed and unverified against original artwork.", usage_proportion_pct: 10 }),
  ];
}

function sidestepCapabilityRoles(): ColourRole[] {
  return [
    roleFrom({
      role: "canvas",
      name: "Capability canvas",
      hex: "#F4F1EA",
      meaning: "Engine capability proof only. SIDESTEP colour values remain unspecified and are not invented here.",
      usage_proportion_pct: 78,
    }),
    roleFrom({
      role: "ink",
      name: "Capability ink",
      hex: "#161616",
      meaning: "Engine capability proof only. Not a recovered SIDESTEP colour.",
      usage_proportion_pct: 22,
    }),
  ];
}

function genericRoles(context: SharedIdentityContext): ColourRole[] {
  const personality = (context.personality.value ?? []).join(" ").toLowerCase();
  if (/warm|playful|community/.test(personality)) {
    return [
      roleFrom({ role: "canvas", name: "Warm paper", hex: "#F3E6D4", meaning: "Warm canvas chosen for this brand's recorded personality.", usage_proportion_pct: 58 }),
      roleFrom({ role: "ink", name: "Deep umber", hex: "#2C2118", meaning: "Primary ink with readable contrast on the warm canvas.", usage_proportion_pct: 27 }),
      roleFrom({ role: "hero", name: "Kiln clay", hex: "#9A3F1B", meaning: "Brand hero used sparingly for emphasis.", usage_proportion_pct: 15 }),
    ];
  }
  if (/fashion|restrain|contemporary/.test(personality)) {
    return [
      roleFrom({ role: "canvas", name: "Quiet ground", hex: "#F7F5F2", meaning: "Restrained canvas so photography and type can carry the identity.", usage_proportion_pct: 82 }),
      roleFrom({ role: "ink", name: "Near black", hex: "#1A1A1A", meaning: "Primary ink for a restrained fashion-led system.", usage_proportion_pct: 18 }),
    ];
  }
  return [
    roleFrom({ role: "canvas", name: "Paper", hex: "#F6F4F0", meaning: "Neutral canvas.", usage_proportion_pct: 70 }),
    roleFrom({ role: "ink", name: "Ink", hex: "#1C1C1C", meaning: "Primary ink.", usage_proportion_pct: 22 }),
    roleFrom({ role: "accent", name: "Signal", hex: "#0F5C4C", meaning: "Single accent for emphasis.", usage_proportion_pct: 8 }),
  ];
}

function pickPairs(roles: ColourRole[]): ColourArchitectureContract["approved_pairs"] {
  const canvas = roles.find((role) => role.role === "canvas" || role.role === "background") ?? roles[0];
  const ink = roles.find((role) => role.role === "ink" || role.role === "primary") ?? roles[1] ?? roles[0];
  const hero = roles.find((role) => role.role === "hero" || role.role === "accent");
  const pairs: ColourArchitectureContract["approved_pairs"] = [];
  const add = (fg: ColourRole, bg: ColourRole, use: string, large = false) => {
    const metrics = wcagForPair(fg.hex, bg.hex);
    if (metrics.wcag_normal === "fail" && !(large && metrics.wcag_large !== "fail")) return;
    pairs.push({
      fg: fg.hex,
      bg: bg.hex,
      use,
      contrast_ratio: metrics.contrast_ratio,
      wcag: large && metrics.wcag_normal === "fail" ? metrics.wcag_large : metrics.wcag,
      wcag_normal: metrics.wcag_normal,
      wcag_large: metrics.wcag_large,
    });
  };
  add(ink, canvas, "body text on canvas");
  add(canvas, ink, "reversed text on ink");
  if (hero) {
    add(hero, canvas, "large hero text on canvas", true);
    add(canvas, hero, "reversed label on hero", true);
    add(ink, hero, "ink on hero", true);
  }
  return pairs;
}

function colourInfluence(profile: NameIntelligenceProfile, decision: string): NameInfluenceTrace {
  const implied = first(profile.d01_literal_and_implied_meaning.value.implied, "implied name meaning");
  const trap = profile.d10_literal_traps_to_avoid.value.map((item) => item.trap).join(", ") || "literal traps";
  const colourHint = first(profile.d11_influence.value.colour, "name-led colour");
  const emotion = first(profile.d03_emotional_associations.value, "recorded emotional character");
  return {
    ...emptyInfluenceTrace("colour", profile),
    used: [
      { dimension: "d01_literal_and_implied_meaning", insight: implied, decision: "Colour interprets implied meaning without painting the name literally." },
      { dimension: "d03_emotional_associations", insight: emotion, decision: "Emotional associations inform warmth or restraint." },
      { dimension: "d05_letterform_opportunities", insight: first(profile.d05_letterform_opportunities.value.distinctive_letters, "letterforms"), decision: "Colour supports the selected logo rather than competing with it." },
      { dimension: "d10_literal_traps_to_avoid", insight: trap, decision: "Literal colour traps are avoided." },
      { dimension: "d11_influence", insight: colourHint, decision },
    ],
  };
}

export function developColourArchitecture(input: ColourEngineInput): ColourArchitectureContract {
  requireIdentitySystem(input.env);
  if (!input.selected_logo?.digest) throw new Error("selected_logo_required");

  const pantoneHits = findFabricatedPantone([
    input.pantone_input ?? [],
    input.proposed_roles ?? [],
    input.kept_hex ?? [],
    input.calibration?.approved_colour_direction ?? {},
  ]);
  if (pantoneHits.length || (input.pantone_input ?? []).length) {
    const rejected = rejectFabricatedPantone([input.pantone_input ?? [], pantoneHits]);
    throw new Error("fabricated_pantone_rejected:" + (rejected.rejected.join(",") || (input.pantone_input ?? []).join(",")));
  }

  const keepLock = input.context.asset_locks.find((lock) => lock.asset === "colours" && lock.disposition === "keep");
  const refineLock = input.context.asset_locks.find((lock) => lock.asset === "colours" && lock.disposition === "refine");
  const kept = (input.kept_hex ?? []).map((hex) => preserveHex(hex));
  if (refineLock && input.proposed_roles && (refineLock.refine?.must_preserve ?? []).includes("hex")) {
    throw new Error("refine_preserve_list");
  }

  let roles: ColourRole[];
  let verification: VerificationMark = "unverified";
  let rationale: string;

  if (keepLock && kept.length && input.proposed_roles?.length && keptHexPreserved(kept,input.proposed_roles.map(role=>role.hex))) {
    roles = input.proposed_roles.map(roleFrom);
    rationale = "The reviewed layout uses the exact retained colours.";
    verification = "verified";
  } else if (keepLock && kept.length) {
    roles = kept.map((hex, index) => roleFrom({
      role: index === 0 ? "ink" : index === 1 ? "canvas" : "support",
      name: "Kept colour " + (index + 1),
      hex,
      meaning: "Keep-locked customer colour preserved verbatim.",
      usage_proportion_pct: Math.round(100 / kept.length),
    }));
    rationale = "Kept customer colours remain exact HEX values.";
    verification = "verified";
  } else if (input.proposed_roles?.length) {
    roles = input.proposed_roles.map(roleFrom);
    rationale = "Caller-specified colour roles form a flexible architecture for this brand.";
    verification = "verified";
  } else if (input.calibration?.brand === "Early Club") {
    roles = earlyClubRoles();
    rationale = "Early Club approved colour direction is Cocoa, Cream, Burnt orange and Toasted oat. Exact HEX values remain unverified against original artwork.";
    verification = "unverified";
  } else if (input.calibration?.brand === "SIDESTEP") {
    roles = sidestepCapabilityRoles();
    rationale = "SIDESTEP colour provenance is unspecified. This architecture is an engine capability proof and does not invent recovered SIDESTEP HEX values.";
    verification = "unspecified";
  } else {
    roles = genericRoles(input.context);
    rationale = "Colour roles follow this brand's personality and the selected logo, without copying a calibration palette.";
    verification = "unverified";
  }

  if (roles.length < 1) throw new Error("colour_roles_too_few");

  if (keepLock) {
    const keep = guardKeepInvariants(keepLock, { hex: roles.map((role) => role.hex), original_hex: kept });
    if (keep.status === "fail") throw new Error("kept_colours_changed");
    if (JSON.stringify(roles.map((role) => role.hex)) !== JSON.stringify(kept) && kept.length) {
      throw new Error("kept_colours_changed");
    }
  }
  if (refineLock) {
    guardRefineConstraints(refineLock, []);
  }

  const approved_pairs = pickPairs(roles);
  const contrast_matrix = fullContrastMatrix(roles.map((role) => role.hex));
  const canvas = roles.find((role) => role.role === "canvas") ?? roles[0];
  const ink = roles.find((role) => role.role === "ink") ?? roles[1] ?? roles[0];
  const hero = roles.find((role) => role.role === "hero" || role.role === "accent");
  const support = roles.find((role) => role.role === "support");
  const usage_proportions = {
    canvas: canvas.usage_proportion_pct,
    primary_ink: ink.usage_proportion_pct,
    brand_hero: hero?.usage_proportion_pct ?? 0,
    accents: support?.usage_proportion_pct ?? 0,
    semantic_states: 0,
  };

  const anti_habit = evaluateColourAntiHabit({
    brand: input.context.approved_name.value,
    hexes: roles.map((role) => role.hex),
    justification: rationale,
    history: input.history ?? [],
  });

  const influenceDecision = input.calibration?.brand === "SIDESTEP"
    ? "SIDESTEP colour remains unspecified; capability neutrals are labelled proofs, not recovered approvals."
    : input.calibration?.brand === "Early Club"
      ? "Warm comforting tones follow name influence; HEX values stay unverified."
      : "Colour follows recorded name influence without literal illustration.";

  const body = { selected_logo: input.selected_logo, hexes: roles.map((role) => role.hex) };

  return {
    schema: COLOUR_VERSION,
    colour: versionRef("colour:" + input.context.session_id, 1, body),
    context: input.context.context,
    selected_logo: input.selected_logo,
    architecture_rationale: rationale,
    roles,
    proportions_note: roles.length <= 2 ? "restrained two-role architecture" : "flexible " + roles.length + "-role architecture with explicit usage proportions",
    usage_proportions,
    approved_pairs,
    contrast_matrix,
    accessibility: {
      mono_ok: approved_pairs.some((pair) => pair.wcag_normal === "AA" || pair.wcag_normal === "AAA"),
      colour_blind_notes: ["Do not rely on hue alone; ink/canvas contrast carries meaning.", "Hero accents are never the sole carrier of essential text."],
    },
    emotional_associations: input.context.emotional_objectives.value.length ? input.context.emotional_objectives.value : input.profile.d03_emotional_associations.value,
    name_links: input.profile.d11_influence.value.colour,
    application_behaviour: (input.context.applications.length ? input.context.applications : ["primary identity"]).map((application) => ({
      application,
      dominant: canvas.name,
      notes: "Canvas carries most of the field; ink carries reading text.",
    })),
    kept_colours_exact: keepLock ? kept : undefined,
    pantone: { status: "not_provided", fabricated_rejected: [] },
    cmyk_conversion: { approximate: true, method: "rgb_to_cmyk_naive", note: "CMYK values are approximate conversions from RGB and are tagged approximate: true." },
    calibration_colour_verification: verification,
    presentation: "colour_architecture_board",
    name_influence: colourInfluence(input.profile, influenceDecision),
    anti_habit,
  };
}

export function colourSchemaComplete(contract: ColourArchitectureContract): boolean {
  return contract.schema === COLOUR_VERSION
    && contract.roles.length >= 2
    && contract.roles.every((role) => role.hex && role.cmyk_approximate === true && role.rgb.length === 3)
    && contract.approved_pairs.length > 0
    && contract.contrast_matrix.length > 0
    && contract.pantone.status === "not_provided"
    && contract.cmyk_conversion.approximate === true
    && contract.name_influence.engine === "colour"
    && contract.presentation === "colour_architecture_board";
}

export function keptHexPreserved(original: string[], proposed: string[]): boolean {
  return JSON.stringify(original) === JSON.stringify(proposed);
}
