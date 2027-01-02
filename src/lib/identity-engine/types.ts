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
export const GATE2_VERSION = "supervisor-gate2/v1" as const;
export const CONCEPT_DEVELOPMENT_VERSION = "concept-development/v1" as const;
export const EXPERIMENTATION_LOG_VERSION = "experimentation-log/v1" as const;
export const RECONSTRUCTION_VERSION = "reconstruction/v1" as const;
export const CALIBRATION_FIXTURE_VERSION = "calibration-fixture/v1" as const;
export const BLIND_CRITIQUE_VERSION = "blind-critique/v1" as const;
export const TYPOGRAPHY_VERSION = "typography-engine/v1" as const;
export const COLOUR_VERSION = "colour-architecture/v1" as const;
export const GATE3_VERSION = "supervisor-gate3/v1" as const;
export const FONT_CATALOGUE_VERSION = "font-catalogue/v1" as const;
export const GATE4_VERSION = "supervisor-gate4/v1" as const;
export const SUPERVISOR_ORCHESTRATOR_VERSION = "supervisor-orchestrator/v1" as const;
export const REFINEMENT_VERSION = "identity-refinement/v1" as const;
export const APPROVALS_VERSION = "identity-approvals/v1" as const;
export const ADMIN_EXCEPTION_VERSION = "admin-exception/v1" as const;
export const ASSET_REGISTRY_VERSION = "asset-registry/v1" as const;
export const STUDIO_HANDOFF_V1 = "studio-handoff/v1" as const;
export const PRODUCTION_VALIDATOR_VERSION = "production-svg-validator/v1" as const;
export const RENDER_PROOF_VERSION = "render-proofs/v1" as const;

export type Provenance = "verified" | "supplied" | "interpreted";
export type Confidence = "high" | "medium" | "low";
export type Disposition = "keep" | "refine" | "replace" | "undecided" | "none";
export type LogoStatus = "sketch" | "vector_draft" | "validated_vector" | "production_ready";
export type Phase3AssetStatus = "sketch" | "reconstructed_draft" | "reviewed" | "production_ready" | "approved";
export type ReconstructionTrack = "A" | "B" | "C" | "D";
export type LogoApproach =
  | "custom_wordmark"
  | "lettermark"
  | "monogram"
  | "abstract_symbol"
  | "emblem"
  | "combination"
  | "typographic_modification"
  | "negative_space"
  | "other";
export type ConceptDisposition = "approved" | "unselected_alternative" | "rejected" | "exploring" | "eliminated";
export type VerificationMark = "verified" | "unverified" | "unspecified" | "missing_original_artwork";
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

// Optional, private source-labelled inputs for review. Never convert
// a note, a plan or an unanswered field into a verified selling claim.
export type BuyingDecisions = Partial<Record<"price"|"channels", Tagged<string>>>;

export interface PrivateReviewEvidence {
  buying?: BuyingDecisions;
  launch?: Tagged<string>;
  character_notes?: Partial<Record<"personality"|"feeling"|"values",Tagged<string>>>;
}

export interface SharedIdentityContext extends PrivateReviewEvidence {
  namingCulture?:string;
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
  missing_information: { field: string; blocking: boolean; reason?: "not_answered" }[];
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
  status: LogoStatus | Phase3AssetStatus | "approved" | "rejected" | "unselected_alternative" | "needs_review";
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
  gate2?: SupervisorGate2Report;
  gate3?: SupervisorGate3Report;
  gate4?: SupervisorGate4Report;
  refinement_ledger?: RefinementLedger;
  approvals?: ApprovalLedger;
  asset_registry?: AssetRegistry;
  concepts?: LogoConcept[];
  experimentation_log?: ExperimentationLog;
  reconstruction?: ReconstructionResult;
  /** Separate master. May be used only with matching registry and customer approvals. */
  approved_icon?: {svg:string;asset_id:string;version:number};
  registration?: {testProof?:true;productionCount?:number;brief?:import("../shared-brief-store").BriefPointer;reviewedBriefDigest?:string;namingCulture?:string;repair?:import("./production-recovery").RecoveryReceipt;storyFacts?:import("../studio-live/story").StoryFacts;originalDigest?:string;at:string;by:string;notes:string;research:string;proof:string;paper:string;sourceRevision:string;
    reviewRevision:number;selectionDigest:string;lettering:string;fontsChecked:boolean;inspected:boolean;smallSizeProofs?:import("./render-proofs").SmallSizeUse;
    /** Pre-existing Studio grants and photo receipts must reproduce their original handoff. */
    studioStyleVersion?:1;markUse?:string};
  typography?: TypographyEngineContract;
  colour?: ColourArchitectureContract;
  calibration_refs?: VersionRef[];
  handoff?: StudioHandoffContract;
  production_handoff?: Pick<import("./studio-handoff").StudioHandoffV1,
    "contract_version"|"session_id"|"generated_at"|"identity_system"|"approvals"|"namingCulture"> & {
      logo_variants?: Pick<import("./studio-handoff").StudioHandoffLogoVariant,"kind"|"asset_id"|"version"|"sha256">[];
    };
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

export interface VectorModification {
  id: string;
  kind: "ligature" | "terminal_cut" | "ink_trap" | "optical_kerning" | "weight_adjust" | "width_adjust" | "slant" | "negative_space_boolean" | "counter_reshape" | "custom_glyph" | "baseline_shift" | "join_stroke" | "stack_align";
  target: string;
  params: Record<string, number | string>;
  reason: string;
}

export interface GeometrySpec {
  viewBox: string;
  grid: number;
  primitives: { kind: string; params: Record<string, number | string> }[];
  symmetry?: "none" | "horizontal" | "vertical" | "rotational";
  construction_notes: string[];
}

export interface LockupSpec {
  layout: "horizontal" | "stacked";
  clearspace_units: number;
  clearspace_measure: "cap_height" | "x_height" | "mark_width";
  symbol_to_wordmark_ratio: number;
  optical_notes: string[];
}

export interface ReconstructionBlueprint {
  track: ReconstructionTrack;
  base_typeface?: { family: string; weight: number; licence: string; structural_match_reason: string; verification: VerificationMark };
  planned_modifications?: VectorModification[];
  geometry_spec?: GeometrySpec;
  lockup?: LockupSpec;
  curve_fitting?: { method: "deterministic_cubic_fit"; inspection_required: true; notes: string[] };
  risks: string[];
}

export interface LogoConcept {
  id: string;
  name: string;
  story: string;
  territory_id: string;
  territory: ExplorationTerritory;
  approach: LogoApproach;
  name_profile_links: string[];
  dna_links: string[];
  why_not_literal?: string;
  reconstruction_track: ReconstructionTrack;
  disposition: ConceptDisposition;
}

export interface SketchArtifact {
  id: string;
  concept_id: string;
  status: "sketch";
  origin: "image_model" | "vector_construction" | "uploaded_reference";
  storage_ref: string;
  prompt_digest?: string;
  provider?: string;
  model?: string;
  ocr_spelling: { detected_text?: string; matches_name: boolean | "n/a" };
  construction_blueprint?: ReconstructionBlueprint;
  label: "sketch";
}

export interface ExperimentationRound {
  round: number;
  explored: string;
  learned: string;
  kept: string[];
  dropped: { id: string; reason: string }[];
}

export interface ExperimentationLog {
  schema: typeof EXPERIMENTATION_LOG_VERSION;
  explorations: {
    id: string;
    concept_id: string;
    territory: ExplorationTerritory;
    story: string;
    disposition: ConceptDisposition;
    rejection_reason?: string;
  }[];
  rounds: ExperimentationRound[];
  strongest: { concept_id: string; sketch_ids: string[]; rationale: string }[];
  name_influence: NameInfluenceTrace;
}

export interface OcrSpellingResult {
  approved_name: string;
  detected_text: string;
  normalized_approved: string;
  normalized_detected: string;
  matches_name: boolean;
  blocked: boolean;
  reason: string;
}

export interface SwapTestResult {
  candidate_id: string;
  compared_briefs: string[];
  could_belong_to_other_brand: boolean;
  generic: boolean;
  explanation: string;
}

export interface BlindCritique {
  schema: typeof BLIND_CRITIQUE_VERSION;
  artifact_id: string;
  saw_generator_rationale: false;
  received: {
    approved_name: true;
    brand_dna: true;
    name_intelligence: true;
    visual_discovery: boolean;
    asset_constraints: true;
  };
  verdict: CreativeEvaluation["verdict"];
  why_this_brand_not_another: string;
  originality: CreativeEvaluation["originality"];
  restraint: CreativeEvaluation["restraint"];
  non_transferability: CreativeEvaluation["non_transferability"];
  swap_test: SwapTestResult;
  defects: CreativeEvaluation["defects"];
  calibration_notes: string[];
}

export interface HumanInspectionRecord {
  by: string;
  at: string;
  approved: boolean;
  notes: string;
}

export interface ReconstructionResult {
  schema: typeof RECONSTRUCTION_VERSION;
  blueprint: ReconstructionBlueprint;
  svg: string;
  status: Phase3AssetStatus;
  track: ReconstructionTrack;
  spelling: string;
  live_text: false;
  hygiene: TechnicalValidation;
  human_inspection?: HumanInspectionRecord;
  fidelity_notes: string;
}

export interface SupervisorGate2Report {
  schema: typeof GATE2_VERSION;
  gate: 2;
  technical: {
    status: "pass" | "fail";
    checks: { id: string; passed: boolean; detail: string }[];
  };
  creative: {
    verdict: CreativeEvaluation["verdict"];
    notes: string;
    defects: { id: string; check: string; severity: "blocking" | "warning"; element: string; detail: string; action: string }[];
  };
  supervisor: {
    decision: "pass" | "targeted_refinement" | "blocked_missing_info";
    reasons: string[];
  };
  status_ladder: Phase3AssetStatus;
  keep_logo_redrawn: boolean;
}

export interface CalibrationColourRef {
  name: string;
  hex?: string;
  verification: VerificationMark;
}

export interface CalibrationConceptRecord {
  name: string;
  classification: ConceptDisposition;
  notes: string;
}

export interface CalibrationFixture {
  schema: typeof CALIBRATION_FIXTURE_VERSION;
  fixture: VersionRef;
  brand: "Early Club" | "SIDESTEP" | string;
  concept_name: string;
  category: string;
  personality: string[];
  approved_logo: {
    characteristics: string[];
    immutable: true;
    forbidden_alterations: string[];
    rating?: string;
    original_artwork: { status: "missing_original_artwork"; required_before: "image_based_visual_regression" };
  };
  approved_colour_direction: {
    names: string[];
    values: CalibrationColourRef[];
    verification: VerificationMark;
  };
  approved_typography: {
    families: { family: string; role: string; verification: VerificationMark }[];
    forbidden_silent_substitutes: string[];
    verification: VerificationMark;
  };
  approved_visual_language: {
    devices: string[];
    supporting_graphics: "intentional" | "restrained_none_forced";
    notes: string[];
  };
  campaign_message?: string;
  application_ratings?: { application: string; rating: string }[];
  identity_drivers: string[];
  approved_decisions: { area: "logo" | "typography" | "colour" | "graphics" | "photography" | "composition" | "packaging"; decision: string; why: string; asset_refs?: string[] }[];
  rejected_directions: { direction: string; why_rejected: string; not_inherently_bad: boolean }[];
  unselected_alternatives: CalibrationConceptRecord[];
  principles_extracted: string[];
  non_transferable_elements: string[];
  visual_language_summary: string;
  source_records: string[];
  original_application_images: { status: "missing_original_artwork"; required_before: "image_based_visual_regression" };
}

export interface CrossFixtureCalibrationRule {
  id: string;
  rule: string;
}

export type FontLicenceType = "OFL" | "Apache" | "other_open" | "commercial";
export type FontAvailability = "catalogue_verified" | "commercial_licence_required" | "unavailable";
export type TypographyRoleId = "display" | "heading" | "subheading" | "body" | "caption" | "ui" | "expressive";
export type LogoContrast = "high" | "medium" | "low";
export type TypeComplement = "complement" | "echo";

export interface FontLicenceRecord {
  type: FontLicenceType;
  verified: boolean;
  source: string;
  redistribution_allowed: boolean;
  commercial_clearance_required: boolean;
}

export interface CatalogueFont {
  family: string;
  aliases: string[];
  foundry: string;
  weights: number[];
  optical_traits: {
    contrast: LogoContrast;
    width: "condensed" | "normal" | "wide";
    terminals: "rounded" | "sharp" | "mixed";
    personality: string[];
  };
  licence: FontLicenceRecord;
  availability: FontAvailability;
  commercial: boolean;
}

export interface TypefaceChoice {
  family: string;
  foundry?: string;
  weights_used: number[];
  widths_used?: string[];
  licence: { type: FontLicenceType; verified: boolean; source: string; redistribution_allowed: boolean };
  availability: FontAvailability;
  commercial_clearance_required: boolean;
  justification: string;
}

export interface TypographyRoleSpec {
  role: TypographyRoleId;
  face: TypefaceChoice;
  size_scale: number;
  leading: number;
  tracking_em: number;
  case?: "sentence" | "upper" | "lower" | "title";
}

export interface RenderedFontCheck {
  role: string;
  declared: string;
  rendered: string;
  rendered_matches: boolean;
  silent_substitution: boolean;
}

export interface AntiHabitFontRecord {
  family: string;
  count: number;
}

export interface AntiHabitReport {
  supporting_font_usage_across_brands: AntiHabitFontRecord[];
  repeated: boolean;
  justification_if_repeated?: string;
  flagged: boolean;
  reasons: string[];
}

export interface TypographyEngineContract {
  schema: typeof TYPOGRAPHY_VERSION;
  typography: VersionRef;
  context: VersionRef;
  selected_logo: VersionRef;
  typographic_personality: { traits: string[]; rationale: string };
  optical_relationship_to_logo: {
    logo_contrast: LogoContrast;
    logo_width: string;
    logo_weight: string;
    complement_or_echo: TypeComplement;
    notes: string;
  };
  roles: TypographyRoleSpec[];
  hierarchy: { levels: string[]; rules: string[] };
  spacing_scale: { unit_px: number; steps: number[]; notes: string };
  pairing_rationale: string;
  expressive_typography?: { where: string; how: string; restraint_note: string };
  readability: { min_body_px: number; line_length_chars: [number, number]; notes: string };
  rendered_verification: RenderedFontCheck[];
  anti_habit: AntiHabitReport;
  specimens: { kind: "hierarchy" | "letterform_study" | "pairing"; render_ref: string }[];
  kept_families_exact?: string[];
  calibration_typography_verification: VerificationMark;
  name_influence: NameInfluenceTrace;
}

export interface ColourRole {
  role: "primary" | "secondary" | "accent" | "neutral" | "background" | "support" | "signal" | "canvas" | "ink" | "hero" | string;
  name: string;
  hex: string;
  rgb: [number, number, number];
  cmyk_approx: [number, number, number, number];
  cmyk_approximate: true;
  usage_proportion_pct: number;
  meaning: string;
}

export interface ApprovedColourPair {
  fg: string;
  bg: string;
  use: string;
  contrast_ratio: number;
  wcag: "AAA" | "AA" | "AA_large" | "fail";
  wcag_normal: "AAA" | "AA" | "fail";
  wcag_large: "AAA" | "AA" | "AA_large" | "fail";
}

export interface ColourArchitectureContract {
  schema: typeof COLOUR_VERSION;
  colour: VersionRef;
  context: VersionRef;
  selected_logo: VersionRef;
  architecture_rationale: string;
  roles: ColourRole[];
  proportions_note: string;
  usage_proportions: {
    canvas: number;
    primary_ink: number;
    brand_hero: number;
    accents: number;
    semantic_states: number;
  };
  approved_pairs: ApprovedColourPair[];
  contrast_matrix: { a: string; b: string; ratio: number; wcag: "AAA" | "AA" | "AA_large" | "fail" }[];
  accessibility: { mono_ok: boolean; colour_blind_notes: string[] };
  emotional_associations: string[];
  name_links: string[];
  application_behaviour: { application: string; dominant: string; notes: string }[];
  kept_colours_exact?: string[];
  pantone: { status: "not_provided" | "licensed_library_match"; value?: string; fabricated_rejected: string[] };
  cmyk_conversion: { approximate: true; method: "rgb_to_cmyk_naive"; note: string };
  calibration_colour_verification: VerificationMark;
  presentation: "colour_architecture_board";
  name_influence: NameInfluenceTrace;
  anti_habit: { repeated_palette: boolean; flagged: boolean; justification_if_repeated?: string; reasons: string[] };
}

export interface SupervisorGate3Report {
  schema: typeof GATE3_VERSION;
  gate: 3;
  technical: {
    status: "pass" | "fail";
    checks: { id: string; passed: boolean; detail: string }[];
  };
  creative: {
    verdict: CreativeEvaluation["verdict"];
    notes: string;
    defects: { id: string; check: string; severity: "blocking" | "warning"; element: string; detail: string; action: string }[];
  };
  supervisor: {
    decision: "pass" | "targeted_refinement" | "blocked_missing_info";
    reasons: string[];
    refinement?: { engine: string; element: string; must_change: string; must_stay_intact: string[] };
  };
}

export type SupervisorDecision = "pass" | "targeted_refinement" | "blocked_missing_info";
export type CreativeVerdict = CreativeEvaluation["verdict"];
export type AssetRegistryStatus = Phase3AssetStatus | "rejected" | "unselected_alternative" | "needs_review";
export type AdminExceptionKind = "raster_only_keep_logo" | "track_c_human_inspection" | "commercial_font_licence";
export type CustomerApprovalKind = "logo_direction" | "identity_system";
export type RefinementEngine = "logo" | "typography" | "colour" | "visual_language" | "system";

export interface GateDefect {
  id: string;
  check: string;
  severity: "blocking" | "warning";
  element: string;
  detail: string;
  action: string;
}

export interface TargetedRefinementScope {
  engine: RefinementEngine | string;
  element: string;
  must_change: string;
  must_stay_intact: string[];
}

export interface SupervisorGate4Report {
  schema: typeof GATE4_VERSION;
  gate: 4;
  technical: {
    status: "pass" | "fail";
    checks: { id: string; passed: boolean; detail: string }[];
  };
  creative: {
    verdict: CreativeVerdict;
    notes: string;
    defects: GateDefect[];
  };
  supervisor: {
    decision: SupervisorDecision;
    reasons: string[];
    refinement?: TargetedRefinementScope;
  };
  technical_overrides_creative: true;
}

export interface SupervisorOrchestratorReport {
  schema: typeof SUPERVISOR_ORCHESTRATOR_VERSION;
  gates: {
    gate: 1 | 2 | 3 | 4;
    decision: SupervisorDecision;
    technical: "pass" | "fail";
    creative: CreativeVerdict;
  }[];
  technical_invariants_override: true;
  decision: SupervisorDecision;
  reasons: string[];
  refinement?: TargetedRefinementScope;
  gate1?: SupervisorGate1Report;
  gate2?: SupervisorGate2Report;
  gate3?: SupervisorGate3Report;
  gate4?: SupervisorGate4Report;
}

export interface RefinementLedgerEntry {
  id: string;
  at: string;
  request: TargetedRefinementScope;
  cost_usd: number;
  status: "applied" | "blocked" | "budget_exhausted" | "refinement_limit";
  mutated_asset_ids: string[];
  preserved_asset_ids: string[];
}

export interface RefinementLedger {
  schema: typeof REFINEMENT_VERSION;
  max_refinements: 2;
  used: number;
  remaining: number;
  entries: RefinementLedgerEntry[];
}

export interface CustomerApproval {
  kind: CustomerApprovalKind;
  at: string;
  actor: string;
  ref: string;
  asset_ids: string[];
  technical_gate_passed: true;
}

export interface AdminException {
  schema: typeof ADMIN_EXCEPTION_VERSION;
  id: string;
  kind: AdminExceptionKind;
  actor: string;
  reason: string;
  at: string;
  asset_id?: string;
  family?: string;
  approved: boolean;
}

export interface ApprovalLedger {
  schema: typeof APPROVALS_VERSION;
  customer: CustomerApproval[];
  exceptions: AdminException[];
}

export interface AssetHistoryEntry {
  version: number;
  digest: string;
  status: AssetRegistryStatus;
  at: string;
  reason?: string;
}

export interface VersionedAssetRecord {
  asset_id: string;
  kind: string;
  version: number;
  digest: string;
  status: AssetRegistryStatus;
  preserved: true;
  disposition?: ConceptDisposition;
  track?: ReconstructionTrack;
  payload_ref?: string;
  immutable: boolean;
  history: AssetHistoryEntry[];
}

export interface AssetRegistry {
  schema: typeof ASSET_REGISTRY_VERSION;
  session_id: string;
  assets: VersionedAssetRecord[];
}
