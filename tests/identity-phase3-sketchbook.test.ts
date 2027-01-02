import test from "node:test";
import assert from "node:assert/strict";
import { freshCostLedger, reserveCost } from "../src/lib/identity-engine/budget";
import {
  LIVE_SKETCH_FLAG,
  createSketchbookAdapter,
  liveSketchGenerationAuthorised,
  recordProviderBenchmark,
  rejectPreviewAsReconstructionSource,
  renderSketchThroughSketchbook,
} from "../src/lib/identity-engine/sketchbook-adapter";
import { PROVISIONAL_SKETCH_PROVIDER } from "../src/lib/identity-engine/render-adapter";
import { ON } from "./identity-phase3-helpers";

function webp(size: number): Uint8Array {
  const bytes = new Uint8Array(Math.max(size, 12));
  bytes.set(Buffer.from("RIFF"), 0);
  bytes[4] = (bytes.length - 8) & 255;
  bytes.set(Buffer.from("WEBP"), 8);
  return bytes.subarray(0, size);
}

test("Sketchbook adapter stays default-off and never fires a paid call", async () => {
  assert.equal(liveSketchGenerationAuthorised({}), false);
  assert.equal(liveSketchGenerationAuthorised(ON), false);
  assert.equal(LIVE_SKETCH_FLAG, "IMPRINT_ENABLE_IDENTITY_LIVE_SKETCHES");
  const adapter = createSketchbookAdapter({ env: ON });
  const result = await adapter.renderSketch({ brand_name: "Early Club", concept_story: "belonging", territory: "conceptual", constraints: [] });
  assert.equal(result.disabled, true);
  assert.equal(result.reason, "live_generation_disabled");
  assert.equal(PROVISIONAL_SKETCH_PROVIDER.model, "gpt-image-1");
  const outcome = await renderSketchThroughSketchbook({
    brief: { brand_name: "Early Club", concept_story: "belonging", territory: "typographic", constraints: [] },
    sketch_id: "s1",
    preview_bytes: webp(800),
    env: ON,
  });
  assert.equal(outcome.live_call_attempted, false);
  assert.equal(outcome.result.reason, "live_generation_disabled");
  assert.equal(outcome.storage.preview.reconstruction_source, false);
  assert.equal(outcome.ledger.spent_usd, 0);
});

test("Sketchbook enforces the $5 cap, preview rejection and benchmark schema", async () => {
  let ledger = freshCostLedger();
  ledger = reserveCost(ledger, "prior", 4.98);
  await assert.rejects(() => renderSketchThroughSketchbook({
    brief: { brand_name: "SIDESTEP", concept_story: "flow", territory: "typographic", constraints: [] },
    sketch_id: "s2",
    ledger,
    estimated_cost_usd: 0.04,
    env: ON,
  }), /budget_exhausted/);
  assert.throws(() => rejectPreviewAsReconstructionSource("preview_thumbnail"), /preview_thumbnail/);
  rejectPreviewAsReconstructionSource("original_full_resolution");
  rejectPreviewAsReconstructionSource("vector_blueprint");
  const bench = recordProviderBenchmark({
    brief: { brand_name: "Early Club", concept_story: "belonging", territory: "conceptual", constraints: [] },
    originality: "fixture",
    spelling_accuracy: "exact",
    instruction_adherence: "n/a_live_disabled",
    reconstruction_difficulty: "track_a",
    speed_ms: 0,
    cost_usd: 0,
  });
  assert.equal(bench.schema, "visual-provider-benchmark/v1");
  assert.ok("originality" in bench && "spelling_accuracy" in bench && "instruction_adherence" in bench);
  assert.ok("reconstruction_difficulty" in bench && "speed_ms" in bench && "cost_usd" in bench);
});
