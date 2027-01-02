// Distinct creative territories for Gate 1 and later logo divergence.
// Territories interpret the name; they do not illustrate literal traps.

import { EXPLORATION_TERRITORIES } from "./divergence";
import type {
  CreativeTerritory,
  DnaSnapshot,
  ExplorationTerritory,
  NameIntelligenceProfile,
  VisualDiscoveryRecord,
} from "./types";

function clip(value: string, max = 180): string {
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

function first(values: string[] | undefined, fallback: string): string {
  return values?.find((item) => item.trim())?.trim() || fallback;
}

function containsTrap(text: string, traps: string[]): string | undefined {
  const haystack = text.toLowerCase();
  return traps.find((trap) => trap && haystack.includes(trap.toLowerCase()));
}

export function buildCreativeTerritories(input: {
  profile: NameIntelligenceProfile;
  dna: DnaSnapshot;
  discovery: VisualDiscoveryRecord;
  traps: string[];
}): CreativeTerritory[] {
  const { profile, dna, discovery, traps } = input;
  const personality = (dna.personality ?? []).join(", ") || discovery.visual_language_inputs.treatment || "the recorded brand character";
  const belonging = first(profile.d01_literal_and_implied_meaning.value.implied, first(profile.conceptual_territories.map((item) => item.territory), "the implied meaning of the name"));
  const ritual = first(profile.d07_narrative_opportunities.value, first(profile.d03_emotional_associations.value, "a brand-specific story"));
  const unexpected = first(profile.d09_unexpected_interpretations.value, "an unexpected reading that still belongs to this name");
  const letter = first(profile.d05_letterform_opportunities.value.distinctive_letters, first(profile.d05_letterform_opportunities.value.notes, "the name's letterforms"));
  const metaphor = first(profile.d06_visual_metaphors.value, belonging);

  const drafts: { kind: ExplorationTerritory; name: string; idea: string; links: string[]; dna_links: string[]; differentiation: string; risks: string[] }[] = [
    {
      kind: "typographic",
      name: "Letterform character",
      idea: clip("Build the identity from the letterforms of " + profile.name.value + ", using " + letter + " rather than a pictorial stand-in."),
      links: ["d05_letterform_opportunities", "d04_pronunciation_rhythm_sound"],
      dna_links: ["personality"],
      differentiation: "Ownable through spelling and rhythm, not a category icon.",
      risks: ["A typed word without custom drawing would be generic."],
    },
    {
      kind: "conceptual",
      name: clip(belonging, 48) || "Conceptual territory",
      idea: clip("Treat " + belonging + " as the idea, and " + ritual + " as the story, without illustrating the name literally."),
      links: ["d01_literal_and_implied_meaning", "d07_narrative_opportunities", "d03_emotional_associations"],
      dna_links: ["audience", "positioning"],
      differentiation: "Specific to this name's implied meaning and this audience.",
      risks: ["A generic community badge would travel to any brand."],
    },
    {
      kind: "symbolic",
      name: "Interpreted symbol",
      idea: clip("Find a symbol for " + metaphor + " that belongs to " + personality + ", and refuse a literal picture of the name."),
      links: ["d06_visual_metaphors", "d11_influence"],
      dna_links: ["feeling", "personality"],
      differentiation: "A symbol earned by interpretation, not by category habit.",
      risks: ["Category icons would collapse this into a cliché."],
    },
    {
      kind: "unexpected",
      name: "Unexpected reading",
      idea: clip(unexpected + ". Keep the surprise specific to " + profile.name.value + " and this brand's DNA."),
      links: ["d09_unexpected_interpretations", "d12_wider_identity_potential"],
      dna_links: ["positioning", "industry"],
      differentiation: "A reading competitors in this category are unlikely to occupy.",
      risks: ["Novelty without brand fit would be off-brief."],
    },
  ];

  return drafts.map((draft, index) => {
    const trap = containsTrap(draft.name + " " + draft.idea, traps);
    const idea = trap
      ? clip(draft.idea + " Avoid the literal trap '" + trap + "'.")
      : draft.idea;
    return {
      id: draft.kind + "-" + (index + 1),
      name: draft.name,
      kind: draft.kind,
      idea,
      name_profile_links: draft.links,
      dna_links: draft.dna_links,
      differentiation: draft.differentiation,
      risks: draft.risks,
    };
  });
}

export function territoryKinds(territories: CreativeTerritory[]): ExplorationTerritory[] {
  return [...new Set(territories.map((item) => item.kind))];
}

export function territoriesAreDivergent(territories: CreativeTerritory[]): boolean {
  if (territories.length < 2) return false;
  const kinds = territoryKinds(territories);
  if (kinds.length < 2) return false;
  const ideas = territories.map((item) => item.idea.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim());
  return new Set(ideas).size === ideas.length;
}

export function requiredTerritoryKinds(): ExplorationTerritory[] {
  return [...EXPLORATION_TERRITORIES];
}
