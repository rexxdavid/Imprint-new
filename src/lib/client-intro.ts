/** Presentation only. No session, invitation, interview or approval state lives here. */
export const INTRO_SEEN_KEY = "imprint:intro:e398:seen";
export const INTRO_HOLD_MS = 3690;
export const INTRO_EXIT_MS = 870;
export const DISCOVERY_ENTRY_LABEL = "01 / Brand discovery";

export type IntroPhase = "intro" | "dissolving" | "ready";
export type IntroEvent = "hold-finished" | "exit-finished" | "skip";

export function nextIntroPhase(phase: IntroPhase, event: IntroEvent): IntroPhase {
  if (event === "skip") return "ready";
  if (phase === "intro" && event === "hold-finished") return "dissolving";
  if (phase === "dissolving" && event === "exit-finished") return "ready";
  return phase;
}

// The nine ridges used by the research fingerprint, in drawing order.
export const INTRO_RIDGES = [
  "M108 159C88 132 103 95 132 91C162 87 186 106 183 137C181 158 166 172 143 173",
  "M133 182C104 179 90 157 91 129C92 101 109 86 131 82C171 74 194 103 193 136C192 154 187 165 174 174",
  "M166 186C139 200 105 191 87 163C71 136 83 88 112 78C143 66 168 69 187 90C214 120 204 167 193 182",
  "M81 169C66 144 72 99 85 83C109 54 165 49 195 85C214 108 226 162 186 194C168 209 122 211 98 190",
  "M77 183C99 210 129 221 167 213C199 206 227 177 222 130C218 91 197 66 162 56C132 47 89 62 75 87C65 104 62 130 60 151",
  "M52 136C52 99 62 67 100 52C154 30 198 53 220 90C241 125 233 169 213 196C191 226 139 235 102 215C74 200 57 177 38 177",
  "M41 146C42 115 42 75 82 52C119 30 168 24 207 60C251 102 253 163 224 198C206 219 187 233 164 235M121 233C87 224 62 188 34 190",
  "M32 135C30 100 42 64 69 48C115 19 160 17 196 39C230 60 247 95 252 130C257 159 244 188 227 211M107 240C85 233 62 204 42 206",
  "M24 114C27 80 45 51 78 34C126 9 167 14 201 33C245 57 261 99 261 142C261 165 253 182 246 194"
] as const;
