import test from "node:test";
import assert from "node:assert/strict";
import {
  catalogueIntegrity,
  lookupCatalogueFont,
  resolveTypefaceChoice,
} from "../src/lib/identity-engine/font-catalogue";
import { evaluateFontAntiHabit } from "../src/lib/identity-engine/anti-habit";
import {
  developTypographySystem,
  inspectCssFontDeclarations,
  typographySchemaComplete,
  verifyRenderedFontContract,
} from "../src/lib/identity-engine/typography-engine";
import { earlyClubFixture, sidestepFixture } from "../src/lib/identity-engine/calibration-fixtures";
import { identitySystemEnabled } from "../src/lib/identity-engine/flag";
import { EARLY_LOGO, ON, SIDE_LOGO, phase4Brand } from "./identity-phase4-helpers";

test("Open-licence catalogue records verified licences and never marks commercial fonts as open", () => {
  assert.equal(catalogueIntegrity().ok, true);
  const bricolage = lookupCatalogueFont("Bricolage Grotesque ExtraBold");
  const dm = lookupCatalogueFont("DM Sans");
  const helvetica = lookupCatalogueFont("Helvetica Neue");
  assert.equal(bricolage?.licence.type, "OFL");
  assert.equal(bricolage?.commercial, false);
  assert.equal(dm?.licence.type, "OFL");
  assert.equal(helvetica?.commercial, true);
  assert.equal(helvetica?.licence.type, "commercial");
  assert.equal(helvetica?.availability, "commercial_licence_required");
  assert.equal(helvetica?.licence.commercial_clearance_required, true);
  const commercial = resolveTypefaceChoice({ family: "Gotham", weights_used: [700], justification: "Customer requested Gotham pending clearance." });
  assert.equal(commercial.availability, "commercial_licence_required");
  assert.equal(commercial.licence.type, "commercial");
});

test("Engine 22 builds a full hierarchy around the selected Early Club logo and blocks silent substitutes", async () => {
  assert.equal(identitySystemEnabled({}), false);
  const ready = await phase4Brand({ kind: "early", session_id: "phase4-type-early" });
  assert.throws(() => developTypographySystem({
    context: ready.context,
    profile: ready.profile,
    selected_logo: ready.selected_logo,
    logo: EARLY_LOGO,
    calibration: earlyClubFixture(),
  }), /identity_system_disabled/);

  const system = developTypographySystem({
    context: ready.context,
    profile: ready.profile,
    selected_logo: ready.selected_logo,
    logo: EARLY_LOGO,
    calibration: earlyClubFixture(),
    env: ON,
  });
  assert.equal(typographySchemaComplete(system), true);
  assert.deepEqual(system.roles.map((role) => role.role), ["display", "heading", "subheading", "body", "caption", "ui"]);
  assert.equal(system.roles[0].face.family, "Bricolage Grotesque ExtraBold");
  assert.equal(system.roles.find((role) => role.role === "body")?.face.family, "DM Sans");
  assert.ok(system.roles.every((role) => role.leading > 0 && typeof role.tracking_em === "number"));
  assert.ok(system.spacing_scale.steps.length >= 4);
  assert.equal(system.optical_relationship_to_logo.logo_weight, "chunky");
  assert.equal(system.name_influence.engine, "typography");
  assert.ok(system.name_influence.used.some((item) => item.dimension === "d11_influence"));
  assert.equal(system.calibration_typography_verification, "verified");
  assert.equal(system.rendered_verification.every((row) => row.rendered_matches), true);

  const substituted = verifyRenderedFontContract({
    specified: [
      { role: "display", family: "Bricolage Grotesque ExtraBold" },
      { role: "body", family: "DM Sans" },
    ],
    observed: [
      { role: "display", rendered: "Newsreader" },
      { role: "body", rendered: "Inter" },
    ],
    forbidden_substitutes: ["Newsreader", "Inter"],
  });
  assert.equal(substituted.every((row) => row.silent_substitution && !row.rendered_matches), true);
  assert.equal(inspectCssFontDeclarations(["Newsreader", "Inter"], ["Bricolage Grotesque ExtraBold", "DM Sans"]).silent_substitution, true);

  assert.throws(() => developTypographySystem({
    context: ready.context,
    profile: ready.profile,
    selected_logo: ready.selected_logo,
    logo: EARLY_LOGO,
    calibration: earlyClubFixture(),
    proposed_families: { display: "Newsreader", body: "Inter" },
    env: ON,
  }), /silent_font_substitution_blocked/);
});

test("SIDESTEP typography stays unspecified and Keep fonts remain exact", async () => {
  const side = await phase4Brand({ kind: "sidestep", session_id: "phase4-type-side" });
  const system = developTypographySystem({
    context: side.context,
    profile: side.profile,
    selected_logo: side.selected_logo,
    logo: SIDE_LOGO,
    calibration: sidestepFixture(),
    env: ON,
  });
  assert.equal(system.calibration_typography_verification, "unspecified");
  assert.match(system.pairing_rationale, /unspecified|capability proof/i);
  assert.doesNotMatch(system.roles.map((role) => role.face.family).join(" "), /Newsreader|Inter/);

  const kept = await phase4Brand({ kind: "keep-early", session_id: "phase4-type-keep" });
  kept.context.asset_locks = [
    ...kept.context.asset_locks.filter((lock) => lock.asset !== "typography"),
    { asset: "typography", disposition: "keep", keep_invariants: ["exact family name"] },
  ];
  const keptSystem = developTypographySystem({
    context: kept.context,
    profile: kept.profile,
    selected_logo: kept.selected_logo,
    logo: EARLY_LOGO,
    kept_families: ["Fraunces", "Karla"],
    env: ON,
  });
  assert.deepEqual(keptSystem.kept_families_exact, ["Fraunces", "Karla"]);
  assert.equal(keptSystem.roles[0].face.family, "Fraunces");
  assert.equal(keptSystem.roles.find((role) => role.role === "body")?.face.family, "Karla");

  kept.context.asset_locks = [
    ...kept.context.asset_locks.filter((lock) => lock.asset !== "typography"),
    { asset: "typography", disposition: "refine", refine: { may_change: ["tracking"], must_preserve: ["family"] } },
  ];
  assert.throws(() => developTypographySystem({
    context: kept.context,
    profile: kept.profile,
    selected_logo: kept.selected_logo,
    logo: EARLY_LOGO,
    proposed_families: { display: "Outfit", body: "Manrope" },
    env: ON,
  }), /refine_preserve_list/);
});

test("Anti-habit monitor flags ungrounded Inter reuse and allows justified reuse", () => {
  const flagged = evaluateFontAntiHabit({
    brand: "North Oven",
    families: ["Inter", "Newsreader"],
    justifications: { Inter: "clean modern sans", Newsreader: "default" },
    history: [{ brand: "Other Co", families: ["Inter", "Newsreader"] }],
  });
  assert.equal(flagged.flagged, true);
  const allowed = evaluateFontAntiHabit({
    brand: "North Oven",
    families: ["DM Sans"],
    justifications: { "DM Sans": "DM Sans is specified because this bakery needs quiet supporting type beside a chunky wordmark." },
    history: [{ brand: "Early Club", families: ["DM Sans"] }],
  });
  assert.equal(allowed.repeated, true);
  assert.equal(allowed.flagged, false);
});
