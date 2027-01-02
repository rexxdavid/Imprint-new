import {runtimeAvaConsentScopes} from "../src/lib/ava-provider-consent";
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { GET as identityGet, POST as identityPost } from "../app/api/identity/[...path]/route";
import { POST as livePost } from "../app/api/[...path]/route";
import { resetLocalDbForTests, sql, transaction } from "../src/lib/db";
import { ensureState, setGrant } from "../src/lib/ava-store";
import { initialMemory } from "../src/lib/ava-supervisor";
import { createIdentityStore } from "../src/lib/identity-engine/store";
import { seedIdentitySession, seedTrackCSession } from "./identity-phase6-helpers";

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

async function identityCall(method: "GET" | "POST", path: string, body?: unknown, cookie = "") {
  const request = new Request(origin + "/api/identity/" + path, {
    method,
    headers: {
      "content-type": "application/json",
      "sec-fetch-site": "same-origin",
      "x-real-ip": "203.0.113.42",
      ...(cookie ? { cookie } : {}),
    },
    ...(method === "POST" ? { body: JSON.stringify(body ?? {}) } : {}),
  });
  return (method === "GET" ? identityGet : identityPost)(request, { params: Promise.resolve({ path: path.split("/") }) });
}

function cookieOf(response: Response) {
  const value = response.headers.get("set-cookie");
  assert.ok(value);
  return value.split(";")[0];
}

async function grantConsent(sessionId:string) {
  await sql("update sessions set semantic_consent=true, semantic_consent_revision=1 where id=$1",[sessionId]);
  await ensureState(sessionId,initialMemory());
  await setGrant(sessionId,1,false,true,null,true,(await runtimeAvaConsentScopes()).providerScope);
}

test("Customer workspace, approval and refinement stay behind the flag and enforce approval guards", async () => {
  await resetLocalDbForTests();
  process.env.IMPRINT_ENABLE_IDENTITY_SYSTEM = "1";
  delete process.env.IMPRINT_ENABLE_IDENTITY_LIVE_SKETCHES;
  try {
    const start = await liveCall("POST", "sessions", { name: "Phase 6 identity", mode: "write" });
    assert.equal(start.status, 200);
    const cookie = cookieOf(start);
    const created = await start.json();
    const sessionId = created.view.id as string;
    const seeded = await seedIdentitySession(sessionId, "early");

    assert.equal((await identityCall("GET","workspace",undefined,cookie)).status,403);
    await grantConsent(sessionId);
    const workspace = await identityCall("GET", "workspace", undefined, cookie);
    assert.equal(workspace.status, 200);
    const view = await workspace.json();
    assert.equal(view.schema, "identity-customer-workspace/v1");
    assert.equal(view.live_sketches_authorised, false);
    assert.equal(view.progress.fabricated, false);
    assert.equal(view.brand.approved_name, "Early Club");
    assert.ok(view.typography.roles.some((role: { family: string }) => /Bricolage|DM Sans/.test(role.family)));
    assert.equal(view.colour.pantone_status, "not_provided");

    const stale = await identityCall("POST", "approve", { kind: "logo_direction", revision: 0 }, cookie);
    assert.equal(stale.status, 409);

    const logo = await identityCall("POST", "approve", { kind: "logo_direction", revision: view.revision }, cookie);
    assert.equal(logo.status, 200, await logo.clone().text());
    const afterLogo = await logo.json();
    assert.equal(afterLogo.approvals.logo_direction, true);

    const system = await identityCall("POST", "approve", { kind: "identity_system", revision: afterLogo.revision }, cookie);
    if (seeded.gate4.technical.status === "pass") {
      assert.equal(system.status, 200, await system.clone().text());
    } else {
      assert.equal(system.status, 409);
    }

    const current = system.status === 200 ? await system.json() : afterLogo;
    const refine = await identityCall("POST", "refine", {
      revision: current.revision,
      engine: "logo",
      element: "letter spacing",
      must_change: "open the counters slightly",
      must_stay_intact: ["approved name spelling", "stacked composition"],
      target_asset_id: "logo-primary",
    }, cookie);
    assert.equal(refine.status, 200, await refine.clone().text());
    const afterRefine = await refine.json();
    assert.equal(afterRefine.refinement.used, 1);

    const second = await identityCall("POST", "refine", {
      revision: afterRefine.revision,
      engine: "typography",
      element: "heading tracking",
      must_change: "tighten heading tracking",
      must_stay_intact: ["declared families"],
    }, cookie);
    assert.equal(second.status, 200, await second.clone().text());
    const afterSecond = await second.json();
    const third = await identityCall("POST", "refine", {
      revision: afterSecond.revision,
      engine: "colour",
      element: "accent",
      must_change: "reduce accent proportion",
      must_stay_intact: ["kept HEX"],
    }, cookie);
    assert.equal(third.status, 409);
    assert.equal((await third.json()).error, "refinement_limit");
  } finally {
    delete process.env.IMPRINT_ENABLE_IDENTITY_SYSTEM;
  }
});

test("Admin inspection, exceptions and Track C sign-off require admin auth and audit actor, reason and time", async () => {
  await resetLocalDbForTests();
  process.env.IMPRINT_ENABLE_IDENTITY_SYSTEM = "1";
  process.env.IMPRINT_ADMIN_KEY = randomBytes(32).toString("hex");
  try {
    const start = await liveCall("POST", "sessions", { name: "Phase 6 admin", mode: "write" });
    const created = await start.json();
    const sessionId = created.view.id as string;
    await seedIdentitySession(sessionId, "sidestep");

    assert.equal((await identityCall("GET", "admin/" + sessionId)).status, 401);
    const login = await liveCall("POST", "admin/login", { key: process.env.IMPRINT_ADMIN_KEY });
    assert.equal(login.status, 200);
    const adminCookie = cookieOf(login);

    assert.equal((await identityCall("GET","admin/"+sessionId,undefined,adminCookie)).status,403);
    await grantConsent(sessionId);
    const inspection = await identityCall("GET", "admin/" + sessionId, undefined, adminCookie);
    assert.equal(inspection.status, 200);
    const view = await inspection.json();
    assert.equal(view.schema, "identity-admin-inspection/v1");
    assert.equal(view.gates.length, 4);
    assert.ok(view.gates.every((gate: { technical: { status: string }; creative: { verdict: string } }) => gate.technical.status && gate.creative.verdict !== "pass"));
    assert.ok(view.registry.rejected.includes("rejected-early-club-checkerboard"));
    assert.equal(view.cost.refinement_max, 2);

    const exception = await identityCall("POST", "admin/" + sessionId + "/exception", {
      revision: view.revision,
      kind: "raster_only_keep_logo",
      actor: "David",
      reason: "Keep logo is raster-only and needs consultant review.",
    }, adminCookie);
    assert.equal(exception.status, 200, await exception.clone().text());
    const after = await exception.json();
    assert.equal(after.exceptions[0].actor, "David");
    assert.ok(after.exceptions[0].at);
    assert.match(after.exceptions[0].reason, /raster-only/);

    const trackSession = "phase6-trackc-" + Date.now();
    await sql("insert into sessions(id, resume_token_hash) values ($1,$2)", [trackSession, "hash-" + trackSession]);
    await grantConsent(trackSession);
    const track = await seedTrackCSession(trackSession);
    const trackView = await identityCall("GET", "admin/" + trackSession, undefined, adminCookie);
    assert.equal(trackView.status, 200);
    const trackBody = await trackView.json();
    assert.equal(trackBody.track_c.required, true);
    const signed = await identityCall("POST", "admin/" + trackSession + "/track-c", {
      revision: track.state.revision,
      actor: "David",
      reason: "Inspected Track C nodes and accepted the draft.",
      approved: true,
    }, adminCookie);
    assert.equal(signed.status, 200, await signed.clone().text());
    const signedBody = await signed.json();
    assert.equal(signedBody.track_c.inspection.approved, true);
    assert.equal(signedBody.track_c.inspection.by, "David");
    const store = createIdentityStore(trackSession, { sql, transaction });
    const stored = await store.readState();
    assert.equal(stored.reconstruction?.human_inspection?.by, "David");
    void track;
  } finally {
    delete process.env.IMPRINT_ENABLE_IDENTITY_SYSTEM;
  }
});
