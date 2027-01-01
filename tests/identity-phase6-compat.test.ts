import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { namingEntry } from "../src/lib/naming-access";
import { fresh, namingInputs } from "../src/lib/naming-state";
import { identitySystemEnabled } from "../src/lib/identity-engine/flag";
import { fixture } from "./naming-fixtures";

test("Ava and Naming customer paths stay unchanged while Phase 6 Identity remains default-off", async () => {
  assert.equal(identitySystemEnabled({}), false);
  const { memory } = fixture();
  const before = structuredClone(memory);
  assert.ok(["requested", "optional", "closed"].includes(namingEntry(memory)));
  assert.ok(namingInputs(memory).evidence.length);
  assert.equal(fresh().revision, 0);
  assert.deepEqual(memory, before);
  const files = ["app/api/[...path]/route.ts", "src/lib/ava-api.ts", "src/lib/naming-api.ts", "src/lib/sessions.ts", "components/AvaConsultation.tsx"];
  for (const file of files) {
    const source = await readFile(file, "utf8");
    assert.doesNotMatch(source, /identity-engine/);
    assert.doesNotMatch(source, /identity-api|IdentityWorkspace|phase6-persist/);
  }
  const naming = await readFile("components/naming/NamingStudio.tsx", "utf8");
  assert.doesNotMatch(naming, /Coming soon/i);
  assert.doesNotMatch(await readFile("components/AvaConsultation.tsx", "utf8"), /Coming soon/i);
  assert.match(naming, /This preview covers naming only/);
  assert.match(naming, /This naming review is read-only/);
  assert.match(naming, /Identity details aren’t shown in this view/);
});
