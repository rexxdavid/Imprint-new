import test from "node:test";
import assert from "node:assert/strict";
import { inspectLogoSource, keepLogoMustNotRedraw, normalizeIntakeLocks } from "../src/lib/identity-engine/assets";
import { guardKeepInvariants, guardRefineConstraints } from "../src/lib/identity-engine/validators";

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M8 8 H56 V56 H8 Z"/></svg>`;

test("Keep locks prefer original SVG and never silently redraw a kept logo", () => {
  const inspected = inspectLogoSource({ mime: "image/svg+xml", filename: "mark.svg", svg_text: svg });
  assert.equal(inspected.integrity, "vector_source");
  assert.equal(inspected.source_format, "svg");
  const [lock] = normalizeIntakeLocks([{ kind: "logo", disposition: "keep", mime: "image/svg+xml", filename: "mark.svg", svg_text: svg }]);
  assert.equal(lock.disposition, "keep");
  assert.deepEqual(lock.keep_invariants, ["exact geometry", "no redraw"]);
  assert.equal(keepLogoMustNotRedraw(lock, { redrew: true }).passed, false);
  assert.equal(guardKeepInvariants(lock, { redrew: true, geometry_digest: "a", original_geometry_digest: "a" }).status, "fail");
  assert.equal(guardKeepInvariants(lock, { geometry_digest: "abc", original_geometry_digest: "abc" }).status, "pass");
});

test("Raster-only Keep logos are flagged for admin and not treated as vector sources", () => {
  const png = inspectLogoSource({ mime: "image/png", filename: "logo.png" });
  assert.equal(png.integrity, "raster_only");
  assert.ok(png.flags.includes("raster_only_upload"));
  const [lock] = normalizeIntakeLocks([{ kind: "logo", disposition: "keep", mime: "image/png", filename: "logo.png" }]);
  assert.equal(lock.original_ref?.integrity, "raster_only");
  assert.ok(lock.admin_flags?.includes("keep_logo_raster_only_requires_admin"));
});

test("Refine constraints enforce may_change and must_preserve", () => {
  const [lock] = normalizeIntakeLocks([{
    kind: "logo", disposition: "refine", may_change: ["spacing", "clearspace"], must_preserve: ["letterforms", "colour"],
  }]);
  assert.deepEqual(lock.refine, { may_change: ["spacing", "clearspace"], must_preserve: ["letterforms", "colour"] });
  assert.equal(guardRefineConstraints(lock, ["spacing"]).status, "pass");
  assert.equal(guardRefineConstraints(lock, ["letterforms"]).status, "fail");
  assert.equal(guardRefineConstraints(lock, ["symbol"]).status, "fail");
});

test("Kept colours and typography require exact values", () => {
  const [colours] = normalizeIntakeLocks([{ kind: "colours", disposition: "keep" }]);
  assert.equal(guardKeepInvariants(colours, { hex: ["#112233"], original_hex: ["#112233"] }).status, "pass");
  assert.equal(guardKeepInvariants(colours, { hex: ["#112233"], original_hex: ["#000000"] }).status, "fail");
  const [type] = normalizeIntakeLocks([{ kind: "typography", disposition: "keep" }]);
  assert.equal(guardKeepInvariants(type, { family: "DM Sans", original_family: "DM Sans" }).status, "pass");
  assert.equal(guardKeepInvariants(type, { family: "Inter", original_family: "DM Sans" }).status, "fail");
});
