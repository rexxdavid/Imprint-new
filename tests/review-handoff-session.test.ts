import test from "node:test";
import assert from "node:assert/strict";
import {resetLocalDbForTests} from "../src/lib/db";
import {createSession, saveStatus, saveAnswer, exportForToken, adminSession} from "../src/lib/sessions";
import type {ReviewHandoff} from "../src/lib/review-handoff";

test("E396 both authenticated export paths carry the same source-bound handoff", async () => {
  await resetLocalDbForTests();
  const created = await createSession({name: "Synthetic review fixture", email: "", mode: "write"});
  assert.ok(created?.view);
  await saveStatus(created.token, {startingFromScratch: true}, true);
  await saveAnswer(created.token, {text: "We plan a small candle shop for local homes.", source: "typed"});
  const client = await exportForToken(created.token);
  const admin = await adminSession(created.view.id);
  assert.ok(client && admin);
  const packet = client.record.discovery_review_handoff as ReviewHandoff;
  assert.equal(packet.schema, "imprint.review-handoff.v1");
  assert.equal(packet.sessionId, created.view.id);
  assert.equal(packet.revision, (admin.record.discovery_review_handoff as ReviewHandoff).revision);
  assert.equal(packet.productionAllowed, false);
  assert.ok(client.text.includes(packet.revision));
  assert.equal(await exportForToken("invalid-session-token"), null);
});
