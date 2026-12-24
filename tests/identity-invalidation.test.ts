import test from "node:test";
import assert from "node:assert/strict";
import { initialMemory, type AvaMemory } from "../src/lib/ava-supervisor";
import { buildSharedIdentityContext } from "../src/lib/identity-engine/context";
import { detectUpstreamChanges, invalidateApprovals } from "../src/lib/identity-engine/invalidation";
import { registerAsset } from "../src/lib/identity-engine/registry";
import { versionRef } from "../src/lib/identity-engine/digest";
import { add } from "./naming-fixtures";

function memory(audience: string): AvaMemory {
  const m: AvaMemory = { ...initialMemory(), startingFromScratch: false, done: true, focus: "", question: "" };
  add(m, "brand", "confirmed", "Early Club");
  add(m, "audience", "confirmed", audience);
  add(m, "offer", "confirmed", "A neighbourhood bakery for early risers.");
  m.materials = {
    stage: "established", business: "Early Club", keep: "Keep the brand name.", change: "",
    references: [], assets: [{ kind: "name", note: "Early Club", disposition: "keep" }], uploads: [],
  };
  return m;
}

test("Upstream DNA or name changes flag downstream decisions without deleting approved assets", () => {
  const first = buildSharedIdentityContext({ session_id: "inv-1", memory: memory("Early risers nearby.") });
  const approved = registerAsset({ asset_id: "logo-primary", kind: "logo_variant", payload: { svg: "<svg/>" }, status: "approved" });
  const next = buildSharedIdentityContext({
    session_id: "inv-1",
    memory: memory("Night-shift workers."),
    previous: first.context,
  });
  const changed = detectUpstreamChanges(first.context.upstream, next.context.upstream);
  assert.ok(changed.includes("brand_dna"));
  const result = invalidateApprovals({
    context: { ...first.context, approved_decisions: [{ stage: "logo", decision: "stacked wordmark", ref: versionRef("logo", 1, { id: "logo-primary" }) }] },
    next_upstream: next.context.upstream,
    assets: [approved],
  });
  assert.ok(result.stale.every((item) => item.status === "needs_review"));
  assert.ok(result.stale.some((item) => item.stage === "logo"));
  assert.equal(result.assets[0].preserved, true);
  assert.equal(result.assets[0].asset_id, "logo-primary");
  assert.equal(result.assets[0].status, "needs_review");
  assert.equal(result.context.approved_decisions.length, 1);
});

test("Unchanged upstream hashes leave approvals intact", () => {
  const first = buildSharedIdentityContext({ session_id: "inv-2", memory: memory("Early risers nearby.") });
  const approved = registerAsset({ asset_id: "logo-primary", kind: "logo_variant", payload: { svg: "<svg/>" }, status: "approved" });
  const result = invalidateApprovals({ context: first.context, next_upstream: first.context.upstream, assets: [approved] });
  assert.deepEqual(result.stale, []);
  assert.equal(result.assets[0].status, "approved");
});
