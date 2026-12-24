import type {
  NameDimensionId,
  NameInfluenceAudit,
  NameInfluenceTrace,
  NameIntelligenceProfile,
} from "./types";

const REQUIRED: NameDimensionId[] = [
  "d01_literal_and_implied_meaning",
  "d05_letterform_opportunities",
  "d10_literal_traps_to_avoid",
  "d11_influence",
];

function dimensionFilled(profile: NameIntelligenceProfile, id: NameDimensionId): boolean {
  const field = profile[id];
  const value = field.value;
  if (Array.isArray(value)) return value.length > 0;
  if (value && typeof value === "object") {
    return Object.values(value).some((item) => Array.isArray(item) ? item.length > 0 : typeof item === "string" ? item.trim().length > 0 : typeof item === "number");
  }
  return false;
}

export function emptyInfluenceTrace(engine: NameInfluenceTrace["engine"], profile: NameIntelligenceProfile): NameInfluenceTrace {
  return {
    engine,
    profile: profile.profile,
    used: [],
    ignored_relevant: [],
    overly_literal: [],
    forced_interpretations: [],
  };
}

export function auditNameInfluence(profile: NameIntelligenceProfile, trace: NameInfluenceTrace): NameInfluenceAudit {
  const reasons: string[] = [];
  if (trace.profile.digest !== profile.profile.digest || trace.profile.version !== profile.profile.version) {
    reasons.push("influence_trace_cites_stale_name_profile");
  }
  const used = new Set(trace.used.map((item) => item.dimension));
  const unused_required_dimensions = REQUIRED.filter((id) => dimensionFilled(profile, id) && !used.has(id));
  if (unused_required_dimensions.length) reasons.push("relevant_name_intelligence_ignored");
  if (trace.ignored_relevant.length) reasons.push("engine_reported_ignored_insights");
  if (trace.overly_literal.length) reasons.push("overly_literal_visual_metaphor");
  if (trace.forced_interpretations.length) reasons.push("forced_name_interpretation");

  const traps = new Set(profile.d10_literal_traps_to_avoid.value.map((item) => item.trap.toLowerCase()));
  for (const item of trace.used) {
    if (item.dimension === "d10_literal_traps_to_avoid") continue;
    for (const trap of traps) {
      if (trap && item.decision.toLowerCase().includes(trap)) {
        reasons.push("decision_illustrates_literal_trap");
      }
    }
  }

  return {
    status: reasons.length ? "needs_review" : "pass",
    ignored: trace.ignored_relevant,
    overly_literal: trace.overly_literal,
    forced_interpretations: trace.forced_interpretations,
    unused_required_dimensions,
    reasons: [...new Set(reasons)],
  };
}
