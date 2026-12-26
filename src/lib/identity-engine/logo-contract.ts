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
}

// The four short lines are the approved copy for the sketch page.
// Keep this optional for signed, unexpired studies from the previous release.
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
}

// Only shortlisted concepts can appear in a drawing ticket. The review
// belongs to the admin's report and never grants rendering authority.
export interface ConceptReview {
  title: string;
  idea: string;
  construction: string;
  source: number;
  score?: number;
  rationale?: string;
  outcome: "shortlisted" | "incomplete" | "transferable" | "score" | "notes" | "similar" | "limit";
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
