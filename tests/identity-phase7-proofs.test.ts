import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { evaluateRenderProofs } from "../src/lib/identity-engine/render-proofs";

const LEGIBLE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="10" fill="#111111"/></svg>`;
const EMPTY = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path d="M8 8 L8 8"/></svg>`;
const CLIPPED = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="0" y="0" width="20" height="32" fill="#000000"/></svg>`;
const DENSE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="0" y="0" width="32" height="32" fill="#000000"/></svg>`;
const LOW = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="15" y="15" width="2" height="2" fill="#111111"/></svg>`;

test("Legible marks pass 16px, 32px and monochrome render proofs", async () => {
  const suite = evaluateRenderProofs(LEGIBLE);
  assert.equal(suite.status, "pass");
  assert.deepEqual(suite.proofs.map((proof) => proof.kind), ["px16", "px32", "mono_black_on_white", "mono_white_on_black"]);
  assert.ok(suite.proofs.every((proof) => proof.verdict === "pass"));
  const early = evaluateRenderProofs(await readFile("docs/phase3-samples/early-club-track-a-first-rise-wordmark.svg", "utf8"));
  assert.notEqual(early.status, "fail");
  const again = evaluateRenderProofs(LEGIBLE);
  assert.equal(again.proofs[0].raster_sha256, suite.proofs[0].raster_sha256);
});

test("Empty, clipped, over-dense and low-coverage marks flag structured defects", () => {
  const empty = evaluateRenderProofs(EMPTY);
  assert.equal(empty.status, "fail");
  assert.ok(empty.defects.some((defect) => /empty_mark/.test(defect.id)));

  const clipped = evaluateRenderProofs(CLIPPED);
  assert.notEqual(clipped.status, "pass");
  assert.ok(clipped.defects.some((defect) => /edge_clipping/.test(defect.id)));

  const dense = evaluateRenderProofs(DENSE);
  assert.equal(dense.status, "fail");
  assert.ok(dense.defects.some((defect) => /over_dense/.test(defect.id)));

  const low = evaluateRenderProofs(LOW);
  assert.notEqual(low.status, "pass");
  assert.ok(low.defects.some((defect) => /low_coverage|empty_mark|small_size_illegible/.test(defect.id)));
});
