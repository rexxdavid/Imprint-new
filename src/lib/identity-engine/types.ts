// Versioned Identity System contracts. Phase 1 defines schemas and
// deterministic builders. Later phases fill interpreted fields and run engines.

export const IDENTITY_SCHEMA_VERSION = "identity/v1" as const;
export const NAME_PROFILE_VERSION = "name-intelligence/v1" as const;
export const VISUAL_LANGUAGE_VERSION = "visual-language/v1" as const;
export const STUDIO_HANDOFF_VERSION = "studio-handoff/v1-preliminary" as const;
export const CONTEXT_VERSION = "shared-identity-context/v1" as const;
export const VISUAL_DISCOVERY_VERSION = "visual-discovery/v1" as const;
export const RESEARCH_DOSSIER_VERSION = "creative-research/v1" as const;
export const GATE1_VERSION = "supervisor-gate1/v1" as const;

export type Provenance = "verified" | "supplied" | "interpreted";
export type Confidence = "high" | "medium" | "low";
export type Disposition = "keep" | "refine" | "replace" | "undecided" | "none";
export type LogoStatus = "sketch" | "vector_draft" | "validated_vector" | "production_ready";
export type NameSource = "naming_finalist" | "kept_existing_name" | "admin_entered";
export type SourceFormat = "svg" | "pdf_vector" | "pdf_raster" | "png" | "jpg" | "webp" | "text";
export type SourceIntegrity = "vector_source" | "raster_only" | "unknown";
export type NameDimensionId =
  | "d01_literal_and_implied_meaning"
  | "d02_cultural_origin_and_language"
  | "d03_emotional_associations"
  | "d04_pronunciation_rhythm_sound"
  | "d05_letterform_opportunities"
  | "d06_visual_metaphors"
  | "d07_narrative_opportunities"
  | "d08_category_expectations"
  | "d09_unexpected_interpretations"
  | "d10_literal_traps_to_avoid"
  | "d11_influence"
  | "d12_wider_identity_potential";

export interface Tagged<T> {
  value: T;
  provenance: Provenance;
  evidence?: string[];
  confidence?: Confidence;
}

export interface VersionRef {
  id: string;
  version: number;
  digest: string;
}

export interface TechnicalCheck {
  id: TechnicalCheckId;
  passed: boolean;
  detail: string;
}

export type TechnicalCheckId =
  | "svg_allowlist_hygiene"
  | "no_embedded_image"
  | "no_live_text_in_production"
  | "path_node_hygiene"
  | "viewbox_bounds"
  | "wcag_contrast_matrix"
  | "rendered_font_verification"
  | "font_licence_recorded"
  | "keep_invariants"
  | "refine_preserve_list"
  | "ocr_spelling"
  | "small_size_render_proof"
  | "monochrome_render_proof"
  | "colour_value_consistency"
  | "version_reference_match";

export interface TechnicalValidation {
  status: "pass" | "fail";
  checks: TechnicalCheck[];
}

export interface CreativeEvaluation {
  verdict: "strong" | "promising_needs_refinement" | "weak" | "off_brand";
  why_this_brand_not_another: string;
  originality: { distinct_from_competitors: boolean; cliches_avoided: string[]; notes: string };
  restraint: { unjustified_elements: string[]; decorative_additions: string[] };
  non_transferability: { could_belong_to_other_brand: boolean; explanation: string };
  defects: { element: string; defect: string; severity: "blocker" | "major" | "minor"; must_stay_intact: string[] }[];
}

export interface LetterformMetrics {
  length: number;
  repeated_letters: string[];
  ascenders: number;
  descenders: number;
  counters: string[];
  symmetry: "none" | "horizontal" | "vertical" | "rotational";
  distinctive_letters: string[];
  ligature_candidates: [string, string][];
  notes: string[];
}

export interface NameIntelligenceProfile {
  schema: typeof NAME_PROFILE_VERSION;
  profile: VersionRef;
  name: Tagged<string>;
  name_source: NameSource;
  approved_name_ref: VersionRef;
  brand_dna_ref: VersionRef;
  d01_literal_and_implied_meaning: Tagged<{ literal: string[]; implied: string[] }>;
  d02_cultural_origin_and_language: Tagged<{ origin?: string; language?: string; pronunciation_notes?: string; accuracy_flags: string[] }>;
  d03_emotional_associations: Tagged<string[]>;
  d04_pronunciation_rhythm_sound: Tagged<{ syllables: number; stress?: string; phonetic?: string; rhythm_notes: string }>;
  d05_letterform_opportunities: Tagged<LetterformMetrics>;
  d06_visual_metaphors: Tagged<string[]>;
  d07_narrative_opportunities: Tagged<string[]>;
  d08_category_expectations: Tagged<string[]>;
  d09_unexpected_interpretations: Tagged<string[]>;
  d10_literal_traps_to_avoid: Tagged<{ trap: string; why: string }[]>;
  d11_influence: Tagged<{ typography: string[]; colour: string[]; art_direction: string[] }>;
  d12_wider_identity_potential: Tagged<string[]>;
  conceptual_territories: { id: string; territory: string; derived_from: string[]; why_rich: string }[];
  gaps: { field: string; blocking: boolean; question_for_ava?: string }[];
}

export type InfluenceEngine = "research" | "logo" | "typography" | "colour" | "visual_language";

export interface NameInfluenceTrace {
  engine: InfluenceEngine;
  profile: VersionRef;
  used: { dimension: NameDimensionId; insight: string; decision: string }[];
  ignored_relevant: { dimension: NameDimensionId; insight: string; why_relevant: string }[];
  overly_literal: { trap: string; treatment: string }[];
  forced_interpretations: { dimension: NameDimensionId; note: string }[];
}

export interface NameInfluenceAudit {
  status: "pass" | "needs_review";
  ignored: NameInfluenceTrace["ignored_relevant"];
  overly_literal: NameInfluenceTrace["overly_literal"];
  forced_interpretations: NameInfluenceTrace["forced_interpretations"];
  unused_required_dimensions: NameDimensionId[];
  reasons: string[];
}

export type VisualQuestionId =
  | "visual_world"
  | "logo_type"
  | "colour_preferences"
  | "typography_style"
  | "references"
  | "absolute_nos";

export type VisualAnswerStatus = "answered" | "already_known_from_dna" | "skipped_optional" | "unanswered";

export type LogoTypePreference =
  | "wordmark"
  | "wordmark+letter monogram"
  | "wordmark+independent symbol"
  | "combination"
  | "surprise_me";

export interface VisualDiscoveryAnswer {
  status: VisualAnswerStatus;
  value?: unknown;
  provenance: Provenance;
  source_ref?: string;
  skip_reason?: string;
}

export interface VisualWorldValue {
  picks: string[];
  primary?: string;
}

export interface AssetDecisionRecord {
  asset: AssetLock["asset"];
  disposition: Disposition;
  source_ref?: string;
  note?: string;
}

export interface ReferenceInspiration {
  url?: string;
  admire: string;
  avoid: string;
  source_ref: string;
}

export interface VisualLanguageInputs {
  supporting_graphics_optional: true;
  treatment?: "expressive" | "restrained" | "mixed";
  photography_imagery_direction?: string;
  composition_layout_principles?: string[];
  shapes_patterns_textures?: string[];
  whitespace_visual_density?: string;
  visual_rhythm_hierarchy?: string[];
  permitted_decorative_elements?: string[];
  prohibited_decorative_elements: string[];
  brand_specific_visual_rules?: string[];
  notes: string[];
}

export interface VisualDiscoveryRecord {
  schema: typeof VISUAL_DISCOVERY_VERSION;
  record: VersionRef;
  name_source: NameSource;
  approved_name: string;
  answers: Record<VisualQuestionId, VisualDiscoveryAnswer>;
  asked_by_ava: VisualQuestionId[];
  inferred_applications: string[];
  conflicts: { question: VisualQuestionId; with: string; note: string }[];
  asset_decisions: AssetDecisionRecord[];
  customer_nos: string[];
  reference_inspirations: ReferenceInspiration[];
  visual_language_inputs: VisualLanguageInputs;
}

export interface Part9QuestionPlan {
  id: VisualQuestionId;
  prompt: string;
  confirm_instead?: string;
  optional: boolean;
}

export interface Part9SkipRecord {
  id: VisualQuestionId;
  status: "already_known_from_dna" | "skipped_optional";
  skip_reason: string;
  source_ref: string;
  value?: unknown;
  provenance: Provenance;
}

export interface ResearchSourceRecord {
  url: string;
  title: string;
  retrieved_at: string;
  query: string;
  provider: string;
}

export interface ResearchHit {
  url: string;
  title: string;
  description: string;
}

export interface IdentityResearchSearchResult {
  status: "completed" | "unavailable" | "failed";
  results: ResearchHit[];
  error?: string;
}

export interface IdentityResearchProvider {
  id: string;
  live_calls_authorised: boolean;
  available(): boolean;
  search(query: string, signal?: AbortSignal): Promise<IdentityResearchSearchResult>;
}

export interface CreativeTerritory {
  id: string;
  name: string;
  kind: ExplorationTerritory;
  idea: string;
  name_profile_links: string[];
  dna_links: string[];
  differentiation: string;
  risks: string[];
}

export interface TrapsUnion {
  category_cliches: string[];
  name_literal_traps: string[];
  customer_nos: string[];
  union: string[];
}

export interface CreativeResearchDossier {
  schema: typeof RESEARCH_DOSSIER_VERSION;
  dossier: VersionRef;
  context_inputs: { dna: VersionRef; name_profile: VersionRef; visual_discovery: VersionRef };
  approved_name: string;
  name_source: NameSource;
  competitors: {
    name: string;
    url: string;
    logo_type?: string;
    type_character?: string;
    colour_behaviour?: string;
    conventions_used: string[];
    source: string;
  }[];
  category_conventions: { convention: string; prevalence: "common" | "occasional" | "rare"; evidence: string[] }[];
  category_cliches: { cliche: string; why_avoid: string; evidence: string[] }[];
  cross_industry_references: {
    reference: string;
    industry: string;
    principle_borrowed: string;
    not_to_copy: string;
    url: string;
    source: string;
  }[];
  visual_territories: CreativeTerritory[];
  differentiation_opportunities: string[];
  whitespace_opportunities: string[];
  traps_to_avoid: string[];
  traps_union: TrapsUnion;
  name_influence: NameInfluenceTrace;
  research_truthfulness: {
    searches_performed: number;
    sources: ResearchSourceRecord[];
    unavailable?: string;
    gaps: { field: string; reason: string }[];
    fabricated_citations_rejected: string[];
  };
}

export type Gate1CheckId =
  | "schema_completeness"
  | "source_truthfulness"
  | "traps_union_complete"
  | "asset_lock_integrity"
  | "upstream_freshness"
  | "research_availability";

export interface Gate1Defect {
  id: string;
  check: string;
  severity: "blocking" | "warning";
  element: string;
  detail: string;
  action: string;
}

export interface SupervisorGate1Report {
  schema: typeof GATE1_VERSION;
  gate: 1;
  technical: {
    status: "pass" | "fail";
    checks: { id: Gate1CheckId; passed: boolean; detail: string }[];
  };
  creative: {
    verdict: "strong" | "promising_needs_refinement" | "weak" | "off_brand";
    notes: string;
    defects: Gate1Defect[];
  };
  supervisor: {
    decision: "pass" | "targeted_refinement" | "blocked_missing_info";
    reasons: string[];
  };
  defects: Gate1Defect[];
}

export interface AssetLock {
  asset: "logo" | "colours" | "typography" | "guidelines" | "other" | "name";
  disposition: Disposition;
  original_ref?: { file_id?: string; source_format: SourceFormat; integrity: SourceIntegrity };
  keep_invariants?: string[];
  refine?: { may_change: string[]; must_preserve: string[] };
  replace_reason?: string;
  admin_flags?: string[];
}

export interface IdentityVisualLanguageProfile {
  schema: typeof VISUAL_LANGUAGE_VERSION;
  profile: VersionRef;
  supporting_graphic_devices: { optional: true; devices: string[]; rationale: string };
  photography_imagery_direction: string;
  composition_layout_principles: string[];
  shapes_patterns_textures: string[];
  whitespace_visual_density: string;
  visual_rhythm_hierarchy: string[];
  treatment: "expressive" | "restrained" | "mixed";
  permitted_decorative_elements: string[];
  prohibited_decorative_elements: string[];
  brand_specific_visual_rules: string[];
}

export interface StaleDecision {
  stage: string;
  reason: string;
  status: "needs_review";
  preserved_asset_ids: string[];
}

export interface SharedIdentityContext {
  schema: typeof CONTEXT_VERSION;
  context: VersionRef;
  session_id: string;
  dna: VersionRef;
  name_profile: VersionRef;
  visual_discovery: VersionRef;
  research: VersionRef;
  visual_language: IdentityVisualLanguageProfile;
  asset_locks: AssetLock[];
  approved_name: Tagged<string>;
  audience: Tagged<string>;
  positioning: Tagged<string>;
  personality: Tagged<string[]>;
  values: Tagged<string[]>;
  emotional_objectives: Tagged<string[]>;
  founder_story?: Tagged<string>;
  narrative?: Tagged<string>;
  industry: Tagged<string>;
  business_model?: Tagged<string>;
  applications: string[];
  previous_feedback: { at: string; target: string; feedback: string; decision?: string }[];
  approved_decisions: { stage: string; decision: string; ref: VersionRef }[];
  selected_logo?: VersionRef;
  missing_information: { field: string; blocking: boolean }[];
  calibration_refs: VersionRef[];
  upstream: { dna: VersionRef; approved_name: VersionRef; intake: VersionRef };
  stale_decisions: StaleDecision[];
}

export type ExplorationTerritory = "typographic" | "conceptual" | "symbolic" | "unexpected";

export interface CreativeExplorationPlan {
  schema: "creative-divergence/v1";
  process: ["research", "distinct_exploration", "internal_sketching", "blind_critique", "elimination", "present_strongest"];
  territories: ExplorationTerritory[];
  target_explorations: { min: number; max: number; quality_over_quota: true };
  present_to_customer: { min: number; max: number; quality_over_quota: true };
  budget_note: string;
}

export interface BlindCriticInput {
  schema: "blind-critic-input/v1";
  rendered_output: { artifact_id: string; kind: "sketch" | "vector_draft" | "specimen"; digest: string };
  brand_dna: VersionRef;
  approved_name: string;
  name_intelligence: NameIntelligenceProfile;
  visual_discovery: VisualDiscoveryRecord | null;
  asset_constraints: AssetLock[];
}

export interface SketchBrief {
  brand_name: string;
  concept_story: string;
  territory: ExplorationTerritory;
  constraints: string[];
}

export interface SketchRenderResult {
  provider: string;
  model: string;
  bytes?: Uint8Array;
  mime?: string;
  disabled?: true;
  reason?: string;
}

export interface VisualRenderAdapter {
  id: string;
  provider: string;
  model: string;
  renderSketch(brief: SketchBrief): Promise<SketchRenderResult>;
}

export interface ProviderBenchmarkRecord {
  schema: "visual-provider-benchmark/v1";
  provider: string;
  model: string;
  brief_digest: string;
  originality: string;
  spelling_accuracy: string;
  instruction_adherence: string;
  letterform_quality: string;
  reconstruction_difficulty: string;
  speed_ms: number;
  cost_usd: number;
}

export interface SketchStorageRecord {
  schema: "sketch-storage/v1";
  sketch_id: string;
  status: "sketch";
  preview: { kind: "webp_thumbnail"; max_bytes: 40000; temporary: true; reconstruction_source: false; bytes?: number; digest?: string };
  original_ref: { slot: "dedicated_asset_storage"; ready: true; finalized: false; digest?: string; bytes?: number };
  reconstruction_requires: "original_full_resolution";
}

export interface StudioHandoffContract {
  contract_version: typeof STUDIO_HANDOFF_VERSION;
  session_id: string;
  identity_system: VersionRef;
  visual_language: IdentityVisualLanguageProfile;
  approved_assets: {
    asset_id: string;
    kind: "logo_variant" | "typography_specimen" | "colour_board" | "sketch_archive";
    variant?: string;
    version: number;
    digest: string;
    status: LogoStatus;
  }[];
  design_rationale: {
    name_traceability: string;
    logo: string;
    typography: string;
    colour: string;
    visual_language: string;
    rejected_directions: { direction: string; why: string }[];
  };
  visual_rules: { clearspace: string; minimum_sizes: { variant: string; px: number }[]; alignment: string[]; graphic_language?: string[] };
  typography: { roles: unknown[]; hierarchy: string[]; licences: string[] };
  colour_architecture: { roles: unknown[]; approved_pairs: unknown[]; proportions_note: string };
  permitted_variations: string[];
  prohibited_treatments: string[];
  approvals: { customer: { at: string; ref: string }; technical_gate4: "pass"; admin_exception?: { by: string; reason: string } };
  provenance: { prompt_versions: string[]; models: string[]; renderer_versions: string[] };
}

export interface IdentityAssetRecord {
  asset_id: string;
  kind: string;
  version: number;
  digest: string;
  status: LogoStatus | "approved" | "rejected" | "needs_review";
  preserved: boolean;
}

export interface IdentityCostLedger {
  schema: "identity-cost-ledger/v1";
  cap_usd: 5;
  reserved_usd: number;
  spent_usd: number;
  entries: { stage: string; reserved_usd: number; spent_usd: number; status: string }[];
}

export interface IdentityState {
  schema: typeof IDENTITY_SCHEMA_VERSION;
  revision: number;
  context?: SharedIdentityContext;
  name_profile?: NameIntelligenceProfile;
  visual_language?: IdentityVisualLanguageProfile;
  visual_discovery?: VisualDiscoveryRecord;
  research?: CreativeResearchDossier;
  gate1?: SupervisorGate1Report;
  handoff?: StudioHandoffContract;
  assets: IdentityAssetRecord[];
  influence_traces: NameInfluenceTrace[];
  cost_ledger: IdentityCostLedger;
  stale_decisions: StaleDecision[];
}

export interface DnaSnapshot {
  audience?: string;
  positioning?: string;
  personality?: string[];
  values?: string[];
  emotional_objectives?: string[];
  founder_story?: string;
  narrative?: string;
  industry?: string;
  business_model?: string;
  applications?: string[];
  brand?: string;
}

export interface IntakeAssetInput {
  kind: string;
  note?: string;
  disposition?: Disposition;
  file_id?: string;
  mime?: string;
  filename?: string;
  bytes?: Uint8Array;
  svg_text?: string;
  keep_invariants?: string[];
  may_change?: string[];
  must_preserve?: string[];
  replace_reason?: string;
}

export interface InterpretedNameFields {
  d01?: { literal: string[]; implied: string[] };
  d02?: { origin?: string; language?: string; pronunciation_notes?: string; accuracy_flags?: string[] };
  d03?: string[];
  d04?: { syllables?: number; stress?: string; phonetic?: string; rhythm_notes?: string };
  d06?: string[];
  d07?: string[];
  d08?: string[];
  d09?: string[];
  d10?: { trap: string; why: string }[];
  d11?: { typography: string[]; colour: string[]; art_direction: string[] };
  d12?: string[];
  conceptual_territories?: { id: string; territory: string; derived_from: string[]; why_rich: string }[];
  provenance?: Provenance;
}
