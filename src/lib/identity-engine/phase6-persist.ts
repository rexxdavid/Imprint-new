// Persist Phase 6 approval, refinement and admin-exception writes in
// identity:v1 JSONB. Snapshot versions increment. No new tables.

import { IDENTITY_ROW_BUDGET, IdentityStoreError, snapshotKey, type createIdentityStore } from "./store";
import type { ApprovalLedger, AssetRegistry, IdentityState, ReconstructionResult, RefinementLedger } from "./types";

type Store = ReturnType<typeof createIdentityStore>;

function bytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}

async function nextSnapshotVersion(store: Store, kind: string): Promise<number> {
  const keys = await store.listIdentityKeys();
  const prefix = snapshotKey(kind, 1).replace(/:v1$/, ":v");
  const versions = keys
    .filter((key) => key.startsWith(prefix))
    .map((key) => Number(key.slice(prefix.length)))
    .filter((value) => Number.isSafeInteger(value) && value >= 1);
  return (versions.length ? Math.max(...versions) : 0) + 1;
}

export async function persistPhase6Records(input: {
  store: Store;
  expectedRevision: number;
  state: IdentityState;
  approvals?: ApprovalLedger;
  refinement?: RefinementLedger;
  registry?: AssetRegistry;
  reconstruction?: ReconstructionResult;
}): Promise<IdentityState> {
  if (input.approvals) {
    const version = await nextSnapshotVersion(input.store, "approvals");
    await input.store.putSnapshot("approvals", version, input.approvals);
    if (input.approvals.exceptions.length) {
      const exceptionVersion = await nextSnapshotVersion(input.store, "exceptions");
      await input.store.putSnapshot("exceptions", exceptionVersion, input.approvals.exceptions);
    }
  }
  if (input.refinement) {
    const version = await nextSnapshotVersion(input.store, "refinements");
    await input.store.putSnapshot("refinements", version, input.refinement);
  }
  if (input.registry) {
    const version = await nextSnapshotVersion(input.store, "registry");
    await input.store.putSnapshot("registry", version, input.registry);
  }
  if (input.reconstruction) {
    const version = await nextSnapshotVersion(input.store, "reconstruction");
    await input.store.putSnapshot("reconstruction", version, {
      schema: input.reconstruction.schema,
      status: input.reconstruction.status,
      track: input.reconstruction.track,
      human_inspection: input.reconstruction.human_inspection ?? null,
      hygiene: input.reconstruction.hygiene,
    });
  }

  const next: IdentityState = {
    ...input.state,
    approvals: input.approvals ?? input.state.approvals,
    refinement_ledger: input.refinement ?? input.state.refinement_ledger,
    asset_registry: input.registry ?? input.state.asset_registry,
    reconstruction: input.reconstruction ?? input.state.reconstruction,
    cost_ledger: input.state.cost_ledger,
    stale_decisions: input.state.stale_decisions,
  };

  if (bytes(next) > IDENTITY_ROW_BUDGET) {
    const compact: IdentityState = {
      ...next,
      reconstruction: next.reconstruction ? { ...next.reconstruction, svg: next.reconstruction.svg.slice(0, 4000) } : undefined,
      colour: next.colour ? { ...next.colour, contrast_matrix: next.colour.contrast_matrix.slice(0, 8) } : undefined,
    };
    if (bytes(compact) > IDENTITY_ROW_BUDGET) throw new IdentityStoreError("row_budget_exceeded", 413);
    return input.store.writeState(input.expectedRevision, compact);
  }
  return input.store.writeState(input.expectedRevision, next);
}
