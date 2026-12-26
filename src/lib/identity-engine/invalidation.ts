import { sameRef } from "./digest";
import type { IdentityAssetRecord, SharedIdentityContext, StaleDecision, VersionRef } from "./types";

export interface UpstreamSnapshot {
  dna: VersionRef;
  approved_name: VersionRef;
  intake: VersionRef;
}

export function detectUpstreamChanges(previous: UpstreamSnapshot, next: UpstreamSnapshot): string[] {
  const changed: string[] = [];
  if (!sameRef(previous.dna, next.dna)) changed.push("brand_dna");
  if (!sameRef(previous.approved_name, next.approved_name)) changed.push("approved_name");
  if (!sameRef(previous.intake, next.intake)) changed.push("intake_assets");
  return changed;
}

const DOWNSTREAM = ["name_intelligence", "visual_discovery", "research", "logo", "typography", "colour", "visual_language", "approvals", "gate4", "handoff"];

export function invalidateApprovals(input: {
  context: SharedIdentityContext;
  next_upstream: UpstreamSnapshot;
  assets: IdentityAssetRecord[];
}): { context: SharedIdentityContext; assets: IdentityAssetRecord[]; stale: StaleDecision[] } {
  const changed = detectUpstreamChanges(input.context.upstream, input.next_upstream);
  if (!changed.length) {
    return { context: input.context, assets: input.assets, stale: input.context.stale_decisions };
  }
  const preserved = input.assets.map((asset) => ({ ...asset, preserved: true, status: asset.status === "approved" ? "needs_review" as const : asset.status }));
  const stale: StaleDecision[] = DOWNSTREAM.map((stage) => ({
    stage,
    reason: "upstream_changed:" + changed.join(","),
    status: "needs_review",
    preserved_asset_ids: preserved.map((asset) => asset.asset_id),
  }));
  return {
    context: {
      ...input.context,
      upstream: input.next_upstream,
      stale_decisions: stale,
      approved_decisions: input.context.approved_decisions,
    },
    assets: preserved,
    stale,
  };
}
