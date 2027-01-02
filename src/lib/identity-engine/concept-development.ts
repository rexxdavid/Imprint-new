// Concept-first logo direction planner. Stories are written before any sketch.
// Divergence aims for 12–20 internal explorations across four territories,
// then blind elimination toward 2–3 strongest directions. Quality outranks quota.

import { keepLogoMustNotRedraw } from "./assets";
import { planCreativeExploration, convergeDirections } from "./divergence";
import { requireIdentitySystem } from "./flag";
import { emptyInfluenceTrace } from "./influence";
import { textHitsTrap } from "./traps";
import {
  emptyExperimentationLog,
  recordExploration,
  recordRound,
  recordStrongest,
} from "./experimentation-log";
import {
  CONCEPT_DEVELOPMENT_VERSION,
  type CreativeResearchDossier,
  type DnaSnapshot,
  type ExperimentationLog,
  type ExplorationTerritory,
  type LogoConcept,
  type NameInfluenceTrace,
  type NameIntelligenceProfile,
  type SharedIdentityContext,
  type VisualDiscoveryRecord,
} from "./types";

export interface ConceptDevelopmentResult {
  schema: typeof CONCEPT_DEVELOPMENT_VERSION;
  plan: ReturnType<typeof planCreativeExploration>;
  concepts: LogoConcept[];
  log: ExperimentationLog;
  strongest: LogoConcept[];
  keep_logo_preserved: boolean;
  name_influence: NameInfluenceTrace;
}

function clip(value: string, max = 220): string {
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

function first(values: string[] | undefined, fallback: string): string {
  return values?.find((item) => item.trim())?.trim() || fallback;
}

function logoKept(context: SharedIdentityContext): boolean {
  return context.asset_locks.some((lock) => lock.asset === "logo" && lock.disposition === "keep");
}

export function developLogoConcepts(input: {
  context: SharedIdentityContext;
  profile: NameIntelligenceProfile;
  discovery: VisualDiscoveryRecord;
  research: CreativeResearchDossier;
  dna?: DnaSnapshot;
  env?: Record<string, string | undefined>;
  budget_ok?: boolean;
}): ConceptDevelopmentResult {
  requireIdentitySystem(input.env);
  const plan = planCreativeExploration({ complexity: "standard", budget_ok: input.budget_ok !== false });
  const traps = input.research.traps_union.union;
  const name = input.profile.name.value;
  const implied = first(input.profile.d01_literal_and_implied_meaning.value.implied, "the implied meaning of " + name);
  const ritual = first(input.profile.d07_narrative_opportunities.value, "a brand-specific story");
  const unexpected = first(input.profile.d09_unexpected_interpretations.value, "an unexpected reading of " + name);
  const letter = first(input.profile.d05_letterform_opportunities.value.distinctive_letters, "the name's letterforms");
  const metaphor = first(input.profile.d06_visual_metaphors.value, implied);
  const personality = (input.context.personality.value ?? []).join(", ") || "the recorded brand character";

  const influence: NameInfluenceTrace = {
    ...emptyInfluenceTrace("logo", input.profile),
    used: [
      { dimension: "d01_literal_and_implied_meaning", insight: implied, decision: "Concept stories interpret implied meaning rather than illustrating the name." },
      { dimension: "d05_letterform_opportunities", insight: letter, decision: "Typographic explorations start from letterform character." },
      { dimension: "d10_literal_traps_to_avoid", insight: input.profile.d10_literal_traps_to_avoid.value.map((item) => item.trap).join(", ") || "literal traps", decision: "Literal traps are eliminated rather than drawn." },
      { dimension: "d11_influence", insight: first(input.profile.d11_influence.value.art_direction, "name-led art direction"), decision: "Art direction follows recorded name influence without forcing a picture." },
      { dimension: "d07_narrative_opportunities", insight: ritual, decision: "Conceptual stories use the narrative opportunity." },
      { dimension: "d09_unexpected_interpretations", insight: unexpected, decision: "Unexpected territory stays specific to this name." },
    ],
  };

  if (logoKept(input.context)) {
    const lock = input.context.asset_locks.find((item) => item.asset === "logo")!;
    const guard = keepLogoMustNotRedraw(lock, { redrew: false, regenerated: false });
    const kept: LogoConcept = {
      id: "keep-existing-logo",
      name: "Kept existing logo",
      story: "The existing logo is Keep-locked. Phase 3 preserves the original artwork and does not redraw it.",
      territory_id: "keep",
      territory: "typographic",
      approach: "other",
      name_profile_links: ["d05_letterform_opportunities"],
      dna_links: ["keep"],
      reconstruction_track: "A",
      disposition: "approved",
    };
    let log = emptyExperimentationLog(input.profile, influence);
    log = recordExploration(log, { id: "exp-keep", concept: kept, disposition: "approved" });
    log = recordRound(log, { round: 1, explored: "keep invariant", learned: "Kept logos are never redrawn.", kept: [kept.id], dropped: [] });
    log = recordStrongest(log, [{ concept_id: kept.id, sketch_ids: [], rationale: "Keep lock preserves the existing logo." }]);
    return {
      schema: CONCEPT_DEVELOPMENT_VERSION,
      plan,
      concepts: [kept],
      log,
      strongest: [kept],
      keep_logo_preserved: guard.passed,
      name_influence: influence,
    };
  }

  const drafts: Omit<LogoConcept, "disposition">[] = [];
  const territories: { kind: ExplorationTerritory; stories: { name: string; story: string; approach: LogoConcept["approach"]; track: LogoConcept["reconstruction_track"]; why?: string }[] }[] = [
    {
      kind: "typographic",
      stories: [
        { name: "Letterform character", story: clip("Tell the brand through the letterforms of " + name + ", using " + letter + " as constructed drawing rather than typed text."), approach: "custom_wordmark", track: "A" },
        { name: "Rhythm wordmark", story: clip("Let the pronunciation and rhythm of " + name + " set spacing and joins, still spelling the approved name exactly."), approach: "typographic_modification", track: "A" },
        { name: "Stacked or compact wordmark", story: clip("Explore a stacked or compact setting of " + name + " if the letterforms earn it, without adding unapproved symbols."), approach: "custom_wordmark", track: "A" },
        { name: "Monogram study", story: clip("A lettermark from " + name + " only if a standalone mark is justified for this brand."), approach: "lettermark", track: "A", why: "A monogram is optional, not a default." },
      ],
    },
    {
      kind: "conceptual",
      stories: [
        { name: clip(implied, 40), story: clip("Treat " + implied + " as the idea and " + ritual + " as the story, without illustrating the name literally."), approach: "combination", track: "D", why: "Implied meaning is interpreted, not pictured." },
        { name: "Audience ritual", story: clip("Build a direction around " + ritual + " for " + (input.context.audience.value || "this audience") + "."), approach: "custom_wordmark", track: "A" },
        { name: "Positioning idea", story: clip("Carry " + (input.context.positioning.value || personality) + " through restraint or expression as the DNA requires."), approach: "custom_wordmark", track: "A" },
        { name: "Literal trap decoy", story: clip("Draw a literal picture of " + name + " using " + first(traps, "a category cliché") + "."), approach: "abstract_symbol", track: "B", why: "Included so elimination can reject literal traps." },
      ],
    },
    {
      kind: "symbolic",
      stories: [
        { name: "Interpreted symbol", story: clip("Find a symbol for " + metaphor + " that belongs to " + personality + " and refuse a category icon."), approach: "abstract_symbol", track: "B" },
        { name: "Negative space", story: clip("Use negative space inside the " + name + " wordmark rather than adding a separate badge."), approach: "negative_space", track: "A" },
        { name: "Forced category icon", story: clip("Add a generic category icon beside " + name + " because competitors do."), approach: "combination", track: "D" },
        { name: "Emblem study", story: clip("An emblem only if this brand's applications need a seal; otherwise discard."), approach: "emblem", track: "B" },
      ],
    },
    {
      kind: "unexpected",
      stories: [
        { name: "Unexpected reading", story: clip(unexpected + ". Keep the surprise specific to " + name + " and this DNA."), approach: "other", track: "A" },
        { name: "Application-led identity", story: clip("Let packaging, garments or place carry identity if supporting graphics would be forced."), approach: "custom_wordmark", track: "A" },
        { name: "Habit layout", story: clip("Repeat a habitual lockup and palette because it worked for another brand."), approach: "combination", track: "D" },
        { name: "Organic gesture", story: clip("An organic gesture only if geometry cannot carry " + personality + "."), approach: "other", track: "C" },
      ],
    },
  ];

  let index = 0;
  for (const territory of territories) {
    const territory_id = input.research.visual_territories.find((item) => item.kind === territory.kind)?.id ?? territory.kind;
    for (const story of territory.stories) {
      index += 1;
      drafts.push({
        id: "concept-" + index,
        name: story.name,
        story: story.story,
        territory_id,
        territory: territory.kind,
        approach: story.approach,
        name_profile_links: ["d01_literal_and_implied_meaning", "d05_letterform_opportunities", "d10_literal_traps_to_avoid"],
        dna_links: ["personality", "audience"],
        why_not_literal: story.why ?? "The story interprets the name; it does not illustrate a literal trap.",
        reconstruction_track: story.track,
      });
    }
  }

  const concepts: LogoConcept[] = drafts.map((draft) => ({ ...draft, disposition: "exploring" }));
  let log = emptyExperimentationLog(input.profile, influence);
  const judged = concepts.map((concept) => {
    const trap = textHitsTrap(concept.name + " " + concept.story, traps);
    const literal = /literal picture|because competitors|habitual lockup|generic category icon/i.test(concept.story);
    const distinct = !literal && !trap;
    const verdict = literal || trap ? "off_brand" as const : concept.story.length < 24 ? "weak" as const : "strong" as const;
    log = recordExploration(log, { id: "exp-" + concept.id, concept });
    return { ...concept, verdict, distinct, trap };
  });

  const eliminated: { id: string; reason: string }[] = [];
  const survivors = judged.map((item) => {
    if (item.trap) {
      eliminated.push({ id: item.id, reason: "literal_or_cliche_trap:" + item.trap });
      return { ...item, disposition: "eliminated" as const, verdict: "off_brand" as const };
    }
    if (!item.distinct || item.verdict !== "strong") {
      eliminated.push({ id: item.id, reason: item.distinct ? item.verdict : "generic_or_habitual" });
      return { ...item, disposition: "eliminated" as const };
    }
    return item;
  });

  const converged = convergeDirections(survivors.filter((item) => item.disposition !== "eliminated").map((item) => ({
    id: item.id,
    territory: item.territory,
    verdict: item.verdict,
    distinct: item.distinct,
    score: [implied, ritual, unexpected, metaphor, personality, ...input.research.differentiation_opportunities]
      .filter(text => text.length > 3 && item.story.toLowerCase().includes(text.toLowerCase())).length * 2
      + (input.research.visual_territories.some(t => t.id === item.territory_id) ? 1 : 0),
  })));
  for (const item of converged.eliminated) {
    if (!eliminated.some((row) => row.id === item.id)) eliminated.push(item);
  }

  const strongestIds = new Set(converged.presented.map((item) => item.id));
  const finalConcepts = survivors.map((item) => ({
    ...item,
    disposition: strongestIds.has(item.id) ? "exploring" as const : item.disposition === "eliminated" ? "eliminated" as const : "unselected_alternative" as const,
  }));
  for (const concept of finalConcepts) {
    const drop = eliminated.find((item) => item.id === concept.id);
    log = recordExploration(log, {
      id: "exp-" + concept.id,
      concept,
      disposition: concept.disposition,
      rejection_reason: drop?.reason ?? (concept.disposition === "unselected_alternative" ? "not_selected_after_convergence" : undefined),
    });
  }
  log = recordRound(log, {
    round: 1,
    explored: finalConcepts.length + " internal stories across typographic, conceptual, symbolic and unexpected territories",
    learned: "Stories were written before sketches. Weak, generic, repetitive and trap-hitting directions were eliminated.",
    kept: [...strongestIds],
    dropped: eliminated,
  });
  const strongest = converged.presented.map(pick => finalConcepts.find(item => item.id === pick.id)!);
  log = recordStrongest(log, strongest.map((item) => ({
    concept_id: item.id,
    sketch_ids: [],
    rationale: item.story,
  })));

  return {
    schema: CONCEPT_DEVELOPMENT_VERSION,
    plan,
    concepts: finalConcepts,
    log,
    strongest,
    keep_logo_preserved: true,
    name_influence: influence,
  };
}
