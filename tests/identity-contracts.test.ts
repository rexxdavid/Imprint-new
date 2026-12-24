import test from "node:test";
import assert from "node:assert/strict";
import { planCreativeExploration, convergeDirections } from "../src/lib/identity-engine/divergence";
import { buildBlindCriticInput, criticSeesGeneratorRationale } from "../src/lib/identity-engine/critic";
import { buildNameIntelligenceProfile } from "../src/lib/identity-engine/name-intelligence";
import { versionRef } from "../src/lib/identity-engine/digest";
import {
  PROVISIONAL_SKETCH_PROVIDER, createDisabledRenderAdapter, emptyBenchmarkRecord, validateBenchmarkRecord,
} from "../src/lib/identity-engine/render-adapter";
import {
  PREVIEW_WEBP_MAX_BYTES, validatePreviewThumbnail, buildSketchStorageRecord, assertReconstructionSource,
} from "../src/lib/identity-engine/sketch-storage";
import { freshCostLedger, reserveCost } from "../src/lib/identity-engine/budget";

function webp(size: number): Uint8Array {
  const bytes = new Uint8Array(Math.max(size, 12));
  bytes.set(Buffer.from("RIFF"), 0);
  bytes[4] = (bytes.length - 8) & 255;
  bytes.set(Buffer.from("WEBP"), 8);
  return bytes.subarray(0, size);
}

test("Creative divergence plans distinct territories and converges to 2-3 strongest directions", () => {
  const plan = planCreativeExploration({ complexity: "standard", budget_ok: true });
  assert.deepEqual(plan.territories, ["typographic", "conceptual", "symbolic", "unexpected"]);
  assert.equal(plan.target_explorations.min, 12);
  assert.equal(plan.target_explorations.max, 16);
  assert.equal(plan.target_explorations.quality_over_quota, true);
  assert.equal(plan.present_to_customer.max, 3);
  const tight = planCreativeExploration({ budget_ok: false });
  assert.ok(tight.target_explorations.max < 12);
  const result = convergeDirections([
    { id: "a", territory: "typographic", verdict: "strong", distinct: true },
    { id: "b", territory: "conceptual", verdict: "strong", distinct: true },
    { id: "c", territory: "symbolic", verdict: "strong", distinct: true },
    { id: "d", territory: "unexpected", verdict: "strong", distinct: true },
    { id: "e", territory: "typographic", verdict: "strong", distinct: false },
    { id: "f", territory: "conceptual", verdict: "weak", distinct: true },
  ]);
  assert.equal(result.presented.length, 3);
  assert.ok(result.eliminated.some((item) => item.reason === "repetitive_or_superficial_variation"));
});

test("Blind critic input includes brand context and excludes generator rationale", () => {
  const profile = buildNameIntelligenceProfile({
    name: "Early Club",
    name_source: "kept_existing_name",
    approved_name_ref: versionRef("approved-name", 1, { name: "Early Club" }),
    brand_dna_ref: versionRef("brand-dna", 1, { audience: "early risers" }),
  });
  const input = buildBlindCriticInput({
    rendered_output: { artifact_id: "sketch-1", kind: "sketch", digest: "abc" },
    brand_dna: profile.brand_dna_ref,
    approved_name: "Early Club",
    name_intelligence: profile,
    visual_discovery: null,
    asset_constraints: [{ asset: "logo", disposition: "keep", keep_invariants: ["exact geometry"] }],
  });
  assert.equal(input.approved_name, "Early Club");
  assert.equal(input.name_intelligence.schema, "name-intelligence/v1");
  assert.equal(criticSeesGeneratorRationale(input), false);
  assert.throws(() => buildBlindCriticInput({
    rendered_output: input.rendered_output,
    brand_dna: input.brand_dna,
    approved_name: input.approved_name,
    name_intelligence: input.name_intelligence,
    visual_discovery: input.visual_discovery,
    asset_constraints: input.asset_constraints,
    generator_rationale: "because we liked the story",
  } as never), /must_not_see/);
});

test("Sketch previews are temporary WebP thumbnails and never the reconstruction source", () => {
  assert.equal(PREVIEW_WEBP_MAX_BYTES, 40_000);
  assert.equal(validatePreviewThumbnail(webp(1200)).ok, true);
  assert.equal(validatePreviewThumbnail(webp(40_001)).ok, false);
  const record = buildSketchStorageRecord({ sketch_id: "s1", preview_bytes: webp(800), original_digest: "orig", original_bytes: 240_000 });
  assert.equal(record.preview.temporary, true);
  assert.equal(record.preview.reconstruction_source, false);
  assert.equal(record.original_ref.slot, "dedicated_asset_storage");
  assert.equal(record.original_ref.finalized, false);
  assert.equal(record.reconstruction_requires, "original_full_resolution");
  assert.throws(() => assertReconstructionSource({ kind: "preview_thumbnail" }), /preview_thumbnail/);
  assertReconstructionSource({ kind: "original_full_resolution" });
});

test("Visual render adapter stays provider-independent and refuses live Phase 1 calls", async () => {
  assert.equal(PROVISIONAL_SKETCH_PROVIDER.model, "gpt-image-1");
  assert.equal(PROVISIONAL_SKETCH_PROVIDER.live_calls_authorised, false);
  const adapter = createDisabledRenderAdapter();
  const result = await adapter.renderSketch({ brand_name: "Early Club", concept_story: "belonging", territory: "conceptual", constraints: [] });
  assert.equal(result.disabled, true);
  assert.equal(result.reason, "live_generation_disabled");
  const other = createDisabledRenderAdapter({ provider: "fal", model: "future-logo-model" });
  assert.equal(other.provider, "fal");
  const bench = emptyBenchmarkRecord("openai", "gpt-image-1", "brief");
  assert.equal(validateBenchmarkRecord(bench).ok, true);
  assert.ok("originality" in bench && "spelling_accuracy" in bench && "instruction_adherence" in bench);
  assert.ok("reconstruction_difficulty" in bench && "speed_ms" in bench && "cost_usd" in bench);
});

test("Cost ledger skeleton enforces the $5 QA cap without making paid calls", () => {
  let ledger = freshCostLedger();
  ledger = reserveCost(ledger, "name-profile", 0.4);
  assert.equal(ledger.reserved_usd, 0.4);
  assert.throws(() => reserveCost(ledger, "sketches", 5), /budget_exhausted/);
});
