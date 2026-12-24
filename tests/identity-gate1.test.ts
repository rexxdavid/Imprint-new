import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { initialMemory, type AvaMemory } from "../src/lib/ava-supervisor";
import { namingEntry } from "../src/lib/naming-access";
import { fresh, namingInputs } from "../src/lib/naming-state";
import { buildSharedIdentityContext } from "../src/lib/identity-engine/context";
import { buildNameIntelligenceProfile } from "../src/lib/identity-engine/name-intelligence";
import { emptyInfluenceTrace } from "../src/lib/identity-engine/influence";
import { completePart9Discovery, planPart9Discovery, recordPart9Answer } from "../src/lib/identity-engine/part9-discovery";
import { createFixtureResearchProvider } from "../src/lib/identity-engine/research-provider";
import { runCreativeResearch } from "../src/lib/identity-engine/research";
import { runSupervisorGate1, gate1SeparatesVerdicts } from "../src/lib/identity-engine/supervisor-gate1";
import { persistPhase2Records } from "../src/lib/identity-engine/phase2-persist";
import { createIdentityStore, freshIdentityState } from "../src/lib/identity-engine/store";
import { identitySystemEnabled } from "../src/lib/identity-engine/flag";
import { resetLocalDbForTests, sql, transaction } from "../src/lib/db";
import type { CreativeResearchDossier, InterpretedNameFields } from "../src/lib/identity-engine/types";
import { add, fixture } from "./naming-fixtures";

const ON = { IMPRINT_ENABLE_IDENTITY_SYSTEM: "1" };

const earlyClub: InterpretedNameFields = {
  provenance: "interpreted",
  d01: { literal: ["early", "club"], implied: ["beginnings", "belonging"] },
  d03: ["warmth", "familiarity", "energy"],
  d06: ["morning ritual", "shared table"],
  d07: ["a community of early risers"],
  d08: ["cafe wordmarks"],
  d09: ["the club as a time of day, not a nightlife venue"],
  d10: [
    { trap: "sunrise", why: "Literal illustration of Early" },
    { trap: "clock", why: "Literal illustration of Early" },
    { trap: "coffee cup", why: "Category cliché rather than the name's meaning" },
  ],
  d11: { typography: ["expressive stacked wordmark"], colour: ["warm comforting tones"], art_direction: ["morning ritual"] },
  d12: ["packaging", "photography"],
  conceptual_territories: [{ id: "belonging", territory: "belonging", derived_from: ["d01"], why_rich: "Club implies shared experience" }],
};

function keptEarlyClub(): AvaMemory {
  const memory: AvaMemory = { ...initialMemory(), startingFromScratch: false, done: true, focus: "", question: "" };
  add(memory, "brand", "confirmed", "Early Club");
  add(memory, "offer", "confirmed", "A neighbourhood bakery for early risers.");
  add(memory, "audience", "confirmed", "Early risers nearby.");
  add(memory, "personality", "confirmed", "Warm and expressive.");
  add(memory, "feeling", "confirmed", "Belonging.");
  memory.materials = {
    stage: "established",
    business: "Early Club",
    keep: "Keep the brand name and the wordmark.",
    change: "Avoid clipart coffee cups.",
    references: [{ url: "https://example.com/quiet-packaging", admire: "Quiet packaging craft", avoid: "No sunrise icons" }],
    assets: [
      { kind: "name", note: "Early Club", disposition: "keep" },
      { kind: "logo", note: "Current wordmark", disposition: "keep" },
    ],
    uploads: [],
  };
  return memory;
}

const fixtures = {
  "*": [
    { url: "https://hearthgrain.example/brand", title: "Hearth & Grain", description: "Neighbourhood bakery wordmark with warm craft colours and a coffee cup icon." },
    { url: "https://dawnloaf.example/about", title: "Dawn Loaf", description: "Cafe identity using a sunrise mark and chalkboard menus." },
  ],
  outside: [
    { url: "https://quiettype.example/studio", title: "Quiet Type Studio", description: "Editorial fashion identity using restrained typography rather than extra icons." },
  ],
};

async function grounded() {
  const memory = keptEarlyClub();
  const built = buildSharedIdentityContext({
    session_id: "gate1-session",
    memory,
    interpreted: earlyClub,
  });
  const plan = planPart9Discovery({ memory, env: ON });
  let discovery = plan.record;
  for (const question of plan.questions_to_ask) {
    discovery = recordPart9Answer(discovery, question.id, question.id === "colour_preferences" ? { note: "warm brown and cream" } : "kept from conversation", { env: ON });
  }
  discovery = completePart9Discovery(discovery, { env: ON });
  const research = await runCreativeResearch({
    profile: built.name_profile,
    dna: { industry: "bakery", audience: "early risers nearby", personality: ["warm", "expressive"] },
    discovery,
    provider: createFixtureResearchProvider(fixtures),
    env: ON,
  });
  return { memory, context: built.context, profile: built.name_profile, discovery, research };
}

test("Gate 1 stays default-off and live Ava or Naming routes still ignore Identity", async () => {
  assert.equal(identitySystemEnabled({}), false);
  const ready = await grounded();
  assert.throws(() => runSupervisorGate1({
    context: ready.context,
    profile: ready.profile,
    discovery: ready.discovery,
    research: ready.research,
  }), /identity_system_disabled/);
  const files = ["app/api/[...path]/route.ts", "src/lib/ava-api.ts", "src/lib/naming-api.ts", "src/lib/sessions.ts"];
  for (const file of files) {
    const source = await readFile(file, "utf8");
    assert.doesNotMatch(source, /identity-engine/);
    assert.doesNotMatch(source, /part9-discovery|supervisor-gate1|creative-research/);
  }
});

test("Gate 1 passes strong divergent grounded territories and keeps verdicts separate", async () => {
  const ready = await grounded();
  const report = runSupervisorGate1({ ...ready, env: ON });
  assert.equal(gate1SeparatesVerdicts(report), true);
  assert.equal(report.technical.status, "pass");
  assert.equal(report.creative.verdict, "strong");
  assert.equal(report.supervisor.decision, "pass");
  assert.ok(!report.defects.some((item) => item.severity === "blocking"));
});

test("Gate 1 blocks literal, cliché and weak territories", async () => {
  const ready = await grounded();
  const literal: CreativeResearchDossier = {
    ...ready.research,
    visual_territories: ready.research.visual_territories.map((territory, index) => index === 0
      ? { ...territory, idea: "Draw a sunrise over the Early Club wordmark", differentiation: "modern and clean" }
      : territory),
  };
  const report = runSupervisorGate1({ ...ready, research: literal, env: ON });
  assert.equal(report.supervisor.decision, "targeted_refinement");
  assert.ok(report.creative.verdict === "off_brand" || report.creative.verdict === "weak");
  assert.ok(report.defects.some((item) => item.severity === "blocking" && /sunrise|cliche|literal|weak/i.test(item.detail + item.id)));

  const repetitive: CreativeResearchDossier = {
    ...ready.research,
    visual_territories: ready.research.visual_territories.map((territory) => ({
      ...territory,
      kind: "typographic",
      idea: "A tidy bakery wordmark",
      differentiation: "nice",
    })),
  };
  const weak = runSupervisorGate1({ ...ready, research: repetitive, env: ON });
  assert.notEqual(weak.supervisor.decision, "pass");
  assert.ok(weak.defects.some((item) => item.id === "insufficient_divergence" || item.id.startsWith("weak_territory")));
});

test("Gate 1 blocks ignored Name Intelligence and incomplete traps unions", async () => {
  const ready = await grounded();
  const ignored = {
    ...ready.research,
    name_influence: emptyInfluenceTrace("research", ready.profile),
  };
  const ignoredReport = runSupervisorGate1({ ...ready, research: ignored, env: ON });
  assert.equal(ignoredReport.supervisor.decision, "targeted_refinement");
  assert.ok(ignoredReport.defects.some((item) => item.id === "ignored_name_intelligence"));

  const missingNos = {
    ...ready.research,
    traps_union: {
      ...ready.research.traps_union,
      customer_nos: [],
      union: ready.research.traps_union.union.filter((item) => !ready.discovery.customer_nos.map((no) => no.toLowerCase()).includes(item.toLowerCase())),
    },
  };
  const trapsReport = runSupervisorGate1({ ...ready, research: missingNos, env: ON });
  assert.equal(trapsReport.technical.status, "fail");
  assert.ok(trapsReport.technical.checks.some((check) => check.id === "traps_union_complete" && !check.passed));
});

test("Gate 1 blocks fabricated sources, stale upstream review and unavailable research", async () => {
  const ready = await grounded();
  const fabricated = {
    ...ready.research,
    competitors: [
      ...ready.research.competitors,
      { name: "Ghost Bakery", url: "https://ghost.example/not-retrieved", conventions_used: [], source: "https://ghost.example/not-retrieved" },
    ],
  };
  const fabricatedReport = runSupervisorGate1({ ...ready, research: fabricated, env: ON });
  assert.equal(fabricatedReport.technical.status, "fail");
  assert.ok(fabricatedReport.defects.some((item) => item.id === "unverified_sources"));

  const stale = runSupervisorGate1({
    ...ready,
    context: {
      ...ready.context,
      stale_decisions: [{ stage: "research", reason: "upstream_changed:brand_dna", status: "needs_review", preserved_asset_ids: [] }],
    },
    env: ON,
  });
  assert.equal(stale.supervisor.decision, "blocked_missing_info");

  const unavailable = await runCreativeResearch({
    profile: ready.profile,
    dna: { industry: "bakery", audience: "early risers nearby" },
    discovery: ready.discovery,
    env: ON,
  });
  const blocked = runSupervisorGate1({ ...ready, research: unavailable, env: ON });
  assert.equal(blocked.supervisor.decision, "blocked_missing_info");
  assert.equal(blocked.technical.status, "fail");
});

test("Existing Ava and Naming sessions remain unchanged while Gate 1 records persist", async () => {
  const { memory } = fixture();
  const before = structuredClone(memory);
  assert.ok(["requested", "optional", "closed"].includes(namingEntry(memory)));
  assert.ok(namingInputs(memory).evidence.length);
  assert.equal(fresh().revision, 0);
  assert.deepEqual(memory, before);

  await resetLocalDbForTests();
  await sql("insert into sessions(id, resume_token_hash) values ($1,$2)", ["gate1-store", "hash-gate1"]);
  const store = createIdentityStore("gate1-store", { sql, transaction });
  const ready = await grounded();
  const report = runSupervisorGate1({ ...ready, env: ON });
  const stored = await persistPhase2Records({
    store,
    expectedRevision: 0,
    state: { ...freshIdentityState(), context: ready.context, name_profile: ready.profile },
    discovery: ready.discovery,
    research: ready.research,
    gate1: report,
  });
  assert.equal(stored.gate1?.supervisor.decision, "pass");
  const snap = await store.getSnapshot("gate1", 1);
  assert.ok(snap);
});
