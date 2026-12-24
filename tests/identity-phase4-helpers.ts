import { versionRef } from "../src/lib/identity-engine/digest";
import type { SharedIdentityContext } from "../src/lib/identity-engine/types";
import {
  ON,
  earlyClubInterpreted,
  groundedBrand,
  keepEarlyClubMemory,
  replaceEarlyClubMemory,
  sidestepInterpreted,
  sidestepMemory,
} from "./identity-phase3-helpers";

export { ON, earlyClubInterpreted, keepEarlyClubMemory, replaceEarlyClubMemory, sidestepInterpreted, sidestepMemory };

export const EARLY_LOGO = {
  weight: "chunky",
  geometry: "softly rounded lowercase",
  contrast: "medium" as const,
  width: "normal",
  character: "warm stacked wordmark",
};

export const SIDE_LOGO = {
  weight: "medium",
  geometry: "interconnected custom",
  contrast: "medium" as const,
  width: "normal",
  character: "kinetic expressive wordmark",
};

export async function phase4Brand(input: {
  kind: "early" | "sidestep" | "keep-early";
  session_id: string;
}) {
  const memory = input.kind === "sidestep" ? sidestepMemory() : input.kind === "keep-early" ? keepEarlyClubMemory() : replaceEarlyClubMemory();
  const interpreted = input.kind === "sidestep" ? sidestepInterpreted : earlyClubInterpreted;
  const dna = input.kind === "sidestep"
    ? { industry: "fashion", audience: "people who dress with intent", personality: ["restrained", "expressive"] }
    : { industry: "bakery", audience: "early risers nearby", personality: ["warm", "expressive"] };
  const ready = await groundedBrand({ memory, interpreted, session_id: input.session_id, dna });
  const selected_logo = versionRef("logo:" + input.session_id, 1, { concept: input.kind === "sidestep" ? "The Flow" : "First Rise" });
  const context: SharedIdentityContext = { ...ready.context, selected_logo };
  return { ...ready, context, selected_logo };
}
