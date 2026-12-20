/** Presentation only. No session, invitation, interview or approval state lives here. */
export const INTRO_SEEN_KEY = "imprint:intro:e398:seen";
export const INTRO_HOLD_MS = 1400;
export const INTRO_EXIT_MS = 1350;
export const DISCOVERY_ENTRY_LABEL = "01 / Brand discovery";

export type IntroPhase = "intro" | "dissolving" | "ready";
export type IntroEvent = "hold-finished" | "exit-finished" | "skip";

export function nextIntroPhase(phase: IntroPhase, event: IntroEvent): IntroPhase {
  if (event === "skip") return "ready";
  if (phase === "intro" && event === "hold-finished") return "dissolving";
  if (phase === "dissolving" && event === "exit-finished") return "ready";
  return phase;
}

// Fixed values keep server/client markup identical; never randomize during render.
export const INTRO_BUBBLES = Array.from({ length: 48 }, (_, index) => ({
  id: index,
  delay: (index % 8) * 34 + Math.floor(index / 8) * 38,
}));
