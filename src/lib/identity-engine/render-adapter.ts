import type { ProviderBenchmarkRecord, SketchBrief, SketchRenderResult, VisualRenderAdapter } from "./types";

export const PROVISIONAL_SKETCH_PROVIDER = {
  provider: "openai",
  model: "gpt-image-1",
  status: "provisional_default_config",
  live_calls_authorised: false,
} as const;

export function createDisabledRenderAdapter(
  config: { id?: string; provider?: string; model?: string } = {},
): VisualRenderAdapter {
  return {
    id: config.id ?? "disabled-visual-render",
    provider: config.provider ?? PROVISIONAL_SKETCH_PROVIDER.provider,
    model: config.model ?? PROVISIONAL_SKETCH_PROVIDER.model,
    async renderSketch(_brief: SketchBrief): Promise<SketchRenderResult> {
      return {
        provider: config.provider ?? PROVISIONAL_SKETCH_PROVIDER.provider,
        model: config.model ?? PROVISIONAL_SKETCH_PROVIDER.model,
        disabled: true,
        reason: "live_generation_disabled",
      };
    },
  };
}

export function emptyBenchmarkRecord(provider: string, model: string, brief_digest: string): ProviderBenchmarkRecord {
  return {
    schema: "visual-provider-benchmark/v1",
    provider,
    model,
    brief_digest,
    originality: "",
    spelling_accuracy: "",
    instruction_adherence: "",
    letterform_quality: "",
    reconstruction_difficulty: "",
    speed_ms: 0,
    cost_usd: 0,
  };
}

export function validateBenchmarkRecord(record: ProviderBenchmarkRecord): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (record.schema !== "visual-provider-benchmark/v1") errors.push("schema");
  if (!record.provider || !record.model || !record.brief_digest) errors.push("identity");
  if (record.speed_ms < 0 || record.cost_usd < 0) errors.push("metrics");
  return { ok: errors.length === 0, errors };
}
