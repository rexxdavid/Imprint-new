import type { AssetLock, BlindCriticInput, NameIntelligenceProfile, VersionRef, VisualDiscoveryRecord } from "./types";

const FORBIDDEN_KEYS = ["generator_rationale", "rationale", "concept_story", "prompt", "why_we_made_this"];

export function buildBlindCriticInput(input: {
  rendered_output: BlindCriticInput["rendered_output"];
  brand_dna: VersionRef;
  approved_name: string;
  name_intelligence: NameIntelligenceProfile;
  visual_discovery: VisualDiscoveryRecord | null;
  asset_constraints: AssetLock[];
}): BlindCriticInput {
  if (criticSeesGeneratorRationale(input)) throw new Error("blind_critic_must_not_see_generator_rationale");
  const payload: BlindCriticInput = {
    schema: "blind-critic-input/v1",
    rendered_output: input.rendered_output,
    brand_dna: input.brand_dna,
    approved_name: input.approved_name,
    name_intelligence: input.name_intelligence,
    visual_discovery: input.visual_discovery,
    asset_constraints: input.asset_constraints,
  };
  assertBlindCriticInput(payload);
  return payload;
}

export function assertBlindCriticInput(value: unknown): asserts value is BlindCriticInput {
  if (!value || typeof value !== "object") throw new Error("invalid_blind_critic_input");
  const record = value as Record<string, unknown>;
  for (const key of FORBIDDEN_KEYS) {
    if (key in record) throw new Error("blind_critic_must_not_see_generator_rationale");
  }
  if (record.schema !== "blind-critic-input/v1") throw new Error("invalid_blind_critic_input");
  if (typeof record.approved_name !== "string" || !record.approved_name.trim()) throw new Error("approved_name_required");
  if (!record.brand_dna || !record.name_intelligence || !Array.isArray(record.asset_constraints)) {
    throw new Error("blind_critic_missing_brand_context");
  }
}

export function criticSeesGeneratorRationale(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  return FORBIDDEN_KEYS.some((key) => key in (value as Record<string, unknown>));
}
