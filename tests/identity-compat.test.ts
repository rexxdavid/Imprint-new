import test from "node:test";
import assert from "node:assert/strict";
import { namingEntry } from "../src/lib/naming-access";
import { fresh, namingInputs } from "../src/lib/naming-state";
import { identitySystemEnabled } from "../src/lib/identity-engine/flag";
import { fixture } from "./naming-fixtures";

test("Existing Ava naming entry and Naming state transitions stay unchanged while Identity stays off", () => {
  assert.equal(identitySystemEnabled({}), false);
  const { memory } = fixture();
  const before = structuredClone(memory);
  const entry = namingEntry(memory);
  assert.ok(entry === "requested" || entry === "optional" || entry === "closed");
  const inputs = namingInputs(memory);
  assert.ok(inputs.evidence.length);
  const state = fresh();
  assert.equal(state.revision, 0);
  assert.equal(state.finalist, null);
  assert.deepEqual(memory, before);
});
