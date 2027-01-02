import type { NameIntelligenceProfile, TrapsUnion, VisualDiscoveryRecord } from "./types";

function unique(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const trimmed = value.replace(/\s+/g, " ").trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

export function buildTrapsUnion(input: {
  category_cliches: string[];
  profile: NameIntelligenceProfile;
  discovery: VisualDiscoveryRecord;
}): TrapsUnion {
  const category_cliches = unique(input.category_cliches);
  const name_literal_traps = unique(input.profile.d10_literal_traps_to_avoid.value.map((item) => item.trap));
  const customer_nos = unique([
    ...input.discovery.customer_nos,
    ...(Array.isArray(input.discovery.answers.absolute_nos.value)
      ? (input.discovery.answers.absolute_nos.value as unknown[]).map(String)
      : typeof input.discovery.answers.absolute_nos.value === "string"
        ? [input.discovery.answers.absolute_nos.value]
        : []),
  ]);
  return {
    category_cliches,
    name_literal_traps,
    customer_nos,
    union: unique([...category_cliches, ...name_literal_traps, ...customer_nos]),
  };
}

export function trapsUnionComplete(union: TrapsUnion, profile: NameIntelligenceProfile, discovery: VisualDiscoveryRecord): { ok: boolean; missing: string[] } {
  const expected = buildTrapsUnion({
    category_cliches: union.category_cliches,
    profile,
    discovery,
  });
  const have = new Set(union.union.map((item) => item.toLowerCase()));
  const missing = expected.union.filter((item) => !have.has(item.toLowerCase()));
  for (const trap of profile.d10_literal_traps_to_avoid.value) {
    if (!have.has(trap.trap.toLowerCase()) && !missing.includes(trap.trap)) missing.push(trap.trap);
  }
  for (const no of discovery.customer_nos) {
    if (no && !have.has(no.toLowerCase()) && !missing.includes(no)) missing.push(no);
  }
  return { ok: missing.length === 0, missing };
}

export function textHitsTrap(text: string, traps: string[]): string | undefined {
  const haystack = " " + text.toLowerCase() + " ";
  return traps.find((trap) => {
    const needle = trap.toLowerCase().trim();
    return needle.length >= 3 && haystack.includes(needle);
  });
}
