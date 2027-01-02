import test from "node:test";
import assert from "node:assert/strict";
import { resetLocalDbForTests, sql, transaction } from "../src/lib/db";
import { persistPhase5Records } from "../src/lib/identity-engine/phase5-persist";
import { createIdentityStore, freshIdentityState, IdentityStoreError } from "../src/lib/identity-engine/store";
import { runSupervisorGate4 } from "../src/lib/identity-engine/supervisor-gate4";
import { emptyRefinementLedger } from "../src/lib/identity-engine/refinement";
import { officialCalibrationFixtures } from "../src/lib/identity-engine/calibration-fixtures";
import { ON, phase5System } from "./identity-phase5-helpers";

test("Phase 5 records persist under identity:v1 snapshots with stale_revision and 50 KB guard", async () => {
  await resetLocalDbForTests();
  const sessionId = "phase5-persist-" + Date.now();
  await sql("insert into sessions(id, resume_token_hash) values ($1,$2)", [sessionId, "hash-" + sessionId]);
  const store = createIdentityStore(sessionId, { sql, transaction });
  const ready = await phase5System({ kind: "early", session_id: "phase5-persist" });
  const gate4 = runSupervisorGate4({
    context: ready.context,
    profile: ready.profile,
    reconstruction: ready.reconstruction,
    typography: ready.typography,
    colour: ready.colour,
    visual_language: ready.visual_language,
    influence_traces: ready.influence_traces,
    approvals: ready.approvals,
    calibration: officialCalibrationFixtures(),
    env: ON,
  });
  const stored = await persistPhase5Records({
    store,
    expectedRevision: 0,
    state: { ...freshIdentityState(), context: ready.context, name_profile: ready.profile },
    gate4,
    refinement: emptyRefinementLedger(),
    approvals: ready.approvals,
    registry: ready.registry,
  });
  assert.equal(stored.revision, 1);
  assert.equal(stored.gate4?.gate, 4);
  assert.equal(stored.approvals?.customer.length, 2);
  assert.ok(stored.asset_registry?.assets.some((asset) => asset.status === "unselected_alternative"));
  assert.ok(await store.getSnapshot("gate4", 1));
  assert.ok(await store.getSnapshot("approvals", 1));
  assert.ok(await store.getSnapshot("registry", 1));
  assert.ok(await store.getSnapshot("refinements", 1));
  await assert.rejects(() => persistPhase5Records({
    store, expectedRevision: 0, state: stored, gate4, approvals: ready.approvals, registry: ready.registry,
  }), (error: unknown) => {
    assert.ok(error instanceof IdentityStoreError);
    assert.equal(error.code, "stale_revision");
    return true;
  });
  await assert.rejects(() => store.putSnapshot("registry", 2, { blob: "x".repeat(60_000) }), /row_budget_exceeded/);
});
