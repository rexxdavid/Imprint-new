import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Customer workspace is editorial Lab 02 without card grids, device mockups or technical quality ticks", async () => {
  const workspace = await readFile("components/identity/IdentityWorkspace.tsx", "utf8");
  const css = await readFile("components/identity/identity-workspace.module.css", "utf8");
  const gate = await readFile("components/identity/IdentityComingSoonGate.tsx", "utf8");
  assert.match(workspace, /data-presentation="editorial-lab-02"/);
  assert.match(workspace, /identity-logo-status/);
  assert.match(workspace, /sketch|reconstructed_draft|production_ready|needs_review/);
  assert.match(workspace, /Supporting graphics are optional/);
  assert.match(workspace, /CMYK approx/);
  assert.match(workspace, /Pantone/);
  assert.match(workspace, /not described as production-ready/);
  assert.doesNotMatch(workspace, /card-grid|cardGrid|laptop|iphone|mobile-phone|device mockup|phone mockup/i);
  assert.doesNotMatch(css, /card-grid|laptop|iphone|mockup/i);
  assert.doesNotMatch(workspace, /✓|✔|checkmark.*quality|quality.*checkmark/i);
  assert.match(gate, /Coming soon|fallback/);
  assert.match(css, /\.board/);
  assert.doesNotMatch(css, /grid-template-columns:\s*repeat\(/);
});

test("Admin inspection separates technical and creative verdicts and lists defects, costs, registry and Track C", async () => {
  const admin = await readFile("components/identity/AdminIdentityInspection.tsx", "utf8");
  assert.match(admin, /Technical verdict/);
  assert.match(admin, /Creative verdict/);
  assert.match(admin, /blocking/);
  assert.match(admin, /warning/);
  assert.match(admin, /\$5 cost and refinement ledger/);
  assert.match(admin, /Refinements/);
  assert.match(admin, /rejected/);
  assert.match(admin, /unselected/i);
  assert.match(admin, /needs_review/);
  assert.match(admin, /Track C/);
  assert.match(admin, /raster-only Keep/);
  assert.match(admin, /SVG hygiene/);
  assert.match(admin, /commercial font/i);
  assert.doesNotMatch(admin, /✓|✔/);
  const report = await readFile("components/AvaAdminReport.tsx", "utf8");
  assert.match(report, /AdminIdentityInspection/);
  assert.match(report, /View naming review/);
});
