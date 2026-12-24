// Real Early Club and SIDESTEP creative calibration fixtures recovered from
// the owner's master records. These are reasoning references, not templates.
// Missing original artwork and unverified values stay explicitly marked.

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { versionRef } from "./digest";
import { requireIdentitySystem } from "./flag";
import { reconstructLogo } from "./reconstruction";
import { buildTrackAWordmark, buildTrackBMark, buildTrackCOrganic, buildTrackDLockup } from "./vector-tracks";
import {
  CALIBRATION_FIXTURE_VERSION,
  type CalibrationFixture,
  type CrossFixtureCalibrationRule,
} from "./types";

export const CROSS_FIXTURE_CALIBRATION_RULES: CrossFixtureCalibrationRule[] = [
  { id: "no_cross_brand_device_transfer", rule: "Never transfer graphic devices between brands without a brand-specific justification." },
  { id: "never_force_supporting_graphics", rule: "Never force every identity to contain patterns, icons, shapes or supporting symbols." },
  { id: "different_identity_combinations", rule: "Allow different brands to establish identity through different combinations of creative elements." },
  { id: "approved_artwork_immutable", rule: "Treat approved artwork as immutable unless the customer explicitly requests refinement." },
  { id: "preserve_rejected_as_negative_evidence", rule: "Preserve rejected directions as negative calibration evidence." },
  { id: "distinguish_unselected_from_rejected", rule: "Distinguish unselected concepts from genuinely rejected or inadequate concepts." },
  { id: "name_intelligence_without_literalism", rule: "Ensure Name Intelligence influences the creative territory without forcing literal visual interpretations." },
  { id: "every_element_belongs", rule: "Evaluate whether every creative element belongs specifically to the brand." },
  { id: "prevent_habitual_bias", rule: "Prevent the engines from developing habitual preferences for particular fonts, layouts, colours or graphic devices." },
  { id: "evaluate_reasoning_not_copying", rule: "Use these fixtures to evaluate creative reasoning, coherence, restraint, originality and consistency." },
];

const MISSING_ARTWORK = { status: "missing_original_artwork" as const, required_before: "image_based_visual_regression" as const };

export function earlyClubFixture(): CalibrationFixture {
  const body = { brand: "Early Club", concept: "First Rise" };
  return {
    schema: CALIBRATION_FIXTURE_VERSION,
    fixture: versionRef("calibration:early-club", 1, body),
    brand: "Early Club",
    concept_name: "First Rise",
    category: "bakery / hospitality",
    personality: ["warm", "playful", "expressive", "community-driven"],
    approved_logo: {
      characteristics: [
        "Chunky, softly rounded lowercase lettering",
        "Stacked composition with early above club",
        "Warm, approachable and distinctive",
      ],
      immutable: true,
      forbidden_alterations: [
        "attached flower",
        "orange rays",
        "underline",
        "registered trademark symbol",
        "altered letter geometry",
      ],
      original_artwork: MISSING_ARTWORK,
    },
    approved_colour_direction: {
      names: ["Cocoa", "Cream", "Burnt orange", "Toasted oat"],
      values: [
        { name: "Cocoa", hex: "#3B241A", verification: "unverified" },
        { name: "Cream", hex: "#F5E9D6", verification: "unverified" },
        { name: "Burnt orange", hex: "#D6530A", verification: "unverified" },
        { name: "Toasted oat", hex: "#DDBB87", verification: "unverified" },
      ],
      verification: "unverified",
    },
    approved_typography: {
      families: [
        { family: "Bricolage Grotesque ExtraBold", role: "Primary headlines — bold, friendly and expressive", verification: "verified" },
        { family: "DM Sans", role: "Supporting information, descriptions and functional typography", verification: "verified" },
      ],
      forbidden_silent_substitutes: ["Newsreader", "Inter"],
      verification: "verified",
    },
    approved_visual_language: {
      devices: [
        "Checkerboard pattern",
        "Rounded six-petal orange flower",
        "Restrained hand-drawn brown oval",
        "Tactile and torn-paper textures",
        "Cream section tickets with orange numbering and handwritten labels",
        "Realistic bakery photography",
        "Warm editorial composition",
      ],
      supporting_graphics: "intentional",
      notes: [
        "Supporting graphics can enrich an identity when grounded in personality and used consistently.",
        "They must not become generic decoration.",
        "The approved logo itself must not gain an attached flower, rays, underline or ®.",
      ],
    },
    campaign_message: "Good mornings start here.",
    application_ratings: [
      { application: "Packaging", rating: "11/10" },
      { application: "Storefront", rating: "12/10" },
      { application: "Photography direction", rating: "12/10" },
      { application: "Campaign poster", rating: "12/10" },
      { application: "Instagram campaign", rating: "12/10" },
    ],
    identity_drivers: ["warmth", "community", "packaging", "storefront", "bakery photography"],
    approved_decisions: [
      { area: "logo", decision: "First Rise stacked lowercase early/club wordmark", why: "Warm, approachable, distinctive lettering carries the brand." },
      { area: "colour", decision: "Cocoa, Cream, Burnt orange, Toasted oat", why: "Approved colour direction; exact HEX values remain unverified." },
      { area: "typography", decision: "Bricolage Grotesque ExtraBold + DM Sans", why: "Approved families; Newsreader and Inter must never be silently substituted." },
      { area: "graphics", decision: "Checkerboard, six-petal flower, hand-drawn oval, tactile paper", why: "Intentional supporting language grounded in the brand." },
      { area: "photography", decision: "Realistic bakery photography and warm editorial composition", why: "Physical and photographic expression of the identity." },
      { area: "packaging", decision: "Packaging-led applications", why: "Recorded packaging rating 11/10." },
    ],
    rejected_directions: [
      { direction: "Generic infographic layouts", why_rejected: "Did not belong to this brand's approved identity.", not_inherently_bad: true },
      { direction: "Unrelated tote-bag treatments", why_rejected: "Unrelated to the approved applications.", not_inherently_bad: true },
      { direction: "Arbitrary typography substitutions", why_rejected: "Approved families must not be swapped without justification.", not_inherently_bad: true },
      { direction: "Sparse generic bakery layouts", why_rejected: "Generic category treatment rather than this brand.", not_inherently_bad: true },
      { direction: "Changes to the approved logo", why_rejected: "Approved artwork is immutable unless refinement is requested.", not_inherently_bad: false },
    ],
    unselected_alternatives: [
      { name: "The Regulars", classification: "unselected_alternative", notes: "Not selected. Not classified as rejected for creative inadequacy." },
      { name: "Morning Hello", classification: "unselected_alternative", notes: "Not selected. Not classified as rejected for creative inadequacy." },
    ],
    principles_extracted: [
      "A brand with an expressive, community-driven personality can benefit from a distinctive supporting graphic system when every element is intentional, coherent and grounded in the brand.",
      "Belonging and morning ritual can inform territory without drawing a sunrise, clock or coffee cup.",
    ],
    non_transferable_elements: [
      "checkerboard",
      "six-petal flower",
      "hand-drawn oval",
      "torn-paper textures",
      "cream tickets",
      "Early Club warm palette",
      "Early Club packaging treatment",
    ],
    visual_language_summary: "Warm, playful, expressive and community-driven. Supporting graphics are intentional. The stacked lowercase wordmark stays unaltered.",
    source_records: [
      "CALIBRATION_FIXTURES_EARLY_CLUB_SIDESTEP",
      "IMPRINT_E434_EARLY_CLUB_Case_Study_Master_Update.md",
      "IMPRINT_Experiment_Feedback_E425.md",
      "IMPRINT_Checkpoint_E427_Palette_Typography.md",
      "IMPRINT_Master_Current_E430_Logo_Colour_Review.md",
    ],
    original_application_images: MISSING_ARTWORK,
  };
}

export function sidestepFixture(): CalibrationFixture {
  const body = { brand: "SIDESTEP", concept: "The Flow" };
  return {
    schema: CALIBRATION_FIXTURE_VERSION,
    fixture: versionRef("calibration:sidestep", 1, body),
    brand: "SIDESTEP",
    concept_name: "The Flow",
    category: "fashion / streetwear",
    personality: ["fashion-led", "expressive", "contemporary", "restrained"],
    approved_logo: {
      characteristics: [
        "Expressive interconnected custom wordmark",
        "Lettering with movement, rhythm and individuality",
        "The wordmark itself carries the brand's personality",
        "No unnecessary registered trademark symbols",
      ],
      immutable: true,
      forbidden_alterations: [
        "registered trademark symbol",
        "standalone S symbol",
        "unapproved standalone logo variations",
      ],
      rating: "10/10",
      original_artwork: MISSING_ARTWORK,
    },
    approved_colour_direction: {
      names: [],
      values: [],
      verification: "unspecified",
    },
    approved_typography: {
      families: [],
      forbidden_silent_substitutes: [],
      verification: "unspecified",
    },
    approved_visual_language: {
      devices: [],
      supporting_graphics: "restrained_none_forced",
      notes: [
        "SIDESTEP did not need a collection of supporting graphic devices.",
        "Identity is carried by clothing, custom lettering, placement, scale, materials, embroidery, fashion photography, editorial composition and negative space.",
      ],
    },
    application_ratings: [
      { application: "Garment-led identity direction", rating: "15/10" },
      { application: "Refined logo direction", rating: "10/10" },
    ],
    identity_drivers: [
      "clothing",
      "custom lettering",
      "placement",
      "scale",
      "materials",
      "embroidery",
      "garment construction",
      "fashion photography",
      "editorial composition",
      "cropping and negative space",
    ],
    approved_decisions: [
      { area: "logo", decision: "The Flow, Concept 02 interconnected custom wordmark", why: "Lettering carries movement, rhythm and individuality. Rated 10/10." },
      { area: "composition", decision: "Garment-led identity", why: "Placement, scale, cropping and negative space. Rated 15/10." },
      { area: "photography", decision: "Fashion styling, model direction, framing and editorial composition", why: "Photography establishes the visual world without forced graphics." },
      { area: "graphics", decision: "No forced supporting graphic system", why: "Product, typography, materials and photography are sufficient." },
    ],
    rejected_directions: [
      { direction: "Checkerboard patterns borrowed from Early Club", why_rejected: "Cross-brand device transfer without SIDESTEP justification.", not_inherently_bad: true },
      { direction: "Hand-drawn ovals and arbitrary abstract shapes", why_rejected: "Did not belong to this brand.", not_inherently_bad: true },
      { direction: "Forced supporting symbols", why_rejected: "Supporting symbols were unnecessary.", not_inherently_bad: true },
      { direction: "Rust-coloured underlines and decorative divider lines", why_rejected: "Invented accents were not part of the approved identity.", not_inherently_bad: true },
      { direction: "Newly invented graphic accents", why_rejected: "The corrected Brand Story removed unnecessary lines and decoration.", not_inherently_bad: true },
      { direction: "Unapproved standalone logo variations", why_rejected: "Standalone S symbol was not approved.", not_inherently_bad: true },
    ],
    unselected_alternatives: [],
    principles_extracted: [
      "A fashion identity can be complete without an elaborate supporting graphic system. The product, custom typography, materials, placement, scale and photography can collectively establish a distinctive visual language.",
    ],
    non_transferable_elements: [
      "SIDESTEP editorial photography",
      "SIDESTEP typographic restraint as a default style",
      "garment-led fashion composition",
    ],
    visual_language_summary: "Fashion-led, expressive, contemporary and restrained. Zero forced supporting graphics.",
    source_records: [
      "CALIBRATION_FIXTURES_EARLY_CLUB_SIDESTEP",
      "IMPRINT_Experiment_Feedback_E425.md",
      "IMPRINT_Master_Current_E430_Logo_Colour_Review.md",
    ],
    original_application_images: MISSING_ARTWORK,
  };
}

export function loadOwnerCalibrationRecord(raw: unknown): CalibrationFixture {
  if (!raw || typeof raw !== "object") throw new Error("invalid_calibration_record");
  const record = raw as Partial<CalibrationFixture>;
  if (record.schema !== CALIBRATION_FIXTURE_VERSION) throw new Error("invalid_calibration_schema");
  if (!record.brand || !record.approved_logo || !record.rejected_directions) throw new Error("incomplete_calibration_record");
  if (record.approved_logo.original_artwork?.status !== "missing_original_artwork" && !record.approved_logo.original_artwork) {
    throw new Error("original_artwork_slot_required");
  }
  return record as CalibrationFixture;
}

export function officialCalibrationFixtures(): CalibrationFixture[] {
  return [earlyClubFixture(), sidestepFixture()];
}

export function classifyCalibrationConcept(fixture: CalibrationFixture, name: string): "approved" | "unselected_alternative" | "rejected" | "unknown" {
  if (fixture.concept_name.toLowerCase() === name.toLowerCase()) return "approved";
  if (fixture.unselected_alternatives.some((item) => item.name.toLowerCase() === name.toLowerCase())) return "unselected_alternative";
  if (fixture.rejected_directions.some((item) => item.direction.toLowerCase().includes(name.toLowerCase()))) return "rejected";
  return "unknown";
}

export function detectCrossBrandDeviceTransfer(input: {
  target: CalibrationFixture;
  devices: string[];
  source?: CalibrationFixture;
}): { transferred: boolean; devices: string[] } {
  const foreign = (input.source ?? earlyClubFixture()).non_transferable_elements;
  if (input.target.brand === (input.source ?? earlyClubFixture()).brand) return { transferred: false, devices: [] };
  const hits = input.devices.filter((device) => foreign.some((item) => device.toLowerCase().includes(item.toLowerCase()) || item.toLowerCase().includes(device.toLowerCase())));
  return { transferred: hits.length > 0, devices: hits };
}

export function fixtureForbidsSilentFontSubstitute(fixture: CalibrationFixture, family: string): boolean {
  return fixture.approved_typography.forbidden_silent_substitutes.some((item) => item.toLowerCase() === family.toLowerCase());
}

export interface CalibrationHarnessResult {
  fixtures: CalibrationFixture[];
  rules: CrossFixtureCalibrationRule[];
  proofs: { brand: string; track: string; file: string; status: string; note: string }[];
  missing_original_artwork: true;
}

export async function runCalibrationHarness(input: {
  outDir: string;
  env?: Record<string, string | undefined>;
}): Promise<CalibrationHarnessResult> {
  requireIdentitySystem(input.env);
  const fixtures = officialCalibrationFixtures();
  await mkdir(input.outDir, { recursive: true });
  const proofs: CalibrationHarnessResult["proofs"] = [];

  const earlyFill = "#3B241A";
  const earlyWord = reconstructLogo({
    approved_name: "Early Club",
    track: "A",
    source: { kind: "vector_blueprint" },
    detected_text: "early club",
    style: "rounded",
    stacked: true,
    fill: earlyFill,
    env: input.env,
  });
  const earlyMark = buildTrackBMark({ kind: "six_petal", fill: "#D6530A", title: "Early Club six-petal supporting-mark proof — not attached to the approved logo" });
  const earlyOrganic = reconstructLogo({
    approved_name: "Early Club",
    track: "C",
    source: { kind: "vector_blueprint" },
    detected_text: "early club",
    fill: "#3B241A",
    env: input.env,
  });
  const earlyLockH = buildTrackDLockup({
    wordmark: buildTrackAWordmark({ name: "Early Club", style: "rounded", stacked: true, fill: earlyFill }),
    mark: earlyMark,
    layout: "horizontal",
    fill: earlyFill,
    title: "Early Club Track D horizontal lockup proof — flower is not attached to letter geometry",
  });
  const earlyLockS = buildTrackDLockup({
    wordmark: buildTrackAWordmark({ name: "Early Club", style: "rounded", stacked: true, fill: earlyFill }),
    mark: earlyMark,
    layout: "stacked",
    fill: earlyFill,
    title: "Early Club Track D stacked lockup proof — reconstruction prototype, original artwork missing",
  });

  const sideFill = "#111111";
  const sideWord = reconstructLogo({
    approved_name: "SIDESTEP",
    track: "A",
    source: { kind: "vector_blueprint" },
    detected_text: "SIDESTEP",
    style: "kinetic",
    stacked: false,
    fill: sideFill,
    env: input.env,
  });
  const sideMark = buildTrackBMark({
    kind: "kinetic_bar",
    fill: sideFill,
    title: "SIDESTEP Track B capability proof — standalone symbols were not approved",
  });
  const sideOrganic = reconstructLogo({
    approved_name: "SIDESTEP",
    track: "C",
    source: { kind: "vector_blueprint" },
    fill: sideFill,
    env: input.env,
  });
  const sideLockH = buildTrackDLockup({
    wordmark: buildTrackAWordmark({ name: "SIDESTEP", style: "kinetic", fill: sideFill }),
    mark: sideMark,
    layout: "horizontal",
    fill: sideFill,
    title: "SIDESTEP Track D capability proof — approved direction remains wordmark-led",
  });
  const sideLockS = buildTrackDLockup({
    wordmark: buildTrackAWordmark({ name: "SIDESTEP", style: "kinetic", fill: sideFill }),
    mark: sideMark,
    layout: "stacked",
    fill: sideFill,
    title: "SIDESTEP Track D stacked capability proof — not an approved standalone mark",
  });

  const files: { file: string; svg: string; brand: string; track: string; status: string; note: string }[] = [
    { file: "early-club-track-a-first-rise-wordmark.svg", svg: earlyWord.svg, brand: "Early Club", track: "A", status: earlyWord.status, note: "Stacked lowercase reconstruction proof. Not original approved artwork. HEX unverified." },
    { file: "early-club-track-b-six-petal-supporting-mark.svg", svg: earlyMark.svg, brand: "Early Club", track: "B", status: "reconstructed_draft", note: "Supporting graphic proof. Must not be attached to the immutable First Rise wordmark." },
    { file: "early-club-track-c-organic-draft.svg", svg: earlyOrganic.svg, brand: "Early Club", track: "C", status: earlyOrganic.status, note: "Organic curve-fit draft. Human inspection required before production_ready." },
    { file: "early-club-track-d-horizontal-lockup.svg", svg: earlyLockH.svg, brand: "Early Club", track: "D", status: "reconstructed_draft", note: "Lockup proof with clearspace. Original artwork remains missing." },
    { file: "early-club-track-d-stacked-lockup.svg", svg: earlyLockS.svg, brand: "Early Club", track: "D", status: "reconstructed_draft", note: "Stacked lockup proof. Not a substitute for missing original artwork." },
    { file: "sidestep-track-a-the-flow-wordmark.svg", svg: sideWord.svg, brand: "SIDESTEP", track: "A", status: sideWord.status, note: "Interconnected wordmark reconstruction proof. Fonts and colours unspecified. Not original artwork." },
    { file: "sidestep-track-b-capability-mark.svg", svg: sideMark.svg, brand: "SIDESTEP", track: "B", status: "reconstructed_draft", note: "Engine capability proof. Standalone S and forced symbols remain rejected." },
    { file: "sidestep-track-c-organic-draft.svg", svg: sideOrganic.svg, brand: "SIDESTEP", track: "C", status: sideOrganic.status, note: "Organic draft pending human inspection. Not an approved SIDESTEP mark." },
    { file: "sidestep-track-d-horizontal-capability-lockup.svg", svg: sideLockH.svg, brand: "SIDESTEP", track: "D", status: "reconstructed_draft", note: "Capability lockup only. Approved SIDESTEP direction is wordmark-led with no forced graphics." },
    { file: "sidestep-track-d-stacked-capability-lockup.svg", svg: sideLockS.svg, brand: "SIDESTEP", track: "D", status: "reconstructed_draft", note: "Capability lockup only. Unapproved standalone variations stay rejected." },
  ];

  for (const item of files) {
    await writeFile(path.join(input.outDir, item.file), item.svg, "utf8");
    proofs.push({ brand: item.brand, track: item.track, file: item.file, status: item.status, note: item.note });
  }

  const readme = [
    "# Phase 3 visual review proofs",
    "",
    "These SVGs are deterministic reconstruction-engine proofs for the mandatory Phase 3 human visual review.",
    "They are **not** the original approved Early Club or SIDESTEP artwork.",
    "Both fixtures mark original artwork and application images as `missing_original_artwork`.",
    "Early Club HEX values are proposed and **unverified**. SIDESTEP fonts and colours are **unspecified**.",
    "Track C drafts cannot become production_ready until human inspection passes.",
    "SIDESTEP Track B/D files demonstrate the reconstruction tracks; they do not approve a standalone symbol.",
    "",
    ...proofs.map((item) => "- `" + item.file + "` — " + item.brand + " Track " + item.track + ": " + item.note),
    "",
  ].join("\n");
  await writeFile(path.join(input.outDir, "README.md"), readme, "utf8");

  return { fixtures, rules: CROSS_FIXTURE_CALIBRATION_RULES, proofs, missing_original_artwork: true };
}
