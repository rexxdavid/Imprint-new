// Persist Phase 3 concept, log, reconstruction and Gate 2 records in
// versioned identity:v1 JSONB. Full payloads live in insert-only snapshots.

import { needsMetadataCompaction, type createIdentityStore } from "./store";
import type {
  ExperimentationLog,
  IdentityState,
  LogoConcept,
  ReconstructionResult,
  SupervisorGate2Report,
} from "./types";

type Store = ReturnType<typeof createIdentityStore>;

export async function persistPhase3Records(input: {
  store: Store;
  expectedRevision: number;
  state: IdentityState;
  concepts?: LogoConcept[];
  log?: ExperimentationLog;
  reconstruction?: ReconstructionResult;
  gate2?: SupervisorGate2Report;
}): Promise<IdentityState> {
  if (input.concepts) await input.store.putSnapshot("concepts", 1, input.concepts);
  if (input.log) await input.store.putSnapshot("explog", 1, input.log);
  if (input.reconstruction) {
    await input.store.putSnapshot("recon", 1, input.reconstruction);
  }
  if (input.gate2) await input.store.putSnapshot("gate2", 1, input.gate2);

  const next: IdentityState = {
    ...input.state,
    concepts: input.concepts ?? input.state.concepts,
    experimentation_log: input.log ?? input.state.experimentation_log,
    reconstruction: input.reconstruction ?? input.state.reconstruction,
    gate2: input.gate2 ?? input.state.gate2,
    influence_traces: input.log
      ? [...input.state.influence_traces.filter((trace) => trace.engine !== "logo"), input.log.name_influence]
      : input.state.influence_traces,
  };

  if (needsMetadataCompaction(next)) {
    const compact: IdentityState = {
      ...next,
      experimentation_log: next.experimentation_log
        ? { ...next.experimentation_log, explorations: next.experimentation_log.explorations.slice(0, 8) }
        : undefined,
    };
    return input.store.writeState(input.expectedRevision, compact);
  }
  return input.store.writeState(input.expectedRevision, next);
}
