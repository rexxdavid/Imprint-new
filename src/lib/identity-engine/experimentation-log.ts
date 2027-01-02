// Full experimentation log, including rejected explorations and reasons.
// Compact records persist under identity:v1:* snapshots.

import { emptyInfluenceTrace } from "./influence";
import {
  EXPERIMENTATION_LOG_VERSION,
  type ConceptDisposition,
  type ExperimentationLog,
  type ExperimentationRound,
  type ExplorationTerritory,
  type LogoConcept,
  type NameInfluenceTrace,
  type NameIntelligenceProfile,
} from "./types";

export function emptyExperimentationLog(profile: NameIntelligenceProfile, influence?: NameInfluenceTrace): ExperimentationLog {
  return {
    schema: EXPERIMENTATION_LOG_VERSION,
    explorations: [],
    rounds: [],
    strongest: [],
    name_influence: influence ?? emptyInfluenceTrace("logo", profile),
  };
}

export function recordExploration(log: ExperimentationLog, input: {
  id: string;
  concept: LogoConcept;
  disposition?: ConceptDisposition;
  rejection_reason?: string;
}): ExperimentationLog {
  return {
    ...log,
    explorations: [
      ...log.explorations.filter((item) => item.id !== input.id),
      {
        id: input.id,
        concept_id: input.concept.id,
        territory: input.concept.territory,
        story: input.concept.story,
        disposition: input.disposition ?? input.concept.disposition,
        rejection_reason: input.rejection_reason,
      },
    ],
  };
}

export function recordRound(log: ExperimentationLog, round: ExperimentationRound): ExperimentationLog {
  return { ...log, rounds: [...log.rounds.filter((item) => item.round !== round.round), round] };
}

export function recordStrongest(log: ExperimentationLog, strongest: ExperimentationLog["strongest"]): ExperimentationLog {
  return { ...log, strongest: strongest.slice(0, 3) };
}

export function rejectedExplorations(log: ExperimentationLog): ExperimentationLog["explorations"] {
  return log.explorations.filter((item) => item.disposition === "rejected" || item.disposition === "eliminated");
}

export function unselectedAlternatives(log: ExperimentationLog): ExperimentationLog["explorations"] {
  return log.explorations.filter((item) => item.disposition === "unselected_alternative");
}

export function logHasRejectionReasons(log: ExperimentationLog): boolean {
  return rejectedExplorations(log).every((item) => !!item.rejection_reason?.trim());
}

export function territoriesExplored(log: ExperimentationLog): ExplorationTerritory[] {
  return [...new Set(log.explorations.map((item) => item.territory))];
}
