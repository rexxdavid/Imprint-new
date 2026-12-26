import type { CreativeExplorationPlan, ExplorationTerritory } from "./types";

export const EXPLORATION_TERRITORIES: ExplorationTerritory[] = ["typographic", "conceptual", "symbolic", "unexpected"];

export function planCreativeExploration(input: { complexity?: "simple" | "standard" | "complex"; budget_ok?: boolean } = {}): CreativeExplorationPlan {
  const complexity = input.complexity ?? "standard";
  const budget_ok = input.budget_ok !== false;
  const max = !budget_ok ? 8 : complexity === "simple" ? 12 : complexity === "complex" ? 20 : 16;
  const min = !budget_ok ? 4 : complexity === "simple" ? 8 : 12;
  return {
    schema: "creative-divergence/v1",
    process: ["research", "distinct_exploration", "internal_sketching", "blind_critique", "elimination", "present_strongest"],
    territories: [...EXPLORATION_TERRITORIES],
    target_explorations: { min, max, quality_over_quota: true },
    present_to_customer: { min: 2, max: 3, quality_over_quota: true },
    budget_note: "Aim for 12–20 internal explorations where appropriate and within budget. Present 2–3 exceptional directions rather than filling a quota.",
  };
}

export function convergeDirections<T extends { id: string; territory: ExplorationTerritory; verdict: "strong" | "promising_needs_refinement" | "weak" | "off_brand"; distinct: boolean; score?: number }>(
  candidates: T[],
): { presented: T[]; eliminated: { id: string; reason: string }[] } {
  const eliminated: { id: string; reason: string }[] = [];
  const strong: T[] = [];
  const seenTerritory = new Set<ExplorationTerritory>();
  for (const candidate of candidates) {
    if (candidate.verdict === "weak" || candidate.verdict === "off_brand") {
      eliminated.push({ id: candidate.id, reason: candidate.verdict });
      continue;
    }
    if (!candidate.distinct) {
      eliminated.push({ id: candidate.id, reason: "repetitive_or_superficial_variation" });
      continue;
    }
    if (candidate.verdict !== "strong") {
      eliminated.push({ id: candidate.id, reason: "not_exceptional" });
      continue;
    }
    strong.push(candidate);

  }
  const presented: T[] = [];
  const score = (item: T) => (Number.isFinite(item.score) ? item.score! : 0) - (seenTerritory.has(item.territory) ? 3 : 0);
  while (strong.length && presented.length < 3) {
    strong.sort((a,b) => score(b) - score(a) || a.id.localeCompare(b.id));
    const best = strong.shift()!;
    seenTerritory.add(best.territory);
    presented.push(best);
  }
  for (const item of strong) eliminated.push({ id: item.id, reason: "lower_rank_after_comparison" });
  return { presented, eliminated };
}
