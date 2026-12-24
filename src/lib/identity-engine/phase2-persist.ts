// Persist Part 9, research and Gate 1 records in versioned identity:v1 JSONB.
// Full payloads live in insert-only snapshots; state keeps the latest records
// when they fit the 50 KB row budget.

import { IDENTITY_ROW_BUDGET, IdentityStoreError, type createIdentityStore } from "./store";
import type {
  CreativeResearchDossier,
  IdentityState,
  SharedIdentityContext,
  SupervisorGate1Report,
  VisualDiscoveryRecord,
} from "./types";

type Store = ReturnType<typeof createIdentityStore>;

function bytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}

export function attachPhase2Refs(
  context: SharedIdentityContext,
  discovery: VisualDiscoveryRecord,
  research: CreativeResearchDossier,
): SharedIdentityContext {
  return {
    ...context,
    visual_discovery: discovery.record,
    research: research.dossier,
  };
}

export async function persistPhase2Records(input: {
  store: Store;
  expectedRevision: number;
  state: IdentityState;
  discovery?: VisualDiscoveryRecord;
  research?: CreativeResearchDossier;
  gate1?: SupervisorGate1Report;
}): Promise<IdentityState> {
  if (input.discovery) {
    await input.store.putSnapshot("discovery", input.discovery.record.version, input.discovery);
  }
  if (input.research) {
    await input.store.putSnapshot("research", input.research.dossier.version, input.research);
  }
  if (input.gate1) {
    await input.store.putSnapshot("gate1", 1, input.gate1);
  }

  const next: IdentityState = {
    ...input.state,
    visual_discovery: input.discovery ?? input.state.visual_discovery,
    research: input.research ?? input.state.research,
    gate1: input.gate1 ?? input.state.gate1,
    influence_traces: input.research
      ? [...input.state.influence_traces.filter((trace) => trace.engine !== "research"), input.research.name_influence]
      : input.state.influence_traces,
  };

  if (bytes(next) > IDENTITY_ROW_BUDGET) {
    const compact: IdentityState = {
      ...next,
      visual_discovery: next.visual_discovery,
      research: undefined,
      gate1: next.gate1,
    };
    if (bytes(compact) > IDENTITY_ROW_BUDGET) throw new IdentityStoreError("row_budget_exceeded", 413);
    return input.store.writeState(input.expectedRevision, compact);
  }
  return input.store.writeState(input.expectedRevision, next);
}
