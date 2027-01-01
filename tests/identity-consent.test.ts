import {runtimeAvaConsentScopes} from "../src/lib/ava-provider-consent";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loginAdmin, signAdminSession } from "../src/lib/auth";
import { ensureState, setGrant, withdraw } from "../src/lib/ava-store";
import { initialMemory } from "../src/lib/ava-supervisor";
import { resetLocalDbForTests, sql } from "../src/lib/db";
import { sha256 } from "../src/lib/http";
import { handleIdentityApi } from "../src/lib/identity-engine/identity-api";
import { seedPhase7Session } from "./identity-phase7-helpers";

test("Identity credentials never substitute for a matching current session and Ava grant", async t => {
  await resetLocalDbForTests();
  const saved = process.env.IMPRINT_ADMIN_KEY;
  const key = process.env.IMPRINT_ADMIN_KEY = randomUUID();
  t.after(async () => {
    if (saved === undefined) delete process.env.IMPRINT_ADMIN_KEY;
    else process.env.IMPRINT_ADMIN_KEY = saved;
    await resetLocalDbForTests();
  });

  const id = randomUUID(), token = randomUUID(), env = { IMPRINT_ENABLE_IDENTITY_SYSTEM: "1" };
  await sql("insert into sessions(id,resume_token_hash,semantic_consent,semantic_consent_revision) values ($1,$2,false,0)",
    [id, sha256(token)]);
  await ensureState(id, initialMemory());
  const { store } = await seedPhase7Session(id, "early", true);
  const original = await store.readState();
  const admin = await loginAdmin(key);
  assert.ok(admin.ok);
  const cookie = "imprint_admin=" + signAdminSession(admin.token);
  const base = "admin/" + id;
  const get = ["workspace", "handoff", "kept/original", "submission", base, base + "/handoff", base + "/submission"];
  const post = ["approve", "refine", "kept", "confirm-name", "submission", base + "/submission", base + "/exception", base + "/track-c"];
  const decision = { kind: "logo_direction", revision: original.revision };
  function request(path: string, method = "GET") {
    return new Request("https://imprint-test.invalid/api/identity/" + path, {
      method, headers: {
        "sec-fetch-site": "same-origin", "content-type": "application/json",
        ...(path.startsWith("admin/") ? {cookie} : {authorization: "Bearer " + token}),
      },
      body: method === "GET" ? undefined : JSON.stringify(decision),
    });
  }
  const call = (path: string, method = "GET") => handleIdentityApi(request(path, method), path.split("/"), env);
  async function denied(label: string) {
    for (const [method, paths] of [["GET", get], ["POST", post]] as const) {
      for (const path of paths) {
        const response = await call(path, method);
        assert.equal(response.status, 403, [label, method, path].join(" "));
        assert.deepEqual(await response.json(), {error: "consent_required"});
      }
    }
    assert.deepEqual(await store.readState(), original);
  }
  await denied("never consented");
  await sql("update sessions set semantic_consent=true, semantic_consent_revision=1 where id=$1", [id]);
  await denied("grant missing");
  await setGrant(id, 1, false, true, null,true,(await runtimeAvaConsentScopes()).providerScope);
  for (const path of ["workspace", "handoff", base, base + "/handoff", base + "/submission"]) {
    assert.equal((await call(path)).status, 200, path);
  }
  assert.equal((await call("kept/original")).status, 409); // still needs an approved retained logo

  // Withdrawal while a body is arriving must win over the prior valid request.
  const pending = request("approve", "POST");
  t.mock.method(pending, "json", async () => {
    await sql("update sessions set semantic_consent=false, semantic_consent_revision=2 where id=$1", [id]);
    return decision;
  });
  assert.equal((await handleIdentityApi(pending, ["approve"], env)).status, 403);
  await denied("withdrawn");
  await sql("update sessions set semantic_consent=true, semantic_consent_revision=3 where id=$1", [id]);
  await denied("previous grant");
  await setGrant(id, 3, false, true, null,true,(await runtimeAvaConsentScopes()).providerScope);
  assert.equal((await call("workspace")).status, 200);
  await withdraw(id, initialMemory());
  await denied("interview grant withdrawn");
});
