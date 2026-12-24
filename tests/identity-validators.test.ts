import test from "node:test";
import assert from "node:assert/strict";
import {
  contrastRatio, contrastMatrix, wcagLevel, validateSvg, verifyDeclaredFont, recordFontLicence, validateContrastPairs,
} from "../src/lib/identity-engine/validators";

test("WCAG 2.1 contrast maths matches known black-on-white and pair matrix", () => {
  const ratio = contrastRatio("#000000", "#FFFFFF");
  assert.ok(ratio > 20.9 && ratio < 21.1);
  assert.equal(wcagLevel(ratio), "AAA");
  assert.equal(wcagLevel(contrastRatio("#999999", "#FFFFFF")), "fail");
  const matrix = contrastMatrix(["#000000", "#FFFFFF", "#777777"]);
  assert.equal(matrix.length, 3);
  assert.ok(matrix.some((row) => row.a === "#000000" && row.b === "#FFFFFF" && row.wcag === "AAA"));
  assert.equal(validateContrastPairs([{ fg: "#000000", bg: "#FFFFFF" }]).status, "pass");
  assert.equal(validateContrastPairs([{ fg: "#999999", bg: "#FFFFFF" }]).status, "fail");
});

test("SVG hygiene rejects scripts, embedded images and production live text", () => {
  const clean = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path d="M4 4 H28 V28 H4 Z"/></svg>`;
  assert.equal(validateSvg(clean, "production").status, "pass");
  assert.equal(validateSvg(`<svg viewBox="0 0 32 32"><script>alert(1)</script></svg>`).status, "fail");
  assert.equal(validateSvg(`<svg viewBox="0 0 32 32"><image href="logo.png"/></svg>`).checks.find((c) => c.id === "no_embedded_image")?.passed, false);
  const live = `<svg viewBox="0 0 32 32"><text x="0" y="12">Early Club</text></svg>`;
  assert.equal(validateSvg(live, "draft").status, "pass");
  assert.equal(validateSvg(live, "production").status, "fail");
  assert.equal(validateSvg(`<svg viewBox="0 0 32 32"><path d="M0 0" onclick="steal()"/></svg>`).status, "fail");
  assert.equal(validateSvg(`<svg viewBox="0 0 32 32"><g fill="#1A1A1A"><ellipse cx="16" cy="16" rx="8" ry="6"/></g></svg>`, "production").status, "pass");
  assert.equal(validateSvg(`<svg viewBox="0 0 32 32"><path d="M M 4 4 L L 8 8"/></svg>`, "production").status, "fail");
});

test("Font-check contract requires declared family to match rendered family and a verified licence", () => {
  assert.equal(verifyDeclaredFont("DM Sans", "DM Sans").passed, true);
  assert.equal(verifyDeclaredFont("DM Sans", "sans-serif").passed, false);
  assert.equal(recordFontLicence({ type: "OFL", verified: true, source: "catalogue" }).passed, true);
  assert.equal(recordFontLicence({ type: "OFL", verified: false, source: "catalogue" }).passed, false);
});
