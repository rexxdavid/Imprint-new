import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { INTRO_RIDGES, INTRO_EXIT_MS, INTRO_HOLD_MS, INTRO_SEEN_KEY, DISCOVERY_ENTRY_LABEL, nextIntroPhase } from "../src/lib/client-intro";

test("E398 introduction has a bounded sphere to wordmark transition, then stays ready", () => {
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
test("The fingerprint has nine unique ridges and docks on the approved frame", () => {
  assert.equal(INTRO_RIDGES.length, 9);
  assert.equal(new Set(INTRO_RIDGES).size, 9);
  assert.ok(INTRO_RIDGES.every(path => /^M[0-9 MC]+$/.test(path)));
  assert.equal(INTRO_HOLD_MS + INTRO_EXIT_MS, 4560);
});
test("E398 first numbered screen is Brand discovery and animation storage is separate", () => {
  assert.equal(DISCOVERY_ENTRY_LABEL, "01 / Brand discovery");
  assert.notEqual(INTRO_SEEN_KEY, "imprint-discovery-v146");
  assert.ok(!INTRO_SEEN_KEY.includes("invite:"));
});
test("E398 presentation module cannot create sessions, consume invitations or invoke providers", () => {
  const source = readFileSync("components/ClientIntro.tsx", "utf8") + readFileSync("components/client-opening.ts", "utf8");
  assert.doesNotMatch(source, /fetch\(|\/api\/|getUserMedia|playSpoken|localStorage|Math\.random/);
  assert.match(source, /inert=\{phase !== "ready"\}/);
  assert.match(source, /prefers-reduced-motion/);
  assert.match(source, /cancelAnimationFrame\(frame\)/);
  assert.match(source, /observe\.disconnect\(\)/);
  assert.match(source, /removeEventListener\("change", changed\)/);
});
test("E399 discovery has no side panel and Get started remains required with saved credentials", () => {
  const source = readFileSync("components/Interview.tsx", "utf8");
  assert.match(source, /className="client-welcome client-entry-layout"/);
  assert.doesNotMatch(source, /client-entry-layout interview-enter/);
  assert.match(source, /if\(startLock\.current \|\| checkingResume \|\| \(linkCode && token\)\) return/);
  assert.doesNotMatch(source, /if \(matchedToken\) setDiscoveryStarted\(true\)/);
  assert.doesNotMatch(source, /className="client-welcome-hero client-entry-hero"/);
  assert.match(source, /onStart=\{enterDiscovery\}/);
});
