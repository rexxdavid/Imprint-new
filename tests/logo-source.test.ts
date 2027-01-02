import test from "node:test";
import assert from "node:assert/strict";
import { buildSharedIdentityContext } from "../src/lib/identity-engine/context";
import { loadLogoSource, projectLogoSource } from "../src/lib/identity-engine/logo-source";
import { freshIdentityState } from "../src/lib/identity-engine/store";
import type { NamingState } from "../src/lib/naming-state";
import type { NamingRound } from "../src/lib/naming-types";

function selection() {
  const round: NamingRound = {
    mode: "cultural", run: "reviewed-1", language: "Yorùbá",
    scope: {
      subcategory: "Bakery", businessModel: "Neighbourhood shop", market: "Lagos", job: "Breakfast",
      price: "", balance: "regional", audience: "", channels: "", character: "Warm", avoid: "Chef hats",
      marksRequired: true,
    },
    evidence: ["Customers · Direct · Early commuters", "Offer · Direct · Fresh rolls",
      "Why people should pick it · Direct · Baked before dawn", "Founder background · Direct · Private founder"],
    sources: [{ brand: "Example", sector: "Hospitality", url: "https://example.invalid", principle: "Signal warmth through spacing" }],
    plan: { groups: [], insight: "A crowded field", crossover: "",
      hero: { subject: "", title: "", emphasis: "", scenario: "", art: "", palette: "clay" } },
    ideas: ["Unused", "A\u0300mi\u0300", "Third", "Fourth", "Fifth"].map(name => ({
      name, say: "", meaning: "A mark", story: "The first stamp on a wrapper", why: "", line: "", quote: "", risk: "",
    })),
    saved: [0, 1], ratings: { "0": 10, "1": 8 },
  };
  const naming: NamingState = { revision: 3, rounds: { cultural: round }, previous: [], costs: [],
    finalist: { mode: "cultural", index: 1 } };
  return { round, naming };
}

test("resolves the confirmed finalist and selected evidence without exposing contact details", () => {
  const { naming } = selection();
  const source = projectLogoSource("s", { naming });
  assert.equal(source.name, "Àmì");
  assert.equal(source.lockedName, true);
  assert.match(source.meaning, /first stamp/);
  assert.match(source.business, /Fresh rolls/);
  assert.equal(source.audience, "Early commuters");
  assert.equal(source.personality, "Warm");
  assert.match(source.positioning, /before dawn/);
  assert.match(source.research, /through spacing/);
  assert.equal(source.avoid, "Chef hats");
  assert.doesNotMatch(JSON.stringify(source), /Unused|Private founder|example\.invalid/);
});

test("stale detection covers source decisions and session scope, ignoring billing and ratings", () => {
  const { naming, round } = selection();
  const read = (id = "s") => projectLogoSource(id, { naming }).fingerprint;
  const first = read();
  naming.revision++;
  round.ratings["1"] = 9;
  assert.equal(read(), first);
  assert.notEqual(read("other"), first);
  round.scope.avoid = "Crowns";
  assert.notEqual(read(), first);
  round.scope.avoid = "Chef hats";
  naming.finalist = { mode: "cultural", index: 0 };
  assert.notEqual(read(), first);
});

test("reopened, invalid, rejected and unsaved selections never fall through to old identity data", () => {
  const { naming, round } = selection();
  const identity = { ...freshIdentityState(), ...buildSharedIdentityContext({ session_id: "s", supplied_name: "Earlier" }) };
  const read = () => projectLogoSource("s", { naming, identity });
  round.rejected = [1];
  assert.equal(read().lockedName, false);
  round.rejected = [];
  round.saved = [0];
  assert.equal(read().name, "");
  naming.finalist = { mode: "cultural", index: -1 };
  assert.equal(read().name, "");
  naming.finalist = null;
  assert.equal(read().name, "");
});

test("an explicit kept name can use confirmed discovery facts without guesses, URLs or contact information", () => {
  const memory = { done: true, coverage: [
    { area: 1, field: "offer", status: "confirmed" as const, evidence: [{ turn: 1, quote: "Handmade ceramics" }] },
    { area: 2, field: "audience", status: "assumption" as const, evidence: [{ turn: 2, quote: "Students" }] },
    { area: 3, field: "personality", status: "confirmed" as const, evidence: [{ turn: 3, quote: "owner@example.invalid" }] },
    { area: 4, field: "difference", status: "confirmed" as const, evidence: [{ turn: 4, quote: "Call 0800 123 4567" }] },
  ], materials: { stage: "established" as const, business: "Private business description", keep: "name",
    change: "", references: [], uploads: [], assets: [{ kind: "name", note: "Clay House", disposition: "keep" as const }] } };
  const source = projectLogoSource("s", { memory });
  assert.equal(source.name, "Clay House");
  assert.equal(source.business, "Handmade ceramics");
  assert.equal(source.audience, "");
  assert.equal(source.positioning, "");
  assert.equal(source.personality, "");
  memory.materials.assets[0].note = "Keep my name";
  assert.equal(projectLogoSource("s", { memory }).lockedName, false);
});

test("identity evidence must be version-matched and belong to the requested session", async () => {
  const identity = { ...freshIdentityState(), ...buildSharedIdentityContext({
    session_id: "s", supplied_name: "Rova", admin_entered: true,
    dna: { industry: "Parcel delivery", audience: "Shopkeepers" },
    interpreted: { d01: { literal: [], implied: ["Movement"] }, d10: [{ trap: "Speed lines", why: "Common" }] },
  }) };
  const source = projectLogoSource("s", { identity });
  assert.equal(source.name, "Rova");
  assert.equal(source.meaning, "Movement");
  assert.equal(source.avoid, "Speed lines");
  assert.equal(source.audience, "Shopkeepers");
  assert.equal(projectLogoSource("other", { identity }).name, "");
  identity.context.name_profile = { ...identity.context.name_profile, version: 99 };
  assert.equal(projectLogoSource("s", { identity }).name, "");
  await assert.rejects(loadLogoSource(" "), /invalid_session/);
});
