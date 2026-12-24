import test from "node:test";
import assert from "node:assert/strict";
import { developTypographySystem } from "../src/lib/identity-engine/typography-engine";
import { developColourArchitecture } from "../src/lib/identity-engine/colour-engine";
import { officialCalibrationFixtures } from "../src/lib/identity-engine/calibration-fixtures";
import { gate3SeparatesVerdicts, runSupervisorGate3 } from "../src/lib/identity-engine/supervisor-gate3";
import { identitySystemEnabled } from "../src/lib/identity-engine/flag";
import { EARLY_LOGO, ON, SIDE_LOGO, phase4Brand } from "./identity-phase4-helpers";
import { earlyClubFixture, sidestepFixture } from "../src/lib/identity-engine/calibration-fixtures";

test("Gate 3 stays default-off and keeps technical and creative verdicts separate", async () => {
  assert.equal(identitySystemEnabled({}), false);
  const ready = await phase4Brand({ kind: "early", session_id: "phase4-gate3-off" });
  const typography = developTypographySystem({
    context: ready.context, profile: ready.profile, selected_logo: ready.selected_logo, logo: EARLY_LOGO, calibration: earlyClubFixture(), env: ON,
  });
  const colour = developColourArchitecture({
    context: ready.context, profile: ready.profile, selected_logo: ready.selected_logo, calibration: earlyClubFixture(), env: ON,
  });
  assert.throws(() => runSupervisorGate3({
    context: ready.context, profile: ready.profile, typography, colour, selected_logo_present: true,
  }), /identity_system_disabled/);
});

test("Gate 3 passes coherent Early Club and SIDESTEP systems and fails silent substitution or forced SIDESTEP graphics", async () => {
  const early = await phase4Brand({ kind: "early", session_id: "phase4-gate3-early" });
  const earlyType = developTypographySystem({
    context: early.context, profile: early.profile, selected_logo: early.selected_logo, logo: EARLY_LOGO, calibration: earlyClubFixture(), env: ON,
  });
  const earlyColour = developColourArchitecture({
    context: early.context, profile: early.profile, selected_logo: early.selected_logo, calibration: earlyClubFixture(), env: ON,
  });
  const earlyGate = runSupervisorGate3({
    context: early.context,
    profile: early.profile,
    typography: earlyType,
    colour: earlyColour,
    selected_logo_present: true,
    calibration: officialCalibrationFixtures(),
    env: ON,
  });
  assert.equal(gate3SeparatesVerdicts(earlyGate), true);
  assert.equal(earlyGate.technical.status, "pass", JSON.stringify(earlyGate.technical.checks));
  assert.equal(earlyGate.creative.verdict, "strong", JSON.stringify(earlyGate.creative.defects));
  assert.equal(earlyGate.supervisor.decision, "pass");
  assert.notEqual(earlyGate.creative.verdict, "pass" as never);

  const substituted = {
    ...earlyType,
    rendered_verification: earlyType.rendered_verification.map((row) => row.role === "display"
      ? { ...row, rendered: "Newsreader", rendered_matches: false, silent_substitution: true }
      : row),
  };
  const failFonts = runSupervisorGate3({
    context: early.context, profile: early.profile, typography: substituted, colour: earlyColour, selected_logo_present: true, calibration: officialCalibrationFixtures(), env: ON,
  });
  assert.equal(failFonts.technical.status, "fail");
  assert.equal(failFonts.supervisor.decision, "targeted_refinement");

  const side = await phase4Brand({ kind: "sidestep", session_id: "phase4-gate3-side" });
  const sideType = developTypographySystem({
    context: side.context, profile: side.profile, selected_logo: side.selected_logo, logo: SIDE_LOGO, calibration: sidestepFixture(), env: ON,
  });
  const sideColour = developColourArchitecture({
    context: side.context, profile: side.profile, selected_logo: side.selected_logo, calibration: sidestepFixture(), env: ON,
  });
  const sideGate = runSupervisorGate3({
    context: side.context, profile: side.profile, typography: sideType, colour: sideColour, selected_logo_present: true, calibration: officialCalibrationFixtures(), env: ON,
  });
  assert.equal(sideGate.technical.status, "pass", JSON.stringify(sideGate.technical.checks));
  assert.equal(sideGate.creative.verdict, "strong", JSON.stringify(sideGate.creative.defects));

  const forced = runSupervisorGate3({
    context: side.context,
    profile: side.profile,
    typography: sideType,
    colour: sideColour,
    selected_logo_present: true,
    devices: ["forced checkerboard", "hand-drawn oval"],
    calibration: officialCalibrationFixtures(),
    env: ON,
  });
  assert.equal(forced.creative.verdict, "weak");
  assert.ok(forced.creative.defects.some((defect) => defect.id === "forced_supporting_graphics" || defect.id === "cross_brand_device_transfer"));
});
