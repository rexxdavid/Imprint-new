import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { writePhase7Samples } from "../src/lib/identity-engine/phase7-samples";
import { ON } from "./identity-phase7-helpers";

test("Phase 7 sample proofs are inspectable and preserve calibration provenance", async () => {
  const outDir = path.join(process.cwd(), "docs/phase7-samples");
  const written = await writePhase7Samples({ outDir, env: ON });
  assert.ok(written.files.includes("early-club-production-full-colour.svg"));
  assert.ok(written.files.includes("sidestep-render-proofs.json"));
  const readme = await readFile(path.join(outDir, "README.md"), "utf8");
  assert.match(readme, /missing_original_artwork/);
  assert.match(readme, /unverified/);
  assert.match(readme, /unspecified/);
  const early = JSON.parse(await readFile(path.join(outDir, "early-club-production-validation.json"), "utf8"));
  assert.equal(early.original_artwork, "missing_original_artwork");
  assert.equal(early.validation.status, "pass");
  const side = JSON.parse(await readFile(path.join(outDir, "sidestep-production-validation.json"), "utf8"));
  assert.match(side.provenance.join(" "), /unspecified/);
  assert.doesNotMatch(JSON.stringify(side), /verified SIDESTEP HEX/i);
});
