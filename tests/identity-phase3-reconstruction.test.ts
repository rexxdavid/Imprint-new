import test from "node:test";
import assert from "node:assert/strict";
import { reconstructLogo, inspectTrackC, promoteReconstruction } from "../src/lib/identity-engine/reconstruction";
import { validateSvg } from "../src/lib/identity-engine/validators";
import { advanceStatus } from "../src/lib/identity-engine/status-ladder";
import { ON } from "./identity-phase3-helpers";

test("Tracks A/B/C/D emit hygienic production SVGs with zero live text or images", () => {
  for (const track of ["A", "B", "C", "D"] as const) {
    const result = reconstructLogo({
      approved_name: track === "A" || track === "D" ? "Early Club" : "Early Club",
      track,
      source: { kind: "vector_blueprint" },
      detected_text: "Early Club",
      style: "rounded",
      stacked: track === "A" || track === "D",
      mark_kind: "six_petal",
      env: ON,
    });
    assert.equal(result.status, "reconstructed_draft");
    assert.equal(result.live_text, false);
    assert.equal(validateSvg(result.svg, "production").status, "pass", track + " " + JSON.stringify(validateSvg(result.svg, "production").checks));
    assert.doesNotMatch(result.svg, /<\s*text[\s>]/i);
    assert.doesNotMatch(result.svg, /<\s*image[\s>]/i);
    assert.match(result.svg, /viewBox=/);
  }
});

test("Preview thumbnails cannot be reconstruction sources and OCR mismatch blocks Track A", () => {
  assert.throws(() => reconstructLogo({
    approved_name: "Early Club",
    track: "A",
    source: { kind: "preview_thumbnail" },
    detected_text: "Early Club",
    env: ON,
  }), /preview_thumbnail/);
  assert.throws(() => reconstructLogo({
    approved_name: "SIDESTEP",
    track: "A",
    source: { kind: "vector_blueprint" },
    detected_text: "SIDSTEP",
    env: ON,
  }), /ocr_spelling_mismatch/);
});

test("Track C cannot reach production_ready without human inspection; status ladder cannot skip", () => {
  const draft = reconstructLogo({
    approved_name: "SIDESTEP",
    track: "C",
    source: { kind: "vector_blueprint" },
    env: ON,
  });
  assert.equal(draft.status, "reconstructed_draft");
  assert.throws(() => promoteReconstruction(draft, "production_ready"), /invalid_status_transition|track_c/);
  assert.throws(() => advanceStatus({ from: "sketch", to: "production_ready" }), /invalid_status_transition/);
  const inspected = inspectTrackC(draft, { by: "admin", at: "2026-12-24T00:00:00Z", approved: true, notes: "nodes clean" });
  assert.equal(inspected.status, "production_ready");
  const reviewedOnly = inspectTrackC(draft, { by: "admin", at: "2026-12-24T00:00:00Z", approved: false, notes: "needs cleanup" });
  assert.equal(reviewedOnly.status, "reviewed");
});

test("Kept logos cannot be reconstructed", () => {
  assert.throws(() => reconstructLogo({
    approved_name: "Early Club",
    track: "A",
    source: { kind: "vector_blueprint" },
    detected_text: "Early Club",
    asset_locks: [{ asset: "logo", disposition: "keep", keep_invariants: ["exact geometry"] }],
    env: ON,
  }), /kept_logo_must_not_be_redrawn/);
});
