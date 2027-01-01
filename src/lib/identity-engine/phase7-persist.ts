// Persist Phase 7 production validation, render proofs and the Studio
// handoff manifest in identity:v1 JSONB. Full SVG bodies stay in the
// reconstruction snapshot; the handoff row stores hashes and summaries.

import { needsMetadataCompaction, snapshotKey, type createIdentityStore } from "./store";
import type { IdentityState } from "./types";
import type { StudioHandoffV1 } from "./studio-handoff";
import type { RenderProofSuite } from "./render-proofs";
import type { ProductionSvgReport } from "./production-validator";

type Store = ReturnType<typeof createIdentityStore>;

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
  // A test handoff must never be compacted into a production record.
  if (input.handoff && (input.state.registration?.testProof || input.handoff.testProof ||
      input.handoff.logo_variants.some(v=>v.status==="test_proof"))) throw Error("test_proof_only");
  if (input.validation) {
    const version = await nextSnapshotVersion(input.store, "prodval");
    await input.store.putSnapshot("prodval", version, input.validation);
  }
  if (input.proofs) {
    const version = await nextSnapshotVersion(input.store, "proofs");
    await input.store.putSnapshot("proofs", version, {
      schema: input.proofs.schema,
      status: input.proofs.status,
      ...(input.proofs.information?.length ? {information: input.proofs.information} : {}),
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
        ...(input.handoff.namingCulture?{namingCulture:input.handoff.namingCulture}:{}),
        generated_at: input.handoff.generated_at,
        identity_system: input.handoff.identity_system,
        approvals: input.handoff.approvals,
        logo_variants: input.handoff.logo_variants.map(({kind,asset_id,version,sha256})=>({kind,asset_id,version,sha256})),
      }
      : input.state.production_handoff,
  };

  if (needsMetadataCompaction(next)) {
    const compact: IdentityState = {
      ...next,
      colour: next.colour ? { ...next.colour, contrast_matrix: next.colour.contrast_matrix.slice(0, 8) } : undefined,
    };
    return input.store.writeState(input.expectedRevision, compact);
  }
  return input.store.writeState(input.expectedRevision, next);
}
