// Justification-based anti-habit monitor. Repetition is allowed when it is the
// best fit for this brand; ungrounded reuse of habitual faces or palettes is flagged.

import type { AntiHabitReport } from "./types";

export interface BrandFontRun {
  brand: string;
  families: string[];
  justification?: string;
}

export interface BrandColourRun {
  brand: string;
  hexes: string[];
  justification?: string;
}

const HABITUAL_FONTS = new Set(["inter", "newsreader", "roboto", "helvetica neue"]);
const GENERIC_JUSTIFICATION = /^(clean|modern|neutral|safe|default|standard|popular|widely used)(\s+(sans|serif|font|type|choice))?$/i;

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/["']/g, "").replace(/\s+/g, " ");
}

function grounded(justification: string | undefined): boolean {
  const text = (justification ?? "").trim();
  if (text.length < 24) return false;
  if (GENERIC_JUSTIFICATION.test(text)) return false;
  return true;
}

export function countFontUsage(history: BrandFontRun[]): { family: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const run of history) {
    for (const family of new Set(run.families.map(normalize))) {
      counts.set(family, (counts.get(family) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([family, count]) => ({ family, count }))
    .sort((a, b) => b.count - a.count || a.family.localeCompare(b.family));
}

export function evaluateFontAntiHabit(input: {
  brand: string;
  families: string[];
  justifications: Record<string, string>;
  history: BrandFontRun[];
}): AntiHabitReport {
  const usage = countFontUsage(input.history);
  const reasons: string[] = [];
  let repeated = false;
  const justifications: string[] = [];

  for (const family of input.families) {
    const key = normalize(family);
    const prior = usage.find((item) => item.family === key)?.count ?? 0;
    const justification = input.justifications[family] ?? input.justifications[key] ?? "";
    if (prior >= 1) {
      repeated = true;
      if (grounded(justification)) justifications.push(family + ": " + justification);
      else reasons.push("repeated_without_brand_justification:" + family);
    }
    if (HABITUAL_FONTS.has(key) && !grounded(justification)) {
      reasons.push("habitual_font_without_brand_justification:" + family);
    }
  }

  return {
    supporting_font_usage_across_brands: usage,
    repeated,
    justification_if_repeated: justifications.length ? justifications.join(" | ") : undefined,
    flagged: reasons.length > 0,
    reasons,
  };
}

export function evaluateColourAntiHabit(input: {
  brand: string;
  hexes: string[];
  justification?: string;
  history: BrandColourRun[];
}): { repeated_palette: boolean; flagged: boolean; justification_if_repeated?: string; reasons: string[] } {
  const signature = [...input.hexes].map((hex) => hex.trim().toUpperCase()).sort().join("|");
  const repeats = input.history.filter((run) => {
    if (run.brand.toLowerCase() === input.brand.toLowerCase()) return false;
    return [...run.hexes].map((hex) => hex.trim().toUpperCase()).sort().join("|") === signature && signature.length > 0;
  });
  const reasons: string[] = [];
  if (repeats.length && !grounded(input.justification)) {
    reasons.push("repeated_palette_without_brand_justification");
  }
  return {
    repeated_palette: repeats.length > 0,
    flagged: reasons.length > 0,
    justification_if_repeated: repeats.length && grounded(input.justification) ? input.justification : undefined,
    reasons,
  };
}
