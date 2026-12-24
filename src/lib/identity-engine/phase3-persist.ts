// Persist Phase 3 concept, log, reconstruction and Gate 2 records in
// versioned identity:v1 JSONB. Full payloads live in insert-only snapshots.

import { IDENTITY_ROW_BUDGET, IdentityStoreError, type createIdentityStore } from "./store";
import type {
  ExperimentationLog,
  IdentityState,
  LogoConcept,
  ReconstructionResult,
  SupervisorGate2Report,
} from "./types";

type Store = ReturnType<typeof createIdentityStore>;

function bytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}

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
    const compact = { ...input.reconstruction, svg: input.reconstruction.svg.length > 20_000 ? input.reconstruction.svg.slice(0, 20_000) : input.reconstruction.svg };
    await input.store.putSnapshot("recon", 1, compact);
  }
  if (input.gate2) await input.store.putSnapshot("gate2", 1, input.gate2);

  const next: IdentityState = {
    ...input.state,
    concepts: input.concepts ?? input.state.concepts,
    experimentation_log: input.log ?? input.state.experimentation_log,
    reconstruction: input.reconstruction
      ? { ...input.reconstruction, svg: input.reconstruction.svg.length > 8_000 ? "" : input.reconstruction.svg }
      : input.state.reconstruction,
    gate2: input.gate2 ?? input.state.gate2,
    influence_traces: input.log
      ? [...input.state.influence_traces.filter((trace) => trace.engine !== "logo"), input.log.name_influence]
      : input.state.influence_traces,
  };

  if (bytes(next) > IDENTITY_ROW_BUDGET) {
    const compact: IdentityState = {
      ...next,
      experimentation_log: next.experimentation_log
        ? { ...next.experimentation_log, explorations: next.experimentation_log.explorations.slice(0, 8) }
        : undefined,
      reconstruction: next.reconstruction ? { ...next.reconstruction, svg: "" } : undefined,
    };
    if (bytes(compact) > IDENTITY_ROW_BUDGET) throw new IdentityStoreError("row_budget_exceeded", 413);
    return input.store.writeState(input.expectedRevision, compact);
  }
  return input.store.writeState(input.expectedRevision, next);
}
