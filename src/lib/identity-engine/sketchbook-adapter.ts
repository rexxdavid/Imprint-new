// Provider-independent sketchbook adapter. gpt-image-1 is the provisional
// default config only. Live generation stays off. The $5 QA cap hard-stops
// with budget_exhausted. Preview WebP thumbnails are never reconstruction
// sources.

import { digestOf } from "./digest";
import { requireIdentitySystem } from "./flag";
import { assertBudgetAvailable, freshCostLedger, recordSpend, reserveCost } from "./budget";
import {
  PROVISIONAL_SKETCH_PROVIDER,
  createDisabledRenderAdapter,
  emptyBenchmarkRecord,
  validateBenchmarkRecord,
} from "./render-adapter";
import {
  PREVIEW_WEBP_MAX_BYTES,
  assertReconstructionSource,
  buildSketchStorageRecord,
  validatePreviewThumbnail,
} from "./sketch-storage";
import type {
  IdentityCostLedger,
  ProviderBenchmarkRecord,
  SketchBrief,
  SketchRenderResult,
  SketchStorageRecord,
  VisualRenderAdapter,
} from "./types";

export const LIVE_SKETCH_FLAG = "IMPRINT_ENABLE_IDENTITY_LIVE_SKETCHES";
export const DEFAULT_SKETCH_COST_USD = 0.04;

export function liveSketchGenerationAuthorised(env: Record<string, string | undefined> = process.env): boolean {
  return env.IMPRINT_ENABLE_IDENTITY_SYSTEM === "1" && env[LIVE_SKETCH_FLAG] === "1";
}

export interface SketchbookRenderOutcome {
  result: SketchRenderResult;
  storage: SketchStorageRecord;
  ledger: IdentityCostLedger;
  live_call_attempted: boolean;
}

export function createSketchbookAdapter(input: {
  adapter?: VisualRenderAdapter;
  env?: Record<string, string | undefined>;
} = {}): VisualRenderAdapter {
  const env = input.env ?? process.env;
  if (!liveSketchGenerationAuthorised(env)) return createDisabledRenderAdapter();
  return input.adapter ?? createDisabledRenderAdapter();
}

export async function renderSketchThroughSketchbook(input: {
  brief: SketchBrief;
  sketch_id: string;
  ledger?: IdentityCostLedger;
  adapter?: VisualRenderAdapter;
  preview_bytes?: Uint8Array;
  original_bytes?: Uint8Array;
  estimated_cost_usd?: number;
  env?: Record<string, string | undefined>;
}): Promise<SketchbookRenderOutcome> {
  const env = input.env ?? {};
  requireIdentitySystem(env);
  let ledger = input.ledger ?? freshCostLedger();
  const cost = input.estimated_cost_usd ?? DEFAULT_SKETCH_COST_USD;
  assertBudgetAvailable(ledger, cost);
  ledger = reserveCost(ledger, "sketch:" + input.sketch_id, cost);

  const adapter = createSketchbookAdapter({ adapter: input.adapter, env });
  const result = await adapter.renderSketch(input.brief);
  const live = liveSketchGenerationAuthorised(env) && !result.disabled;
  if (result.disabled || !live) {
    ledger = recordSpend(ledger, "sketch:" + input.sketch_id, 0);
    const storage = buildSketchStorageRecord({
      sketch_id: input.sketch_id,
      preview_bytes: input.preview_bytes,
    });
    return {
      result: { ...result, disabled: true, reason: result.reason ?? "live_generation_disabled" },
      storage,
      ledger,
      live_call_attempted: false,
    };
  }

  ledger = recordSpend(ledger, "sketch:" + input.sketch_id, cost);
  if (input.preview_bytes) {
    const preview = validatePreviewThumbnail(input.preview_bytes);
    if (!preview.ok) throw new Error(preview.reason);
  }
  const storage = buildSketchStorageRecord({
    sketch_id: input.sketch_id,
    preview_bytes: input.preview_bytes,
    original_digest: input.original_bytes ? digestOf(Buffer.from(input.original_bytes).toString("base64")) : undefined,
    original_bytes: input.original_bytes?.length,
  });
  return { result, storage, ledger, live_call_attempted: true };
}

export function rejectPreviewAsReconstructionSource(kind: "preview_thumbnail" | "original_full_resolution" | "vector_blueprint"): void {
  assertReconstructionSource({ kind });
}

export function recordProviderBenchmark(input: {
  provider?: string;
  model?: string;
  brief: SketchBrief;
  originality: string;
  spelling_accuracy: string;
  instruction_adherence: string;
  letterform_quality?: string;
  reconstruction_difficulty: string;
  speed_ms: number;
  cost_usd: number;
}): ProviderBenchmarkRecord {
  const record: ProviderBenchmarkRecord = {
    ...emptyBenchmarkRecord(
      input.provider ?? PROVISIONAL_SKETCH_PROVIDER.provider,
      input.model ?? PROVISIONAL_SKETCH_PROVIDER.model,
      digestOf(input.brief),
    ),
    originality: input.originality,
    spelling_accuracy: input.spelling_accuracy,
    instruction_adherence: input.instruction_adherence,
    letterform_quality: input.letterform_quality ?? "",
    reconstruction_difficulty: input.reconstruction_difficulty,
    speed_ms: input.speed_ms,
    cost_usd: input.cost_usd,
  };
  const valid = validateBenchmarkRecord(record);
  if (!valid.ok) throw new Error("invalid_benchmark:" + valid.errors.join(","));
  return record;
}

export { PREVIEW_WEBP_MAX_BYTES, PROVISIONAL_SKETCH_PROVIDER };
