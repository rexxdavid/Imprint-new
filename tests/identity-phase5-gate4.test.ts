import test from "node:test";
import assert from "node:assert/strict";
import { identitySystemEnabled } from "../src/lib/identity-engine/flag";
import { officialCalibrationFixtures } from "../src/lib/identity-engine/calibration-fixtures";
import { runSupervisorGate1 } from "../src/lib/identity-engine/supervisor-gate1";
import { runSupervisorGate2 } from "../src/lib/identity-engine/supervisor-gate2";
import { runSupervisorGate3 } from "../src/lib/identity-engine/supervisor-gate3";
import { gate4SeparatesVerdicts, runSupervisorGate4, technicalOverridesCreative } from "../src/lib/identity-engine/supervisor-gate4";
import { orchestratorHonoursTechnicalOverride, runContinuousSupervisor } from "../src/lib/identity-engine/supervisor-orchestrator";
import { evaluateBlindCandidate } from "../src/lib/identity-engine/blind-critic";
import { checkOcrSpelling } from "../src/lib/identity-engine/ocr-check";
import { ON, phase5System } from "./identity-phase5-helpers";

test("Gate 4 stays default-off and keeps technical and creative verdicts separate", async () => {
  assert.equal(identitySystemEnabled({}), false);
  const ready = await phase5System({ kind: "early", session_id: "phase5-gate4-off" });
  assert.throws(() => runSupervisorGate4({
    context: ready.context,
    profile: ready.profile,
    reconstruction: ready.reconstruction,
    typography: ready.typography,
    colour: ready.colour,
    visual_language: ready.visual_language,
    influence_traces: ready.influence_traces,
    approvals: ready.approvals,
  }), /identity_system_disabled/);
});

test("Gate 4 passes Early Club and SIDESTEP fixture systems and blocks forced SIDESTEP graphics", async () => {
  const early = await phase5System({ kind: "early", session_id: "phase5-gate4-early" });
  const earlyGate = runSupervisorGate4({
    context: early.context,
    profile: early.profile,
    reconstruction: early.reconstruction,
    typography: early.typography,
    colour: early.colour,
    visual_language: early.visual_language,
    influence_traces: early.influence_traces,
    approvals: early.approvals,
    devices: early.visual_language.supporting_graphic_devices.devices,
    calibration: officialCalibrationFixtures(),
    env: ON,
  });
  assert.equal(gate4SeparatesVerdicts(earlyGate), true);
  assert.equal(earlyGate.technical.status, "pass", JSON.stringify(earlyGate.technical.checks.filter((item) => !item.passed)));
  assert.equal(earlyGate.creative.verdict, "strong", JSON.stringify(earlyGate.creative.defects));
  assert.equal(earlyGate.supervisor.decision, "pass");
  assert.equal(earlyGate.technical_overrides_creative, true);
  assert.notEqual(earlyGate.creative.verdict, "pass" as never);

  const side = await phase5System({ kind: "sidestep", session_id: "phase5-gate4-side" });
  const sideGate = runSupervisorGate4({
    context: side.context,
    profile: side.profile,
    reconstruction: side.reconstruction,
    typography: side.typography,
    colour: side.colour,
    visual_language: side.visual_language,
    influence_traces: side.influence_traces,
    approvals: side.approvals,
    devices: [],
    calibration: officialCalibrationFixtures(),
    env: ON,
  });
  assert.equal(sideGate.technical.status, "pass", JSON.stringify(sideGate.technical.checks.filter((item) => !item.passed)));
  assert.equal(sideGate.creative.verdict, "strong", JSON.stringify(sideGate.creative.defects));
  assert.equal(sideGate.supervisor.decision, "pass");

  const forced = runSupervisorGate4({
    context: side.context,
    profile: side.profile,
    reconstruction: side.reconstruction,
    typography: side.typography,
    colour: side.colour,
    visual_language: side.visual_language,
    influence_traces: side.influence_traces,
    approvals: side.approvals,
    devices: ["forced checkerboard", "hand-drawn oval"],
    calibration: officialCalibrationFixtures(),
    env: ON,
  });
  assert.equal(forced.creative.verdict, "weak");
  assert.equal(forced.supervisor.decision, "targeted_refinement");
});

test("Technical invariants override a strong creative opinion in Gate 4", async () => {
  const early = await phase5System({ kind: "early", session_id: "phase5-gate4-override" });
  const broken = {
    ...early.typography,
    rendered_verification: early.typography.rendered_verification.map((row) => row.role === "display"
      ? { ...row, rendered: "Newsreader", rendered_matches: false, silent_substitution: true }
      : row),
  };
  const report = runSupervisorGate4({
    context: early.context,
    profile: early.profile,
    reconstruction: early.reconstruction,
    typography: broken,
    colour: early.colour,
    visual_language: early.visual_language,
    influence_traces: early.influence_traces,
    approvals: early.approvals,
    calibration: officialCalibrationFixtures(),
    creative_opinion: "strong",
    env: ON,
  });
  assert.equal(report.technical.status, "fail");
  assert.equal(report.supervisor.decision, "targeted_refinement");
  assert.equal(technicalOverridesCreative(report, "strong"), true);
  assert.notEqual(report.supervisor.decision, "pass");
});

test("Continuous Supervisor runs Gate 1 through Gate 4 and honours technical override", async () => {
  const early = await phase5System({ kind: "early", session_id: "phase5-orch-early" });
  const ocr = checkOcrSpelling({ approved_name: early.profile.name.value, detected_text: early.profile.name.value });
  const critique = evaluateBlindCandidate({
    candidate: {
      artifact_id: "early-logo",
      digest: early.reconstruction.svg.slice(0, 32),
      kind: "vector_draft",
      visible_text: early.profile.name.value,
      description: "Early Club First Rise stacked lowercase wordmark for a neighbourhood bakery.",
      devices: early.visual_language.supporting_graphic_devices.devices,
    },
    brand_dna: early.context.dna,
    approved_name: early.profile.name.value,
    name_intelligence: early.profile,
    visual_discovery: early.discovery,
    asset_constraints: early.context.asset_locks,
    calibration: officialCalibrationFixtures(),
    env: ON,
  });
  const report = runContinuousSupervisor({
    env: ON,
    gate1: {
      context: early.context,
      profile: early.profile,
      discovery: early.discovery,
      research: early.research,
      env: ON,
    },
    gate2: {
      context: early.context,
      profile: early.profile,
      concepts: early.developed.concepts,
      sketches: [],
      log: early.developed.log,
      ocr: [ocr],
      critiques: [critique],
      influence: early.developed.name_influence,
      reconstructed_svg: early.reconstruction.svg,
      asset_status: "production_ready",
      calibration: officialCalibrationFixtures(),
      env: ON,
    },
    gate3: {
      context: early.context,
      profile: early.profile,
      typography: early.typography,
      colour: early.colour,
      selected_logo_present: true,
      calibration: officialCalibrationFixtures(),
      env: ON,
    },
    gate4: {
      context: early.context,
      profile: early.profile,
      reconstruction: early.reconstruction,
      typography: early.typography,
      colour: early.colour,
      visual_language: early.visual_language,
      influence_traces: early.influence_traces,
      approvals: early.approvals,
      calibration: officialCalibrationFixtures(),
      env: ON,
    },
  });
  assert.equal(report.technical_invariants_override, true);
  assert.equal(orchestratorHonoursTechnicalOverride(report), true);
  assert.equal(report.gates.length, 4);
  assert.equal(runSupervisorGate1({
    context: early.context, profile: early.profile, discovery: early.discovery, research: early.research, env: ON,
  }).gate, 1);
  assert.ok(report.gate4);
});
