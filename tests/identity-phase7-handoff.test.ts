import test from "node:test";
import assert from "node:assert/strict";
import {
  buildStudioHandoffV1,
  evaluateStudioHandoffReadiness,
  validateStudioHandoffV1,
} from "../src/lib/identity-engine/studio-handoff";
import { persistPhase7Records } from "../src/lib/identity-engine/phase7-persist";
import { createIdentityStore } from "../src/lib/identity-engine/store";
import { sql, transaction, resetLocalDbForTests } from "../src/lib/db";
import {
  approveState,
  clearCommercialFont,
  ON,
  phase7ReadyState,
  withCommercialFont,
} from "./identity-phase7-helpers";

test("studio-handoff/v1 succeeds when Gate 4, customer approval and validation pass", async () => {
  const early = await phase7ReadyState({ kind: "early", session_id: "phase7-handoff-early" });
  assert.equal(early.gate4?.technical.status, "pass", JSON.stringify(early.gate4?.technical.checks.filter((check) => !check.passed)));
  const ready = evaluateStudioHandoffReadiness(early);
  assert.equal(ready.ok, true, ready.blockers.join(","));
  const manifest = buildStudioHandoffV1(early, "2026-12-24T00:00:00.000Z");
  assert.equal(manifest.contract_version, "studio-handoff/v1");
  assert.equal(validateStudioHandoffV1(manifest).ok, true);
  assert.equal(manifest.logo_variants.some(v => v.kind === "icon_mark"), false);
  const duplicate = validateStudioHandoffV1({...manifest, logo_variants: [...manifest.logo_variants,
    {...manifest.logo_variants[0], kind:"icon_mark", asset_id:"logo-icon", status:"approved"}]});
  assert.ok(duplicate.errors.includes("independent_icon_required"));
  assert.equal(manifest.visual_language.supporting_graphic_devices.optional, true);
  assert.equal(manifest.typography.silent_font_swaps, false);
  assert.match(manifest.colour.cmyk_disclaimer, /approximate/);
  assert.equal(manifest.colour.pantone.fabricated, false);
  assert.equal(manifest.colour.calibration_verification, "unverified");
  assert.equal(manifest.provenance.original_artwork, "missing_original_artwork");
  assert.ok(manifest.logo_variants.some((variant) => variant.kind === "full_colour" && variant.sha256.length === 64));
  assert.ok(manifest.logo_variants.some((variant) => variant.kind === "mono_black"));
  assert.ok(manifest.logo_variants.some((variant) => variant.kind === "mono_white"));
  assert.ok(manifest.audit.registry_lineage.some((asset) => asset.status === "unselected_alternative"));
  assert.ok(manifest.audit.registry_lineage.some((asset) => asset.status === "rejected"));
  assert.ok(manifest.typography.families.includes("Bricolage Grotesque ExtraBold"));
  assert.ok(manifest.typography.families.includes("DM Sans"));

  const side = await phase7ReadyState({ kind: "sidestep", session_id: "phase7-handoff-side" });
  const sideReady = evaluateStudioHandoffReadiness(side);
  assert.equal(sideReady.ok, true, sideReady.blockers.join(","));
  const sideManifest = buildStudioHandoffV1(side, "2026-12-24T00:00:00.000Z");
  assert.equal(sideManifest.colour.calibration_verification, "unspecified");
  assert.equal(sideManifest.typography.calibration_verification, "unspecified");
  assert.equal(sideManifest.visual_language.supporting_graphic_devices.devices.length, 0);
});

test("Handoff blocks unapproved, sketch, needs_review, failed Gate 4 and uncleared commercial fonts", async () => {
  const unapproved = await phase7ReadyState({ kind: "early", session_id: "phase7-block-approval", approve: false });
  assert.equal(evaluateStudioHandoffReadiness(unapproved).ok, false);
  assert.ok(evaluateStudioHandoffReadiness(unapproved).blockers.includes("customer_final_approval_missing"));

  const approved = await phase7ReadyState({ kind: "early", session_id: "phase7-block-status" });
  const sketch = {
    ...approved,
    reconstruction: { ...approved.reconstruction!, status: "sketch" as const },
    asset_registry: {
      ...approved.asset_registry!,
      assets: approved.asset_registry!.assets.map((asset) => asset.asset_id === "logo-primary" ? { ...asset, status: "sketch" as const } : asset),
    },
  };
  assert.ok(evaluateStudioHandoffReadiness(sketch).blockers.some((item) => /sketch/.test(item)));

  const review = {
    ...approved,
    asset_registry: {
      ...approved.asset_registry!,
      assets: approved.asset_registry!.assets.map((asset) => asset.asset_id === "logo-primary" ? { ...asset, status: "needs_review" as const } : asset),
    },
  };
  assert.ok(evaluateStudioHandoffReadiness(review).blockers.some((item) => /needs_review/.test(item)));

  const failedGate = {
    ...approved,
    gate4: { ...approved.gate4!, technical: { ...approved.gate4!.technical, status: "fail" as const }, supervisor: { ...approved.gate4!.supervisor, decision: "targeted_refinement" as const } },
  };
  assert.ok(evaluateStudioHandoffReadiness(failedGate).blockers.includes("gate4_not_passed"));

  const commercial = withCommercialFont(approved);
  assert.ok(evaluateStudioHandoffReadiness(commercial).blockers.includes("commercial_font_uncleared"));
  const cleared = clearCommercialFont(commercial);
  const clearedReady = evaluateStudioHandoffReadiness(cleared);
  assert.equal(clearedReady.ok, true, clearedReady.blockers.join(","));
  assert.equal(buildStudioHandoffV1(cleared).approvals.admin_exceptions.some((item) => item.kind === "commercial_font_licence"), true);
});

test("Phase 7 persist stores the handoff inside identity:v1 JSONB with revision checks", async () => {
  await resetLocalDbForTests();
  process.env.IMPRINT_ENABLE_IDENTITY_SYSTEM = "1";
  try {
    const sessionId = "phase7-persist";
    await sql("insert into sessions(id, resume_token_hash) values ($1,$2)", [sessionId, "hash-" + sessionId]);
    const store = createIdentityStore(sessionId, { sql, transaction });
    const state = await phase7ReadyState({ kind: "early", session_id: sessionId });
    const written = await store.writeState(0, state);
    const handoff = buildStudioHandoffV1(written);
    const stored = await persistPhase7Records({ store, expectedRevision: written.revision, state: written, handoff });
    assert.equal(stored.production_handoff?.contract_version, "studio-handoff/v1");
    const snapshot = await store.getSnapshot<{ contract_version: string }>("handoff", 1);
    assert.equal(snapshot?.contract_version, "studio-handoff/v1");
    await assert.rejects(() => persistPhase7Records({ store, expectedRevision: written.revision, state: stored, handoff }), /stale_revision/);
    void approveState;
    void ON;
  } finally {
    delete process.env.IMPRINT_ENABLE_IDENTITY_SYSTEM;
  }
});
