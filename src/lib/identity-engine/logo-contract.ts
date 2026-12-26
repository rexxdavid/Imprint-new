import type { MarkArt } from "./mark-art";

export type LogoStyle = "editorial" | "kinetic" | "geometric" | "warm";
export type LogoLayout = "horizontal" | "stacked" | "monogram" | "symbol";
export type LogoMotif = "arch" | "orbit" | "weave" | "fold" | "spark" | "stride";

export interface LogoBrief {
  name: string;
  business: string;
  audience: string;
  personality: string;
  meaning: string;
  positioning: string;
  research: string;
  avoid: string;
  use: string;
  preference: "open" | LogoStyle;
  format: "open" | LogoLayout;
  // Optional in the isolated admin sketchbook. Older briefs have no companion.
  secondary?: "none" | "monogram" | "symbol" | "surprise";
  initials?: string;
}

export function logoInitials(name:string) {
  return (name.normalize("NFC").match(/\p{L}[\p{L}\p{M}]*/gu) ?? [])
    .slice(0,3).map(word=>word.match(/^\p{L}\p{M}*/u)?.[0] ?? "").join("");
}

export interface SecondaryMark {
  kind: "monogram" | "symbol";
  initials?: string;
  story: string;
  construction: string;
  art: MarkArt;
}

// The four short lines are the approved copy for the sketch page.
// When missing, the artist derives the four captions inside the same drawing
// request. No transcript is shown unless validated copy is available.
export interface SketchNotes {
  origin: string;
  revision: string;
  meaning: string;
  test: string;
}

export interface SketchConcept {
  title: string;
  idea: string;
  construction: string;
  rationale: string;
  notes?: SketchNotes;
  mark?: SecondaryMark;
  // One-based reference into the public evidence for this design.
  source?: number;
}

export interface LogoDirection {
  id: string;
  title: string;
  story: string;
  rationale: string;
  review: string;
  style: LogoStyle;
  layout: LogoLayout;
  ink: string;
  spacing: number;
  svg: string;
  black: string;
  white: string;
  digest: string;
}

export interface LogoLabView {
  revision: number;
  brief: LogoBrief;
  sourceRevision?: string;
  lockedName: boolean;
  stale: boolean;
  explored: number;
  directions: LogoDirection[];
  approvedId: string | null;
  recipe?: unknown;
  history: {revision: number; name: string; title: string}[];
}

export type LogoAction =
  | {action: "explore"; brief: LogoBrief; confirmed: true}
  | {action: "refine"; id: string; ink: string; spacing: number; layout: LogoLayout; style: LogoStyle}
  | {action: "approve"; id: string; digest: string; confirmed: true}
  | {action: "restore"; version: number};

export type LogoRequest = LogoAction & {revision: number; sourceRevision?: string; recipe?: unknown};
