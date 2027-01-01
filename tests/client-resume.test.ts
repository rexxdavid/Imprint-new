import test from "node:test";
import assert from "node:assert/strict";
import { checkPublicResume, savedToken } from "../src/lib/client-resume";

const direct = "imprint-discovery-v146";
const current = direct + ":public-ava";
function store() {
  const map = new Map<string,string>();
  return {
    put(key: string, token: string, linkCode = "") { map.set(key, JSON.stringify({ token, linkCode })); },
    getItem(key: string) { return map.get(key) ?? null; },
    removeItem(key: string) { map.delete(key); }
  };
}

test("A server reset clears both stale public shortcuts even without a tab marker", async () => {
  const s = store();
  const signal = new AbortController().signal;
  const calls: string[] = [];
  for (const key of [current, direct]) {
    s.put(key, "old");
    const result = await checkPublicResume(key, async token => { calls.push(token); return { view: null }; }, signal, s);
    assert.equal(result.token, "");
    assert.equal(s.getItem(key), null);
  }
  assert.deepEqual(calls, ["old", "old"]);
});

test("No lookup for a fresh browser, blocked storage or an invitation in the legacy slot", async () => {
  const s = store();
  const signal = new AbortController().signal;
  const lookup = async () => { throw new Error("Unexpected GET"); };
  const blocked = { getItem() { throw new Error("blocked"); }, removeItem() {} };
  s.put(direct, "invite-only", "AvaLink");
  assert.deepEqual(await checkPublicResume(current, lookup, signal, s), { token: "" });
  assert.deepEqual(await checkPublicResume(direct, lookup, signal, blocked), { token: "" });
  assert.deepEqual(await checkPublicResume(direct, lookup, signal, s), { token: "" });
  assert.equal(savedToken(direct, "AvaLink", s), "invite-only");
});

test("A valid credential returns its view for the exact tab check, without a second GET", async () => {
  const s = store();
  s.put(current, "active");
  const view = { id: "founder", mode: "voice" };
  const calls: string[] = [];
  const result = await checkPublicResume(current, async token => { calls.push(token); return { view }; }, new AbortController().signal, s);
  assert.deepEqual(result, { token: "active", view });
  assert.deepEqual(calls, ["active"]);
  assert.equal(savedToken(current, "", s), "active");
});

test("Failures, malformed JSON and a cancelled lookup cannot erase saved credentials", async () => {
  const s = store();
  s.put(current, "active");
  const controller = new AbortController();
  for (const lookup of [
    async () => { throw new Error("401 or network error"); },
    async () => ({}),
    async () => { controller.abort(); return { view: null }; },
  ]) {
    assert.deepEqual(await checkPublicResume(current, lookup, controller.signal, s), { token: "active", failed: true });
    assert.equal(savedToken(current, "", s), "active");
  }
});

test("A late result cannot open the wrong session or remove a newer tab's shortcut", async () => {
  const s = store();
  for (const view of [null, { id: "old" }]) {
    s.put(current, "old");
    const result = await checkPublicResume(current, async () => {
      s.put(current, "new");
      return { view };
    }, new AbortController().signal, s);
    assert.deepEqual(result, { token: "new", failed: true });
    assert.equal(savedToken(current, "", s), "new");
  }
});
