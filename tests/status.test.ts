import assert from "node:assert/strict";
import test from "node:test";
import { emptyStatus, normalizeStatus, proposeRoute, type BrandStatus } from "../src/lib/status";

function withAssets(picks: Record<string, { disposition?: "keep" | "refine" | "replace"; detail?: string }>, scratch = false): BrandStatus {
  const status = emptyStatus();
  if (scratch) return { ...status, startingFromScratch: true };
  return {
    startingFromScratch: false,
    assets: status.assets.map((asset) => {
      const pick = picks[asset.key];
      if (!pick) return asset;
      return { ...asset, exists: true, disposition: pick.disposition ?? null, approved: pick.disposition === "keep", detail: pick.detail ?? "" };
    }),
  };
}

test("no name and no logo is the full journey", () => {
  const route = proposeRoute(emptyStatus());
  assert.deepEqual(route.steps.map((step) => step.label), [
    "Brand Discovery & DNA",
    "Naming exploration",
    "Logo development",
    "Complete missing identity components",
    "Studio & Marketing as required",
  ]);
  assert.match(route.note, /Final routing depends/);
});

test("starting from scratch is the full journey", () => {
  const labels = proposeRoute(withAssets({}, true)).steps.map((step) => step.label);
  assert.ok(labels.includes("Naming exploration"));
  assert.ok(labels.includes("Logo development"));
});

test("a kept name skips naming exploration and a kept logo is a review", () => {
  const labels = proposeRoute(withAssets({ name: { disposition: "keep", detail: "Harbour" }, logo: { disposition: "keep" } })).steps.map((step) => step.label);
  assert.equal(labels.includes("Naming exploration"), false);
  assert.equal(labels.includes("Naming review"), false);
  assert.ok(labels.includes("Logo review"));
  assert.ok(labels.includes("Complete missing identity components"));
});

test("logo without a final name is naming plus logo review", () => {
  const labels = proposeRoute(withAssets({ logo: { disposition: "keep" } })).steps.map((step) => step.label);
  assert.ok(labels.includes("Naming exploration"));
  assert.ok(labels.includes("Logo review"));
  assert.equal(labels.includes("Logo development"), false);
});

test("name and logo kept without colours or type completes the missing identity", () => {
  const labels = proposeRoute(
    withAssets({
      name: { disposition: "keep" },
      logo: { disposition: "keep" },
      photos: { disposition: "keep" },
      website: { disposition: "keep" },
      social: { disposition: "keep" },
    }),
  ).steps.map((step) => step.label);
  assert.ok(labels.includes("Complete missing identity components"));
  assert.equal(labels.includes("Naming exploration"), false);
});

test("replacing the name and refining the logo is a rebrand route", () => {
  const labels = proposeRoute(withAssets({ name: { disposition: "replace" }, logo: { disposition: "refine" } })).steps.map((step) => step.label);
  assert.ok(labels.includes("Naming exploration"));
  assert.ok(labels.includes("Logo review"));
});

test("approved is only true when the client chooses keep", () => {
  const status = normalizeStatus({
    assets: [
      { key: "name", exists: true, disposition: "refine", approved: true, detail: "  Harbour  " },
      { key: "logo", exists: true, disposition: "keep" },
    ],
  });
  const name = status.assets.find((asset) => asset.key === "name")!;
  const logo = status.assets.find((asset) => asset.key === "logo")!;
  assert.equal(name.approved, false);
  assert.equal(name.detail, "Harbour");
  assert.equal(logo.approved, true);
});
