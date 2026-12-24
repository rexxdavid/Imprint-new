// Persist Phase 7 production validation, render proofs and the Studio
// handoff manifest in identity:v1 JSONB. Full SVG bodies stay in the
// reconstruction snapshot; the handoff row stores hashes and summaries.

import { IDENTITY_ROW_BUDGET, IdentityStoreError, snapshotKey, type createIdentityStore } from "./store";
import type { IdentityState } from "./types";
import type { StudioHandoffV1 } from "./studio-handoff";
import type { RenderProofSuite } from "./render-proofs";
import type { ProductionSvgReport } from "./production-validator";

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

export async function persistPhase7Records(input: {
  store: Store;
  expectedRevision: number;
  state: IdentityState;
  handoff?: StudioHandoffV1;
  validation?: ProductionSvgReport;
  proofs?: RenderProofSuite;
}): Promise<IdentityState> {
  if (input.validation) {
    const version = await nextSnapshotVersion(input.store, "prodval");
    await input.store.putSnapshot("prodval", version, input.validation);
  }
  if (input.proofs) {
    const version = await nextSnapshotVersion(input.store, "proofs");
    await input.store.putSnapshot("proofs", version, {
      schema: input.proofs.schema,
      status: input.proofs.status,
      proofs: input.proofs.proofs.map((proof) => ({
        kind: proof.kind,
        verdict: proof.verdict,
        metrics: proof.metrics,
        defects: proof.defects,
        raster_sha256: proof.raster_sha256,
      })),
    });
  }
  if (input.handoff) {
    const version = await nextSnapshotVersion(input.store, "handoff");
    await input.store.putSnapshot("handoff", version, input.handoff);
  }

  // Keep the 50 KB state row lean: the full manifest lives in the insert-only
  // handoff snapshot. State stores only the contract version and digest.
  const next: IdentityState = {
    ...input.state,
    production_handoff: input.handoff
      ? {
        contract_version: input.handoff.contract_version,
        session_id: input.handoff.session_id,
        generated_at: input.handoff.generated_at,
        identity_system: input.handoff.identity_system,
        approvals: input.handoff.approvals,
      } as IdentityState["production_handoff"]
      : input.state.production_handoff,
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
