import test from "node:test";
import assert from "node:assert/strict";
import { resetLocalDbForTests, sql, transaction } from "../src/lib/db";
import { developTypographySystem } from "../src/lib/identity-engine/typography-engine";
import { developColourArchitecture } from "../src/lib/identity-engine/colour-engine";
import { runSupervisorGate3 } from "../src/lib/identity-engine/supervisor-gate3";
import { persistPhase4Records, mapPhase4StudioHandoff } from "../src/lib/identity-engine/phase4-persist";
import { createIdentityStore, freshIdentityState, IdentityStoreError } from "../src/lib/identity-engine/store";
import { earlyClubFixture } from "../src/lib/identity-engine/calibration-fixtures";
import { EARLY_LOGO, ON, phase4Brand } from "./identity-phase4-helpers";

test("Phase 4 records persist under identity:v1 snapshots with stale_revision and 50 KB guard", async () => {
  await resetLocalDbForTests();
  const sessionId = "phase4-persist-" + Date.now();
  await sql("insert into sessions(id, resume_token_hash) values ($1,$2)", [sessionId, "hash-" + sessionId]);
  const store = createIdentityStore(sessionId, { sql, transaction });
  const ready = await phase4Brand({ kind: "early", session_id: "phase4-persist" });
  const typography = developTypographySystem({
    context: ready.context, profile: ready.profile, selected_logo: ready.selected_logo, logo: EARLY_LOGO, calibration: earlyClubFixture(), env: ON,
  });
  const colour = developColourArchitecture({
    context: ready.context, profile: ready.profile, selected_logo: ready.selected_logo, calibration: earlyClubFixture(), env: ON,
  });
  const gate3 = runSupervisorGate3({
    context: ready.context, profile: ready.profile, typography, colour, selected_logo_present: true, env: ON,
  });
  const stored = await persistPhase4Records({
    store,
    expectedRevision: 0,
    state: { ...freshIdentityState(), context: ready.context, name_profile: ready.profile },
    typography,
    colour,
    gate3,
  });
  assert.equal(stored.revision, 1);
  assert.equal(stored.typography?.roles[0].face.family, "Bricolage Grotesque ExtraBold");
  assert.equal(stored.colour?.calibration_colour_verification, "unverified");
  assert.equal(stored.gate3?.gate, 3);
  assert.ok(stored.handoff?.typography.licences.length);
  assert.ok(stored.handoff?.colour_architecture.roles.length);
  assert.ok(await store.getSnapshot("typography", 1));
  assert.ok(await store.getSnapshot("colour", 1));
  assert.ok(await store.getSnapshot("gate3", 1));
  await assert.rejects(() => persistPhase4Records({
    store, expectedRevision: 0, state: stored, typography, colour, gate3,
  }), (error: unknown) => {
    assert.ok(error instanceof IdentityStoreError);
    assert.equal(error.code, "stale_revision");
    return true;
  });

  const mapped = mapPhase4StudioHandoff({ state: stored, typography, colour });
  assert.equal(mapped?.typography.roles.length, 6);
  assert.match(mapped?.design_rationale.typography ?? "", /Bricolage|Early Club|expressive/i);

  await assert.rejects(() => store.putSnapshot("colour", 2, { blob: "x".repeat(60_000) }), /row_budget_exceeded/);
});
