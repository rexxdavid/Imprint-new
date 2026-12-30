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

// Browser-only study cues. Keep them outside the provider brief and drawing ticket.
export type LogoStyleEvidence = {
  typeLock:"open"|"keep"|"refine";
  colourLock:"open"|"keep"|"refine";
  preservedType?:string[];
  preservedColours?:string[];
  typeSignals:string[];
  colourSignals:string[];
  research:string[];
};

// Keep the session reference in memory. Persist only the reviewed evidence.
// Private review evidence stays outside the provider prompt, story and client response.
export type LogoProject = import("./types").PrivateReviewEvidence & {
  sessionId:string;
  sourceRevision:string;
  nameSource:"naming"|"kept";
  namingCulture?:string;
  sharedSource?:import("../shared-brief-store").BriefPointer;
  brief:LogoBrief;
  publicTopic:string;
  sources:string[];
  styleEvidence?:LogoStyleEvidence;
  storyFacts?:import("../studio-live/story").StoryFacts;
  symbolEvidence?:string[];
  designEvidence?:string[];
  // Kept masters are only attached by the private, non-generating review route.
  keptMaster?:{fileId:string;ink:string;svg:string;digest:string};
  scope?:{keepMark?:boolean;decision:"refine"|"replace"|"undecided"|"new";resolve:string[];instruction:string;missingDetail:boolean};
};
export type LogoProjectRef = Pick<LogoProject,"sessionId"|"sourceRevision">;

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

// These are proposed design notes for the review panel. They are not
// a transcript of the lettering that the image model actually rendered.
export interface SketchNotes {
  origin: string;
  revision: string;
  meaning: string;
  test: string;
}

// Earlier encrypted studies and existing drawing tickets have no strategy.
export interface LogoStrategy {
  form:"wordmark"|"lettermark"|"monogram"|"abstract"|"pictorial"|"emblem"|"mascot"|"combination"|"typographic-symbol";
  technique:"direct"|"negative-space"|"illustrated"|"dynamic";
  why:string;
  feature:string;
  basis?:string;
  presentation?:"name"|"symbol"|"lockup";
  insight?:string;
  // Drawing proposals only. The actual sketches and independent observations
  // live in Development. Keep earlier tickets with no proposals readable.
  studies?:{left:string;right:string};
  standaloneUse?:string;
}

export interface SketchConcept {
  strategy?:LogoStrategy;
  title: string;
  idea: string;
  construction: string;
  rationale: string;
  process?: { source:string; extraction:string; application:string };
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

// Only the owner preview and the dedicated, post-selection symbol study carry these facts.
export type SymbolInput = {
  brief:LogoBrief; facts:string[]; topic:string;
  wordmark:{index:number;version:number;title:string;idea:string;construction:string;feedback:string;
    primary?:Pick<LogoStrategy,"form"|"technique"|"feature">;
    optics?:{aspect:number;ink:number;edgeVariation:number}};

};
export type SymbolIdea = {
  title:string; anchors:string[]; story:string; construction:string; distinction:string;
  source:number; art:MarkArt;
};
export type SymbolStudy = {
  findings:string[]; sources:{title:string;url:string;description?:string}[];
  directions:SymbolIdea[]; costUSD:number; explored:number;
};
