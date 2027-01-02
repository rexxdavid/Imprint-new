// Truthful Identity progress. A stage is complete only when its persisted
// checkpoint exists. Later records never invent earlier stages.

import type { IdentityState } from "./types";

export const IDENTITY_PROGRESS_STAGES = [
  { id: "part9", label: "Part 9" },
  { id: "research", label: "Research" },
  { id: "gate1", label: "Gate 1" },
  { id: "concepts", label: "Concepts & Reconstruction" },
  { id: "gate2", label: "Gate 2" },
  { id: "typography_colour", label: "Typography & Colour" },
  { id: "gate3", label: "Gate 3" },
  { id: "gate4_approval", label: "Gate 4 & Approval" },
] as const;

export type IdentityProgressStageId = (typeof IDENTITY_PROGRESS_STAGES)[number]["id"];

export interface IdentityProgressStage {
  id: IdentityProgressStageId;
  label: string;
  complete: boolean;
  current: boolean;
}

export interface IdentityProgress {
  stages: IdentityProgressStage[];
  current: IdentityProgressStageId | "complete";
  completed_count: number;
  fabricated: false;
}

function checkpointPresent(state: IdentityState, id: IdentityProgressStageId): boolean {
  switch (id) {
    case "part9":
      return !!state.visual_discovery;
    case "research":
      return !!state.research;
    case "gate1":
      return !!state.gate1;
    case "concepts":
      return !!(state.concepts?.length || state.reconstruction || state.experimentation_log);
    case "gate2":
      return !!state.gate2;
    case "typography_colour":
      return !!(state.typography && state.colour);
    case "gate3":
      return !!state.gate3;
    case "gate4_approval":
      return !!state.gate4;
  }
}

export function identityCheckpointProgress(state: IdentityState): IdentityProgress {
  const flags = IDENTITY_PROGRESS_STAGES.map((stage) => checkpointPresent(state, stage.id));
  const firstIncomplete = flags.findIndex((complete) => !complete);
  const stages = IDENTITY_PROGRESS_STAGES.map((stage, index) => ({
    id: stage.id,
    label: stage.label,
    complete: flags[index],
    current: firstIncomplete === -1 ? false : index === firstIncomplete,
  }));
  return {
    stages,
    current: firstIncomplete === -1 ? "complete" : IDENTITY_PROGRESS_STAGES[firstIncomplete].id,
    completed_count: flags.filter(Boolean).length,
    fabricated: false,
  };
}

export function progressNeverFabricates(progress: IdentityProgress, state: IdentityState): boolean {
  if (progress.fabricated) return false;
  return progress.stages.every((stage) => stage.complete === checkpointPresent(state, stage.id));
}
