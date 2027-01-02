import test from "node:test";
import assert from "node:assert/strict";
import { initialMemory, type AvaMemory } from "../src/lib/ava-supervisor";
import { fresh, blank } from "../src/lib/naming-state";
import type { NamingRound } from "../src/lib/naming-types";
import { resetLocalDbForTests, sql, transaction } from "../src/lib/db";
import { identitySystemEnabled } from "../src/lib/identity-engine/flag";
import {
  completePart9Discovery,
  nextPart9Question,
  planPart9Discovery,
  recordPart9Answer,
  visualLanguageFromDiscovery,
} from "../src/lib/identity-engine/part9-discovery";
import { persistPhase2Records } from "../src/lib/identity-engine/phase2-persist";
import { createIdentityStore, freshIdentityState } from "../src/lib/identity-engine/store";
import { add } from "./naming-fixtures";

const ON = { IMPRINT_ENABLE_IDENTITY_SYSTEM: "1" };

function bakery(): AvaMemory {
  const memory: AvaMemory = { ...initialMemory(), startingFromScratch: true, done: true, focus: "", question: "" };
  add(memory, "brand", "confirmed", "We run a bakery by the ferry pier.");
  add(memory, "offer", "confirmed", "Fresh bread each morning.");
  add(memory, "audience", "confirmed", "Ferry commuters.");
  add(memory, "personality", "confirmed", "Warm and practical.");
  add(memory, "feeling", "confirmed", "Looked after.");
  add(memory, "channels", "confirmed", "The shop counter and wholesale bags.");
  return memory;
}

function keptEarlyClub(): AvaMemory {
  const memory = bakery();
  memory.startingFromScratch = false;
  memory.materials = {
    stage: "established",
    business: "Early Club",
    keep: "Keep the brand name, the wordmark and the colours.",
    change: "Avoid clipart coffee cups.",
    references: [{ url: "https://example.com/quiet-packaging", admire: "Quiet packaging craft", avoid: "No sunrise icons" }],
    assets: [
      { kind: "name", note: "Early Club", disposition: "keep" },
      { kind: "logo", note: "Current wordmark", disposition: "keep" },
      { kind: "colours", note: "Warm brown and cream", disposition: "keep" },
      { kind: "typography", note: "Existing wordmark lettering", disposition: "refine" },
    ],
    uploads: [],
  };
  return memory;
}

function namingWithFinalist() {
  const state = fresh();
  const round = {
    run: "run-1", mode: "open", language: "", scope: blank(), evidence: [], sources: [],
    plan: { hero: { subject: "bakery", title: "What's in", emphasis: "the bag?", art: "bread", palette: "forest", scenario: "Choose a loaf." }, insight: "Morning", crossover: "Early", groups: ["First"] },
    ideas: [{ name: "Ferry Loaf", say: "ferry loaf", meaning: "Meaning", story: "Story", why: "Why", line: "Line", quote: "Quote", risk: "Risk" }],
    saved: [0], ratings: {}, rejected: [],
  } as unknown as NamingRound;
  state.rounds.open = round;
  state.finalist = { mode: "open", index: 0 };
  return state;
}

test("Part 9 stays behind the default-off Identity flag", () => {
  assert.equal(identitySystemEnabled({}), false);
  assert.throws(() => planPart9Discovery({ memory: bakery(), naming: namingWithFinalist() }), /identity_system_disabled/);
});

test("New Naming Engine names still run Part 9 and skip facts already in DNA", () => {
  const plan = planPart9Discovery({ memory: bakery(), naming: namingWithFinalist(), env: ON });
  assert.equal(plan.approved_name, "Ferry Loaf");
  assert.equal(plan.name_source, "naming_finalist");
  assert.equal(plan.record.answers.visual_world.status, "already_known_from_dna");
  assert.match(plan.record.answers.visual_world.skip_reason ?? "", /personality/i);
  assert.equal(plan.record.answers.visual_world.source_ref, "dna:personality+feeling");
  assert.ok(plan.questions_to_ask.some((item) => item.id === "logo_type"));
  assert.ok(plan.questions_to_ask.some((item) => item.id === "absolute_nos"));
  assert.ok(!plan.questions_to_ask.some((item) => item.id === "visual_world"));
  assert.ok(plan.record.inferred_applications.length);
  assert.equal(plan.record.visual_language_inputs.supporting_graphics_optional, true);
});

test("Kept existing names skip Keep/Refine intake questions and record provenance", () => {
  const plan = planPart9Discovery({ memory: keptEarlyClub(), env: ON });
  assert.equal(plan.approved_name, "Early Club");
  assert.equal(plan.name_source, "kept_existing_name");
  for (const id of ["visual_world", "logo_type", "colour_preferences", "typography_style", "references", "absolute_nos"] as const) {
    assert.equal(plan.record.answers[id].status, "already_known_from_dna", id);
    assert.ok(plan.record.answers[id].skip_reason, id);
    assert.ok(plan.record.answers[id].source_ref, id);
  }
  assert.equal(plan.questions_to_ask.length, 0);
  assert.ok(plan.record.asset_decisions.some((item) => item.asset === "logo" && item.disposition === "keep"));
  assert.ok(plan.record.asset_decisions.some((item) => item.asset === "typography" && item.disposition === "refine"));
  assert.ok(plan.record.customer_nos.some((item) => /coffee cups/i.test(item) || /sunrise/i.test(item)));
  assert.equal(plan.record.reference_inspirations[0]?.admire, "Quiet packaging craft");
  const language = visualLanguageFromDiscovery(completePart9Discovery(plan.record, { env: ON }));
  assert.equal(language.supporting_graphic_devices.optional, true);
  assert.ok(language.prohibited_decorative_elements.length);
});

test("Ava asks only needed Part 9 questions and stores answers as inputs", () => {
  const plan = planPart9Discovery({ memory: bakery(), naming: namingWithFinalist(), env: ON });
  let record = plan.record;
  const first = nextPart9Question(plan, record);
  assert.ok(first);
  record = recordPart9Answer(record, first!.id, first!.id === "logo_type" ? "wordmark" : "warm craft", { env: ON });
  record = recordPart9Answer(record, "colour_preferences", { note: "warm brown" }, { env: ON });
  record = recordPart9Answer(record, "typography_style", "expressive", { env: ON });
  record = recordPart9Answer(record, "references", [], { env: ON, skipped_optional: true });
  record = recordPart9Answer(record, "absolute_nos", ["no swoosh arrows"], { env: ON });
  const done = completePart9Discovery(record, { env: ON });
  assert.equal(done.answers.logo_type.status, "answered");
  assert.equal(done.answers.references.status, "skipped_optional");
  assert.ok(done.customer_nos.includes("no swoosh arrows"));
  assert.throws(() => recordPart9Answer(plan.record, "visual_world", "something else", { env: ON }), /already_known_from_dna/);
});

test("Part 9 discovery persists in identity:v1 snapshots without touching Ava or Naming keys", async () => {
  await resetLocalDbForTests();
  await sql("insert into sessions(id, resume_token_hash) values ($1,$2)", ["part9-session", "hash-part9"]);
  await sql(
    `insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload) values
     ($1,'ava:v1:state',1,'{"revision":4}'::jsonb),
     ($1,'naming:v1:studio',3,'{"revision":2,"finalist":null}'::jsonb)`,
    ["part9-session"],
  );
  const store = createIdentityStore("part9-session", { sql, transaction });
  const plan = planPart9Discovery({ memory: keptEarlyClub(), env: ON });
  const stored = await persistPhase2Records({
    store,
    expectedRevision: 0,
    state: freshIdentityState(),
    discovery: completePart9Discovery(plan.record, { env: ON }),
  });
  assert.equal(stored.revision, 1);
  assert.equal(stored.visual_discovery?.approved_name, "Early Club");
  const snap = await store.getSnapshot("discovery", stored.visual_discovery!.record.version);
  assert.ok(snap);
  const ava = await sql<{ payload: { revision: number } }>(
    "select payload from discovery_assessment_groups where session_id=$1 and evidence_key='ava:v1:state'",
    ["part9-session"],
  );
  const naming = await sql<{ payload: { revision: number } }>(
    "select payload from discovery_assessment_groups where session_id=$1 and evidence_key='naming:v1:studio'",
    ["part9-session"],
  );
  assert.equal(ava[0].payload.revision, 4);
  assert.equal(naming[0].payload.revision, 2);
});
