// Persist Gate 4, refinement ledger, approvals, admin exceptions and the
// Asset Registry in versioned identity:v1 JSONB. Full payloads live in
// insert-only snapshots. Optimistic concurrency and the 50 KB row budget apply.

import { IDENTITY_ROW_BUDGET, IdentityStoreError, type createIdentityStore } from "./store";
import type {
  ApprovalLedger,
  AssetRegistry,
  IdentityState,
  RefinementLedger,
  SupervisorGate4Report,
  SupervisorOrchestratorReport,
} from "./types";

type Store = ReturnType<typeof createIdentityStore>;

function bytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}

function compactRegistry(registry: AssetRegistry): AssetRegistry {
  return {
    ...registry,
    assets: registry.assets.map((asset) => ({
      ...asset,
      history: asset.history.slice(-4),
    })),
  };
}

export async function persistPhase5Records(input: {
  store: Store;
  expectedRevision: number;
  state: IdentityState;
  gate4?: SupervisorGate4Report;
  orchestrator?: SupervisorOrchestratorReport;
  refinement?: RefinementLedger;
  approvals?: ApprovalLedger;
  registry?: AssetRegistry;
}): Promise<IdentityState> {
  if (input.gate4) await input.store.putSnapshot("gate4", 1, input.gate4);
  if (input.orchestrator) await input.store.putSnapshot("supervisor", 1, {
    schema: input.orchestrator.schema,
    decision: input.orchestrator.decision,
    reasons: input.orchestrator.reasons,
    gates: input.orchestrator.gates,
    technical_invariants_override: input.orchestrator.technical_invariants_override,
  });
  if (input.refinement) await input.store.putSnapshot("refinements", 1, input.refinement);
  if (input.approvals) {
    await input.store.putSnapshot("approvals", 1, input.approvals);
    if (input.approvals.exceptions.length) await input.store.putSnapshot("exceptions", 1, input.approvals.exceptions);
  }
  if (input.registry) await input.store.putSnapshot("registry", 1, compactRegistry(input.registry));

  const next: IdentityState = {
    ...input.state,
    gate4: input.gate4 ?? input.state.gate4,
    refinement_ledger: input.refinement ?? input.state.refinement_ledger,
    approvals: input.approvals ?? input.state.approvals,
    asset_registry: input.registry ? compactRegistry(input.registry) : input.state.asset_registry,
    assets: input.registry
      ? input.registry.assets.map((asset) => ({
        asset_id: asset.asset_id,
        kind: asset.kind,
        version: asset.version,
        digest: asset.digest,
        status: asset.status,
        preserved: true,
      }))
      : input.state.assets,
    cost_ledger: input.state.cost_ledger,
    stale_decisions: input.state.stale_decisions,
  };

  if (bytes(next) > IDENTITY_ROW_BUDGET) {
    const compact: IdentityState = {
      ...next,
      reconstruction: next.reconstruction ? { ...next.reconstruction, svg: "" } : undefined,
      experimentation_log: next.experimentation_log
        ? { ...next.experimentation_log, explorations: next.experimentation_log.explorations.slice(0, 6) }
        : undefined,
      colour: next.colour ? { ...next.colour, contrast_matrix: next.colour.contrast_matrix.slice(0, 8) } : undefined,
      asset_registry: next.asset_registry ? compactRegistry(next.asset_registry) : undefined,
    };
    if (bytes(compact) > IDENTITY_ROW_BUDGET) throw new IdentityStoreError("row_budget_exceeded", 413);
    return input.store.writeState(input.expectedRevision, compact);
  }
  return input.store.writeState(input.expectedRevision, next);
}
