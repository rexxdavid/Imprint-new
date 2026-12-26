import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  CROSS_FIXTURE_CALIBRATION_RULES,
  classifyCalibrationConcept,
  detectCrossBrandDeviceTransfer,
  earlyClubFixture,
  fixtureForbidsSilentFontSubstitute,
  loadOwnerCalibrationRecord,
  officialCalibrationFixtures,
  runCalibrationHarness,
  sidestepFixture,
} from "../src/lib/identity-engine/calibration-fixtures";
import { validateSvg } from "../src/lib/identity-engine/validators";
import { namingEntry } from "../src/lib/naming-access";
import { fresh, namingInputs } from "../src/lib/naming-state";
import { identitySystemEnabled } from "../src/lib/identity-engine/flag";
import { fixture } from "./naming-fixtures";
import { ON } from "./identity-phase3-helpers";

test("Owner Early Club and SIDESTEP records are encoded as real calibration fixtures", () => {
  const early = earlyClubFixture();
  const side = sidestepFixture();
  assert.equal(early.concept_name, "First Rise");
  assert.equal(early.approved_logo.immutable, true);
  assert.deepEqual(early.approved_logo.forbidden_alterations, [
    "attached flower", "orange rays", "underline", "registered trademark symbol", "altered letter geometry",
  ]);
  assert.equal(early.approved_colour_direction.verification, "unverified");
  assert.ok(early.approved_colour_direction.values.every((item) => item.verification === "unverified" && item.hex));
  assert.deepEqual(early.approved_colour_direction.values.map((item) => item.hex), ["#3B241A", "#F5E9D6", "#D6530A", "#DDBB87"]);
  assert.deepEqual(early.approved_typography.families.map((item) => item.family), ["Bricolage Grotesque ExtraBold", "DM Sans"]);
  assert.equal(fixtureForbidsSilentFontSubstitute(early, "Newsreader"), true);
  assert.equal(fixtureForbidsSilentFontSubstitute(early, "Inter"), true);
  assert.equal(early.campaign_message, "Good mornings start here.");
  assert.equal(classifyCalibrationConcept(early, "The Regulars"), "unselected_alternative");
  assert.equal(classifyCalibrationConcept(early, "Morning Hello"), "unselected_alternative");
  assert.equal(early.unselected_alternatives.every((item) => item.classification === "unselected_alternative"), true);
  assert.ok(early.rejected_directions.some((item) => /infographic/i.test(item.direction)));
  assert.equal(early.approved_logo.original_artwork.status, "missing_original_artwork");
  assert.equal(early.original_application_images.status, "missing_original_artwork");

  assert.equal(side.concept_name, "The Flow");
  assert.equal(side.approved_logo.rating, "10/10");
  assert.equal(side.application_ratings?.some((item) => item.rating === "15/10"), true);
  assert.equal(side.approved_colour_direction.verification, "unspecified");
  assert.equal(side.approved_colour_direction.values.length, 0);
  assert.equal(side.approved_typography.verification, "unspecified");
  assert.equal(side.approved_typography.families.length, 0);
  assert.equal(side.approved_visual_language.supporting_graphics, "restrained_none_forced");
  assert.ok(side.rejected_directions.some((item) => /checkerboard/i.test(item.direction)));
  assert.ok(side.rejected_directions.some((item) => /standalone/i.test(item.direction)));
  assert.equal(side.approved_logo.original_artwork.status, "missing_original_artwork");
  assert.equal(CROSS_FIXTURE_CALIBRATION_RULES.length, 10);
  assert.equal(loadOwnerCalibrationRecord(early).brand, "Early Club");
  const transfer = detectCrossBrandDeviceTransfer({ target: side, devices: ["checkerboard", "hand-drawn oval"] });
  assert.equal(transfer.transferred, true);
});

test("Calibration harness writes inspectable Track A-D SVG proofs without paid calls", async () => {
  const outDir = path.join(process.cwd(), "docs/phase3-samples");
  const result = await runCalibrationHarness({ outDir, env: ON });
  assert.equal(result.missing_original_artwork, true);
  assert.equal(result.proofs.length, 10);
  assert.equal(officialCalibrationFixtures().length, 2);
  for (const proof of result.proofs) {
    const svg = await readFile(path.join(outDir, proof.file), "utf8");
    assert.equal(validateSvg(svg, "production").status, "pass", proof.file + JSON.stringify(validateSvg(svg, "production").checks));
    assert.doesNotMatch(svg, /<\s*text[\s>]/i);
    assert.doesNotMatch(svg, /<\s*image[\s>]/i);
  }
  const readme = await readFile(path.join(outDir, "README.md"), "utf8");
  assert.match(readme, /missing_original_artwork/);
  assert.match(readme, /not.*original approved/i);
});

test("Ava and Naming customer paths stay unchanged while Identity remains default-off", async () => {
  assert.equal(identitySystemEnabled({}), false);
  const { memory } = fixture();
  const before = structuredClone(memory);
  assert.ok(["requested", "optional", "closed"].includes(namingEntry(memory)));
  assert.ok(namingInputs(memory).evidence.length);
  assert.equal(fresh().revision, 0);
  assert.deepEqual(memory, before);
  const files = ["app/api/[...path]/route.ts", "src/lib/ava-api.ts", "src/lib/naming-api.ts", "src/lib/sessions.ts"];
  for (const file of files) {
    const source = await readFile(file, "utf8");
    assert.doesNotMatch(source, /identity-engine/);
    assert.doesNotMatch(source, /concept-development|supervisor-gate2|calibration-fixtures/);
  }
});
