import test from "node:test";
import assert from "node:assert/strict";
import { freshIdentityState } from "../src/lib/identity-engine/store";
import { identityCheckpointProgress, progressNeverFabricates, IDENTITY_PROGRESS_STAGES } from "../src/lib/identity-engine/identity-progress";
import { buildAdminInspectionView, buildCustomerWorkspaceView, viewSeparatesVerdicts } from "../src/lib/identity-engine/identity-view";
import { resetLocalDbForTests, sql } from "../src/lib/db";
import { seedIdentitySession } from "./identity-phase6-helpers";

test("Identity progress follows persisted checkpoints and never fabricates later stages", () => {
  const empty = identityCheckpointProgress(freshIdentityState());
  assert.equal(empty.fabricated, false);
  assert.equal(empty.current, "part9");
  assert.equal(empty.completed_count, 0);
  assert.deepEqual(empty.stages.map((stage) => stage.label), IDENTITY_PROGRESS_STAGES.map((stage) => stage.label));
  assert.equal(progressNeverFabricates(empty, freshIdentityState()), true);

  const partial = {
    ...freshIdentityState(),
    visual_discovery: { schema: "visual-discovery/v1" } as never,
    gate4: { schema: "supervisor-gate4/v1", gate: 4 } as never,
  };
  const progress = identityCheckpointProgress(partial);
  assert.equal(progress.stages.find((stage) => stage.id === "part9")?.complete, true);
  assert.equal(progress.stages.find((stage) => stage.id === "research")?.complete, false);
  assert.equal(progress.stages.find((stage) => stage.id === "gate4_approval")?.complete, true);
  assert.equal(progress.current, "research");
  assert.equal(progressNeverFabricates(progress, partial), true);
});

test("Customer and admin views keep technical status separate from creative verdicts", async () => {
  await resetLocalDbForTests();
  const sessionId = "phase6-progress-" + Date.now();
  await sql("insert into sessions(id, resume_token_hash) values ($1,$2)", [sessionId, "hash-" + sessionId]);
  const seeded = await seedIdentitySession(sessionId, "early");
  const customer = buildCustomerWorkspaceView(seeded.state, false);
  const admin = buildAdminInspectionView(sessionId, seeded.state, false);
  assert.equal(customer.progress.fabricated, false);
  assert.equal(progressNeverFabricates(customer.progress, seeded.state), true);
  assert.equal(customer.logo.production_ready_claimed, seeded.state.reconstruction?.status === "production_ready" || seeded.state.asset_registry?.assets.some((asset) => asset.status === "production_ready" || asset.status === "approved"));
  assert.equal(customer.supporting_graphics_optional, true);
  assert.equal(customer.colour.cmyk_approximate, true);
  assert.ok(customer.colour.pantone_status === "not_provided" || customer.colour.pantone_status === "absent");
  assert.equal(viewSeparatesVerdicts(admin), true);
  assert.ok(admin.gates.every((gate) => String(gate.creative.verdict) !== "pass"));
  assert.ok(admin.gates.some((gate) => gate.present && (gate.technical.status === "pass" || gate.technical.status === "fail")));
  assert.ok(admin.registry.unselected_alternatives.includes("concept-the-regulars"));
  assert.ok(admin.registry.rejected.includes("rejected-generic-infographic"));
  assert.equal(admin.cost.cap_usd, 5);
  assert.equal(admin.cost.refinement_max, 2);
  assert.equal(customer.live_sketches_authorised, false);
});
