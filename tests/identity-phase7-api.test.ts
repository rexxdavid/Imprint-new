import {runtimeAvaConsentScopes} from "../src/lib/ava-provider-consent";
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { GET as identityGet, POST as identityPost } from "../app/api/identity/[...path]/route";
import { POST as livePost } from "../app/api/[...path]/route";
import { resetLocalDbForTests, sql } from "../src/lib/db";
import { ensureState, setGrant } from "../src/lib/ava-store";
import { initialMemory } from "../src/lib/ava-supervisor";
import { approvedProject } from "../src/lib/studio-live/project";
import { seedPhase7Session } from "./identity-phase7-helpers";

async function grantConsent(sessionId: string) {
  await sql("update sessions set semantic_consent=true, semantic_consent_revision=1 where id=$1", [sessionId]);
  await ensureState(sessionId, initialMemory());
  await setGrant(sessionId, 1, false, true, null,true,(await runtimeAvaConsentScopes()).providerScope);
}

const origin = "https://imprint-test.invalid";

async function liveCall(method: "GET" | "POST", path: string, body?: unknown, cookie = "") {
  const request = new Request(origin + "/api/" + path, {
    method,
    headers: {
      "content-type": "application/json",
      "sec-fetch-site": "same-origin",
      "x-real-ip": "203.0.113.42",
      ...(cookie ? { cookie } : {}),
    },
    ...(method === "POST" ? { body: JSON.stringify(body ?? {}) } : {}),
  });
  return livePost(request, { params: Promise.resolve({ path: path.split("/") }) });
}

async function identityCall(method: "GET" | "POST", path: string, cookie = "") {
  const request = new Request(origin + "/api/identity/" + path, {
    method,
    headers: {
      "content-type": "application/json",
      "sec-fetch-site": "same-origin",
      "x-real-ip": "203.0.113.42",
      ...(cookie ? { cookie } : {}),
    },
  });
  return (method === "GET" ? identityGet : identityPost)(request, { params: Promise.resolve({ path: path.split("/") }) });
}

function cookieOf(response: Response) {
  const value = response.headers.get("set-cookie");
  assert.ok(value);
  return value.split(";")[0];
}

test("Flag-off identity handoff endpoints return 404 and live session routes stay intact", async () => {
  await resetLocalDbForTests();
  const previous = process.env.IMPRINT_ENABLE_IDENTITY_SYSTEM;
  delete process.env.IMPRINT_ENABLE_IDENTITY_SYSTEM;
  try {
    assert.equal((await identityCall("GET", "handoff")).status, 404);
    assert.equal((await identityCall("GET", "admin/session-1/handoff")).status, 404);
    const live = await liveCall("POST", "sessions", { name: "Phase 7 flag off", mode: "write" });
    assert.equal(live.status, 200);
  } finally {
    if (previous === undefined) delete process.env.IMPRINT_ENABLE_IDENTITY_SYSTEM;
    else process.env.IMPRINT_ENABLE_IDENTITY_SYSTEM = previous;
  }
});

test("Customer and admin handoff endpoints require auth and return studio-handoff/v1 when ready", async () => {
  await resetLocalDbForTests();
  process.env.IMPRINT_ENABLE_IDENTITY_SYSTEM = "1";
  process.env.IMPRINT_ADMIN_KEY = randomBytes(32).toString("hex");
  try {
    const start = await liveCall("POST", "sessions", { name: "Phase 7 handoff", mode: "write" });
    assert.equal(start.status, 200);
    const cookie = cookieOf(start);
    const created = await start.json();
    const sessionId = created.view.id as string;
    await grantConsent(sessionId);
    const {store} = await seedPhase7Session(sessionId, "early", true);
    const before = await store.readState();
    const keys = await store.listIdentityKeys();
    const initialLock = approvedProject(before, sessionId).lock;

    assert.equal((await identityCall("GET", "handoff")).status, 401);
    // A link preview, two tabs and a refresh must all read one revision.
    const [handoff, concurrent] = await Promise.all([
      identityCall("GET", "handoff", cookie),
      identityCall("GET", "handoff", cookie),
    ]);
    assert.equal(handoff.status, 200, await handoff.clone().text());
    const body = await handoff.json();
    assert.equal(concurrent.status, 200, await concurrent.clone().text());
    assert.equal(handoff.headers.get("cache-control"), "no-store");
    assert.equal(body.revision, before.revision);
    assert.equal(body.generated_at, body.approvals.customer.at);
    assert.deepEqual(await concurrent.json(), body);
    const refreshed = await identityCall("GET", "handoff", cookie);
    assert.equal(refreshed.status, 200);
    assert.deepEqual(await refreshed.json(), body);
    assert.equal(body.contract_version, "studio-handoff/v1");
    assert.equal(body.brand_dna.approved_name, "Early Club");
    assert.equal(body.provenance.original_artwork, "missing_original_artwork");

    assert.equal((await identityCall("GET", "admin/" + sessionId + "/handoff")).status, 401);
    const login = await liveCall("POST", "admin/login", { key: process.env.IMPRINT_ADMIN_KEY });
    assert.equal(login.status, 200);
    const adminCookie = cookieOf(login);
    const admin = await identityCall("GET", "admin/" + sessionId + "/handoff", adminCookie);
    assert.equal(admin.status, 200, await admin.clone().text());
    const adminBody = await admin.json();
    assert.equal(adminBody.handoff.contract_version, "studio-handoff/v1");
    assert.deepEqual({...adminBody.handoff, revision: before.revision}, body);
    const after = await store.readState();
    assert.deepEqual(after, before);
    assert.deepEqual(await store.listIdentityKeys(), keys);
    assert.deepEqual(approvedProject(after, sessionId).lock, initialLock);
  } finally {
    delete process.env.IMPRINT_ENABLE_IDENTITY_SYSTEM;
  }
});

test("Handoff stays blocked without customer final approval", async () => {
  await resetLocalDbForTests();
  process.env.IMPRINT_ENABLE_IDENTITY_SYSTEM = "1";
  try {
    const start = await liveCall("POST", "sessions", { name: "Phase 7 blocked", mode: "write" });
    const cookie = cookieOf(start);
    const created = await start.json();
    await grantConsent(created.view.id as string);
    const {store, state} = await seedPhase7Session(created.view.id as string, "sidestep", false);
    const blocked = await identityCall("GET", "handoff", cookie);
    assert.equal(blocked.status, 409);
    const body = await blocked.json();
    assert.equal(body.error, "studio_handoff_blocked");
    assert.ok(body.blockers.includes("customer_final_approval_missing"));
    assert.equal((await store.readState()).revision, state.revision);
  } finally {
    delete process.env.IMPRINT_ENABLE_IDENTITY_SYSTEM;
  }
});
