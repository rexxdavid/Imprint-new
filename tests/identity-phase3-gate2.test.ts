import test from "node:test";
import assert from "node:assert/strict";
import { developLogoConcepts } from "../src/lib/identity-engine/concept-development";
import { evaluateBlindCandidate } from "../src/lib/identity-engine/blind-critic";
import { checkOcrSpelling } from "../src/lib/identity-engine/ocr-check";
import { reconstructLogo } from "../src/lib/identity-engine/reconstruction";
import { runSupervisorGate2, gate2SeparatesVerdicts } from "../src/lib/identity-engine/supervisor-gate2";
import { officialCalibrationFixtures } from "../src/lib/identity-engine/calibration-fixtures";
import { identitySystemEnabled } from "../src/lib/identity-engine/flag";
import { ON, earlyClubInterpreted, groundedBrand, keepEarlyClubMemory, replaceEarlyClubMemory } from "./identity-phase3-helpers";

test("Gate 2 stays default-off and keeps technical and creative verdicts separate", async () => {
  assert.equal(identitySystemEnabled({}), false);
  const ready = await groundedBrand({
    memory: replaceEarlyClubMemory(),
    interpreted: earlyClubInterpreted,
    session_id: "phase3-gate2-off",
    dna: { industry: "bakery", audience: "early risers nearby", personality: ["warm"] },
  });
  const developed = developLogoConcepts({ ...ready, env: ON });
  assert.throws(() => runSupervisorGate2({
    context: ready.context,
    profile: ready.profile,
    concepts: developed.concepts,
    sketches: [],
    log: developed.log,
    ocr: [],
    critiques: [],
    influence: developed.name_influence,
  }), /identity_system_disabled/);
});

test("Gate 2 passes a grounded reconstruction and fails Keep redraws, OCR errors and forced SIDESTEP graphics", async () => {
  const ready = await groundedBrand({
    memory: replaceEarlyClubMemory(),
    interpreted: earlyClubInterpreted,
    session_id: "phase3-gate2",
    dna: { industry: "bakery", audience: "early risers nearby", personality: ["warm"] },
  });
  const developed = developLogoConcepts({ ...ready, env: ON });
  const recon = reconstructLogo({
    approved_name: "Early Club",
    track: "A",
    source: { kind: "vector_blueprint" },
    detected_text: "Early Club",
    style: "rounded",
    stacked: true,
    env: ON,
  });
  const critique = evaluateBlindCandidate({
    candidate: {
      artifact_id: "early-a",
      digest: "abc",
      kind: "vector_draft",
      visible_text: "Early Club",
      description: "Early Club First Rise stacked lowercase wordmark",
    },
    brand_dna: ready.context.dna,
    approved_name: "Early Club",
    name_intelligence: ready.profile,
    visual_discovery: ready.discovery,
    asset_constraints: ready.context.asset_locks,
    env: ON,
  });
  const report = runSupervisorGate2({
    context: ready.context,
    profile: ready.profile,
    concepts: developed.strongest,
    sketches: [{
      id: "sk1",
      concept_id: developed.strongest[0].id,
      status: "sketch",
      origin: "vector_construction",
      storage_ref: "identity:v1:preview:sk1",
      ocr_spelling: { detected_text: "Early Club", matches_name: true },
      label: "sketch",
    }],
    log: developed.log,
    ocr: [checkOcrSpelling({ approved_name: "Early Club", detected_text: "Early Club" })],
    critiques: [critique],
    influence: developed.name_influence,
    reconstructed_svg: recon.svg,
    asset_status: "reconstructed_draft",
    calibration: officialCalibrationFixtures(),
    env: ON,
  });
  assert.equal(gate2SeparatesVerdicts(report), true);
  assert.equal(report.technical.status, "pass");
  assert.notEqual(report.creative.verdict, "pass" as never);

  const kept = await groundedBrand({
    memory: keepEarlyClubMemory(),
    interpreted: earlyClubInterpreted,
    session_id: "phase3-gate2-keep",
    dna: { industry: "bakery", audience: "early risers nearby", personality: ["warm"] },
  });
  const redraw = runSupervisorGate2({
    context: kept.context,
    profile: kept.profile,
    concepts: [{
      id: "bad",
      name: "Redraw",
      story: "Redraw the kept logo as a new logo mark",
      territory_id: "t",
      territory: "typographic",
      approach: "custom_wordmark",
      name_profile_links: [],
      dna_links: [],
      reconstruction_track: "A",
      disposition: "exploring",
    }],
    sketches: [],
    log: developed.log,
    ocr: [checkOcrSpelling({ approved_name: "Early Club", detected_text: "Early Club" })],
    critiques: [],
    influence: developed.name_influence,
    env: ON,
  });
  assert.equal(redraw.keep_logo_redrawn, true);
  assert.equal(redraw.technical.status, "fail");

  const ocrFail = runSupervisorGate2({
    context: ready.context,
    profile: ready.profile,
    concepts: developed.strongest,
    sketches: [],
    log: developed.log,
    ocr: [checkOcrSpelling({ approved_name: "Early Club", detected_text: "Early Clob" })],
    critiques: [critique],
    influence: developed.name_influence,
    env: ON,
  });
  assert.equal(ocrFail.technical.status, "fail");
  assert.ok(ocrFail.technical.checks.some((check) => check.id === "ocr_spelling" && !check.passed));
});
