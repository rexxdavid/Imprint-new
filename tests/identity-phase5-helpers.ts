import { versionRef } from "../src/lib/identity-engine/digest";
import { developLogoConcepts } from "../src/lib/identity-engine/concept-development";
import { reconstructLogo, promoteReconstruction } from "../src/lib/identity-engine/reconstruction";
import { developTypographySystem } from "../src/lib/identity-engine/typography-engine";
import { developColourArchitecture } from "../src/lib/identity-engine/colour-engine";
import { earlyClubFixture, sidestepFixture } from "../src/lib/identity-engine/calibration-fixtures";
import { buildVisualLanguageProfile } from "../src/lib/identity-engine/visual-language";
import { visualLanguageInfluenceTrace } from "../src/lib/identity-engine/supervisor-gate4";
import { emptyApprovalLedger, recordCustomerApproval } from "../src/lib/identity-engine/approvals";
import { emptyAssetRegistry, registerVersionedAsset, advanceRegistryStatus, recordRejectedDirection, recordUnselectedAlternative } from "../src/lib/identity-engine/asset-registry";
import type { SharedIdentityContext } from "../src/lib/identity-engine/types";
import { EARLY_LOGO, ON, SIDE_LOGO, phase4Brand } from "./identity-phase4-helpers";

export { ON, EARLY_LOGO, SIDE_LOGO };

export function earlyClubVisualLanguage() {
  return buildVisualLanguageProfile({
    supporting_graphic_devices: {
      optional: true,
      devices: ["Checkerboard pattern", "Rounded six-petal orange flower", "Restrained hand-drawn brown oval"],
      rationale: "Early Club supporting graphics are intentional and grounded in the brand.",
    },
    photography_imagery_direction: "Realistic bakery photography and warm editorial composition.",
    composition_layout_principles: ["Warm packaging-led composition", "Playful but controlled graphic placement"],
    shapes_patterns_textures: ["Checkerboard pattern", "Tactile and torn-paper textures"],
    whitespace_visual_density: "Warm and populated without generic bakery sparsity.",
    visual_rhythm_hierarchy: ["Stacked wordmark first", "Supporting graphics second"],
    treatment: "expressive",
    permitted_decorative_elements: ["checkerboard", "six-petal flower", "hand-drawn oval"],
    prohibited_decorative_elements: ["attached flower on the logo", "orange rays", "underline", "registered trademark symbol"],
    brand_specific_visual_rules: ["Preserve the exact approved First Rise artwork."],
  });
}

export function sidestepVisualLanguage() {
  return buildVisualLanguageProfile({
    supporting_graphic_devices: {
      optional: true,
      devices: [],
      rationale: "SIDESTEP does not need supporting graphic devices. Clothing, lettering, photography and composition carry the identity.",
    },
    photography_imagery_direction: "Fashion styling, model direction, framing, negative space and editorial composition.",
    composition_layout_principles: ["Garment-led placement and scale", "Cropping and intentional proportions"],
    shapes_patterns_textures: [],
    whitespace_visual_density: "Restrained, with negative space doing the work.",
    visual_rhythm_hierarchy: ["Custom wordmark", "Garment details", "Photography"],
    treatment: "restrained",
    permitted_decorative_elements: [],
    prohibited_decorative_elements: ["checkerboard", "hand-drawn oval", "forced supporting symbols", "decorative divider lines"],
    brand_specific_visual_rules: ["The Flow wordmark stays unaltered.", "Standalone S symbol is not approved."],
  });
}

export async function phase5System(input: {
  kind: "early" | "sidestep";
  session_id: string;
  approve?: boolean;
}) {
  const ready = await phase4Brand({ kind: input.kind, session_id: input.session_id });
  const calibration = input.kind === "sidestep" ? sidestepFixture() : earlyClubFixture();
  const developed = developLogoConcepts({
    context: ready.context,
    profile: ready.profile,
    discovery: ready.discovery,
    research: ready.research,
    env: ON,
  });
  const reconstructed = reconstructLogo({
    approved_name: ready.profile.name.value,
    track: "A",
    source: { kind: "vector_blueprint" },
    style: input.kind === "sidestep" ? "kinetic" : "rounded",
    stacked: input.kind !== "sidestep",
    env: ON,
  });
  const reviewed = promoteReconstruction(reconstructed, "reviewed");
  const production = promoteReconstruction(reviewed, "production_ready");
  const selected_logo = versionRef("logo:" + input.session_id, 1, { digest: production.svg.length, name: ready.profile.name.value });
  const context: SharedIdentityContext = { ...ready.context, selected_logo };
  const typography = developTypographySystem({
    context,
    profile: ready.profile,
    selected_logo,
    logo: input.kind === "sidestep" ? SIDE_LOGO : EARLY_LOGO,
    calibration,
    env: ON,
  });
  const colour = developColourArchitecture({
    context,
    profile: ready.profile,
    selected_logo,
    calibration,
    env: ON,
  });
  const visual_language = input.kind === "sidestep" ? sidestepVisualLanguage() : earlyClubVisualLanguage();
  const influence_traces = [
    ready.research.name_influence,
    developed.name_influence,
    typography.name_influence,
    colour.name_influence,
    visualLanguageInfluenceTrace(ready.profile, visual_language),
  ];
  let approvals = emptyApprovalLedger();
  if (input.approve !== false) {
    approvals = recordCustomerApproval(approvals, {
      kind: "logo_direction",
      actor: "customer",
      ref: "logo:" + input.session_id,
      asset_ids: ["logo-primary"],
      technical_status: "pass",
      env: ON,
    });
    approvals = recordCustomerApproval(approvals, {
      kind: "identity_system",
      actor: "customer",
      ref: "system:" + input.session_id,
      asset_ids: ["logo-primary", "typography", "colour"],
      technical_status: "pass",
      env: ON,
    });
  }
  let registry = emptyAssetRegistry(input.session_id);
  registry = registerVersionedAsset(registry, {
    asset_id: "logo-primary",
    kind: "logo_variant",
    payload: { svg: production.svg },
    status: "sketch",
    track: "A",
    env: ON,
  });
  registry = advanceRegistryStatus(registry, { asset_id: "logo-primary", to: "reconstructed_draft", track: "A", env: ON });
  registry = advanceRegistryStatus(registry, { asset_id: "logo-primary", to: "reviewed", track: "A", env: ON });
  registry = advanceRegistryStatus(registry, { asset_id: "logo-primary", to: "production_ready", track: "A", env: ON });
  if (input.kind === "early") {
    registry = recordUnselectedAlternative(registry, {
      asset_id: "concept-the-regulars",
      kind: "logo_concept",
      payload: { name: "The Regulars" },
      notes: "Not selected. Not classified as rejected for creative inadequacy.",
      env: ON,
    });
    registry = recordUnselectedAlternative(registry, {
      asset_id: "concept-morning-hello",
      kind: "logo_concept",
      payload: { name: "Morning Hello" },
      notes: "Not selected. Not classified as rejected for creative inadequacy.",
      env: ON,
    });
    registry = recordRejectedDirection(registry, {
      asset_id: "rejected-generic-infographic",
      kind: "direction",
      payload: { direction: "Generic infographic layouts" },
      reason: "Did not belong to this brand's approved identity.",
      env: ON,
    });
  } else {
    registry = recordRejectedDirection(registry, {
      asset_id: "rejected-early-club-checkerboard",
      kind: "direction",
      payload: { direction: "Checkerboard patterns borrowed from Early Club" },
      reason: "Cross-brand device transfer without SIDESTEP justification.",
      env: ON,
    });
  }
  return {
    ...ready,
    context,
    selected_logo,
    calibration,
    developed,
    reconstruction: production,
    typography,
    colour,
    visual_language,
    influence_traces,
    approvals,
    registry,
  };
}
