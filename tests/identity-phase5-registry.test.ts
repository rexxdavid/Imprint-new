import test from "node:test";
import assert from "node:assert/strict";
import { buildSharedIdentityContext } from "../src/lib/identity-engine/context";
import {
  approveRegisteredAsset,
  findRegistryAsset,
  invalidateRegistryOnUpstreamChange,
  mutateRegisteredAsset,
  preservedCalibrationHistory,
} from "../src/lib/identity-engine/asset-registry";
import { ON, phase5System } from "./identity-phase5-helpers";
import { replaceEarlyClubMemory } from "./identity-phase3-helpers";

test("Asset Registry preserves rejected directions and unselected alternatives", async () => {
  const ready = await phase5System({ kind: "early", session_id: "phase5-registry-history" });
  const history = preservedCalibrationHistory(ready.registry);
  assert.ok(history.unselected_alternatives.some((asset) => asset.asset_id === "concept-the-regulars"));
  assert.ok(history.unselected_alternatives.some((asset) => asset.asset_id === "concept-morning-hello"));
  assert.ok(history.rejected.some((asset) => asset.asset_id === "rejected-generic-infographic"));
  assert.equal(history.unselected_alternatives.every((asset) => asset.preserved && asset.disposition === "unselected_alternative"), true);
  assert.throws(() => mutateRegisteredAsset(ready.registry, {
    asset_id: "concept-the-regulars",
    payload: { rewritten: true },
    env: ON,
  }), /calibration_history_is_immutable/);
});

test("Approved artwork stays immutable and name-change invalidation flags needs_review without deleting assets", async () => {
  const ready = await phase5System({ kind: "early", session_id: "phase5-registry-invalidate" });
  const { advanceRegistryStatus } = await import("../src/lib/identity-engine/asset-registry");
  const approved = approveRegisteredAsset(
    advanceRegistryStatus(ready.registry, { asset_id: "logo-primary", to: "approved", env: ON }),
    { asset_id: "logo-primary", env: ON },
  );
  assert.equal(findRegistryAsset(approved, "logo-primary")?.immutable, true);
  assert.throws(() => mutateRegisteredAsset(approved, {
    asset_id: "logo-primary",
    payload: { svg: "<svg/>" },
    env: ON,
  }), /approved_artwork_immutable/);

  const renamedMemory = replaceEarlyClubMemory();
  renamedMemory.coverage = renamedMemory.coverage.map((item) => item.field === "brand"
    ? { ...item, evidence: item.evidence.map((entry) => ({ ...entry, quote: "Dawn Club" })) }
    : item);
  const next = buildSharedIdentityContext({
    session_id: ready.context.session_id,
    memory: renamedMemory,
    previous: ready.context,
    supplied_name: "Dawn Club",
  });
  const result = invalidateRegistryOnUpstreamChange({
    context: ready.context,
    next_upstream: next.context.upstream,
    registry: approved,
    approvals: ready.approvals,
  });
  assert.deepEqual(result.deleted_asset_ids, []);
  assert.equal(result.registry.assets.length, approved.assets.length);
  assert.equal(findRegistryAsset(result.registry, "logo-primary")?.preserved, true);
  assert.equal(findRegistryAsset(result.registry, "logo-primary")?.status, "needs_review");
  assert.equal(findRegistryAsset(result.registry, "concept-the-regulars")?.status, "unselected_alternative");
  assert.equal(findRegistryAsset(result.registry, "rejected-generic-infographic")?.status, "rejected");
  assert.ok(result.stale.every((item) => item.status === "needs_review"));
  assert.ok(result.stale.some((item) => item.stage === "gate4" || item.stage === "approvals"));
  assert.equal(result.context.approved_decisions.length, ready.context.approved_decisions.length);
});
