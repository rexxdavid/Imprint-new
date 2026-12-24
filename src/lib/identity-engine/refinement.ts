// Targeted refinement engine. At most two refinements per session, inside the
// $5 QA cap. A refinement names the failing engine and element and never
// regenerates or mutates already-approved assets unless the customer asked.

import { requireIdentitySystem } from "./flag";
import { recordSpend, remainingBudget } from "./budget";
import { mutateRegisteredAsset } from "./asset-registry";
import {
  REFINEMENT_VERSION,
  type AssetRegistry,
  type IdentityCostLedger,
  type RefinementLedger,
  type TargetedRefinementScope,
} from "./types";

export const MAX_TARGETED_REFINEMENTS = 2 as const;
export const DEFAULT_REFINEMENT_COST_USD = 0.35;

export function emptyRefinementLedger(): RefinementLedger {
  return {
    schema: REFINEMENT_VERSION,
    max_refinements: MAX_TARGETED_REFINEMENTS,
    used: 0,
    remaining: MAX_TARGETED_REFINEMENTS,
    entries: [],
  };
}

export class RefinementError extends Error {
  constructor(readonly code: "budget_exhausted" | "refinement_limit" | "approved_artwork_immutable" | "invalid_refinement_scope") {
    super(code);
    this.name = "RefinementError";
  }
}

function assertScope(request: TargetedRefinementScope): void {
  if (!request.engine.trim() || !request.element.trim() || !request.must_change.trim()) {
    throw new RefinementError("invalid_refinement_scope");
  }
  if (!request.must_stay_intact.length) throw new RefinementError("invalid_refinement_scope");
}

export function applyTargetedRefinement(input: {
  ledger: RefinementLedger;
  cost_ledger: IdentityCostLedger;
  request: TargetedRefinementScope;
  registry: AssetRegistry;
  target_asset_ids: string[];
  payloads?: Record<string, unknown>;
  customer_refinement_requested?: boolean;
  cost_usd?: number;
  at?: string;
  env?: Record<string, string | undefined>;
}): {
  ledger: RefinementLedger;
  cost_ledger: IdentityCostLedger;
  registry: AssetRegistry;
  status: "applied" | "budget_exhausted" | "refinement_limit";
  mutated_asset_ids: string[];
  preserved_asset_ids: string[];
} {
  requireIdentitySystem(input.env);
  assertScope(input.request);
  const at = input.at ?? new Date().toISOString();
  const cost = input.cost_usd ?? DEFAULT_REFINEMENT_COST_USD;
  const approvedIds = input.registry.assets.filter((asset) => asset.status === "approved" || asset.immutable).map((asset) => asset.asset_id);
  const preserved = input.registry.assets
    .filter((asset) => !input.target_asset_ids.includes(asset.asset_id) || approvedIds.includes(asset.asset_id))
    .map((asset) => asset.asset_id);

  if (input.ledger.used >= MAX_TARGETED_REFINEMENTS) {
    const entry = {
      id: "ref-" + (input.ledger.entries.length + 1),
      at,
      request: input.request,
      cost_usd: 0,
      status: "refinement_limit" as const,
      mutated_asset_ids: [] as string[],
      preserved_asset_ids: input.registry.assets.map((asset) => asset.asset_id),
    };
    return {
      ledger: { ...input.ledger, remaining: 0, entries: [...input.ledger.entries, entry] },
      cost_ledger: input.cost_ledger,
      registry: input.registry,
      status: "refinement_limit",
      mutated_asset_ids: [],
      preserved_asset_ids: entry.preserved_asset_ids,
    };
  }

  if (remainingBudget(input.cost_ledger) + 1e-9 < cost) {
    const entry = {
      id: "ref-" + (input.ledger.entries.length + 1),
      at,
      request: input.request,
      cost_usd: 0,
      status: "budget_exhausted" as const,
      mutated_asset_ids: [] as string[],
      preserved_asset_ids: input.registry.assets.map((asset) => asset.asset_id),
    };
    return {
      ledger: { ...input.ledger, entries: [...input.ledger.entries, entry] },
      cost_ledger: input.cost_ledger,
      registry: input.registry,
      status: "budget_exhausted",
      mutated_asset_ids: [],
      preserved_asset_ids: entry.preserved_asset_ids,
    };
  }

  const blockedApproved = input.target_asset_ids.filter((id) => approvedIds.includes(id) && !input.customer_refinement_requested);
  if (blockedApproved.length) throw new RefinementError("approved_artwork_immutable");

  let registry = input.registry;
  const mutated: string[] = [];
  for (const asset_id of input.target_asset_ids) {
    const payload = input.payloads?.[asset_id] ?? { refined: input.request.element, must_change: input.request.must_change, at };
    registry = mutateRegisteredAsset(registry, {
      asset_id,
      payload,
      customer_refinement_requested: input.customer_refinement_requested,
      at,
      env: input.env,
    });
    mutated.push(asset_id);
  }

  let cost_ledger: IdentityCostLedger;
  try {
    cost_ledger = recordSpend(input.cost_ledger, "refinement:" + (input.ledger.used + 1), cost);
  } catch (error) {
    if (error instanceof Error && error.message === "budget_exhausted") {
      throw new RefinementError("budget_exhausted");
    }
    throw error;
  }

  const used = input.ledger.used + 1;
  const entry = {
    id: "ref-" + (input.ledger.entries.length + 1),
    at,
    request: input.request,
    cost_usd: cost,
    status: "applied" as const,
    mutated_asset_ids: mutated,
    preserved_asset_ids: preserved.filter((id) => !mutated.includes(id)),
  };
  return {
    ledger: {
      ...input.ledger,
      used,
      remaining: MAX_TARGETED_REFINEMENTS - used,
      entries: [...input.ledger.entries, entry],
    },
    cost_ledger,
    registry,
    status: "applied",
    mutated_asset_ids: mutated,
    preserved_asset_ids: entry.preserved_asset_ids,
  };
}

export function refinementStopsWithoutDegrading(result: { status: string; mutated_asset_ids: string[] }): boolean {
  if (result.status === "applied") return true;
  return result.mutated_asset_ids.length === 0;
}
