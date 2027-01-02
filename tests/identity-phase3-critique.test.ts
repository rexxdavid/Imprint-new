import test from "node:test";
import assert from "node:assert/strict";
import { evaluateBlindCandidate, runSwapTest } from "../src/lib/identity-engine/blind-critic";
import { checkOcrSpelling } from "../src/lib/identity-engine/ocr-check";
import { officialCalibrationFixtures, sidestepFixture } from "../src/lib/identity-engine/calibration-fixtures";
import { ON, earlyClubInterpreted, groundedBrand, replaceEarlyClubMemory } from "./identity-phase3-helpers";

test("OCR spelling failure blocks garbled or misspelt names", () => {
  const ok = checkOcrSpelling({ approved_name: "Early Club", detected_text: "early club" });
  assert.equal(ok.matches_name, true);
  assert.equal(ok.blocked, false);
  const bad = checkOcrSpelling({ approved_name: "SIDESTEP", detected_text: "SIDE STEPPE" });
  assert.equal(bad.blocked, true);
  const missing = checkOcrSpelling({ approved_name: "Early Club", detected_text: "" });
  assert.equal(missing.blocked, true);
});

test("Blind critic rejects generator rationale and independently receives brand context", async () => {
  const ready = await groundedBrand({
    memory: replaceEarlyClubMemory(),
    interpreted: earlyClubInterpreted,
    session_id: "phase3-critic",
    dna: { industry: "bakery", audience: "early risers nearby", personality: ["warm"] },
  });
  const critique = evaluateBlindCandidate({
    candidate: {
      artifact_id: "proof-1",
      digest: "abc",
      kind: "vector_draft",
      visible_text: "Early Club",
      description: "Early Club stacked lowercase wordmark for a warm bakery community",
    },
    brand_dna: ready.context.dna,
    approved_name: "Early Club",
    name_intelligence: ready.profile,
    visual_discovery: ready.discovery,
    asset_constraints: ready.context.asset_locks,
    env: ON,
  });
  assert.equal(critique.saw_generator_rationale, false);
  assert.equal(critique.received.approved_name, true);
  assert.equal(critique.received.name_intelligence, true);
  assert.equal(critique.received.visual_discovery, true);
  assert.throws(() => evaluateBlindCandidate({
    candidate: {
      artifact_id: "proof-2",
      digest: "abc",
      kind: "sketch",
      description: "wordmark",
      generator_rationale: "because the story is beautiful",
    },
    brand_dna: ready.context.dna,
    approved_name: "Early Club",
    name_intelligence: ready.profile,
    visual_discovery: ready.discovery,
    asset_constraints: ready.context.asset_locks,
    env: ON,
  }), /must_not_see_generator_rationale/);
});

test("Swap test flags generic category marks and calibration leakage", async () => {
  const swap = runSwapTest({
    candidate_id: "generic",
    description: "A coffee cup icon that could belong to any brand",
    this_brand: "Early Club",
    other_briefs: [{ brand: "Dawn Loaf", category: "bakery", notes: "sunrise cafe" }],
  });
  assert.equal(swap.generic, true);
  assert.equal(swap.could_belong_to_other_brand, true);

  const ready = await groundedBrand({
    memory: replaceEarlyClubMemory(),
    interpreted: earlyClubInterpreted,
    session_id: "phase3-swap",
    dna: { industry: "bakery", audience: "early risers nearby", personality: ["warm"] },
  });
  const leaked = evaluateBlindCandidate({
    candidate: {
      artifact_id: "sidestep-leak",
      digest: "abc",
      kind: "vector_draft",
      description: "SIDESTEP wordmark with a checkerboard borrowed from elsewhere",
      devices: ["checkerboard"],
    },
    brand_dna: ready.context.dna,
    approved_name: "SIDESTEP",
    name_intelligence: ready.profile,
    visual_discovery: ready.discovery,
    asset_constraints: [],
    calibration: officialCalibrationFixtures(),
    env: ON,
  });
  assert.ok(leaked.defects.some((item) => /non_transferable/.test(item.defect)));
  assert.equal(sidestepFixture().approved_visual_language.supporting_graphics, "restrained_none_forced");
});
