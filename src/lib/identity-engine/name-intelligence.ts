import { analyseLetterforms, pronunciationFromSpelling } from "./letterforms";
import { digestOf, versionRef } from "./digest";
import {
  NAME_PROFILE_VERSION,
  type InterpretedNameFields,
  type NameIntelligenceProfile,
  type NameSource,
  type Provenance,
  type Tagged,
  type VersionRef,
} from "./types";

function tagged<T>(value: T, provenance: Provenance, evidence?: string[]): Tagged<T> {
  return evidence?.length ? { value, provenance, evidence } : { value, provenance };
}

function emptyInterpreted<T>(value: T): Tagged<T> {
  return tagged(value, "interpreted");
}

export function buildNameIntelligenceProfile(input: {
  name: string;
  name_source: NameSource;
  approved_name_ref: VersionRef;
  brand_dna_ref: VersionRef;
  version?: number;
  interpreted?: InterpretedNameFields;
  supplied_notes?: string[];
}): NameIntelligenceProfile {
  const name = input.name.normalize("NFC").trim();
  if (!name) throw new Error("approved_name_required");
  const interpreted = input.interpreted ?? {};
  const inferredProvenance: Provenance = interpreted.provenance ?? "interpreted";
  const letterforms = analyseLetterforms(name);
  const rhythm = pronunciationFromSpelling(name);
  const supplied = input.name_source === "kept_existing_name" || input.name_source === "admin_entered";

  const d04 = interpreted.d04
    ? tagged({
        syllables: interpreted.d04.syllables ?? rhythm.syllables,
        stress: interpreted.d04.stress,
        phonetic: interpreted.d04.phonetic,
        rhythm_notes: interpreted.d04.rhythm_notes ?? rhythm.rhythm_notes,
      }, inferredProvenance)
    : tagged({ syllables: rhythm.syllables, rhythm_notes: rhythm.rhythm_notes }, "verified", ["computed_from_spelling"]);

  const profileBody = {
    name,
    name_source: input.name_source,
    letterforms,
    interpreted,
  };

  const gaps: NameIntelligenceProfile["gaps"] = [];
  const need = (field: string, present: boolean, question: string) => {
    if (!present) gaps.push({ field, blocking: false, question_for_ava: question });
  };
  need("d01_literal_and_implied_meaning", !!interpreted.d01, "What does the name mean, literally and by association?");
  need("d02_cultural_origin_and_language", !!interpreted.d02, "Does the name have a cultural or language origin we should respect?");
  need("d03_emotional_associations", !!interpreted.d03?.length, "What should the name feel like?");
  need("d06_visual_metaphors", !!interpreted.d06?.length, "Which visual ideas belong to this name without illustrating it literally?");
  need("d07_narrative_opportunities", !!interpreted.d07?.length, "What story can the name carry?");
  need("d08_category_expectations", !!interpreted.d08?.length, "What does this category usually look like?");
  need("d09_unexpected_interpretations", !!interpreted.d09?.length, "Are there unexpected readings of the name?");
  need("d10_literal_traps_to_avoid", !!interpreted.d10?.length, "Which literal pictures of the name should we avoid?");
  need("d11_influence", !!interpreted.d11, "How should the name influence type, colour and art direction?");
  need("d12_wider_identity_potential", !!interpreted.d12?.length, "Where else can the name live beyond the logo?");
  need("conceptual_territories", !!interpreted.conceptual_territories?.length, "Which conceptual territories does the name open?");

  const profile: NameIntelligenceProfile = {
    schema: NAME_PROFILE_VERSION,
    profile: versionRef("name-profile:" + digestOf(name).slice(0, 16), input.version ?? 1, profileBody),
    name: tagged(name, supplied ? "supplied" : "verified", input.supplied_notes),
    name_source: input.name_source,
    approved_name_ref: input.approved_name_ref,
    brand_dna_ref: input.brand_dna_ref,
    d01_literal_and_implied_meaning: interpreted.d01
      ? tagged(interpreted.d01, inferredProvenance)
      : emptyInterpreted({ literal: [], implied: [] }),
    d02_cultural_origin_and_language: interpreted.d02
      ? tagged({ ...interpreted.d02, accuracy_flags: interpreted.d02.accuracy_flags ?? [] }, inferredProvenance)
      : emptyInterpreted({ accuracy_flags: ["origin_unverified"] }),
    d03_emotional_associations: interpreted.d03 ? tagged(interpreted.d03, inferredProvenance) : emptyInterpreted([]),
    d04_pronunciation_rhythm_sound: d04,
    d05_letterform_opportunities: tagged(letterforms, "verified", ["computed_from_spelling"]),
    d06_visual_metaphors: interpreted.d06 ? tagged(interpreted.d06, inferredProvenance) : emptyInterpreted([]),
    d07_narrative_opportunities: interpreted.d07 ? tagged(interpreted.d07, inferredProvenance) : emptyInterpreted([]),
    d08_category_expectations: interpreted.d08 ? tagged(interpreted.d08, inferredProvenance) : emptyInterpreted([]),
    d09_unexpected_interpretations: interpreted.d09 ? tagged(interpreted.d09, inferredProvenance) : emptyInterpreted([]),
    d10_literal_traps_to_avoid: interpreted.d10 ? tagged(interpreted.d10, inferredProvenance) : emptyInterpreted([]),
    d11_influence: interpreted.d11
      ? tagged(interpreted.d11, inferredProvenance)
      : emptyInterpreted({ typography: [], colour: [], art_direction: [] }),
    d12_wider_identity_potential: interpreted.d12 ? tagged(interpreted.d12, inferredProvenance) : emptyInterpreted([]),
    conceptual_territories: interpreted.conceptual_territories ?? [],
    gaps,
  };
  return profile;
}

export function nameProfileDigest(profile: NameIntelligenceProfile): string {
  const { profile: _ref, ...rest } = profile;
  return digestOf(rest);
}
