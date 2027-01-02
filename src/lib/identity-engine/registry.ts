import type { IdentityAssetRecord, LogoStatus } from "./types";
import { digestOf } from "./digest";

export function registerAsset(input: {
  asset_id: string;
  kind: string;
  version?: number;
  payload: unknown;
  status?: IdentityAssetRecord["status"];
}): IdentityAssetRecord {
  return {
    asset_id: input.asset_id,
    kind: input.kind,
    version: input.version ?? 1,
    digest: digestOf(input.payload),
    status: input.status ?? "sketch",
    preserved: true,
  };
}

export function markAssetNeedsReview(asset: IdentityAssetRecord): IdentityAssetRecord {
  return { ...asset, status: "needs_review", preserved: true };
}

export function preserveApprovedAssets(assets: IdentityAssetRecord[]): IdentityAssetRecord[] {
  return assets.map((asset) => ({ ...asset, preserved: true }));
}

export function isProductionStatus(status: LogoStatus | IdentityAssetRecord["status"]): boolean {
  return status === "production_ready";
}
