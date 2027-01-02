// Creative Research Dossier pipeline. Every cited competitor or benchmark
// must carry a retrieved source URL. Unavailable or partial research is
// recorded as an explicit gap. Live Firecrawl is never called from this
// module unless a future authorised provider is injected.

import { versionRef } from "./digest";
import { requireIdentitySystem } from "./flag";
import { emptyInfluenceTrace } from "./influence";
import { cleanResearchHit, createDisabledResearchProvider, isRetrievedUrl } from "./research-provider";
import { buildCreativeTerritories } from "./creative-territories";
import { buildTrapsUnion } from "./traps";
import {
  RESEARCH_DOSSIER_VERSION,
  type CreativeResearchDossier,
  type DnaSnapshot,
  type IdentityResearchProvider,
  type NameInfluenceTrace,
  type NameIntelligenceProfile,
  type ResearchHit,
  type ResearchSourceRecord,
  type VisualDiscoveryRecord,
} from "./types";

const MAX_COMPETITORS = 5;
const MAX_SOURCES = 12;

export interface ResearchQueryPlan {
  purpose: "competitors" | "category_visual" | "cross_industry";
  query: string;
}

export interface RunCreativeResearchInput {
  profile: NameIntelligenceProfile;
  dna: DnaSnapshot;
  discovery: VisualDiscoveryRecord;
  provider?: IdentityResearchProvider;
  env?: Record<string, string | undefined>;
  now?: () => string;
  territories?: CreativeResearchDossier["visual_territories"];
  influence?: NameInfluenceTrace;
}

function publicKeyword(value: string | undefined, fallback: string): string {
  const cleaned = (value ?? "").replace(/[^\p{L}\p{N} &'-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  return cleaned || fallback;
}

export function planResearchQueries(dna: DnaSnapshot, profile: NameIntelligenceProfile): ResearchQueryPlan[] {
  const industry = publicKeyword(dna.industry, "independent brand");
  const audience = publicKeyword(dna.audience, "customers");
  return [
    { purpose: "competitors", query: industry + " competing brands visual identity" },
    { purpose: "category_visual", query: industry + " brand identity visual conventions" },
    { purpose: "cross_industry", query: audience + " brands visual identity outside " + industry },
  ];
}

function titleLead(title: string): string {
  return title.split(/\s*[|:–—]\s*|\s+-\s+/u)[0]?.trim() ?? "";
}

function competitorName(hit: ResearchHit): string | undefined {
  const lead = titleLead(hit.title);
  if (!lead || lead.length < 2 || lead.length > 48) return;
  if (/^(?:\d|top\b|best\b|home\b|official\b)|(?:companies|brands|competitors|directory|review|list|guide|ranking)\b/i.test(lead)) {
    return;
  }
  return lead;
}

function snippetMentions(hit: ResearchHit, pattern: RegExp): boolean {
  return pattern.test(hit.title + " " + hit.description);
}

function conventionsFromHits(hits: { hit: ResearchHit; source: ResearchSourceRecord }[]): CreativeResearchDossier["category_conventions"] {
  const rules: { convention: string; pattern: RegExp }[] = [
    { convention: "wordmark-led identity", pattern: /\bwordmarks?\b/i },
    { convention: "pictorial category icon", pattern: /\b(icon|symbol|pictogram|illustrated)\b/i },
    { convention: "warm craft palette", pattern: /\b(warm|craft|handmade|earthy)\b/i },
    { convention: "restrained editorial layout", pattern: /\b(editorial|restrained|minimal)\b/i },
  ];
  return rules.flatMap((rule) => {
    const evidence = hits.filter((row) => snippetMentions(row.hit, rule.pattern)).map((row) => row.source.url);
    if (!evidence.length) return [];
    return [{
      convention: rule.convention,
      prevalence: evidence.length >= 2 ? "common" as const : "occasional" as const,
      evidence,
    }];
  });
}

function clichesFromHits(
  hits: { hit: ResearchHit; source: ResearchSourceRecord }[],
  profile: NameIntelligenceProfile,
): CreativeResearchDossier["category_cliches"] {
  const found: CreativeResearchDossier["category_cliches"] = [];
  const patterns: { cliche: string; pattern: RegExp; why: string }[] = [
    { cliche: "coffee cup", pattern: /\bcoffee cups?\b/i, why: "Category shorthand that any cafe could wear." },
    { cliche: "sunrise", pattern: /\bsunrise\b/i, why: "Literal morning illustration rather than a brand idea." },
    { cliche: "generic leaf", pattern: /\b(leaf|leaves|sprout)\b/i, why: "Default natural-product icon." },
    { cliche: "swoosh arrow", pattern: /\b(swoosh|arrow icon)\b/i, why: "Generic movement mark with no brand specificity." },
  ];
  for (const item of patterns) {
    const evidence = hits.filter((row) => snippetMentions(row.hit, item.pattern)).map((row) => row.source.url);
    if (evidence.length) found.push({ cliche: item.cliche, why_avoid: item.why, evidence });
  }
  for (const expectation of profile.d08_category_expectations.value) {
    if (found.some((item) => item.cliche.toLowerCase() === expectation.toLowerCase())) continue;
    const evidence = hits.filter((row) => snippetMentions(row.hit, new RegExp(expectation.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"))).map((row) => row.source.url);
    if (evidence.length) {
      found.push({
        cliche: expectation,
        why_avoid: "Name Intelligence already flags this as a category expectation to treat carefully.",
        evidence,
      });
    }
  }
  return found;
}

function crossIndustryFromHits(
  hits: { hit: ResearchHit; source: ResearchSourceRecord }[],
  industry: string,
): CreativeResearchDossier["cross_industry_references"] {
  return hits.slice(0, 3).flatMap((row) => {
    const name = competitorName(row.hit) ?? titleLead(row.hit.title);
    if (!name) return [];
    return [{
      reference: name,
      industry: "adjacent practice",
      principle_borrowed: "Borrow a principle of restraint or craft, never the other brand's look.",
      not_to_copy: "Do not copy " + name + " graphics, palette or lockup into this " + industry + " identity.",
      url: row.source.url,
      source: row.source.url,
    }];
  });
}

export function researchInfluenceTrace(
  profile: NameIntelligenceProfile,
  territories: CreativeResearchDossier["visual_territories"],
  traps: string[],
): NameInfluenceTrace {
  const used: NameInfluenceTrace["used"] = [];
  const add = (dimension: NameInfluenceTrace["used"][number]["dimension"], insight: string, decision: string) => {
    if (!insight.trim()) return;
    used.push({ dimension, insight: insight.slice(0, 160), decision: decision.slice(0, 200) });
  };
  add("d01_literal_and_implied_meaning", profile.d01_literal_and_implied_meaning.value.implied.join(", ") || profile.d01_literal_and_implied_meaning.value.literal.join(", "), "Frame research around implied meaning rather than a literal picture of the name.");
  add("d03_emotional_associations", profile.d03_emotional_associations.value.join(", "), "Use emotional associations to judge whether a competitor convention belongs here.");
  add("d05_letterform_opportunities", profile.d05_letterform_opportunities.value.distinctive_letters.join(", ") || "letterform metrics", "Open a typographic territory from the name's letterforms.");
  add("d06_visual_metaphors", profile.d06_visual_metaphors.value.join(", "), "Keep metaphors interpretive when scanning category symbols.");
  add("d07_narrative_opportunities", profile.d07_narrative_opportunities.value.join(", "), "Let narrative opportunities shape conceptual territories.");
  add("d08_category_expectations", profile.d08_category_expectations.value.join(", "), "Treat category expectations as conventions to inspect, not instructions to copy.");
  add("d09_unexpected_interpretations", profile.d09_unexpected_interpretations.value.join(", "), "Reserve an unexpected territory that competitors are unlikely to occupy.");
  add("d10_literal_traps_to_avoid", profile.d10_literal_traps_to_avoid.value.map((item) => item.trap).join(", "), "Carry literal traps into the research traps union: " + traps.slice(0, 6).join(", "));
  add("d11_influence", [...profile.d11_influence.value.art_direction, ...profile.d11_influence.value.typography].join(", "), "Let name influence steer art direction without forcing a single metaphor.");
  add("d12_wider_identity_potential", profile.d12_wider_identity_potential.value.join(", "), "Look beyond the logo when noting whitespace opportunities.");

  const overly_literal = territories.flatMap((territory) => {
    const hits = profile.d10_literal_traps_to_avoid.value.filter((trap) =>
      (territory.idea + " " + territory.name).toLowerCase().includes(trap.trap.toLowerCase())
      && !/avoid|refuse|without|rather than/i.test(territory.idea),
    );
    return hits.map((trap) => ({ trap: trap.trap, treatment: territory.id + " illustrates " + trap.trap }));
  });

  return {
    ...emptyInfluenceTrace("research", profile),
    used: used.filter((item) => item.insight),
    overly_literal,
  };
}

function compactSources(sources: ResearchSourceRecord[]): ResearchSourceRecord[] {
  const seen = new Set<string>();
  const out: ResearchSourceRecord[] = [];
  for (const source of sources) {
    if (seen.has(source.url)) continue;
    seen.add(source.url);
    out.push(source);
    if (out.length >= MAX_SOURCES) break;
  }
  return out;
}

export function rejectUnverifiedCitations(
  dossier: CreativeResearchDossier,
): { dossier: CreativeResearchDossier; rejected: string[] } {
  const sources = dossier.research_truthfulness.sources;
  const rejected: string[] = [...dossier.research_truthfulness.fabricated_citations_rejected];
  const competitors = dossier.competitors.filter((item) => {
    const ok = !!item.url && isRetrievedUrl(item.url, sources) && item.source === item.url;
    if (!ok) rejected.push(item.url || item.name || "missing_competitor_source");
    return ok;
  });
  const cross = dossier.cross_industry_references.filter((item) => {
    const ok = !!item.url && isRetrievedUrl(item.url, sources);
    if (!ok) rejected.push(item.url || item.reference || "missing_reference_source");
    return ok;
  });
  const conventions = dossier.category_conventions.map((item) => ({
    ...item,
    evidence: item.evidence.filter((url) => {
      const ok = isRetrievedUrl(url, sources);
      if (!ok) rejected.push(url);
      return ok;
    }),
  })).filter((item) => item.evidence.length > 0);
  const cliches = dossier.category_cliches.map((item) => ({
    ...item,
    evidence: item.evidence.filter((url) => isRetrievedUrl(url, sources)),
  }));
  return {
    rejected: [...new Set(rejected)],
    dossier: {
      ...dossier,
      competitors,
      cross_industry_references: cross,
      category_conventions: conventions,
      category_cliches: cliches,
      research_truthfulness: {
        ...dossier.research_truthfulness,
        fabricated_citations_rejected: [...new Set(rejected)],
      },
    },
  };
}

export async function runCreativeResearch(input: RunCreativeResearchInput): Promise<CreativeResearchDossier> {
  requireIdentitySystem(input.env);
  const provider = input.provider ?? createDisabledResearchProvider();
  if (provider.live_calls_authorised) throw new Error("live_research_not_authorised");
  const stamp = input.now ?? (() => new Date().toISOString());
  const queries = planResearchQueries(input.dna, input.profile);
  const sources: ResearchSourceRecord[] = [];
  const hitsByPurpose: Record<ResearchQueryPlan["purpose"], { hit: ResearchHit; source: ResearchSourceRecord }[]> = {
    competitors: [],
    category_visual: [],
    cross_industry: [],
  };
  const gaps: { field: string; reason: string }[] = [];
  let searches = 0;
  let unavailable: string | undefined;

  if (!provider.available()) {
    unavailable = "research_unavailable";
    gaps.push({ field: "research", reason: "Research provider unavailable; no competitor or benchmark is cited." });
  } else {
    for (const plan of queries) {
      searches += 1;
      const result = await provider.search(plan.query);
      if (result.status !== "completed") {
        gaps.push({ field: plan.purpose, reason: result.error || result.status });
        if (result.status === "unavailable") unavailable = result.error || "research_unavailable";
        continue;
      }
      if (!result.results.length) {
        gaps.push({ field: plan.purpose, reason: "search_returned_no_usable_sources" });
        continue;
      }
      for (const raw of result.results) {
        const hit = cleanResearchHit(raw);
        if (!hit) {
          gaps.push({ field: plan.purpose, reason: "unusable_or_unsafe_source_discarded" });
          continue;
        }
        const source: ResearchSourceRecord = {
          url: hit.url,
          title: hit.title,
          retrieved_at: stamp(),
          query: plan.query,
          provider: provider.id,
        };
        sources.push(source);
        hitsByPurpose[plan.purpose].push({ hit, source });
      }
    }
  }

  const retrieved = compactSources(sources);
  const retrievedUrls = new Set(retrieved.map((item) => item.url));
  const keepRetrieved = <T extends { source: ResearchSourceRecord }>(rows: T[]) => rows.filter((row) => retrievedUrls.has(row.source.url));

  const competitorHits = keepRetrieved(hitsByPurpose.competitors);
  const competitors: CreativeResearchDossier["competitors"] = [];
  for (const row of competitorHits) {
    const name = competitorName(row.hit);
    if (!name) continue;
    if (competitors.some((item) => item.url === row.source.url || item.name.toLowerCase() === name.toLowerCase())) continue;
    competitors.push({
      name,
      url: row.source.url,
      conventions_used: conventionsFromHits([row]).map((item) => item.convention),
      source: row.source.url,
    });
    if (competitors.length >= MAX_COMPETITORS) break;
  }
  if (!unavailable && !competitors.length) {
    gaps.push({ field: "competitors", reason: "No competitor could be cited with a retrieved source URL." });
  }

  const visualHits = keepRetrieved([...hitsByPurpose.category_visual, ...hitsByPurpose.competitors]);
  const category_conventions = conventionsFromHits(visualHits);
  const category_cliches = clichesFromHits(visualHits, input.profile);
  if (!unavailable && !category_cliches.length) {
    gaps.push({ field: "category_cliches", reason: "No category cliché was evidenced by a retrieved source; none were invented." });
  }

  const cross_industry_references = crossIndustryFromHits(keepRetrieved(hitsByPurpose.cross_industry), publicKeyword(input.dna.industry, "this category"));
  if (!unavailable && !cross_industry_references.length) {
    gaps.push({ field: "cross_industry_references", reason: "No cross-industry benchmark carried a retrieved URL." });
  }

  const traps_union = buildTrapsUnion({
    category_cliches: category_cliches.map((item) => item.cliche),
    profile: input.profile,
    discovery: input.discovery,
  });
  const visual_territories = input.territories ?? buildCreativeTerritories({
    profile: input.profile,
    dna: input.dna,
    discovery: input.discovery,
    traps: traps_union.union,
  });
  const name_influence = input.influence ?? researchInfluenceTrace(input.profile, visual_territories, traps_union.union);

  const whitespace_opportunities = [
    traps_union.union.length ? "Avoid the traps union and occupy a territory competitors have not evidenced." : "Look for category whitespace once sources are available.",
    input.profile.d09_unexpected_interpretations.value[0]
      ? "Unexpected reading: " + input.profile.d09_unexpected_interpretations.value[0]
      : "Unexpected interpretations remain a research gap until Name Intelligence is filled.",
  ];

  const body = {
    context_inputs: {
      dna: input.profile.brand_dna_ref,
      name_profile: input.profile.profile,
      visual_discovery: input.discovery.record,
    },
    approved_name: input.profile.name.value,
    name_source: input.profile.name_source,
    competitors,
    category_conventions,
    category_cliches,
    cross_industry_references,
    visual_territories,
    differentiation_opportunities: visual_territories.map((item) => item.differentiation),
    whitespace_opportunities,
    traps_to_avoid: traps_union.union,
    traps_union,
    name_influence,
    research_truthfulness: {
      searches_performed: searches,
      sources: retrieved,
      ...(unavailable ? { unavailable } : {}),
      gaps,
      fabricated_citations_rejected: [] as string[],
    },
  };

  const dossier: CreativeResearchDossier = {
    schema: RESEARCH_DOSSIER_VERSION,
    dossier: versionRef("research", 1, body),
    ...body,
  };
  const verified = rejectUnverifiedCitations(dossier);
  const rebuilt = {
    ...verified.dossier,
    research_truthfulness: {
      ...verified.dossier.research_truthfulness,
      fabricated_citations_rejected: verified.rejected,
    },
  };
  const { dossier: _ref, schema: _schema, ...rest } = rebuilt;
  return {
    schema: RESEARCH_DOSSIER_VERSION,
    dossier: versionRef("research", 1, rest),
    ...rest,
  };
}

export function dossierCitesOnlyRetrievedSources(dossier: CreativeResearchDossier): boolean {
  const sources = dossier.research_truthfulness.sources;
  const urls = [
    ...dossier.competitors.map((item) => item.url),
    ...dossier.cross_industry_references.map((item) => item.url),
    ...dossier.category_conventions.flatMap((item) => item.evidence),
    ...dossier.category_cliches.flatMap((item) => item.evidence),
  ];
  return urls.every((url) => isRetrievedUrl(url, sources));
}
