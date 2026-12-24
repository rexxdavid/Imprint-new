// Supervisor Gate 1: research and territory readiness. Technical correctness
// and creative strategy are separate verdicts. A technical pass never upgrades
// a weak creative result.

import { requireIdentitySystem } from "./flag";
import { auditNameInfluence } from "./influence";
import { keepLogoMustNotRedraw } from "./assets";
import { territoriesAreDivergent, territoryKinds } from "./creative-territories";
import { dossierCitesOnlyRetrievedSources } from "./research";
import { trapsUnionComplete, textHitsTrap } from "./traps";
import {
  GATE1_VERSION,
  RESEARCH_DOSSIER_VERSION,
  VISUAL_DISCOVERY_VERSION,
  type CreativeResearchDossier,
  type Gate1CheckId,
  type Gate1Defect,
  type NameIntelligenceProfile,
  type SharedIdentityContext,
  type SupervisorGate1Report,
  type VisualDiscoveryRecord,
} from "./types";

export interface Gate1Input {
  context: SharedIdentityContext;
  profile: NameIntelligenceProfile;
  discovery: VisualDiscoveryRecord;
  research: CreativeResearchDossier;
  env?: Record<string, string | undefined>;
}

function defect(
  id: string,
  check: string,
  severity: Gate1Defect["severity"],
  element: string,
  detail: string,
  action: string,
): Gate1Defect {
  return { id, check, severity, element, detail, action };
}

function technicalCheck(id: Gate1CheckId, passed: boolean, detail: string) {
  return { id, passed, detail };
}

function schemaComplete(input: Gate1Input): { passed: boolean; detail: string } {
  const missing: string[] = [];
  if (input.discovery.schema !== VISUAL_DISCOVERY_VERSION) missing.push("visual_discovery_schema");
  if (input.research.schema !== RESEARCH_DOSSIER_VERSION) missing.push("research_schema");
  if (!input.profile.name.value.trim()) missing.push("approved_name");
  if (!input.context.approved_name.value.trim()) missing.push("context_approved_name");
  if (!input.research.visual_territories.length) missing.push("visual_territories");
  if (!input.research.name_influence) missing.push("name_influence");
  if (!input.discovery.visual_language_inputs.supporting_graphics_optional) missing.push("supporting_graphics_optional");
  return { passed: missing.length === 0, detail: missing.length ? missing.join(",") : "schema_complete" };
}

function sourceTruth(research: CreativeResearchDossier): { passed: boolean; detail: string } {
  if (research.research_truthfulness.fabricated_citations_rejected.length) {
    return { passed: false, detail: "fabricated_or_unverified_citations_rejected" };
  }
  if (!dossierCitesOnlyRetrievedSources(research)) {
    return { passed: false, detail: "citation_missing_retrieved_source" };
  }
  for (const competitor of research.competitors) {
    if (!competitor.url || competitor.source !== competitor.url) {
      return { passed: false, detail: "competitor_missing_source_url" };
    }
  }
  for (const reference of research.cross_industry_references) {
    if (!reference.url) return { passed: false, detail: "benchmark_missing_source_url" };
  }
  return { passed: true, detail: "all_citations_match_retrieved_sources" };
}

function lockIntegrity(input: Gate1Input): { passed: boolean; detail: string } {
  for (const lock of input.context.asset_locks) {
    const decision = input.discovery.asset_decisions.find((item) => item.asset === lock.asset);
    if (decision && decision.disposition !== lock.disposition && lock.disposition !== "undecided") {
      return { passed: false, detail: "asset_decision_conflicts_with_lock:" + lock.asset };
    }
    if (lock.asset === "logo" && lock.disposition === "keep") {
      const guard = keepLogoMustNotRedraw(lock, {});
      if (!guard.passed) return { passed: false, detail: guard.detail };
      const proposesRedraw = input.research.visual_territories.some((territory) =>
        /\b(redraw|replace the kept logo|new logo mark)\b/i.test(territory.idea),
      );
      if (proposesRedraw) return { passed: false, detail: "kept_logo_redraw_proposed" };
    }
    if (lock.disposition === "refine" && lock.refine && !lock.refine.must_preserve.length) {
      return { passed: false, detail: "refine_missing_preserve_list:" + lock.asset };
    }
  }
  return { passed: true, detail: "keep_refine_locks_intact" };
}

function upstreamFresh(context: SharedIdentityContext): { passed: boolean; detail: string } {
  const stale = context.stale_decisions.filter((item) =>
    item.status === "needs_review" && ["visual_discovery", "research", "name_intelligence"].includes(item.stage),
  );
  if (stale.length) return { passed: false, detail: "unresolved_needs_review:" + stale.map((item) => item.stage).join(",") };
  return { passed: true, detail: "upstream_fresh" };
}

function researchAvailable(research: CreativeResearchDossier): { passed: boolean; detail: string } {
  if (research.research_truthfulness.unavailable) {
    return { passed: false, detail: research.research_truthfulness.unavailable };
  }
  if (!research.research_truthfulness.sources.length) {
    return { passed: false, detail: "no_retrieved_sources" };
  }
  return { passed: true, detail: "research_sources_present" };
}

function evaluateCreative(input: Gate1Input): SupervisorGate1Report["creative"] {
  const defects: Gate1Defect[] = [];
  const traps = input.research.traps_union.union;
  const audit = auditNameInfluence(input.profile, input.research.name_influence);

  if (audit.unused_required_dimensions.length || audit.reasons.includes("relevant_name_intelligence_ignored")) {
    defects.push(defect(
      "ignored_name_intelligence",
      "name_intelligence_used",
      "blocking",
      "name_influence",
      "Research ignored required Name Intelligence dimensions: " + audit.unused_required_dimensions.join(", "),
      "Record how d01, d05, d10 and d11 shaped the research framing and territories.",
    ));
  }
  if (audit.forced_interpretations.length || input.research.name_influence.forced_interpretations.length) {
    defects.push(defect(
      "forced_interpretation",
      "no_forced_interpretation",
      "blocking",
      "name_influence",
      "A Name Intelligence insight was forced into a design instruction.",
      "Treat name insights as possible interpretations, not mandatory pictures.",
    ));
  }
  if (audit.overly_literal.length || input.research.name_influence.overly_literal.length || audit.reasons.includes("overly_literal_visual_metaphor") || audit.reasons.includes("decision_illustrates_literal_trap")) {
    defects.push(defect(
      "overly_literal_metaphor",
      "no_literal_metaphor",
      "blocking",
      "territories",
      "A territory or research decision illustrates a literal trap.",
      "Replace literal pictures of the name with an interpretation.",
    ));
  }

  for (const territory of input.research.visual_territories) {
    const trap = textHitsTrap(territory.name + " " + territory.idea + " " + territory.differentiation, traps);
    if (trap && !/\b(avoid|refuse|without|rather than|not a)\b/i.test(territory.idea)) {
      defects.push(defect(
        "literal_or_cliche_territory:" + territory.id,
        "cliche_avoidance",
        "blocking",
        territory.id,
        "Territory collides with trap '" + trap + "'.",
        "Rebuild the territory so it does not illustrate a customer no, category cliché or literal name trap.",
      ));
    }
    if (!territory.differentiation.trim() || /^(modern|clean|simple|nice|beautiful)\b/i.test(territory.differentiation.trim())) {
      defects.push(defect(
        "weak_territory:" + territory.id,
        "territory_strength",
        "blocking",
        territory.id,
        "Territory differentiation is generic or empty.",
        "State why this territory belongs to this brand and not another.",
      ));
    }
    if (!territory.name_profile_links.length || !territory.dna_links.length) {
      defects.push(defect(
        "ungrounded_territory:" + territory.id,
        "territory_grounding",
        "blocking",
        territory.id,
        "Territory is missing Name Intelligence or DNA links.",
        "Cite the name-profile and DNA evidence that earned this territory.",
      ));
    }
  }

  const kinds = territoryKinds(input.research.visual_territories);
  if (input.research.visual_territories.length < 2 || kinds.length < 2 || !territoriesAreDivergent(input.research.visual_territories)) {
    defects.push(defect(
      "insufficient_divergence",
      "territory_divergence",
      "blocking",
      "visual_territories",
      "Territories are repetitive or insufficiently divergent.",
      "Explore distinct typographic, conceptual, symbolic and unexpected territories before convergence.",
    ));
  } else if (kinds.length < 4) {
    defects.push(defect(
      "partial_divergence",
      "territory_divergence",
      "warning",
      "visual_territories",
      "Fewer than four territory kinds are present.",
      "Add the missing typographic, conceptual, symbolic or unexpected territory if budget allows.",
    ));
  }

  const blocking = defects.filter((item) => item.severity === "blocking");
  let verdict: SupervisorGate1Report["creative"]["verdict"] = "strong";
  if (blocking.some((item) => item.check === "cliche_avoidance" || item.check === "no_literal_metaphor")) verdict = "off_brand";
  else if (blocking.length) verdict = "weak";
  else if (defects.length) verdict = "promising_needs_refinement";

  return {
    verdict,
    notes: verdict === "strong"
      ? "Territories are divergent, grounded in Name Intelligence and DNA, and clear of the traps union."
      : "Creative strategy needs targeted refinement before any logo generation.",
    defects,
  };
}

export function runSupervisorGate1(input: Gate1Input): SupervisorGate1Report {
  requireIdentitySystem(input.env);
  const schema = schemaComplete(input);
  const sources = sourceTruth(input.research);
  const traps = trapsUnionComplete(input.research.traps_union, input.profile, input.discovery);
  const locks = lockIntegrity(input);
  const freshness = upstreamFresh(input.context);
  const availability = researchAvailable(input.research);

  const checks = [
    technicalCheck("schema_completeness", schema.passed, schema.detail),
    technicalCheck("source_truthfulness", sources.passed, sources.detail),
    technicalCheck("traps_union_complete", traps.ok, traps.ok ? "traps_union_complete" : "missing:" + traps.missing.join(",")),
    technicalCheck("asset_lock_integrity", locks.passed, locks.detail),
    technicalCheck("upstream_freshness", freshness.passed, freshness.detail),
    technicalCheck("research_availability", availability.passed, availability.detail),
  ];
  const technical = { status: checks.every((item) => item.passed) ? "pass" as const : "fail" as const, checks };

  const defects: Gate1Defect[] = [];
  if (!schema.passed) {
    defects.push(defect("schema_incomplete", "schema_completeness", "blocking", "dossier", schema.detail, "Complete the Part 9 record, research dossier and Name Influence trace."));
  }
  if (!sources.passed) {
    defects.push(defect("unverified_sources", "source_truthfulness", "blocking", "research", sources.detail, "Cite only retrieved URLs. Drop fabricated or missing-source claims."));
  }
  if (!traps.ok) {
    defects.push(defect("traps_incomplete", "traps_union_complete", "blocking", "traps_union", traps.missing.join(", "), "Union category clichés, Name Intelligence literal traps and customer no's."));
  }
  if (!locks.passed) {
    defects.push(defect("lock_integrity", "asset_lock_integrity", "blocking", "asset_locks", locks.detail, "Restore Keep/Refine decisions and preserve lists."));
  }
  if (!freshness.passed) {
    defects.push(defect("stale_upstream", "upstream_freshness", "blocking", "stale_decisions", freshness.detail, "Review downstream work flagged needs_review after the upstream change."));
  }
  if (!availability.passed) {
    defects.push(defect("research_gap", "research_availability", "blocking", "research", availability.detail, "Record the research gap and rerun retrieval when a provider is available. Do not invent sources."));
  }

  const creative = evaluateCreative(input);
  defects.push(...creative.defects);

  const missingInfo = !schema.passed || !availability.passed || !freshness.passed;
  const blocking = defects.filter((item) => item.severity === "blocking");
  let decision: SupervisorGate1Report["supervisor"]["decision"] = "pass";
  if (missingInfo) decision = "blocked_missing_info";
  else if (technical.status === "fail" || creative.verdict !== "strong" || blocking.length) decision = "targeted_refinement";

  const reasons = [
    "technical:" + technical.status,
    "creative:" + creative.verdict,
    ...blocking.map((item) => item.id),
  ];

  return {
    schema: GATE1_VERSION,
    gate: 1,
    technical,
    creative,
    supervisor: { decision, reasons },
    defects,
  };
}

export function gate1SeparatesVerdicts(report: SupervisorGate1Report): boolean {
  return report.technical.status !== undefined && report.creative.verdict !== undefined
    && !("score" in report) && report.creative.verdict !== ("pass" as never);
}
