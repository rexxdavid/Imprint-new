import {runtimeAvaConsentScopes} from "../src/lib/ava-provider-consent";
import assert from "node:assert/strict";
import test from "node:test";
import { ensureState, setGrant } from "../src/lib/ava-store";
import { resetLocalDbForTests, sql } from "../src/lib/db";
import { sha256 } from "../src/lib/http";
import { handleIdentityApi } from "../src/lib/identity-engine/identity-api";
import { blank, changeNaming, fresh, namingInputs } from "../src/lib/naming-state";
import { createLink, createSession } from "../src/lib/sessions";
import { fixture } from "./naming-fixtures";

const enabled = { IMPRINT_ENABLE_IDENTITY_SYSTEM: "1" };

function request(token: string, body?: Record<string, unknown>, site = "same-origin") {
  const headers = new Headers({ "sec-fetch-site": site, origin: "https://imprint.example.invalid" });
  if (token) headers.set("authorization", "Bearer " + token);
  if (body) headers.set("content-type", "application/json");
  return new Request("https://imprint.example.invalid/api/identity/logo", {
    method: body ? "POST" : "GET", headers, body: body ? JSON.stringify(body) : undefined,
  });
}

function logo(token: string, body?: Record<string, unknown>) {
  return handleIdentityApi(request(token, body), ["logo"], enabled);
}

async function read(token: string, revision: number, body?: Record<string, unknown>) {
  const response = await logo(token, body);
  const view = await response.json();
  assert.equal(response.status, 200, view.error);
  assert.equal(view.revision, revision);
  assert.equal(view.lockedName, true);
  assert.equal(view.brief.name, "Daybreak");
  assert.doesNotMatch(JSON.stringify(view), /founder@example|Fictional Coffee|coffee@example/);
  return view;
}

// The session, resume token and naming confirmation all use the application's
// own code. Only the fictional interview, published ideas and grant are seeded.
async function seed() {
  const link = await createLink("E441 fictional coffee");
  const session = await createSession({
    name: "Fictional Coffee", email: "coffee@example.invalid", mode: "write", linkCode: link.code,
  });
  assert.ok(session);
  const { token } = session;
  const [{ id }] = await sql<{ id: string }>("select id from sessions where resume_token_hash=$1", [sha256(token)]);
  const { memory } = fixture();
  await ensureState(id, memory);
  const naming = fresh();
  naming.rounds.open = {
    mode: "open", language: "", run: "coffee-review",
    scope: { ...blank(), subcategory: "Coffee", audience: "Night workers", character: "Friendly" },
    evidence: namingInputs(memory).evidence, sources: [],
    plan: { groups: [], insight: "", crossover: "",
      hero: { subject: "", title: "", emphasis: "", scenario: "", art: "", palette: "clay" } },
    saved: [], ratings: {}, ideas: ["Fold", "Daybreak", "Lamp", "Counter", "Shift"].map(name => ({
      name, say: name, meaning: "Morning light", story: "A break between shifts", why: "", line: "", quote: "", risk: "",
    })),
  };
  changeNaming(naming, { action: "confirm", mode: "open", index: 1 }, memory, 1, 1, false);
  naming.revision++;
  await sql("insert into discovery_assessment_groups (session_id,evidence_key,group_no,payload) " +
    "values ($1,'naming:v1:studio',3,$2::jsonb)", [id, JSON.stringify(naming)]);
  return { id, token, memory, naming };
}

test("signed logo route enforces consent, saves an approval, and restores its exact version", async t => {
  // Package test runs an in-memory PGlite per test file. Refuse remote or persistent storage.
  assert.equal(process.env.NODE_ENV, "production");
  await resetLocalDbForTests();
  await sql("select 1");
  t.after(async () => { await resetLocalDbForTests(); });

  // db.ts resolved the empty runtime URL at import, before these synthetic
  // markers. Only Ava eligibility consults this fixture configuration. No
  // provider is called, no model provider is enabled and no connection is opened.
  const fixtureEnv: Record<string, string | undefined> = {
    IMPRINT_AVA_CLIENT: undefined, IMPRINT_AVA_CLIENT_KEY: undefined, IMPRINT_AVA_QA: "1",
    IMPRINT_ACCEPTANCE_SYNTHETIC: "1", GITHUB_ACTIONS: "true",
    IMPRINT_OPENROUTER_API_KEY: "e441-fixture-only", IMPRINT_ENABLE_CLIENT_AI: "0",
    DATABASE_URL: "postgresql://127.0.0.1/ava_qa", DATABASE_URL_UNPOOLED: "postgresql://127.0.0.1/ava_qa",
  };
  const previous = Object.fromEntries(Object.keys(fixtureEnv).map(k => [k, process.env[k]]));
  function apply(values: Record<string, string | undefined>) {
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  t.after(() => apply(previous));
  apply(fixtureEnv);
  const network = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("Local logo review must not contact a provider");
  });
  const { id, token, memory, naming } = await seed();
  assert.equal((await handleIdentityApi(request(token), ["logo"], {})).status, 404);
  assert.equal((await logo("")).status, 401);
  assert.equal((await logo(token)).status, 403);
  await sql("update sessions set semantic_consent=true, semantic_consent_revision=1 where id=$1", [id]);
  await setGrant(id, 1, false, true, null,true,(await runtimeAvaConsentScopes()).providerScope);
  const initial = await read(token, 0);
  const sourceRevision = initial.sourceRevision;
  assert.match(sourceRevision, /^[a-f0-9]{64}$/);
  const brief = { ...initial.brief, business: "coffee", audience: "commuters", personality: "warm", use: "paper cup" };
  const explore = { action: "explore", sourceRevision, revision: 0, confirmed: true, brief };
  assert.equal((await handleIdentityApi(request(token, explore, "cross-site"), ["logo"], enabled)).status, 403);
  const first = await read(token, 1, explore);
  assert.equal(first.directions.length,3);
  assert.equal((await logo(token, explore)).status, 409);
  const { id: selected, digest } = first.directions[0];
  const approve = { action: "approve", sourceRevision, confirmed: true, revision: 1, id: selected, digest };
  const approved = await read(token, 2, approve);
  assert.equal(approved.approvedId, selected);
  const second = await read(token, 3, { ...explore, revision: 2, brief: { ...brief, personality: "bold" } });
  assert.equal(second.brief.personality, "bold");
  const restored = await read(token, 4, { action: "restore", sourceRevision, version: 2, revision: 3 });
  assert.equal(restored.approvedId, selected);
  assert.equal(restored.brief.personality, "warm");
  assert.equal(restored.directions[0].digest, digest);
  assert.equal((await read(token, 4)).approvedId, selected);

  async function saveNaming() {
    naming.revision++;
    await sql("update discovery_assessment_groups set payload=$2::jsonb " +
      "where session_id=$1 and evidence_key='naming:v1:studio' and group_no=3", [id, JSON.stringify(naming)]);
  }
  changeNaming(naming, { action: "reopen" }, memory, 1, 1, false);
  await saveNaming();
  assert.equal((await logo(token)).status, 409);
  changeNaming(naming, { action: "confirm", mode: "open", index: 2 }, memory, 1, 1, false);
  await saveNaming();
  const changed = await logo(token);
  assert.equal(changed.status, 200);
  const stale = await changed.json();
  assert.equal(stale.stale, true);
  assert.equal(stale.brief.name, "Lamp");
  assert.equal(stale.revision, 4);
  assert.notEqual(stale.sourceRevision, sourceRevision);
  assert.deepEqual(stale.directions, []);
  assert.equal((await logo(token, { ...explore, revision: 4 })).status, 409);

  // A withdrawn consent invalidates the existing token's access immediately.
  await sql("update sessions set semantic_consent=false, semantic_consent_revision=2 where id=$1", [id]);
  assert.equal((await logo(token)).status, 403);
  assert.equal((await logo(token, { ...explore, revision: 4 })).status, 403);
  assert.equal(network.mock.callCount(), 0);
});
