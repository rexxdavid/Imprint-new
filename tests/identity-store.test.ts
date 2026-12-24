import test from "node:test";
import assert from "node:assert/strict";
import { resetLocalDbForTests, sql, transaction } from "../src/lib/db";
import {
  createIdentityStore, freshIdentityState, IDENTITY_STATE_KEY, IdentityStoreError,
} from "../src/lib/identity-engine/store";

async function seed(id: string) {
  await sql("insert into sessions(id, resume_token_hash) values ($1,$2)", [id, "hash-" + id]);
}

test.beforeEach(async () => {
  await resetLocalDbForTests();
});

test("Identity storage uses identity:v1 keys, revisions and stale_revision protection", async () => {
  await seed("identity-session");
  const store = createIdentityStore("identity-session", { sql, transaction });
  const empty = await store.readState();
  assert.equal(empty.revision, 0);
  const first = await store.writeState(0, { ...freshIdentityState(), assets: [] });
  assert.equal(first.revision, 1);
  const [row] = await sql<{ evidence_key: string; group_no: number }>(
    "select evidence_key, group_no from discovery_assessment_groups where session_id=$1 and evidence_key=$2",
    ["identity-session", IDENTITY_STATE_KEY],
  );
  assert.equal(row.evidence_key, "identity:v1:state");
  assert.equal(row.group_no, 3);
  await assert.rejects(() => store.writeState(0, freshIdentityState()), (error: unknown) => {
    assert.ok(error instanceof IdentityStoreError);
    assert.equal(error.code, "stale_revision");
    assert.equal(error.status, 409);
    return true;
  });
  const second = await store.writeState(1, first);
  assert.equal(second.revision, 2);
});

test("Snapshots are insert-only and oversized rows are rejected", async () => {
  await seed("identity-snap");
  const store = createIdentityStore("identity-snap", { sql, transaction });
  const inserted = await store.putSnapshot("context", 1, { hello: "world" });
  assert.equal(inserted.inserted, true);
  const again = await store.putSnapshot("context", 1, { hello: "changed" });
  assert.equal(again.inserted, false);
  assert.deepEqual(await store.getSnapshot("context", 1), { hello: "world" });
  await assert.rejects(() => store.putSnapshot("context", 2, { blob: "x".repeat(60_000) }), /row_budget_exceeded/);
});

test("Identity rows do not collide with existing Ava or Naming keys", async () => {
  await seed("compat-session");
  await sql(
    `insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload) values
     ($1,'ava:v1:state',1,'{"revision":4}'::jsonb),
     ($1,'naming:v1:studio',3,'{"revision":2,"finalist":null}'::jsonb)`,
    ["compat-session"],
  );
  const store = createIdentityStore("compat-session", { sql, transaction });
  await store.writeState(0, freshIdentityState());
  const ava = await sql<{ payload: { revision: number } }>(
    "select payload from discovery_assessment_groups where session_id=$1 and evidence_key='ava:v1:state'",
    ["compat-session"],
  );
  const naming = await sql<{ payload: { revision: number } }>(
    "select payload from discovery_assessment_groups where session_id=$1 and evidence_key='naming:v1:studio'",
    ["compat-session"],
  );
  assert.equal(ava[0].payload.revision, 4);
  assert.equal(naming[0].payload.revision, 2);
  const keys = await store.listIdentityKeys();
  assert.deepEqual(keys, ["identity:v1:state"]);
});
