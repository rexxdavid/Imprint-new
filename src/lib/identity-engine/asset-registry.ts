// Full versioned Asset Registry. Every asset keeps its history. Rejected
// directions and unselected alternatives stay as calibration evidence.
// Approved artwork is immutable unless the customer explicitly requests
// refinement. Upstream invalidation flags needs_review and never deletes.

import { digestOf } from "./digest";
import { requireIdentitySystem } from "./flag";
import { detectUpstreamChanges, type UpstreamSnapshot } from "./invalidation";
import { advanceStatus, canAdvanceStatus, isPhase3Status } from "./status-ladder";
import {
  ASSET_REGISTRY_VERSION,
  type ApprovalLedger,
  type AssetRegistry,
  type AssetRegistryStatus,
  type ConceptDisposition,
  type IdentityAssetRecord,
  type Phase3AssetStatus,
  type ReconstructionTrack,
  type SharedIdentityContext,
  type StaleDecision,
  type VersionedAssetRecord,
} from "./types";

const DOWNSTREAM_STAGES = [
  "name_intelligence",
  "visual_discovery",
  "research",
  "logo",
  "typography",
  "colour",
  "visual_language",
  "approvals",
  "gate4",
  "handoff",
] as const;

function nowIso(at?: string): string {
  return at ?? new Date().toISOString();
}

function historyEntry(asset: VersionedAssetRecord, at: string, reason?: string) {
  return { version: asset.version, digest: asset.digest, status: asset.status, at, reason };
}

export function emptyAssetRegistry(session_id: string): AssetRegistry {
  return { schema: ASSET_REGISTRY_VERSION, session_id, assets: [] };
}

export function findRegistryAsset(registry: AssetRegistry, asset_id: string): VersionedAssetRecord | undefined {
  return registry.assets.find((asset) => asset.asset_id === asset_id);
}

export function registerVersionedAsset(registry: AssetRegistry, input: {
  asset_id: string;
  kind: string;
  payload: unknown;
  status?: AssetRegistryStatus;
  disposition?: ConceptDisposition;
  track?: ReconstructionTrack;
  payload_ref?: string;
  at?: string;
  env?: Record<string, string | undefined>;
}): AssetRegistry {
  requireIdentitySystem(input.env);
  if (findRegistryAsset(registry, input.asset_id)) throw new Error("asset_already_registered:" + input.asset_id);
  const at = nowIso(input.at);
  const status = input.status ?? "sketch";
  const digest = digestOf(input.payload);
  const record: VersionedAssetRecord = {
    asset_id: input.asset_id,
    kind: input.kind,
    version: 1,
    digest,
    status,
    preserved: true,
    disposition: input.disposition,
    track: input.track,
    payload_ref: input.payload_ref,
    immutable: status === "approved",
    history: [{ version: 1, digest, status, at, reason: "registered" }],
  };
  return { ...registry, assets: [...registry.assets, record] };
}

export function recordRejectedDirection(registry: AssetRegistry, input: {
  asset_id: string;
  kind: string;
  payload: unknown;
  reason: string;
  at?: string;
  env?: Record<string, string | undefined>;
}): AssetRegistry {
  const next = registerVersionedAsset(registry, {
    ...input,
    status: "rejected",
    disposition: "rejected",
  });
  const asset = findRegistryAsset(next, input.asset_id)!;
  const at = nowIso(input.at);
  return replaceAsset(next, {
    ...asset,
    history: [...asset.history, historyEntry(asset, at, "rejected:" + input.reason)],
  });
}

export function recordUnselectedAlternative(registry: AssetRegistry, input: {
  asset_id: string;
  kind: string;
  payload: unknown;
  notes: string;
  at?: string;
  env?: Record<string, string | undefined>;
}): AssetRegistry {
  const next = registerVersionedAsset(registry, {
    ...input,
    status: "unselected_alternative",
    disposition: "unselected_alternative",
  });
  const asset = findRegistryAsset(next, input.asset_id)!;
  const at = nowIso(input.at);
  return replaceAsset(next, {
    ...asset,
    history: [...asset.history, historyEntry(asset, at, "unselected_alternative:" + input.notes)],
  });
}

function replaceAsset(registry: AssetRegistry, next: VersionedAssetRecord): AssetRegistry {
  return {
    ...registry,
    assets: registry.assets.map((asset) => asset.asset_id === next.asset_id ? next : asset),
  };
}

export function advanceRegistryStatus(registry: AssetRegistry, input: {
  asset_id: string;
  to: Phase3AssetStatus;
  track?: ReconstructionTrack;
  human_inspection_passed?: boolean;
  at?: string;
  env?: Record<string, string | undefined>;
}): AssetRegistry {
  requireIdentitySystem(input.env);
  const asset = findRegistryAsset(registry, input.asset_id);
  if (!asset) throw new Error("asset_missing:" + input.asset_id);
  if (asset.status === "rejected" || asset.status === "unselected_alternative") {
    throw new Error("calibration_history_is_immutable:" + asset.asset_id);
  }
  if (!isPhase3Status(asset.status) && asset.status !== "needs_review") {
    throw new Error("invalid_status_for_advance:" + asset.status);
  }
  const from = asset.status === "needs_review" ? "reviewed" : asset.status;
  if (!isPhase3Status(from) || !canAdvanceStatus(from, input.to)) {
    throw new Error("invalid_status_transition:" + asset.status + "->" + input.to);
  }
  const status = advanceStatus({
    from,
    to: input.to,
    track: input.track ?? asset.track,
    human_inspection_passed: input.human_inspection_passed,
    labelled_sketch: true,
  });
  const at = nowIso(input.at);
  const next: VersionedAssetRecord = {
    ...asset,
    status,
    immutable: status === "approved",
    history: [...asset.history, historyEntry({ ...asset, status }, at, "advanced:" + status)],
  };
  return replaceAsset(registry, next);
}

export function mutateRegisteredAsset(registry: AssetRegistry, input: {
  asset_id: string;
  payload: unknown;
  customer_refinement_requested?: boolean;
  at?: string;
  env?: Record<string, string | undefined>;
}): AssetRegistry {
  requireIdentitySystem(input.env);
  const asset = findRegistryAsset(registry, input.asset_id);
  if (!asset) throw new Error("asset_missing:" + input.asset_id);
  if (asset.status === "rejected" || asset.status === "unselected_alternative") {
    throw new Error("calibration_history_is_immutable:" + asset.asset_id);
  }
  if ((asset.immutable || asset.status === "approved") && !input.customer_refinement_requested) {
    throw new Error("approved_artwork_immutable:" + asset.asset_id);
  }
  const at = nowIso(input.at);
  const digest = digestOf(input.payload);
  const next: VersionedAssetRecord = {
    ...asset,
    version: asset.version + 1,
    digest,
    status: asset.status === "approved" ? "needs_review" : asset.status,
    immutable: false,
    history: [...asset.history, { version: asset.version + 1, digest, status: asset.status === "approved" ? "needs_review" : asset.status, at, reason: input.customer_refinement_requested ? "customer_refinement" : "targeted_refinement" }],
  };
  return replaceAsset(registry, next);
}

export function approveRegisteredAsset(registry: AssetRegistry, input: {
  asset_id: string;
  at?: string;
  env?: Record<string, string | undefined>;
}): AssetRegistry {
  requireIdentitySystem(input.env);
  const asset = findRegistryAsset(registry, input.asset_id);
  if (!asset) throw new Error("asset_missing:" + input.asset_id);
  if (asset.status !== "production_ready" && asset.status !== "approved") {
    throw new Error("approval_requires_production_ready:" + asset.asset_id);
  }
  const at = nowIso(input.at);
  const next: VersionedAssetRecord = {
    ...asset,
    status: "approved",
    immutable: true,
    history: [...asset.history, historyEntry({ ...asset, status: "approved" }, at, "customer_approved")],
  };
  return replaceAsset(registry, next);
}

export function registryToIdentityAssets(registry: AssetRegistry): IdentityAssetRecord[] {
  return registry.assets.map((asset) => ({
    asset_id: asset.asset_id,
    kind: asset.kind,
    version: asset.version,
    digest: asset.digest,
    status: asset.status,
    preserved: true,
  }));
}

export function preservedCalibrationHistory(registry: AssetRegistry): {
  rejected: VersionedAssetRecord[];
  unselected_alternatives: VersionedAssetRecord[];
} {
  return {
    rejected: registry.assets.filter((asset) => asset.status === "rejected" || asset.disposition === "rejected"),
    unselected_alternatives: registry.assets.filter((asset) => asset.status === "unselected_alternative" || asset.disposition === "unselected_alternative"),
  };
}

export function invalidateRegistryOnUpstreamChange(input: {
  context: SharedIdentityContext;
  next_upstream: UpstreamSnapshot;
  registry: AssetRegistry;
  approvals?: ApprovalLedger;
}): {
  context: SharedIdentityContext;
  registry: AssetRegistry;
  approvals?: ApprovalLedger;
  stale: StaleDecision[];
  deleted_asset_ids: [];
} {
  const changed = detectUpstreamChanges(input.context.upstream, input.next_upstream);
  if (!changed.length) {
    return {
      context: input.context,
      registry: input.registry,
      approvals: input.approvals,
      stale: input.context.stale_decisions,
      deleted_asset_ids: [],
    };
  }
  const at = nowIso();
  const assets = input.registry.assets.map((asset) => {
    const nextStatus: AssetRegistryStatus = asset.status === "rejected" || asset.status === "unselected_alternative"
      ? asset.status
      : "needs_review";
    return {
      ...asset,
      status: nextStatus,
      preserved: true as const,
      immutable: asset.status === "approved" ? true : asset.immutable,
      history: [...asset.history, historyEntry({ ...asset, status: nextStatus }, at, "upstream_changed:" + changed.join(","))],
    };
  });
  const stale: StaleDecision[] = DOWNSTREAM_STAGES.map((stage) => ({
    stage,
    reason: "upstream_changed:" + changed.join(","),
    status: "needs_review",
    preserved_asset_ids: assets.map((asset) => asset.asset_id),
  }));
  return {
    context: {
      ...input.context,
      upstream: input.next_upstream,
      stale_decisions: stale,
      approved_decisions: input.context.approved_decisions,
    },
    registry: { ...input.registry, assets },
    approvals: input.approvals
      ? {
        ...input.approvals,
        customer: input.approvals.customer.map((item) => ({ ...item })),
      }
      : undefined,
    stale,
    deleted_asset_ids: [],
  };
}
