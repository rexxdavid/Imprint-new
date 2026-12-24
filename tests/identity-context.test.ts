import test from "node:test";
import assert from "node:assert/strict";
import { initialMemory, type AvaMemory } from "../src/lib/ava-supervisor";
import { fresh } from "../src/lib/naming-state";
import { buildSharedIdentityContext, resolveApprovedName } from "../src/lib/identity-engine/context";
import { add } from "./naming-fixtures";
import type { NamingRound } from "../src/lib/naming-types";
import { blank } from "../src/lib/naming-state";

function bakery(): AvaMemory {
  const memory: AvaMemory = { ...initialMemory(), startingFromScratch: true, done: true, focus: "", question: "" };
  add(memory, "brand", "confirmed", "We run a bakery by the ferry pier.");
  add(memory, "offer", "confirmed", "Fresh bread each morning.");
  add(memory, "audience", "confirmed", "Ferry commuters.");
  add(memory, "personality", "confirmed", "Warm and practical.");
  add(memory, "values", "confirmed", "Honesty and care.");
  return memory;
}

function keptNameMemory(): AvaMemory {
  const memory = bakery();
  memory.startingFromScratch = false;
  memory.materials = {
    stage: "established",
    business: "Early Club",
    keep: "Keep the brand name and the wordmark.",
    change: "",
    references: [],
    assets: [
      { kind: "name", note: "Early Club", disposition: "keep" },
      { kind: "logo", note: "Current wordmark", disposition: "keep" },
    ],
    uploads: [],
  };
  return memory;
}

function namingWithFinalist() {
  const state = fresh();
  const round = {
    run: "run-1", mode: "open", language: "", scope: blank(), evidence: [], sources: [],
    plan: { hero: { subject: "bakery", title: "What’s in", emphasis: "the bag?", art: "bread", palette: "forest", scenario: "Choose a loaf." }, insight: "Morning", crossover: "Early", groups: ["First"] },
    ideas: [{ name: "Ferry Loaf", say: "ferry loaf", meaning: "Meaning", story: "Story", why: "Why", line: "Line", quote: "Quote", risk: "Risk" }],
    saved: [0], ratings: {}, rejected: [],
  } as unknown as NamingRound;
  state.rounds.open = round;
  state.finalist = { mode: "open", index: 0 };
  return state;
}

test("Shared Identity Context is versioned and pulls DNA plus a naming finalist", () => {
  const first = buildSharedIdentityContext({
    session_id: "session-a",
    memory: bakery(),
    naming: namingWithFinalist(),
  });
  assert.equal(first.context.schema, "shared-identity-context/v1");
  assert.equal(first.context.context.version, 1);
  assert.equal(first.context.approved_name.value, "Ferry Loaf");
  assert.equal(first.name_profile.name_source, "naming_finalist");
  assert.equal(first.context.audience.value.includes("Ferry commuters"), true);
  assert.ok(first.context.visual_language.supporting_graphic_devices.optional);
  const second = buildSharedIdentityContext({
    session_id: "session-a",
    memory: bakery(),
    naming: namingWithFinalist(),
    previous: first.context,
  });
  assert.equal(second.context.context.version, 2);
  assert.equal(second.context.dna.version, first.context.dna.version);
});

test("Kept existing names resolve without a naming finalist", () => {
  const resolved = resolveApprovedName({ memory: keptNameMemory() });
  assert.deepEqual(resolved, { name: "Early Club", source: "kept_existing_name" });
  const built = buildSharedIdentityContext({ session_id: "session-b", memory: keptNameMemory() });
  assert.equal(built.context.approved_name.value, "Early Club");
  assert.equal(built.name_profile.name_source, "kept_existing_name");
  assert.equal(built.name_profile.name.provenance, "supplied");
  assert.ok(built.context.asset_locks.some((lock) => lock.asset === "name" && lock.disposition === "keep"));
  assert.ok(built.context.asset_locks.some((lock) => lock.asset === "logo" && lock.disposition === "keep"));
});

test("Naming finalist wins over a kept-name fallback when both exist", () => {
  const resolved = resolveApprovedName({ memory: keptNameMemory(), naming: namingWithFinalist() });
  assert.equal(resolved?.source, "naming_finalist");
  assert.equal(resolved?.name, "Ferry Loaf");
});
