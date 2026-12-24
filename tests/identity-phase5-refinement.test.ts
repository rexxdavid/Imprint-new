import test from "node:test";
import assert from "node:assert/strict";
import { freshCostLedger, recordSpend } from "../src/lib/identity-engine/budget";
import { applyTargetedRefinement, emptyRefinementLedger, MAX_TARGETED_REFINEMENTS, RefinementError } from "../src/lib/identity-engine/refinement";
import {
  advanceRegistryStatus,
  approveRegisteredAsset,
  findRegistryAsset,
  registerVersionedAsset,
} from "../src/lib/identity-engine/asset-registry";
import { ON, phase5System } from "./identity-phase5-helpers";

const scope = {
  engine: "colour" as const,
  element: "contrast_pair",
  must_change: "Raise the failing body-text pair to WCAG AA.",
  must_stay_intact: ["selected logo", "approved typography", "kept colours"],
};

test("Targeted refinement mutates only the failing asset and leaves approved assets intact", async () => {
  const ready = await phase5System({ kind: "early", session_id: "phase5-refine-scope" });
  let registry = registerVersionedAsset(ready.registry, {
    asset_id: "colour-board",
    kind: "colour_board",
    payload: { pair: "fail" },
    status: "reviewed",
    env: ON,
  });
  registry = approveRegisteredAsset(
    advanceRegistryStatus(registry, { asset_id: "logo-primary", to: "approved", env: ON }),
    { asset_id: "logo-primary", env: ON },
  );
  const logoDigest = findRegistryAsset(registry, "logo-primary")?.digest;
  const refined = applyTargetedRefinement({
    ledger: emptyRefinementLedger(),
    cost_ledger: freshCostLedger(),
    request: scope,
    registry,
    target_asset_ids: ["colour-board"],
    payloads: { "colour-board": { pair: "aa" } },
    env: ON,
  });
  assert.equal(refined.status, "applied");
  assert.deepEqual(refined.mutated_asset_ids, ["colour-board"]);
  assert.equal(findRegistryAsset(refined.registry, "logo-primary")?.digest, logoDigest);
  assert.equal(findRegistryAsset(refined.registry, "logo-primary")?.status, "approved");
  assert.equal(findRegistryAsset(refined.registry, "colour-board")?.version, 2);
  assert.ok(refined.preserved_asset_ids.includes("logo-primary"));
});

test("Targeted refinement enforces max 2 refinements and a $5 budget_exhausted hard stop", async () => {
  const ready = await phase5System({ kind: "sidestep", session_id: "phase5-refine-budget" });
  let registry = registerVersionedAsset(ready.registry, {
    asset_id: "type-hierarchy",
    kind: "typography_specimen",
    payload: { hierarchy: "v1" },
    status: "reviewed",
    env: ON,
  });
  let ledger = emptyRefinementLedger();
  let cost = freshCostLedger();
  for (let i = 0; i < MAX_TARGETED_REFINEMENTS; i++) {
    const next = applyTargetedRefinement({
      ledger,
      cost_ledger: cost,
      request: { ...scope, engine: "typography", element: "hierarchy" },
      registry,
      target_asset_ids: ["type-hierarchy"],
      payloads: { "type-hierarchy": { hierarchy: "v" + (i + 2) } },
      env: ON,
    });
    assert.equal(next.status, "applied");
    ledger = next.ledger;
    cost = next.cost_ledger;
    registry = next.registry;
  }
  const third = applyTargetedRefinement({
    ledger,
    cost_ledger: cost,
    request: { ...scope, engine: "typography", element: "hierarchy" },
    registry,
    target_asset_ids: ["type-hierarchy"],
    env: ON,
  });
  assert.equal(third.status, "refinement_limit");
  assert.deepEqual(third.mutated_asset_ids, []);
  assert.equal(findRegistryAsset(third.registry, "type-hierarchy")?.version, findRegistryAsset(registry, "type-hierarchy")?.version);

  const exhausted = recordSpend(freshCostLedger(), "prior", 4.9);
  const blocked = applyTargetedRefinement({
    ledger: emptyRefinementLedger(),
    cost_ledger: exhausted,
    request: scope,
    registry,
    target_asset_ids: ["type-hierarchy"],
    cost_usd: 0.35,
    env: ON,
  });
  assert.equal(blocked.status, "budget_exhausted");
  assert.deepEqual(blocked.mutated_asset_ids, []);
  assert.equal(blocked.cost_ledger.spent_usd, exhausted.spent_usd);
});

test("Approved artwork cannot be mutated unless the customer requests refinement", async () => {
  const ready = await phase5System({ kind: "early", session_id: "phase5-refine-immutable" });
  const approved = approveRegisteredAsset(
    advanceRegistryStatus(ready.registry, { asset_id: "logo-primary", to: "approved", env: ON }),
    { asset_id: "logo-primary", env: ON },
  );
  assert.throws(() => applyTargetedRefinement({
    ledger: emptyRefinementLedger(),
    cost_ledger: freshCostLedger(),
    request: { engine: "logo", element: "primary", must_change: "Redraw the mark.", must_stay_intact: ["letter geometry"] },
    registry: approved,
    target_asset_ids: ["logo-primary"],
    env: ON,
  }), (error: unknown) => error instanceof RefinementError && error.code === "approved_artwork_immutable");
});
