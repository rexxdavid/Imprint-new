import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  validateProductionSvg,
  deriveMonochromeVariant,
  verifyMonochromeVariants,
  canPromoteToProductionReady,
  assertProductionPromotion,
} from "../src/lib/identity-engine/production-validator";
import { reconstructLogo, promoteReconstruction } from "../src/lib/identity-engine/reconstruction";
import { ON } from "./identity-phase7-helpers";

const CLEAN = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><g fill="#1A1A1A"><circle cx="16" cy="16" r="10"/></g></svg>`;

test("Production validator accepts clean vectors and rejects live text, images, scripts, refs and bad viewBox", async () => {
  const early = await readFile("docs/phase3-samples/early-club-track-a-first-rise-wordmark.svg", "utf8");
  assert.equal(validateProductionSvg(early).status, "pass");
  assert.equal(validateProductionSvg(CLEAN).status, "pass");
  assert.equal(validateProductionSvg(`<svg viewBox="0 0 32 32"><text x="0" y="12">Early Club</text></svg>`).status, "fail");
  assert.equal(validateProductionSvg(`<svg viewBox="0 0 32 32"><image href="logo.png"/></svg>`).checks.find((check) => check.id === "no_embedded_image")?.passed, false);
  assert.equal(validateProductionSvg(`<svg viewBox="0 0 32 32"><script>alert(1)</script><circle cx="16" cy="16" r="8"/></svg>`).status, "fail");
  assert.equal(validateProductionSvg(`<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="8" onclick="steal()"/></svg>`).status, "fail");
  assert.equal(validateProductionSvg(`<svg viewBox="0 0 32 32"><use href="https://evil.example/logo.svg"/></svg>`).status, "fail");
  assert.equal(validateProductionSvg(`<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="8" fill="url(https://evil.example/x)"/></svg>`).status, "fail");
  assert.equal(validateProductionSvg(`<svg viewBox="0 0 0 32"><circle cx="16" cy="16" r="8"/></svg>`).status, "fail");
  assert.equal(validateProductionSvg(`<svg><circle cx="16" cy="16" r="8"/></svg>`).checks.find((check) => check.id === "viewbox_aspect_ratio")?.passed, false);
  assert.equal(validateProductionSvg(`<svg viewBox="0 0 Infinity 32"><circle cx="16" cy="16" r="8"/></svg>`).status, "fail");
});

test("Monochrome variants are deterministic #000000 on #FFFFFF and #FFFFFF on #000000", () => {
  const black = deriveMonochromeVariant(CLEAN, "black_on_white");
  const white = deriveMonochromeVariant(CLEAN, "white_on_black");
  assert.equal(black.ink, "#000000");
  assert.equal(black.background, "#FFFFFF");
  assert.equal(white.ink, "#FFFFFF");
  assert.equal(white.background, "#000000");
  assert.match(black.svg, /fill="#000000"/);
  assert.match(black.svg, /fill="#FFFFFF"/);
  assert.match(white.svg, /fill="#FFFFFF"/);
  assert.match(white.svg, /fill="#000000"/);
  assert.equal(deriveMonochromeVariant(CLEAN, "black_on_white").svg, black.svg);
  assert.equal(verifyMonochromeVariants(CLEAN).status, "pass");
});

test("Sketch and reconstructed_draft cannot be promoted without production validation and Gate 4", () => {
  const reconstructed = reconstructLogo({
    approved_name: "Early Club",
    track: "A",
    source: { kind: "vector_blueprint" },
    style: "rounded",
    stacked: true,
    env: ON,
  });
  assert.equal(reconstructed.status, "reconstructed_draft");
  assert.equal(canPromoteToProductionReady({
    status: "sketch",
    svg: reconstructed.svg,
    gate4_passed: true,
  }).ok, false);
  assert.equal(canPromoteToProductionReady({
    status: "reconstructed_draft",
    svg: reconstructed.svg,
    gate4_passed: true,
  }).ok, false);
  assert.throws(() => assertProductionPromotion({ from: "reconstructed_draft", to: "production_ready", svg: reconstructed.svg }), /status_blocks_production/);
  const reviewed = promoteReconstruction(reconstructed, "reviewed");
  const production = promoteReconstruction(reviewed, "production_ready");
  assert.equal(production.status, "production_ready");
  assert.equal(canPromoteToProductionReady({
    status: "reviewed",
    svg: production.svg,
    gate4_passed: true,
  }).ok, true);
  assert.equal(canPromoteToProductionReady({
    status: "reviewed",
    svg: production.svg,
    gate4_passed: false,
  }).ok, false);
  assert.equal(canPromoteToProductionReady({
    status: "reviewed",
    svg: production.svg,
    raster_only_keep: true,
    gate4_passed: true,
  }).ok, false);
  assert.equal(canPromoteToProductionReady({
    status: "reviewed",
    raster_only_keep: true,
    gate4_passed: true,
    admin_exceptions: [{ kind: "raster_only_keep_logo", approved: true }],
  }).ok, true);
});
