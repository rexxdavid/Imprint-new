import test from "node:test";
import assert from "node:assert/strict";
import {
  colourSchemaComplete,
  developColourArchitecture,
  keptHexPreserved,
} from "../src/lib/identity-engine/colour-engine";
import {
  exactContrast,
  findFabricatedPantone,
  hexToCmykApprox,
  licensedPantoneLibraryAvailable,
  preserveHex,
  wcagForPair,
} from "../src/lib/identity-engine/colour-math";
import { earlyClubFixture, sidestepFixture } from "../src/lib/identity-engine/calibration-fixtures";
import { ON, phase4Brand } from "./identity-phase4-helpers";

test("Colour maths keeps HEX verbatim, tags CMYK approximate, and rejects fabricated Pantone", () => {
  assert.equal(preserveHex("#3B241A"), "#3B241A");
  const black = hexToCmykApprox("#000000");
  assert.deepEqual(black.cmyk, [0, 0, 0, 100]);
  assert.equal(black.approximate, true);
  const white = hexToCmykApprox("#FFFFFF");
  assert.deepEqual(white.cmyk, [0, 0, 0, 0]);
  const ratio = exactContrast("#000000", "#FFFFFF");
  assert.ok(ratio > 20.9 && ratio < 21.1);
  assert.equal(wcagForPair("#000000", "#FFFFFF").wcag_normal, "AAA");
  assert.equal(wcagForPair("#999999", "#FFFFFF").wcag_normal, "fail");
  assert.equal(licensedPantoneLibraryAvailable(), false);
  assert.deepEqual(findFabricatedPantone(["Pantone 186 C", "use PMS 123"]), ["Pantone 186 C", "PMS 123"]);
});

test("Engine 23 builds flexible Early Club roles with unverified HEX and a WCAG matrix", async () => {
  const ready = await phase4Brand({ kind: "early", session_id: "phase4-colour-early" });
  assert.throws(() => developColourArchitecture({
    context: ready.context,
    profile: ready.profile,
    selected_logo: ready.selected_logo,
    calibration: earlyClubFixture(),
  }), /identity_system_disabled/);

  const architecture = developColourArchitecture({
    context: ready.context,
    profile: ready.profile,
    selected_logo: ready.selected_logo,
    calibration: earlyClubFixture(),
    env: ON,
  });
  assert.equal(colourSchemaComplete(architecture), true);
  assert.equal(architecture.roles.length, 4);
  assert.deepEqual(architecture.roles.map((role) => role.hex), ["#F5E9D6", "#3B241A", "#D6530A", "#DDBB87"]);
  assert.equal(architecture.calibration_colour_verification, "unverified");
  assert.ok(architecture.roles.every((role) => role.cmyk_approximate === true));
  assert.equal(architecture.cmyk_conversion.approximate, true);
  assert.equal(architecture.pantone.status, "not_provided");
  assert.ok(architecture.approved_pairs.length >= 2);
  assert.ok(architecture.approved_pairs.every((pair) => pair.contrast_ratio > 1 && pair.wcag_normal !== undefined));
  assert.equal(architecture.contrast_matrix.length, 6);
  assert.equal(architecture.presentation, "colour_architecture_board");
  assert.equal(architecture.name_influence.engine, "colour");
  assert.match(architecture.architecture_rationale, /unverified/);

  assert.throws(() => developColourArchitecture({
    context: ready.context,
    profile: ready.profile,
    selected_logo: ready.selected_logo,
    calibration: earlyClubFixture(),
    pantone_input: ["Pantone 1595 C"],
    env: ON,
  }), /fabricated_pantone_rejected/);
});

test("SIDESTEP colours stay unspecified and Keep HEX values remain exact", async () => {
  const side = await phase4Brand({ kind: "sidestep", session_id: "phase4-colour-side" });
  const architecture = developColourArchitecture({
    context: side.context,
    profile: side.profile,
    selected_logo: side.selected_logo,
    calibration: sidestepFixture(),
    env: ON,
  });
  assert.equal(architecture.calibration_colour_verification, "unspecified");
  assert.equal(architecture.roles.length, 2);
  assert.match(architecture.architecture_rationale, /unspecified|does not invent/i);
  assert.ok(architecture.roles.every((role) => /capability|not a recovered|unspecified/i.test(role.meaning)));
  assert.equal(architecture.roles.some((role) => ["#3B241A", "#F5E9D6", "#D6530A", "#DDBB87"].includes(role.hex)), false);

  const kept = await phase4Brand({ kind: "keep-early", session_id: "phase4-colour-keep" });
  kept.context.asset_locks = [
    ...kept.context.asset_locks.filter((lock) => lock.asset !== "colours"),
    { asset: "colours", disposition: "keep", keep_invariants: ["exact HEX"] },
  ];
  const keptArchitecture = developColourArchitecture({
    context: kept.context,
    profile: kept.profile,
    selected_logo: kept.selected_logo,
    kept_hex: ["#112233", "#AABBCC"],
    env: ON,
  });
  assert.deepEqual(keptArchitecture.kept_colours_exact, ["#112233", "#AABBCC"]);
  assert.equal(keptHexPreserved(["#112233", "#AABBCC"], keptArchitecture.roles.map((role) => role.hex)), true);

  kept.context.asset_locks = [
    ...kept.context.asset_locks.filter((lock) => lock.asset !== "colours"),
    { asset: "colours", disposition: "refine", refine: { may_change: ["proportion"], must_preserve: ["hex"] } },
  ];
  assert.throws(() => developColourArchitecture({
    context: kept.context,
    profile: kept.profile,
    selected_logo: kept.selected_logo,
    proposed_roles: [
      { role: "ink", name: "New ink", hex: "#000000", meaning: "changed", usage_proportion_pct: 50 },
      { role: "canvas", name: "New canvas", hex: "#FFFFFF", meaning: "changed", usage_proportion_pct: 50 },
    ],
    env: ON,
  }), /refine_preserve_list/);
});
