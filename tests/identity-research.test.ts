import test from "node:test";
import assert from "node:assert/strict";
import { initialMemory, type AvaMemory } from "../src/lib/ava-supervisor";
import { buildNameIntelligenceProfile } from "../src/lib/identity-engine/name-intelligence";
import { versionRef } from "../src/lib/identity-engine/digest";
import { completePart9Discovery, planPart9Discovery, recordPart9Answer } from "../src/lib/identity-engine/part9-discovery";
import { createDisabledResearchProvider, createFixtureResearchProvider } from "../src/lib/identity-engine/research-provider";
import {
  dossierCitesOnlyRetrievedSources,
  rejectUnverifiedCitations,
  runCreativeResearch,
} from "../src/lib/identity-engine/research";
import { persistPhase2Records } from "../src/lib/identity-engine/phase2-persist";
import { createIdentityStore, freshIdentityState } from "../src/lib/identity-engine/store";
import { resetLocalDbForTests, sql, transaction } from "../src/lib/db";
import type { InterpretedNameFields } from "../src/lib/identity-engine/types";
import { add } from "./naming-fixtures";

const ON = { IMPRINT_ENABLE_IDENTITY_SYSTEM: "1" };

const earlyClub: InterpretedNameFields = {
  provenance: "interpreted",
  d01: { literal: ["early", "club"], implied: ["beginnings", "belonging"] },
  d03: ["warmth", "familiarity", "energy"],
  d06: ["morning ritual", "shared table"],
  d07: ["a community of early risers"],
  d08: ["cafe wordmarks", "sunrise icons"],
  d09: ["the club as a time of day, not a nightlife venue"],
  d10: [
    { trap: "sunrise", why: "Literal illustration of Early" },
    { trap: "clock", why: "Literal illustration of Early" },
    { trap: "coffee cup", why: "Category cliché rather than the name's meaning" },
  ],
  d11: { typography: ["expressive stacked wordmark"], colour: ["warm comforting tones"], art_direction: ["morning ritual, not sunrise icon"] },
  d12: ["packaging", "pattern", "photography"],
  conceptual_territories: [
    { id: "belonging", territory: "belonging", derived_from: ["d01", "d03"], why_rich: "Club implies shared experience" },
  ],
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

function discoveryFor(memory: AvaMemory) {
  const plan = planPart9Discovery({ memory, env: ON });
  let record = plan.record;
  for (const question of plan.questions_to_ask) {
    record = recordPart9Answer(record, question.id, question.id === "colour_preferences" ? { note: "warm brown and cream" } : "kept from conversation", { env: ON });
  }
  return completePart9Discovery(record, { env: ON });
}

function profile() {
  return buildNameIntelligenceProfile({
    name: "Early Club",
    name_source: "kept_existing_name",
    approved_name_ref: versionRef("approved-name", 1, { name: "Early Club" }),
    brand_dna_ref: versionRef("brand-dna", 1, { audience: "early risers" }),
    interpreted: earlyClub,
  });
}

const fixtures = {
  "*": [
    { url: "https://hearthgrain.example/brand", title: "Hearth & Grain", description: "Neighbourhood bakery wordmark with warm craft colours and a coffee cup icon." },
    { url: "https://dawnloaf.example/about", title: "Dawn Loaf", description: "Cafe identity using a sunrise mark and chalkboard menus." },
  ],
  "outside": [
    { url: "https://quiettype.example/studio", title: "Quiet Type Studio", description: "Editorial fashion identity using restrained typography rather than extra icons." },
  ],
};

test("Research stays behind the Identity flag and never uses a live provider by default", async () => {
  const discovery = discoveryFor(keptEarlyClub());
  await assert.rejects(() => runCreativeResearch({
    profile: profile(),
    dna: { industry: "bakery", audience: "early risers", personality: ["warm"] },
    discovery,
  }), /identity_system_disabled/);
  const disabled = createDisabledResearchProvider();
  assert.equal(disabled.live_calls_authorised, false);
  assert.equal(disabled.available(), false);
});

test("Creative Research cites only retrieved sources and builds the traps union", async () => {
  const discovery = discoveryFor(keptEarlyClub());
  const dossier = await runCreativeResearch({
    profile: profile(),
    dna: { industry: "bakery", audience: "early risers nearby", personality: ["warm", "expressive"] },
    discovery,
    provider: createFixtureResearchProvider(fixtures),
    env: ON,
    now: () => "2026-12-24T00:00:00.000Z",
  });
  assert.equal(dossier.schema, "creative-research/v1");
  assert.ok(dossier.research_truthfulness.sources.length);
  assert.ok(dossier.competitors.every((item) => item.url.startsWith("https://") && item.source === item.url));
  assert.equal(dossierCitesOnlyRetrievedSources(dossier), true);
  assert.ok(dossier.traps_union.name_literal_traps.includes("sunrise"));
  assert.ok(dossier.traps_union.customer_nos.some((item) => /coffee cups|sunrise/i.test(item)));
  assert.ok(dossier.traps_union.union.includes("sunrise"));
  assert.ok(dossier.category_cliches.some((item) => item.cliche === "coffee cup" || item.cliche === "sunrise"));
  assert.equal(dossier.name_influence.engine, "research");
  assert.ok(dossier.name_influence.used.some((item) => item.dimension === "d10_literal_traps_to_avoid"));
  assert.ok(dossier.name_influence.used.some((item) => item.dimension === "d05_letterform_opportunities"));
  assert.deepEqual(dossier.visual_territories.map((item) => item.kind).sort(), ["conceptual", "symbolic", "typographic", "unexpected"]);
  assert.equal(dossier.name_source, "kept_existing_name");
});

test("Fabricated or missing-source citations are rejected", async () => {
  const discovery = discoveryFor(keptEarlyClub());
  const dossier = await runCreativeResearch({
    profile: profile(),
    dna: { industry: "bakery", audience: "early risers nearby", personality: ["warm"] },
    discovery,
    provider: createFixtureResearchProvider(fixtures),
    env: ON,
  });
  const tainted = {
    ...dossier,
    competitors: [
      ...dossier.competitors,
      { name: "Invented Rival", url: "https://fabricated.example/not-retrieved", conventions_used: [], source: "https://fabricated.example/not-retrieved" },
      { name: "No Source Bakery", url: "", conventions_used: [], source: "" },
    ],
  };
  const cleaned = rejectUnverifiedCitations(tainted);
  assert.ok(cleaned.rejected.some((item) => /fabricated|No Source|missing/i.test(item) || item.includes("fabricated.example")));
  assert.ok(!cleaned.dossier.competitors.some((item) => item.name === "Invented Rival"));
  assert.ok(!cleaned.dossier.competitors.some((item) => item.name === "No Source Bakery"));
});

test("Unavailable research records explicit gaps and invents no competitors", async () => {
  const discovery = discoveryFor(keptEarlyClub());
  const dossier = await runCreativeResearch({
    profile: profile(),
    dna: { industry: "bakery", audience: "early risers nearby" },
    discovery,
    provider: createDisabledResearchProvider(),
    env: ON,
  });
  assert.equal(dossier.research_truthfulness.unavailable, "research_unavailable");
  assert.equal(dossier.competitors.length, 0);
  assert.equal(dossier.research_truthfulness.sources.length, 0);
  assert.ok(dossier.research_truthfulness.gaps.some((gap) => gap.field === "research"));
  assert.ok(dossier.traps_union.name_literal_traps.includes("coffee cup"));
});

test("Research dossier persists under identity:v1 snapshot keys within the row budget", async () => {
  await resetLocalDbForTests();
  await sql("insert into sessions(id, resume_token_hash) values ($1,$2)", ["research-session", "hash-research"]);
  const store = createIdentityStore("research-session", { sql, transaction });
  const discovery = discoveryFor(keptEarlyClub());
  const dossier = await runCreativeResearch({
    profile: profile(),
    dna: { industry: "bakery", audience: "early risers nearby", personality: ["warm"] },
    discovery,
    provider: createFixtureResearchProvider(fixtures),
    env: ON,
  });
  const stored = await persistPhase2Records({
    store,
    expectedRevision: 0,
    state: freshIdentityState(),
    discovery,
    research: dossier,
  });
  assert.equal(stored.research?.dossier.digest, dossier.dossier.digest);
  const snap = await store.getSnapshot("research", 1);
  assert.ok(snap);
  const keys = await store.listIdentityKeys();
  assert.ok(keys.includes("identity:v1:snapshot:research:v1"));
  assert.ok(Buffer.byteLength(JSON.stringify(dossier), "utf8") < 50_000);
});
