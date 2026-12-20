import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { INTRO_BUBBLES, INTRO_EXIT_MS, INTRO_HOLD_MS, INTRO_SEEN_KEY, DISCOVERY_ENTRY_LABEL, nextIntroPhase } from "../src/lib/client-intro";

test("E398 introduction has a bounded hold and bubble exit, then stays ready", () => {
  assert.equal(nextIntroPhase("intro", "hold-finished"), "dissolving");
  assert.equal(nextIntroPhase("dissolving", "exit-finished"), "ready");
  assert.equal(nextIntroPhase("ready", "hold-finished"), "ready");
  assert.equal(nextIntroPhase("ready", "exit-finished"), "ready");
  assert.ok(INTRO_HOLD_MS + INTRO_EXIT_MS < 5000);
});
test("E398 skip is available from every introduction state", () => {
  for (const state of ["intro", "dissolving", "ready"] as const) assert.equal(nextIntroPhase(state, "skip"), "ready");
});
test("E398 stray completion events cannot restart or skip the intended sequence", () => {
  assert.equal(nextIntroPhase("intro", "exit-finished"), "intro");
  assert.equal(nextIntroPhase("dissolving", "hold-finished"), "dissolving");
});
test("E398 bubbles are deterministic, unique and finish before the veil is removed", () => {
  assert.equal(INTRO_BUBBLES.length, 48);
  assert.equal(new Set(INTRO_BUBBLES.map(b => b.id)).size, 48);
  assert.ok(INTRO_BUBBLES.every(b => Number.isInteger(b.delay) && b.delay >= 0 && b.delay + 860 <= INTRO_EXIT_MS));
});
test("E398 first numbered screen is Brand discovery and animation storage is separate", () => {
  assert.equal(DISCOVERY_ENTRY_LABEL, "01 / Brand discovery");
  assert.notEqual(INTRO_SEEN_KEY, "imprint-discovery-v146");
  assert.ok(!INTRO_SEEN_KEY.includes("invite:"));
});
test("E398 presentation module cannot create sessions, consume invitations or invoke providers", () => {
  const source = readFileSync("components/ClientIntro.tsx", "utf8");
  assert.doesNotMatch(source, /fetch\(|\/api\/|getUserMedia|playSpoken|localStorage|Math\.random/);
  assert.match(source, /inert=\{phase !== "ready"\}/);
  assert.match(source, /prefers-reduced-motion/);
  assert.match(source, /clearTimeout\(timer\)/);
  assert.match(source, /removeEventListener\("change", changed\)/);
});
test("E399 discovery has no side panel and Get started remains required with saved credentials", () => {
  const source = readFileSync("components/Interview.tsx", "utf8");
  assert.match(source, /className="client-welcome client-entry-layout"/);
  assert.doesNotMatch(source, /client-entry-layout interview-enter/);
  assert.match(source, /if\(startLock\.current \|\| checkingResume \|\| \(linkCode && token\)\) return/);
  assert.doesNotMatch(source, /if \(matchedToken\) setDiscoveryStarted\(true\)/);
  assert.doesNotMatch(source, /className="client-welcome-hero client-entry-hero"/);
  assert.match(source, /onStart=\{\(\) => setDiscoveryStarted\(true\)\}/);
});
