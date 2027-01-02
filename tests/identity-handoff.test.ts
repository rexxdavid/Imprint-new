import test from "node:test";
import assert from "node:assert/strict";
import { buildVisualLanguageProfile } from "../src/lib/identity-engine/visual-language";
import { buildStudioHandoff, validateStudioHandoff } from "../src/lib/identity-engine/handoff";
import { versionRef } from "../src/lib/identity-engine/digest";

test("Visual language profile is versioned and keeps supporting graphics optional", () => {
  const restrained = buildVisualLanguageProfile({
    treatment: "restrained",
    photography_imagery_direction: "Editorial crop, garment detail, natural light",
    composition_layout_principles: ["scale", "cropping", "quiet margins"],
    prohibited_decorative_elements: ["unnecessary lines", "circles", "movement arrows"],
    brand_specific_visual_rules: ["Expression comes from photography and typography"],
  });
  assert.equal(restrained.schema, "visual-language/v1");
  assert.equal(restrained.supporting_graphic_devices.optional, true);
  assert.equal(restrained.supporting_graphic_devices.devices.length, 0);
  const expressive = buildVisualLanguageProfile({
    treatment: "expressive",
    supporting_graphic_devices: { optional: true, devices: ["checkerboard", "rounded orange graphic", "hand-drawn oval"], rationale: "These devices belong to this packaging-led brand." },
    shapes_patterns_textures: ["checkerboard"],
  });
  assert.equal(expressive.supporting_graphic_devices.optional, true);
  assert.ok(expressive.profile.digest);
  assert.notEqual(restrained.profile.digest, expressive.profile.digest);
});

test("Preliminary Studio handoff validates visual language, assets and rationale", () => {
  const visual_language = buildVisualLanguageProfile({
    photography_imagery_direction: "Warm morning interiors",
    composition_layout_principles: ["packaging-led hierarchy"],
  });
  const contract = buildStudioHandoff({
    session_id: "session-h",
    identity_system: versionRef("identity-system", 1, { ok: true }),
    visual_language,
    approved_assets: [{ asset_id: "logo-primary", kind: "logo_variant", variant: "primary", version: 1, digest: "abc", status: "production_ready" }],
    design_rationale: {
      name_traceability: "Belonging and morning ritual, not a sunrise icon.",
      logo: "Stacked wordmark",
      typography: "Expressive display with quiet body",
      colour: "Warm architecture",
      visual_language: "Packaging-led composition",
      rejected_directions: [{ direction: "coffee cup icon", why: "literal trap" }],
    },
    visual_rules: { clearspace: "1x cap height", minimum_sizes: [{ variant: "primary", px: 24 }], alignment: ["optical centre"] },
    typography: { roles: [], hierarchy: ["display", "body"], licences: ["OFL"] },
    colour_architecture: { roles: [], approved_pairs: [], proportions_note: "restrained 90/10" },
    permitted_variations: ["stacked", "horizontal"],
    prohibited_treatments: ["sunrise icon", "drop shadow"],
    approvals: { customer: { at: "2026-12-24T00:00:00.000Z", ref: "approval-1" }, technical_gate4: "pass" },
  });
  assert.equal(contract.contract_version, "studio-handoff/v1-preliminary");
  assert.equal(validateStudioHandoff(contract).ok, true);
  assert.equal(validateStudioHandoff({ ...contract, design_rationale: { ...contract.design_rationale, name_traceability: "" } }).ok, false);
});
