import { initialMemory, type AvaMemory } from "../src/lib/ava-supervisor";
import { buildSharedIdentityContext } from "../src/lib/identity-engine/context";
import { completePart9Discovery, planPart9Discovery, recordPart9Answer } from "../src/lib/identity-engine/part9-discovery";
import { createFixtureResearchProvider } from "../src/lib/identity-engine/research-provider";
import { runCreativeResearch } from "../src/lib/identity-engine/research";
import type { InterpretedNameFields } from "../src/lib/identity-engine/types";
import { add } from "./naming-fixtures";

export const ON = { IMPRINT_ENABLE_IDENTITY_SYSTEM: "1" };

export const earlyClubInterpreted: InterpretedNameFields = {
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

export const sidestepInterpreted: InterpretedNameFields = {
  provenance: "interpreted",
  d01: { literal: ["side", "step"], implied: ["unexpected move", "individual path"] },
  d03: ["edge", "rhythm", "independence"],
  d06: ["a change of direction"],
  d07: ["fashion as a personal sidestep from the expected"],
  d08: ["fashion wordmarks"],
  d09: ["the step is a cut in rhythm, not a sports icon"],
  d10: [
    { trap: "arrow", why: "Literal movement icon" },
    { trap: "footprint", why: "Literal illustration of step" },
  ],
  d11: { typography: ["interconnected custom wordmark"], colour: ["unspecified"], art_direction: ["garment-led"] },
  d12: ["garments", "embroidery", "editorial photography"],
  conceptual_territories: [{ id: "flow", territory: "flow", derived_from: ["d01"], why_rich: "The Flow is the approved concept" }],
};

const researchFixtures = {
  "*": [
    { url: "https://hearthgrain.example/brand", title: "Hearth & Grain", description: "Neighbourhood bakery wordmark with warm craft colours and a coffee cup icon." },
    { url: "https://dawnloaf.example/about", title: "Dawn Loaf", description: "Cafe identity using a sunrise mark and chalkboard menus." },
  ],
  outside: [
    { url: "https://quiettype.example/studio", title: "Quiet Type Studio", description: "Editorial fashion identity using restrained typography rather than extra icons." },
  ],
};

export function replaceEarlyClubMemory(): AvaMemory {
  const memory: AvaMemory = { ...initialMemory(), startingFromScratch: true, done: true, focus: "", question: "" };
  add(memory, "brand", "confirmed", "Early Club");
  add(memory, "offer", "confirmed", "A neighbourhood bakery for early risers.");
  add(memory, "audience", "confirmed", "Early risers nearby.");
  add(memory, "personality", "confirmed", "Warm and expressive.");
  add(memory, "feeling", "confirmed", "Belonging.");
  return memory;
}

export function keepEarlyClubMemory(): AvaMemory {
  const memory = replaceEarlyClubMemory();
  memory.startingFromScratch = false;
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

export function sidestepMemory(): AvaMemory {
  const memory: AvaMemory = { ...initialMemory(), startingFromScratch: true, done: true, focus: "", question: "" };
  add(memory, "brand", "confirmed", "SIDESTEP");
  add(memory, "offer", "confirmed", "A fashion label built around garments.");
  add(memory, "audience", "confirmed", "People who dress with intent.");
  add(memory, "personality", "confirmed", "Restrained and expressive.");
  add(memory, "feeling", "confirmed", "Individual.");
  return memory;
}

export async function groundedBrand(input: {
  memory: AvaMemory;
  interpreted: InterpretedNameFields;
  session_id: string;
  dna: { industry: string; audience: string; personality: string[] };
}) {
  const supplied_name = input.memory.materials?.business
    || input.memory.coverage.find((item) => item.field === "brand")?.evidence[0]?.quote
    || "Early Club";
  const built = buildSharedIdentityContext({
    session_id: input.session_id,
    memory: input.memory,
    interpreted: input.interpreted,
    supplied_name,
  });
  const plan = planPart9Discovery({ memory: input.memory, supplied_name, env: ON });
  let discovery = plan.record;
  for (const question of plan.questions_to_ask) {
    discovery = recordPart9Answer(discovery, question.id, "kept from conversation", { env: ON });
  }
  discovery = completePart9Discovery(discovery, { env: ON });
  const research = await runCreativeResearch({
    profile: built.name_profile,
    dna: input.dna,
    discovery,
    provider: createFixtureResearchProvider(researchFixtures),
    env: ON,
  });
  return { context: built.context, profile: built.name_profile, discovery, research };
}
