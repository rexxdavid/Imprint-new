import test from "node:test";
import assert from "node:assert/strict";
import { developLogoConcepts } from "../src/lib/identity-engine/concept-development";
import { logHasRejectionReasons, rejectedExplorations, territoriesExplored } from "../src/lib/identity-engine/experimentation-log";
import { persistPhase3Records } from "../src/lib/identity-engine/phase3-persist";
import { createIdentityStore, freshIdentityState } from "../src/lib/identity-engine/store";
import { resetLocalDbForTests, sql, transaction } from "../src/lib/db";
import { ON, earlyClubInterpreted, groundedBrand, keepEarlyClubMemory, replaceEarlyClubMemory } from "./identity-phase3-helpers";

test("Concept development writes stories first, explores four territories, and logs eliminations", async () => {
  const ready = await groundedBrand({
    memory: replaceEarlyClubMemory(),
    interpreted: earlyClubInterpreted,
    session_id: "phase3-concepts",
    dna: { industry: "bakery", audience: "early risers nearby", personality: ["warm", "expressive"] },
  });
  const result = developLogoConcepts({ ...ready, env: ON });
  assert.equal(result.schema, "concept-development/v1");
  assert.ok(result.concepts.length >= 12 && result.concepts.length <= 20);
  assert.deepEqual(territoriesExplored(result.log).sort(), ["conceptual", "symbolic", "typographic", "unexpected"]);
  assert.ok(result.concepts.every((concept) => concept.story.trim().length > 0));
  assert.ok(result.strongest.length >= 1 && result.strongest.length <= 3);
  assert.ok(rejectedExplorations(result.log).length > 0);
  assert.equal(logHasRejectionReasons(result.log), true);
  assert.ok(result.log.explorations.some((item) => item.disposition === "unselected_alternative" || item.disposition === "eliminated"));
  assert.ok(result.name_influence.used.some((item) => item.dimension === "d05_letterform_opportunities"));
  assert.ok(result.name_influence.used.some((item) => item.dimension === "d10_literal_traps_to_avoid"));
});

test("Keep-locked logos are never redrawn during concept development", async () => {
  const ready = await groundedBrand({
    memory: keepEarlyClubMemory(),
    interpreted: earlyClubInterpreted,
    session_id: "phase3-keep",
    dna: { industry: "bakery", audience: "early risers nearby", personality: ["warm", "expressive"] },
  });
  const result = developLogoConcepts({ ...ready, env: ON });
  assert.equal(result.keep_logo_preserved, true);
  assert.equal(result.concepts.length, 1);
  assert.match(result.concepts[0].story, /never redraw|does not redraw|Keep-locked/i);
});

test("Experimentation log persists under identity:v1 snapshots", async () => {
  await resetLocalDbForTests();
  const sessionId = "phase3-log-" + Date.now();
  await sql("insert into sessions(id, resume_token_hash) values ($1,$2)", [sessionId, "hash-" + sessionId]);
  const store = createIdentityStore(sessionId, { sql, transaction });
  const ready = await groundedBrand({
    memory: replaceEarlyClubMemory(),
    interpreted: earlyClubInterpreted,
    session_id: "phase3-log",
    dna: { industry: "bakery", audience: "early risers nearby", personality: ["warm"] },
  });
  const developed = developLogoConcepts({ ...ready, env: ON });
  const stored = await persistPhase3Records({
    store,
    expectedRevision: 0,
    state: { ...freshIdentityState(), context: ready.context, name_profile: ready.profile },
    concepts: developed.concepts,
    log: developed.log,
  });
  assert.equal(stored.revision, 1);
  const snap = await store.getSnapshot("explog", 1);
  assert.ok(snap);
});
