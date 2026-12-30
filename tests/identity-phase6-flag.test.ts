import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { GET, POST } from "../app/api/identity/[...path]/route";
import { GET as liveGet } from "../app/api/[...path]/route";
import { identitySystemEnabled } from "../src/lib/identity-engine/flag";
import { handleIdentityApi } from "../src/lib/identity-engine/identity-api";
import { resetLocalDbForTests } from "../src/lib/db";

const origin = "https://imprint-test.invalid";

async function identityCall(method: "GET" | "POST", path: string, body?: unknown) {
  const request = new Request(origin + "/api/identity/" + path, {
    method,
    headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
    ...(method === "POST" ? { body: JSON.stringify(body ?? {}) } : {}),
  });
  return (method === "GET" ? GET : POST)(request, { params: Promise.resolve({ path: path.split("/") }) });
}

test("Identity endpoints stay 404 while IMPRINT_ENABLE_IDENTITY_SYSTEM is off", async () => {
  await resetLocalDbForTests();
  const previous = process.env.IMPRINT_ENABLE_IDENTITY_SYSTEM;
  delete process.env.IMPRINT_ENABLE_IDENTITY_SYSTEM;
  try {
    assert.equal(identitySystemEnabled({}), false);
    for (const path of ["workspace", "handoff", "approve", "refine", "generate", "admin/session-1", "admin/session-1/handoff", "admin/session-1/exception", "admin/session-1/track-c"]) {
      const method = path === "workspace" || path === "handoff" || path === "admin/session-1" || path === "admin/session-1/handoff" ? "GET" : "POST";
      const response = await identityCall(method, path, { revision: 0 });
      assert.equal(response.status, 404, path);
    }
    const live = await liveGet(new Request(origin + "/api/sessions/current", { headers: { "sec-fetch-site": "same-origin" } }), { params: Promise.resolve({ path: ["sessions", "current"] }) });
    assert.equal(live.status, 401);
  } finally {
    if (previous === undefined) delete process.env.IMPRINT_ENABLE_IDENTITY_SYSTEM;
    else process.env.IMPRINT_ENABLE_IDENTITY_SYSTEM = previous;
  }
});

test("Live generation stays hidden unless both identity flags are 1, and Phase 6 still refuses it", async () => {
  const off = await handleIdentityApi(new Request(origin + "/api/identity/generate", { method: "POST", headers: { "sec-fetch-site": "same-origin" } }), ["generate"], { IMPRINT_ENABLE_IDENTITY_SYSTEM: "1" });
  assert.equal(off.status, 404);
  const both = await handleIdentityApi(new Request(origin + "/api/identity/generate", { method: "POST", headers: { "sec-fetch-site": "same-origin" } }), ["generate"], {
    IMPRINT_ENABLE_IDENTITY_SYSTEM: "1",
    IMPRINT_ENABLE_IDENTITY_LIVE_SKETCHES: "1",
  });
  assert.equal(both.status, 403);
  assert.equal((await both.json()).error, "live_generation_not_authorised_in_phase6");
});

test("Ava and Naming explain the default path without promising unavailable Identity features", async () => {
  const naming = await readFile("components/naming/NamingStudio.tsx", "utf8");
  assert.doesNotMatch(naming, /Coming soon/i);
  assert.match(naming, /Logo, typography and colour/);
  assert.match(naming, /This preview covers naming only/);
  assert.match(naming, /This naming review is read-only/);
  const ava = await readFile("components/AvaConsultation.tsx", "utf8");
  assert.doesNotMatch(ava, /identity-engine|IdentityWorkspace|IdentityComingSoonGate/);
  const route = await readFile("app/api/[...path]/route.ts", "utf8");
  assert.doesNotMatch(route, /identity-engine/);
  const namingApi = await readFile("src/lib/naming-api.ts", "utf8");
  assert.doesNotMatch(namingApi, /identity-engine/);
});
