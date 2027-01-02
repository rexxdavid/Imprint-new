// Firecrawl-facing research provider interface. Phase 2 never performs live
// searches: the default adapter refuses network calls, and tests inject
// deterministic fixtures. Live Firecrawl stays unauthorised.

import type { IdentityResearchProvider, IdentityResearchSearchResult, ResearchHit } from "./types";

const UNSAFE_HOST = /\.(?:localhost|local|internal|invalid|lan)$/i;

export function cleanResearchHit(raw: unknown): ResearchHit | undefined {
  if (!raw || typeof raw !== "object") return;
  const item = raw as Record<string, unknown>;
  if (typeof item.url !== "string" || item.url.length > 620) return;
  try {
    const url = new URL(item.url);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return;
    if (!/\.[a-z]{2,63}$/i.test(url.hostname) || UNSAFE_HOST.test(url.hostname)) return;
    url.hash = "";
    const title = typeof item.title === "string" ? item.title.replace(/\s+/g, " ").trim().slice(0, 130) : "";
    const description = typeof item.description === "string" ? item.description.replace(/\s+/g, " ").trim().slice(0, 260) : "";
    if (!title && !description) return;
    return { url: url.href, title, description };
  } catch {
    return;
  }
}

export function createDisabledResearchProvider(): IdentityResearchProvider {
  return {
    id: "disabled-firecrawl",
    live_calls_authorised: false,
    available() {
      return false;
    },
    async search(): Promise<IdentityResearchSearchResult> {
      return { status: "unavailable", results: [], error: "live_research_disabled" };
    },
  };
}

export function createFixtureResearchProvider(
  fixtures: Record<string, ResearchHit[]>,
  options: { id?: string; unavailable?: boolean } = {},
): IdentityResearchProvider {
  return {
    id: options.id ?? "fixture-research",
    live_calls_authorised: false,
    available() {
      return options.unavailable !== true;
    },
    async search(query: string): Promise<IdentityResearchSearchResult> {
      if (options.unavailable) return { status: "unavailable", results: [], error: "fixture_unavailable" };
      const key = Object.keys(fixtures).find((item) => query.toLowerCase().includes(item.toLowerCase())) ?? query;
      const rows = fixtures[key] ?? fixtures["*"] ?? [];
      const results = rows.map(cleanResearchHit).filter((item): item is ResearchHit => !!item);
      return { status: "completed", results };
    },
  };
}

export function isRetrievedUrl(url: string, sources: { url: string }[]): boolean {
  const cleaned = cleanResearchHit({ url, title: "source", description: "retrieved" });
  if (!cleaned) return false;
  return sources.some((source) => source.url === cleaned.url);
}
