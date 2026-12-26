import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { IDENTITY_FLAG, identitySystemEnabled, requireIdentitySystem } from "../src/lib/identity-engine/flag";

test("Identity System flag defaults to disabled and only '1' enables it", () => {
  assert.equal(IDENTITY_FLAG, "IMPRINT_ENABLE_IDENTITY_SYSTEM");
  assert.equal(identitySystemEnabled({}), false);
  assert.equal(identitySystemEnabled({ IMPRINT_ENABLE_IDENTITY_SYSTEM: "0" }), false);
  assert.equal(identitySystemEnabled({ IMPRINT_ENABLE_IDENTITY_SYSTEM: "" }), false);
  assert.equal(identitySystemEnabled({ IMPRINT_ENABLE_IDENTITY_SYSTEM: "true" }), false);
  assert.equal(identitySystemEnabled({ IMPRINT_ENABLE_IDENTITY_SYSTEM: "1" }), true);
  assert.throws(() => requireIdentitySystem({}), /identity_system_disabled/);
  requireIdentitySystem({ IMPRINT_ENABLE_IDENTITY_SYSTEM: "1" });
});

test("Live Ava and Naming routes do not import the Identity System", async () => {
  const files = [
    "app/api/[...path]/route.ts",
    "src/lib/ava-api.ts",
    "src/lib/naming-api.ts",
    "src/lib/naming-state.ts",
    "src/lib/sessions.ts",
  ];
  for (const file of files) {
    const source = await readFile(file, "utf8");
    assert.doesNotMatch(source, /identity-engine/);
    assert.doesNotMatch(source, /IMPRINT_ENABLE_IDENTITY_SYSTEM/);
  }
});
