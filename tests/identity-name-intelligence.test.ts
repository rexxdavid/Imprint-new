import test from "node:test";
import assert from "node:assert/strict";
import { analyseLetterforms } from "../src/lib/identity-engine/letterforms";
import { buildNameIntelligenceProfile } from "../src/lib/identity-engine/name-intelligence";
import { auditNameInfluence, emptyInfluenceTrace } from "../src/lib/identity-engine/influence";
import { versionRef } from "../src/lib/identity-engine/digest";
import type { InterpretedNameFields } from "../src/lib/identity-engine/types";

const dna = versionRef("brand-dna", 1, { audience: "early risers" });
const nameRef = versionRef("approved-name", 1, { name: "Early Club" });

const earlyClub: InterpretedNameFields = {
  provenance: "interpreted",
  d01: { literal: ["early", "club"], implied: ["beginnings", "belonging"] },
  d02: { origin: "English", language: "English", accuracy_flags: [] },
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
    { id: "ritual", territory: "morning rituals", derived_from: ["d01", "d07"], why_rich: "Early as a daily beginning" },
  ],
};

test("Letterform analysis is deterministic and computed from spelling", () => {
  const first = analyseLetterforms("Early Club");
  const second = analyseLetterforms("Early Club");
  assert.deepEqual(first, second);
  assert.equal(first.length, 9);
  assert.deepEqual(first.repeated_letters, ["l"]);
  assert.ok(first.ascenders >= 2);
  assert.ok(first.descenders >= 1);
  assert.ok(first.counters.includes("a") || first.counters.includes("e"));
  const sidestep = analyseLetterforms("SIDESTEP");
  assert.deepEqual(sidestep.repeated_letters, ["e", "s"]);
  assert.equal(sidestep.descenders, 0);
});

test("Name Intelligence Profile covers 12 dimensions with provenance tags", () => {
  const profile = buildNameIntelligenceProfile({
    name: "Early Club",
    name_source: "kept_existing_name",
    approved_name_ref: nameRef,
    brand_dna_ref: dna,
    interpreted: earlyClub,
    supplied_notes: ["customer kept the existing name"],
  });
  assert.equal(profile.name.provenance, "supplied");
  assert.equal(profile.d05_letterform_opportunities.provenance, "verified");
  assert.equal(profile.d04_pronunciation_rhythm_sound.provenance, "interpreted");
  assert.equal(profile.d04_pronunciation_rhythm_sound.confidence, "low");
  assert.ok(profile.gaps.some(gap=>gap.field==="d04_pronunciation_rhythm_sound"));
  assert.equal(profile.d01_literal_and_implied_meaning.provenance, "interpreted");
  assert.equal(profile.d10_literal_traps_to_avoid.value[0].trap, "sunrise");
  assert.equal(profile.conceptual_territories[0].territory, "belonging");
  assert.notDeepEqual(
    profile.d10_literal_traps_to_avoid.value.map((item) => item.trap),
    profile.conceptual_territories.map((item) => item.territory),
  );
  const dimensions = [
    profile.d01_literal_and_implied_meaning, profile.d02_cultural_origin_and_language,
    profile.d03_emotional_associations, profile.d04_pronunciation_rhythm_sound,
    profile.d05_letterform_opportunities, profile.d06_visual_metaphors,
    profile.d07_narrative_opportunities, profile.d08_category_expectations,
    profile.d09_unexpected_interpretations, profile.d10_literal_traps_to_avoid,
    profile.d11_influence, profile.d12_wider_identity_potential,
  ];
  assert.equal(dimensions.length, 12);
  for (const field of dimensions) {
    assert.ok(["verified", "supplied", "interpreted"].includes(field.provenance));
  }
});

test("Naming finalist names are tagged verified and missing interpretation becomes gaps", () => {
  const profile = buildNameIntelligenceProfile({
    name: "Ferry Loaf",
    name_source: "naming_finalist",
    approved_name_ref: versionRef("approved-name", 1, { name: "Ferry Loaf" }),
    brand_dna_ref: dna,
  });
  assert.equal(profile.name.provenance, "verified");
  assert.equal(profile.name_source, "naming_finalist");
  assert.ok(profile.gaps.some((gap) => gap.field === "d10_literal_traps_to_avoid"));
  assert.equal(profile.d05_letterform_opportunities.provenance, "verified");
});

test("Supervisor audits ignored Name Intelligence and overly literal traps", () => {
  const profile = buildNameIntelligenceProfile({
    name: "Early Club",
    name_source: "kept_existing_name",
    approved_name_ref: nameRef,
    brand_dna_ref: dna,
    interpreted: earlyClub,
  });
  const empty = emptyInfluenceTrace("logo", profile);
  const ignored = auditNameInfluence(profile, empty);
  assert.equal(ignored.status, "needs_review");
  assert.ok(ignored.unused_required_dimensions.includes("d05_letterform_opportunities"));

  const used = {
    ...empty,
    used: [
      { dimension: "d01_literal_and_implied_meaning" as const, insight: "belonging", decision: "community table rather than a members-only badge" },
      { dimension: "d05_letterform_opportunities" as const, insight: "repeated l", decision: "stacked wordmark using the tall l" },
      { dimension: "d10_literal_traps_to_avoid" as const, insight: "sunrise", decision: "avoid sunrise icon" },
      { dimension: "d11_influence" as const, insight: "warmth", decision: "approachable type" },
    ],
  };
  assert.equal(auditNameInfluence(profile, used).status, "pass");

  const literal = {
    ...used,
    used: [...used.used, { dimension: "d06_visual_metaphors" as const, insight: "morning", decision: "draw a sunrise over the wordmark" }],
  };
  const audit = auditNameInfluence(profile, literal);
  assert.equal(audit.status, "needs_review");
  assert.ok(audit.reasons.includes("decision_illustrates_literal_trap"));
});
