# IMPRINT Identity System: Specification V2 (Phase 1 foundation)

**Engines 21 (Logo Intelligence), 22 (Typography) and 23 (Colour Intelligence), plus the Shared Identity Context, Identity Visual Language Profile and the Identity Supervisor**

- Status: V2 approved in principle. Phase 1 foundation is on `feature/identity-v1-foundation`. Phase 2 adds Part 9 visual discovery, Creative Research and Supervisor Gate 1. Phase 3 adds concept development, a default-off sketchbook adapter, 4-track reconstruction, blind critique, Supervisor Gate 2 and the real Early Club / SIDESTEP calibration fixtures. Phase 4 adds Engine 22 Typography, Engine 23 Colour and Supervisor Gate 3 around the selected logo. Phase 5 adds the continuous Supervisor, Gate 4, targeted refinement, customer approvals, admin exceptions and the versioned Asset Registry. Phase 6 adds the flag-gated Identity API, editorial customer workspace and admin inspection UI. Phase 7 adds production SVG validation, 16/32 px and monochrome render proofs, and the `studio-handoff/v1` manifest behind the same default-off flag.
- Repository reference: `rexxdavid/Imprint-new`, branched from `feature/integrated-discovery-e229` at `25700847`.
- Inputs: owner review of V2 (`REVIEW_FEEDBACK_V2`), Identity System audit, IMPRINT Master Source of Truth V219, and the recovered engine inventory.
- Guiding principle: "The objective is not to teach IMPRINT how to produce a logo. It is to teach IMPRINT how to make brand identity design decisions."

This document folds the six V2 tightening requirements into the architecture and foundation contracts. Phase 1 implements schemas, deterministic validators, versioned JSONB storage and tests. Phase 2 implements conversational Part 9 planning, Creative Research Dossier construction and Supervisor Gate 1 behind the default-off flag. It does not run image generation, vector reconstruction, or customer/admin UI.

---

## 0. What changed from V1, plus V2 tightenings

| Prior position | Current position |
|---|---|
| Name Intelligence was mostly deterministic letterform analysis | 12 dimensions, with an explicit split between literal traps and conceptual territories |
| Research sat inside logo stage A | A dedicated **Creative Research & Investigation** stage runs before any logo work |
| Rendering adapter was in Phase 5 | Rendering prototype is in **Phase 3**, with a **mandatory human visual review** of real rendered logos before Phase 4 starts |
| Vector route was vague | A **4-track reconstruction pipeline** chosen by mark type. Naive tracing is allowed only on Track C, and only with human inspection |
| Supervisor ran at the end | **4 continuous Supervisor gates**, so a weak logo never gets typography or colour spent on it |
| Quality meant passing validators | Technical correctness and creative excellence are reported **separately** and can never be conflated |
| Anti-repetition rule was a reuse ban | **Justification-based** rule: reuse is fine when it is the best fit for this brand |
| Colour was a palette | **Colour architecture** with flexible roles (2 to 7+) |
| Early Club and SIDESTEP were examples | **Calibration fixtures** that store approved decisions, rejected directions, extracted principles and non-transferable elements |
| Studio handoff was deferred to Phase 7 | **Preliminary StudioHandoffContract v1** is defined in Phase 1 |
| Name Intelligence was stored for later use | **Active Name Intelligence:** every engine must record how relevant insights influenced its decisions; the Supervisor audits ignored, forced or overly literal use |
| Logo exploration could collapse to style variants | Develop three distinct logos directly from the brief and research. Each has its own story, form and annotated sketch. The owner chooses. |
| Identity stopped at logo, type and colour | **Identity Visual Language Profile** lives inside Shared Identity Context and the Studio handoff |
| Sketch storage could rely on compressed previews | **Preview-only WebP thumbnails (≤40 KB)**; originals stay reconstruction-grade; dedicated asset storage is decided before Phase 3 |
| Blind critic saw DNA plus a short brief | Critic independently receives DNA, approved name, Name Intelligence, visual discovery and Keep/Refine constraints, and never the generator rationale |
| Sketch provider could become a hard dependency | **Provider-independent `VisualRenderAdapter`** with a future benchmarking schema; `gpt-image-1` is the provisional default config only |

---

## 1. Architecture

### 1.1 End-to-end flow

```
Ava: Approved Brand DNA (business, audience, positioning, personality, strategy, Keep/Refine/Replace)
        │
        ▼
Approved Brand Name (Naming finalist OR kept existing name)  +  Deep 12-dimension Name Intelligence Profile
        │
        ▼
Conversational Part 9 Visual Discovery via Ava (skips facts already known from DNA, intake or uploads)
        │
        ▼
Creative Research & Investigation (competitors, cross-industry references, category conventions,
                                    clichés/traps, visual territories, differentiation opportunities)
        │
        ▼ ── [SUPERVISOR GATE 1: Research & Territory Readiness]
Shared Identity Context (versioned snapshot; asset locks; Refine allow/preserve lists;
                         Identity Visual Language Profile)
        │
        ▼
Engine 21 Logo: three distinct logos → annotated sketches and stories → owner preference
        │
        ▼ ── [SUPERVISOR GATE 2: Logo Concept & Sketch Gate]  blocks weak logos before typography/colour
Customer confirms the selected logo direction
        │
        ▼
Engine 22 Typography  +  Engine 23 Colour, both developed AROUND the selected logo
        │
        ▼ ── [SUPERVISOR GATE 3: Logo + Typography + Colour Coherence Gate]
Final Identity System: refine approved sketch into final logo system + variations,
                       visual language, customer approval, technical gates, Asset Registry
        │
        ▼ ── [SUPERVISOR GATE 4: Production & Studio-Readiness Gate]
Preliminary Studio Handoff Contract v1  →  IMPRINT Studio (built later)
```

The Identity Supervisor is **one continuous service** invoked at four gates and on every targeted refinement.

### 1.2 The four Supervisor gates

Every gate returns `pass`, `targeted_refinement` or `blocked_missing_info`, together with evidence. A targeted refinement must name the exact engine, the exact element, what must change, and what must stay intact.

Invariants (Keep locks, Refine preserve-lists, spelling, contrast floors, name coherence) are **hard code rules**. The LLM cannot override them.

The Supervisor also audits **Name Intelligence use**: ignored relevant insights, forced interpretations, and overly literal visual metaphors are defects.

### 1.3 Technical correctness vs creative excellence

These are two separate result objects, stored and displayed separately.

```ts
interface TechnicalValidation {
  status: "pass" | "fail";
  checks: { id: TechnicalCheckId; passed: boolean; detail: string }[];
}
type TechnicalCheckId =
  | "svg_allowlist_hygiene" | "no_embedded_image" | "no_live_text_in_production"
  | "path_node_hygiene" | "viewbox_bounds" | "wcag_contrast_matrix"
  | "rendered_font_verification" | "font_licence_recorded" | "keep_invariants"
  | "refine_preserve_list" | "ocr_spelling" | "small_size_render_proof"
  | "monochrome_render_proof" | "colour_value_consistency" | "version_reference_match";

interface CreativeEvaluation {
  verdict: "strong" | "promising_needs_refinement" | "weak" | "off_brand";
  blind_critic: BlindCritique;
  why_this_brand_not_another: string;
  originality: { distinct_from_competitors: boolean; cliches_avoided: string[]; notes: string };
  restraint: { unjustified_elements: string[]; decorative_additions: string[] };
  non_transferability: { could_belong_to_other_brand: boolean; explanation: string };
  calibration_comparison?: CalibrationComparison[];
  defects: { element: string; defect: string; severity: "blocker" | "major" | "minor"; must_stay_intact: string[] }[];
}

interface IdentityQualityReport {
  technical: TechnicalValidation;
  creative: CreativeEvaluation;
  supervisor: { gate: 1|2|3|4; decision: "pass"|"targeted_refinement"|"blocked_missing_info"; reasons: string[] };
}
```

Rules:
- A technical pass **never** upgrades a creative verdict.
- The UI never shows technical checkmarks as evidence of design quality.
- There are no numeric scores that can rubber-stamp weak work.

---

## 2. Engine contracts

### 2.0 Common types

```ts
type Provenance = "verified" | "supplied" | "interpreted";
interface Tagged<T> { value: T; provenance: Provenance; evidence?: string[]; confidence?: "high"|"medium"|"low" }
interface VersionRef { id: string; version: number; digest: string }
type Disposition = "keep" | "refine" | "replace" | "undecided" | "none";
type LogoStatus = "sketch" | "vector_draft" | "validated_vector" | "production_ready";
```

### 2.1 NameIntelligenceProfile (12 dimensions) and active influence

```ts
interface NameIntelligenceProfile {
  profile: VersionRef;
  name: Tagged<string>;
  name_source: "naming_finalist" | "kept_existing_name" | "admin_entered";
  approved_name_ref: VersionRef;
  brand_dna_ref: VersionRef;

  d01_literal_and_implied_meaning: Tagged<{ literal: string[]; implied: string[] }>;
  d02_cultural_origin_and_language: Tagged<{ origin?: string; language?: string; pronunciation_notes?: string; accuracy_flags: string[] }>;
  d03_emotional_associations: Tagged<string[]>;
  d04_pronunciation_rhythm_sound: Tagged<{ syllables: number; stress?: string; phonetic?: string; rhythm_notes: string }>;
  d05_letterform_opportunities: Tagged<{
      length: number; repeated_letters: string[]; ascenders: number; descenders: number;
      counters: string[]; symmetry: "none"|"horizontal"|"vertical"|"rotational";
      distinctive_letters: string[]; ligature_candidates: [string, string][];
      notes: string[] }>;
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

interface NameInfluenceTrace {
  engine: "research" | "logo" | "typography" | "colour" | "visual_language";
  profile: VersionRef;
  used: { dimension: NameDimensionId; insight: string; decision: string }[];
  ignored_relevant: { dimension: NameDimensionId; insight: string; why_relevant: string }[];
  overly_literal: { trap: string; treatment: string }[];
  forced_interpretations: { dimension: NameDimensionId; note: string }[];
}
```

Rules:
- One profile is shared by all three engines and by visual language.
- `d05` metrics are computed in code from spelling and tagged `verified`.
- The LLM may later supply meaning, metaphor and culture; every field carries a provenance tag. Phase 1 does not call a model: missing interpreted dimensions become explicit gaps.
- Literal traps (`d10`) stay separate from conceptual territories.
- Every downstream engine **must** populate a `NameInfluenceTrace`. The Supervisor audits ignored insights, forced interpretations and overly literal metaphors.
- If the approved name changes, a new profile version is created and downstream decisions that cite the old version are flagged `needs_review`. Nothing is deleted.

Illustrative Early Club influences (possible interpretations, not mandatory choices): Early → optimism, beginnings, morning rituals; Club → community, belonging; letterforms → distinctive stacked wordmark; literal traps → generic sunrise, clock or coffee cup.

### 2.2 VisualDiscoveryRecord (Part 9; Phase 2)

```ts
type VisualQuestionId = "visual_world" | "logo_type" | "colour_preferences" | "typography_style" | "references" | "absolute_nos";
interface VisualDiscoveryRecord {
  schema: "visual-discovery/v1";
  record: VersionRef;
  name_source: "naming_finalist" | "kept_existing_name" | "admin_entered";
  approved_name: string;
  answers: Record<VisualQuestionId, {
    status: "answered" | "already_known_from_dna" | "skipped_optional" | "unanswered";
    value?: unknown;
    provenance: Provenance;
    source_ref?: string;
    skip_reason?: string;
  }>;
  asked_by_ava: VisualQuestionId[];
  inferred_applications: string[];
  conflicts: { question: VisualQuestionId; with: string; note: string }[];
  asset_decisions: { asset: AssetLock["asset"]; disposition: Disposition; source_ref?: string; note?: string }[];
  customer_nos: string[];
  reference_inspirations: { url?: string; admire: string; avoid: string; source_ref: string }[];
  visual_language_inputs: {
    supporting_graphics_optional: true;
    prohibited_decorative_elements: string[];
    notes: string[];
    treatment?: "expressive" | "restrained" | "mixed";
  };
}
```

Preferences are inputs, not final decisions. Customer "no's" become hard constraints. Before asking, the planner maps each question to DNA, intake and upload evidence. Sufficient evidence marks the question `already_known_from_dna` and records an explicit skip reason plus `source_ref`. Applications are inferred from business information and never re-asked. Both Naming Engine finalists and kept existing names are supported. Live Ava conversation is unchanged while `IMPRINT_ENABLE_IDENTITY_SYSTEM` is off.

### 2.3 CreativeResearchDossier (Phase 2)

```ts
interface CreativeResearchDossier {
  schema: "creative-research/v1";
  dossier: VersionRef;
  context_inputs: { dna: VersionRef; name_profile: VersionRef; visual_discovery: VersionRef };
  competitors: { name: string; url: string; conventions_used: string[]; source: string }[];
  category_conventions: { convention: string; prevalence: "common"|"occasional"|"rare"; evidence: string[] }[];
  category_cliches: { cliche: string; why_avoid: string; evidence: string[] }[];
  cross_industry_references: { reference: string; industry: string; principle_borrowed: string; not_to_copy: string; url: string; source: string }[];
  visual_territories: { id: string; name: string; kind: "typographic"|"conceptual"|"symbolic"|"unexpected"; idea: string; name_profile_links: string[]; dna_links: string[]; differentiation: string; risks: string[] }[];
  traps_union: { category_cliches: string[]; name_literal_traps: string[]; customer_nos: string[]; union: string[] };
  name_influence: NameInfluenceTrace;
  research_truthfulness: { searches_performed: number; sources: { url: string; title: string; retrieved_at: string; query: string; provider: string }[]; unavailable?: string; gaps: { field: string; reason: string }[]; fabricated_citations_rejected: string[] };
}
```

The system never fakes research. Every cited competitor or benchmark carries a retrieved HTTPS source record. Fabricated or missing-source citations are rejected. If Firecrawl is unavailable, the dossier records `unavailable` and explicit gaps, and Gate 1 blocks. The traps union is category visual clichés ∪ Name Intelligence literal traps ∪ customer no's. Research always writes a `NameInfluenceTrace`.

### 2.3.1 Supervisor Gate 1

Gate 1 separates a technical/structural verdict from a creative strategy verdict. Technical checks cover schema completeness, source truthfulness, traps-union completeness, Keep/Refine lock integrity, upstream `needs_review` freshness and research availability. Creative checks detect ignored Name Intelligence, forced interpretations, overly literal metaphors, cliché or weak territories, and insufficient divergence. Defects are `blocking` or `warning`. The gate returns `pass`, `targeted_refinement` or `blocked_missing_info`.

### 2.4 SharedIdentityContext (versioned)

```ts
interface AssetLock {
  asset: "logo" | "colours" | "typography" | "guidelines" | "other" | "name";
  disposition: Disposition;
  original_ref?: { file_id?: string; source_format: "svg"|"pdf_vector"|"pdf_raster"|"png"|"jpg"|"webp"|"text"; integrity: "vector_source"|"raster_only"|"unknown" };
  keep_invariants?: string[];
  refine?: { may_change: string[]; must_preserve: string[] };
  replace_reason?: string;
}

interface IdentityVisualLanguageProfile {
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

interface SharedIdentityContext {
  context: VersionRef;
  session_id: string;
  dna: VersionRef; name_profile: VersionRef; visual_discovery: VersionRef; research: VersionRef;
  visual_language: IdentityVisualLanguageProfile;
  asset_locks: AssetLock[];
  approved_name: Tagged<string>;
  audience: Tagged<string>; positioning: Tagged<string>; personality: Tagged<string[]>; values: Tagged<string[]>;
  emotional_objectives: Tagged<string[]>; founder_story?: Tagged<string>; narrative?: Tagged<string>;
  industry: Tagged<string>; business_model?: Tagged<string>; applications: string[];
  previous_feedback: { at: string; target: string; feedback: string; decision?: string }[];
  approved_decisions: { stage: string; decision: string; ref: VersionRef }[];
  selected_logo?: VersionRef;
  missing_information: { field: string; blocking: boolean }[];
  calibration_refs: VersionRef[];
  upstream: { dna: VersionRef; approved_name: VersionRef; intake: VersionRef };
  stale_decisions: { stage: string; reason: string; status: "needs_review"; preserved_asset_ids: string[] }[];
}
```

Enforcement:
- A **Keep** logo is never regenerated or redrawn. Original SVG or vector PDF is preferred. Raster-only sources are flagged for admin.
- Under **Refine**, any change outside `may_change`, or touching `must_preserve`, fails the deterministic check.
- Under **Replace**, new work is allowed, but original assets stay in the registry.
- Supporting graphics in the visual language profile are **optional**. Some identities rely primarily on photography, typography and composition (SIDESTEP) rather than added devices (Early Club).

### 2.5 Three logo choices (Engine 21)

The live sketchbook follows one path from a reviewed brief to three logos.

1. Study the name, meaning, audience, business, actual use, exclusions and verified public research.
2. Develop three independent design ideas directly from that evidence. Give each a distinct starting point and recognisable form. A change of layout, colour or weight alone is insufficient.
3. Explain the story of each logo in ordinary language. Connect a fact from the brief to an identifiable design decision, then explain how the result suits the customer or intended use.
4. Draw all three as separate annotated sketch sheets. Give the developed mark the most space. Explain a starting observation, the shape or relationship it suggests and where that feature appears in the finished design. Place short notes on the drawing. Keep unperformed tests and invented rejected alternatives off the sheet.
5. Present three equally prominent options. The owner can enlarge, choose, switch, download or request a specific refinement. No option is preselected. The selected version stays selected until the owner changes it.

The earlier exploration pool and blind elimination experiments are outside this path. No creative score, ranking or additional shortlist stage controls the three drawings. Structural checks prevent repeated or unsafe instructions from triggering image requests. They cannot establish originality, visual accuracy or creative quality. Sketch selection is a preference in the current tab. Production approval remains a separate decision.

### 2.6 Sketch storage contract

| Asset | Storage |
|---|---|
| Preview thumbnail | Temporary JSONB WebP, ≤40 KB |
| Original generated sketch | Dedicated asset storage (decision required before Phase 3; no migration in Phase 1) |
| Vector construction blueprint | Versioned JSON |
| Final SVG | Asset registry |
| Rejected explorations | Temporary storage with retention policy |
| Approved identity assets | Persistent, versioned storage |

Compressed thumbnails are **never** the sole source for vector reconstruction. Phase 1 keeps full-resolution sketch reference slots (`original_ref`) ready without adding tables.

### 2.7 Independent creative evaluation

The blind critic does **not** receive the generator's rationale. It **does** independently receive:

- approved Brand DNA
- approved name
- Name Intelligence Profile
- visual discovery preferences
- Keep/Refine asset constraints

Creative quality and technical correctness remain separate verdicts.

### 2.8 Provider-independent visual adapter

```ts
interface VisualRenderAdapter {
  id: string;
  provider: string;
  model: string;
  renderSketch(brief: SketchBrief): Promise<SketchRenderResult>;
}

interface ProviderBenchmarkRecord {
  provider: string; model: string; brief_digest: string;
  originality: string; spelling_accuracy: string; instruction_adherence: string;
  letterform_quality: string; reconstruction_difficulty: string;
  speed_ms: number; cost_usd: number;
}
```

`gpt-image-1` is the provisional default configuration. Phase 1 defines the interface and a disabled adapter that refuses live calls. No paid image generation is authorised in Phase 1.

### 2.9 Typography, colour, calibration

Typography is developed around the selected logo, with verified licences, rendered-font checks and justification-based anti-habit monitoring. Colour is an architecture with flexible roles, a deterministic WCAG pair matrix, approximate CMYK, and no fabricated Pantone.

Phase 4 implements Engine 22 (`typography-engine.ts`, `font-catalogue.ts`, `anti-habit.ts`) and Engine 23 (`colour-engine.ts`, `colour-math.ts`) plus Supervisor Gate 3. Kept fonts and HEX values remain exact. Early Club HEX provenance stays `unverified`. SIDESTEP fonts and colours stay `unspecified`; capability proofs never invent recovered calibration values. Silent substitution of Newsreader or Inter for Early Club is blocked.

Phase 3 encodes the owner-supplied **Early Club — First Rise** and **SIDESTEP — The Flow** records as contrasting calibration fixtures. They are reasoning references, not templates. Original approved artwork and application images remain `missing_original_artwork`. Early Club HEX values are proposed and `unverified`. SIDESTEP font families and exact colours stay `unspecified`. `The Regulars` and `Morning Hello` are `unselected_alternative`, not rejected for creative inadequacy. Cross-fixture rules forbid transferring devices, forcing supporting graphics, or treating unselected concepts as failures.

#### Client logo strategy and companion marks

For each of three concepts, choose the form best suited to recognition, the hardest use, the audience and a specific observation in the reviewed brief. Lettermarks and interlocked monograms need supporting letters. Other candidates include full wordmarks, abstract and pictorial symbols, emblems, mascots, combination marks and typographic symbols. Negative space, custom illustration and a changing system are treatments. A wordmark or a lockup must reproduce the exact name. A standalone symbol may stand alone without any lettering. A letter-based symbol contains only the specified letters. Keep any caption separate from the artwork. Different concepts may use the same form. Keep the selected type, visible feature, justification, brief anchor and public evidence reference with the study, the signed drawing instructions and the private export.

For new client studies, confirm sharing and check the additional Brand DNA excerpts against the current project before reserving funds. Two searches use only public market keywords and fixed research terms. Retrieve bounded, publicly accessible reference images, discard duplicate images and associate each normalized image with its source and digest. A visual analyst examines the images. Keep only cited observations and their implications for differentiation. Stop when there is no usable visual evidence. Never send a competitor's artwork to the drawing model. The concept pass compares form choices against the brief and the observations. There is no quota for type or lettering.

Each direction starts with a two-option pencil study. An AI critic in a separate context sees the drawings against the brief without the designer's story. It chooses a specific rough and proposes a visible change. Preserve the original study before developing that crop through an image edit. Bind the one-use continuation to the project, direction, selected image and revision. A fresh review compares the chosen pencil to the ink master and a small reproduction. Record fidelity and creative judgment separately. Flag rework for the owner. Technical checks, AI opinions and the owner's decision are distinct. Use controlled typesetting for the notes and retain the separate artwork, critique and selection history in the private study. No automatic paid retries.

The initial client estimate is $0.26 for the visual study and up to $0.45 for each of six drawing and critique steps, totalling $2.96 against the existing shared $10 limit. An owner-requested redraw uses two steps up to $0.90. The separate admin sandbox and earlier studies retain their existing workflow.

The client can hide captions, inspect 64 px proofs and reverse them. An on-device comparison of ink overlap flags similar silhouettes for review when reliable crops are available. It does not certify originality. Preserve the full sheet and all earlier study versions. Choosing a downloadable companion leaves the primary form open. Reserve the separate asset decision until the client has saved a logo version.

**Monogram.** A client can frame the chosen lettering, adjust the requested initials and review the resulting paths on device. If the letters cannot be isolated, offer reframing or continuation with the chosen logo alone. Keep the crop, chosen areas and exact sketch version in the history. Previously saved contours and openings remain available.

**Standalone symbol and Surprise me.** The owner can open a separate symbol study for the saved direction. Preview and navigation are free. The server resolves the current consented interview from the owner credential, includes only selected or confirmed interview facts and matching identity evidence, and binds the brief preview to that session and project revision. The original sketch stays on device. Its design notes, version and feedback inform compatibility. Where a reliable crop is available, the owner can review the measured aspect ratio, ink coverage and edge variation sent alongside the new logo’s form and feature. The symbol service receives no drawing pixels. No automated claim of visual fidelity follows from those notes.

1. Show the evidence and public keywords. Accept optional steering. Require an explicit research action after the logo save. Check the signed preview, revision, consent, runtime gates and remaining shared allowance again before reserving up to $0.16. Use the existing durable request ledger. Keep missing receipts on hold and never retry automatically.
2. Use two public category and market searches for customer behaviour and competing conventions. Send the reviewed brief, selected evidence, name story, creative constraints, logo intent, feedback and cited results to the design model. Keep the search queries free of private evidence. Letter extraction is restricted to the monogram path.
3. Ask for three distinct editable silhouettes. Draw from product behaviour, the founder story where known, customer experience, materials, positioning, values or an unexpected analogy. Each concept links two brand facts to visible geometry and a verified source. Explain a category cliché avoided and a risk worth checking. Validate paths, citations, fact references and exact repetition. Show a partial set honestly when only some directions are usable. The owner judges brand fit and distinctiveness.
4. Compare at small sizes, reversed and with the original logo. Preview without changing saved assets. Save a chosen mark separately with its source study, exact logo version and usage rules. Preserve every returned direction, attached evidence, feedback and previous choices in the encrypted browser study and its private case export. A replacement reopens identity review. Choosing a different logo releases incompatible selections. Study downloads and Core elements usage remain proposals until production approval.

#### Client study after sketch selection

The design study uses the selected sketch version and the saved evidence from Ava, Naming and logo research. A matching project revision can supply additional type and colour preferences, exclusions and Name Intelligence cues. Protected assets pause general suggestions. These inputs stay out of drawing requests. Section openings can be skipped and respect reduced motion.

Typography measures the name and a passage from the brief using locally served, open-licence faces. It compares headline proportions and ink coverage, supporting lowercase height and reading width. A reliable wordmark crop adds its aspect ratio, ink coverage and contour variation. If the crop is unavailable, disclose that limitation and use the sketch concept. The research panel shows the measured families and eligible pair count. Show primary headlines, supporting text, subheadings, captions and digital controls before the first choice.

Colour uses the chosen pairing, sketch, brief, preferences and saved market evidence. Each proposal records colour roles, proportions, HEX values and text contrast on the specified background. A single text pairing cannot establish contrast for every combination.

The encrypted browser study links the pairing, palette and direction confirmation to their exact predecessors. A replacement clears dependent selections and preserves earlier decisions in the journal. The private ZIP includes the versioned choices. Study confirmation confers no production approvals and cannot open Core elements or Studio. These comparisons do not start a paid call or a fresh competitor search.

### 2.10 StudioHandoffContract (preliminary v1)

```ts
interface StudioHandoffContract {
  contract_version: "studio-handoff/v1-preliminary";
  session_id: string;
  identity_system: VersionRef;
  visual_language: IdentityVisualLanguageProfile;
  approved_assets: { asset_id: string; kind: "logo_variant"|"typography_specimen"|"colour_board"|"sketch_archive"; variant?: string; version: number; digest: string; status: LogoStatus }[];
  design_rationale: { name_traceability: string; logo: string; typography: string; colour: string; visual_language: string; rejected_directions: { direction: string; why: string }[] };
  visual_rules: { clearspace: string; minimum_sizes: { variant: string; px: number }[]; alignment: string[]; graphic_language?: string[] };
  typography: { roles: unknown[]; hierarchy: string[]; licences: string[] };
  colour_architecture: { roles: unknown[]; approved_pairs: unknown[]; proportions_note: string };
  permitted_variations: string[];
  prohibited_treatments: string[];
  approvals: { customer: { at: string; ref: string }; technical_gate4: "pass"; admin_exception?: { by: string; reason: string } };
  provenance: { prompt_versions: string[]; models: string[]; renderer_versions: string[] };
}
```

The preliminary schema and versioning were fixed in Phase 1. Phase 7 generates the production `studio-handoff/v1` manifest after Gate 4, customer final approval, production SVG validation, render proofs and licence clearance. Sketch, `reconstructed_draft` and `needs_review` assets cannot enter the handoff.

---

## 3. Technical pipeline (later phases)

Image generation is the designer's sketchbook. Vector construction is the production workspace. Tracks: A wordmark/lettermark/monogram (never trace raster text), B geometric/abstract, C organic with mandatory human inspection, D combination lockups. Status ladder: `sketch` → `vector_draft` → `validated_vector` → `production_ready`. Phase 1 ships the SVG allowlist, path/node checks, WCAG maths, font-check contract and Keep-invariant guard that later gates will call.

---

## 4. Storage, flags, safety

### 4.1 `discovery_assessment_groups`

No new tables or migrations in Phase 1. Identity rows share existing slots and are separated by the `identity:v1:*` evidence_key namespace:

- group 3: `identity:v1:state` (alongside `naming:v1:studio`)
- group 4: snapshots, ledgers, preview thumbnails, with identity-specific prefixes so naming cleanup (`naming:engine:v1:cache:%`) never touches them

Versioning: `revision` integer in the state payload, plus insert-only snapshot rows keyed `identity:v1:snapshot:<kind>:v<N>`.

Concurrency: `SELECT … FOR UPDATE` inside a transaction, client `revision` check, `stale_revision` on mismatch. Each row stays within a ~50 KB budget.

### 4.2 Feature flag

All Identity System entry points sit behind `IMPRINT_ENABLE_IDENTITY_SYSTEM`, defaulting to disabled (`"0"` or unset). Phase 1 adds no live Ava/Naming routes or UI. `IMPRINT_ENABLE_CLIENT_AI` stays off without explicit approval.

### 4.3 Approvals and invalidation

When upstream Brand DNA, approved name, or intake assets change, affected downstream creative decisions are flagged `needs_review`. Previously approved assets are preserved, never silently destroyed.

### 4.4 Cost control (skeleton)

QA cap proposal: $5 per initial QA brand session, including up to 2 targeted refinements. Phase 1 stores the ledger schema only. Live generation remains unauthorised.

---

## 5. Seven-phase plan

Global rules: isolated non-deploying branches; zero pushes to `feature/integrated-discovery-e229`; no QA or production deploys; Ava and Naming behaviour preserved.

| Phase | Deliverables |
|---|---|
| **1. Shared Identity Context, Name Intelligence, schemas, storage** | Versioned context; 12-dimension profile; Keep/Refine locks; visual language schema; `identity:v1:*` storage; preliminary Studio handoff; technical validators; default-off flag |
| **2. Visual discovery, research, territories** | Part 9 planner with `already_known_from_dna` skips; Creative Research Dossier; Supervisor Gate 1; sketch-storage proposal |
| **3. Logo experimentation, rendering prototype, critique** | Divergence/convergence; sketch adapter (default off); Gate 2; reconstruction prototypes; real Early Club / SIDESTEP calibration fixtures; **mandatory human visual review** |
| **4. Typography & Colour** | Around the selected logo; verified open-licence catalogue; rendered-font checks; WCAG matrix; Gate 3 |
| **5. Supervisor, refinement, approvals, registry** | Continuous Supervisor Gate 1–4; Gate 4 production readiness; targeted refinement (max 2, $5 cap); customer approvals; admin exceptions; versioned Asset Registry; invalidation without deletion |
| **6. Customer workspace & admin** | Behind flag; editorial presentation; truthful checkpoint progress; separate technical and creative verdicts; customer approval and scoped refinement; admin gates, defects, $5 ledger, registry, Track C inspection |
| **7. Production validation & Studio handoff** | Production SVG validator; 16/32 px and monochrome render proofs; `studio-handoff/v1` manifest; flag-gated `GET /api/identity/handoff` and admin handoff |

Phase 3 does not proceed to Phase 4 automatically. Phase 4 does not proceed to Phase 5 automatically. Phase 5 does not proceed to Phase 6 automatically. Phase 6 does not proceed to Phase 7 automatically. Original sketch storage remains a proposal until approved. Phase 3 reconstruction proofs are vector constructions, not a substitute for missing original calibration artwork. Phase 4 specimen proofs preserve unverified and unspecified calibration provenance. Phase 5 Gate 4 records production SVG hygiene, licence, WCAG, Keep/Refine and calibration checks. Phase 6 replaces the Naming Studio `"Coming soon"` placeholder only when `IMPRINT_ENABLE_IDENTITY_SYSTEM === "1"`. Identity HTTP lives under `/api/identity/*` and returns 404 while the flag is off. Live image generation stays unexposed unless both identity flags are `"1"`, and Phase 6 still refuses to run generation. Phase 7 adds a strict production SVG validator, dependency-free 16×16 / 32×32 / monochrome render proofs, and a versioned Studio handoff that refuses generation without Gate 4, customer final approval, production-ready assets and commercial-font clearance or a logged admin exception. Phase 7 proof artefacts live under `docs/phase7-samples/` and preserve `missing_original_artwork`, unverified Early Club HEX and unspecified SIDESTEP values.

---

## 6. Open items

1. Link original Early Club and SIDESTEP approved artwork and application images before image-based visual regression. Written records are encoded; image slots remain `missing_original_artwork`.
2. Settle dedicated original-sketch asset storage and retention. Do not introduce permanent raster storage or migrations without approval.
3. Verify `gpt-image-1` availability, capabilities and cost before any later sketch work; keep the adapter replaceable. Live generation stays unauthorised.
4. Confirm who performs the Phase 3 visual review and Track C vector inspection.
5. Measure actual QA costs against the $5 trial cap before commercial limits.
6. Verify Early Club HEX values against original artwork. Leave SIDESTEP fonts and colours unspecified until recovered.

## Engine 21 client and owner testing

The public entry points are /naming and /logo. A returning client can also continue from a completed Ava interview or a confirmed Naming finalist. The client route reads the private brief for the current interview only. It accepts the existing bearer or resume cookie and never takes a user-supplied project ID. Read access requires a completed interview, active consent and a verified selected or kept name. Protected logos stay locked.

A client may start one visual study with three directions by reviewing the inputs and confirming sharing with the named services. Access and costs are checked on the server before each step. Client study files stay encrypted on the current browser under a separate key for each project. Saved studies and ZIP downloads are review material. Choosing a direction does not approve a production asset or change the identity system.

The separate logo test at /logo?mode=admin uses the authenticated IMPRINT administrator session. It supports a standalone brief and a project brief. Admin can open a completed Ava report or a Naming review and choose **Open logo brief**. Only a session identifier travels in the URL fragment. A same-origin, authenticated request reads a private, uncached projection of the project. It requires a finished eligible interview, current consent, and a saved, non-rejected finalist or a verified name explicitly marked Keep. A kept or protected logo blocks generation.

The project brief draws on approved Ava evidence, the selected naming round and its story, and matching Shared Identity Context, Name Intelligence, Visual Discovery and Creative Research where available. The name stays locked. Missing details, including logo placements, remain open for review. Sales channels do not determine applications. Suggested public keywords are limited to category and market. The administrator reviews the brief and keywords before sharing. Previewing the project generates no artwork and makes no model request.

The signed drawing ticket binds the project revision to the reviewed brief. Each paid action rechecks access, consent, the approved spelling and the source revision before provider checks and again before reserving cost. A change requires a fresh brief. The paid providers receive only the existing model inputs, without session or revision identifiers. The encrypted browser archive and private case export preserve the imported brief and source labels alongside the reviewed brief, research, drawings and feedback. The export omits the session identifier. A saved project study can be viewed in the admin archive after unlocking it. Fresh generation requires reopening the current project. Admin tests do not approve an identity, edit the interview or naming decision, or advance Studio. An administrator grants one paid round with a checked consent box and a deliberate start. Loading the page, checking access and opening the separate vector layout tool never invoke a model. The public, customer and general sketch generation endpoints have no access to this grant.

The owner trial uses a separate activation decision on each request. It requires the existing Identity System switch, the approved client runtime, the existing provider policy and the administrator's scoped grant. An explicit off on IMPRINT_ENABLE_IDENTITY_LIVE_SKETCHES or IMPRINT_ENABLE_ADMIN_LOGO_TEST stops this path. The customer image switch retains its off-by-default behaviour. This trial does not alter any Studio setting.

**Legacy admin and historical studies.** Only the approved public keywords go to the two Exa searches through OpenRouter. One design pass uses the brief and the evidence to return exactly three concepts, each with its story, rationale, source and construction. Plan three drawings for each idea. Show the starting observation, isolate its characteristic edge or motion and demonstrate the transfer into a particular letter or joint. Keep the size relationship, count, orientation and location consistent. If the plan is missing or malformed, use the verified idea and construction in the same drawing request. Keep planning notes and proposed physical checks separate from the handwritten annotations. The research allowance is $0.16. The three individual OpenAI drawings have allowances of $0.35 each, for a total initial reservation estimate of $1.21. The owner can stop after the request in progress. An incomplete or unrenderable set retains verified findings and safe design text for download without issuing a drawing ticket. A stopped run retains any completed drawings. No partial set is promoted as the owner's choice.

Choosing or changing the selected version makes no provider call. The downloaded text includes the stories, sources and current preference. A participant may request up to two paid redraws per round. The selected version remains explicit, including after a redraw. A sketch cannot advance a production gate, approve a mark or silently replace an asset. Source spelling, visual legibility, creative quality and originality require review.

The $10 logo trial allowance is cumulative across all client and admin sessions on the client deployment. Earlier spending, unsettled reservations and emergency stops still apply. The Studio QA budget is separate. A persistent counter reserves the full planned cost before each job. Verified receipts are rounded up to cents, with uncertain attempts held at the reservation. Duplicate requests and repeat draws of a selected idea are blocked. No automatic retry, secondary image provider or vector substitute runs after a failure. The image API does not offer a per-call dollar ceiling. Reservations are application-side controls and an unexpected overrun stops further testing.

Research tickets expire after two hours and are bound to the originating client or admin session with separate signing keys. Full-resolution sketches are returned to the current page for download. Only opaque identifiers and integer accounting data are saved in the existing limits table. The trial creates no customer record, artwork storage infrastructure or schema changes. The encrypted study can be reopened for review without renewing a ticket.

### Sketch review

The upper sketches should make the transformation clear with the notes covered. When the notes are uncovered, two or three short phrases in ordinary language should point to visible evidence. Show the source and what the designer physically did to the form. Never force an imaginary rejection, a crossed-out copy, a decorative arrow, a production test or a caption unrelated to the actual drawing. Keep a clean gap above the single developed logo on the lower half. The owner still checks the result. A proposed drawing plan is neither a transcription of a generated image nor evidence of past experiments.

The first standalone Folio Press study exposed three problems. The folded F on the sheet differed from the stepped strip in the download. The sewing band had three cuts on the page and four in the file. The diagonal gap in the third symbol was hard to find in the final letters. Treat these as failures to explain a visual connection. Test every direction, including the third, with the story hidden and at small size. Reconsider an idea whose identifying feature disappears. These observations do not establish an approval.

### Optional secondary mark in the admin study

Choose just the logo (default), a monogram with one to three confirmed letters, a standalone symbol, or Surprise me. The latter permits either type per direction. Keep Folio Press as the process reference for three genuinely different stories. The turned corner, taut thread and space between leaves illustrate translating business evidence into form. Never transplant those motifs into another brief.

The single research pass designs the relationship and separate editable outlines. The image model draws the primary study only. The browser appends the selected editable mark from its actual paths, alone and in a proposed combination beside an unwarped crop of the primary. The crop is a framing suggestion based on dark ink and whitespace. It can be adjusted or removed without a model request. Uncertain bounds leave the isolated mark alone until the owner chooses a crop. Archive the original sheet separately from the derived preview, the crop and the referenced mark version. Leave older sheets intact. Each standalone proof uses its own restricted path geometry. Missing or invalid geometry leaves the separate asset unavailable until an outline is provided. Never substitute the primary logo. Compare the vector to the drawing and check letters, counters, distinctiveness and small-size performance by eye. A generated sheet cannot guarantee exact correspondence.

A sketch choice and a mark approval are separate actions. Save changes to the mark as new versions with reasons. Approval binds one mark version, ink and usage rules to one chosen logo version. Editing leaves the approved version intact. Switching the primary releases the current link and retains its history. A new approval replaces the old link and requires fresh approval of any derivative. The optional repeat is a separately approved, separately downloadable example built from the unchanged mark.

The mark pack contains path-only SVG, transparent PNG, 50 mm RGB vector PDF, original editable geometry, black, white, chosen ink and usage guidance. Printer proofing and colour approval remain outstanding until recorded. The Core elements download includes a versioned test manifest, source geometry, SVG, digest, parent and usage. It cannot confer production approval. The handoff omits an unavailable icon and rejects aliases of the primary. Customer Core elements still follows approval of the complete Identity System. No Studio implementation or customer access is enabled.

### Case study evidence

Before any paid request the browser must save the brief and search terms. Persist verified findings, source excerpts and links, three concept stories, construction notes, original full-resolution drawings, every returned version, refinement requests and reasons, decisions, mark versions, permissions and repeat history. Add external client feedback, approval and construction of an actual primary master, and later applications with their relationship to the design through the private journal. Link each to the selected versions at entry time. Missing records remain missing. An admin selection is never a client's approval.

Each save uses encrypted local IndexedDB records and a separate encrypted list. Unlock requires a current, same-origin administrator session. A failed save halts the next drawing. Concurrent updates cannot silently replace a newer study. Reopening cannot replay requests. Never archive credentials or live tickets. Download the unencrypted private ZIP for off-device retention. It includes a readable narrative, process JSON, original files, hashes and applicable mark assets. Clearing browser storage, eviction, private browsing or rotating the admin key may remove access. Old tabs do not backfill automatically. Durable cross-device object storage remains subject to separate approval. The journal supplies evidence for later editorial work and does not generate the final case study.


## Client logo studies · three directions and reusable artwork

27 December 2026. This section supersedes the client presentation, rework and optional icon decisions in the preceding visual research study. Existing saved versions and the isolated admin route remain available.

* First contact and repeat recognition serve different needs. Combine actual visual observations with the edited brief, Brand DNA, name story, audience, exclusions and applications. Record the relevant source and what changes in the drawing. Never import another brand’s distinctive image. Present three independent directions with no formula for their types. A lettered identity can stand alone. A figurative idea can incorporate a readable name. A standalone mark needs an appropriate use.
* Within each idea, compare two real pencil constructions. Preserve bounded advance instructions separately from actual observations. Vary a decision that affects recognition, such as stance, expression, the shape of a gap or the rhythm of lettering. The separate critic sees the work and the brief without the artist’s sales pitch. If neither drawing merits an edit, preserve the pair and its cost, withhold the signed ink permission, then continue the other directions. Never automatically retry or pay to fill a slot. A fresh pair needs an explicit refinement.
* A chosen pencil study proceeds to an image edit and a separate review of the source, ink and 64 px proof. Keep the two pencil drawings, actual edit request, visible detail and ink on the annotated sheet. Also show the ink separately. Both fidelity and creative fit must pass before a reviewed version is selectable. Keep any failed version available for comparison, refinement and export. Technical success cannot certify design quality. The customer chooses the direction.
* Offer the selected logo’s own artwork before commissioning another symbol when it has a separable device. Work from the original ink PNG or a supported earlier artwork area. Show the frame and original crop beside an editable one-colour trace. Require explicit visual review before linking the trace for Core elements. Retain the exact crop, position, digest, source direction and version. Keep existing options for separate research and monograms. Avoid doubling an integral symbol on the identity specimen. Changing the logo invalidates the previous icon link. Changing the icon invalidates identity confirmation.
* Preserve the encrypted private study, earlier pencil attempts, review reasons, sources, separate source PNG, SVG, PDF, rendered PNGs, original editable trace data, rules and lineage in the case archive. Review exports remain proposals. They confer no production approval. Existing consent, project ownership, one-use tickets, cost settlement and spending ceilings continue unchanged. No Studio changes.

### PR81 • Logo choice and colour proofs

The visual reviewer keeps its two assessments in the private process history. A subjective creative disagreement by itself no longer blocks selection. Keep both pencil studies when neither is suitable and withhold the ink request. An ink fidelity issue, incomplete evidence or inconsistent assessment still pauses selection. Offer a specific next action to the client. Preserve the archived original, including any earlier stamp, while showing the clean presentation copy. Choosing a sketch does not authorise any further paid drawing.

The client journey now moves from palette selection to an explicit logo colour proof, then to Identity review. Derive the proof locally from the chosen ink pixels or the earlier supported sketch crop. Apply one palette ink at a time with preserved transparency and show the proposed background separately. Preview the linked mark from its selected vector version. Keep integral devices inside the master and show their standalone version separately. Offer reverse treatments, eligible palette accents and black and white proofs. Never redraw the artwork or silently tint a protected asset.

Save the chosen ink, ground, logo version, linked mark version if applicable and palette selection time in the case history. A new choice invalidates downstream confirmation. Older studies retain their original evidence and remain exportable. A new confirmation requires a current colour proof. Transparent PNGs can be downloaded separately and are included with the original sources in the study ZIP. These are design proofs. Production artwork approval remains separate. Core elements follows complete Identity System approval and is outside this release.

## Logo production previews · before Core elements

After applying colour, compare the selected ink master (or a verified older sketch crop) to a new editable contour proof. Exclude all annotation artwork. Keep the source and the linked mark version intact. An independent mark can accompany the logo in horizontal and stacked proofs. A component already in the design stays separate for icon use without appearing twice in a lockup. A logo without a mark uses the actual logo for its small-size test.

Use the chosen treatment, compatible palette inks, black, white and transparent backgrounds. Inspect rendered silhouettes against the source with a minimum 0.86 soft Dice overlap. Show small sizes at actual scale and flag legibility risks. A client must visually check the result before confirming a new identity direction. Technical overlap cannot establish lettering fidelity, small-size readability, creative quality or printer readiness.

Keep proof metadata and version evidence in the existing local study history. A new selection, changed source, linked artwork, type, palette or treatment invalidates the dependent review. Old studies retain their historical evidence. Never promote a study to a production approval from browser state.

The file builder prepares vector SVG, EPS and RGB PDF proofs, transparent raster sizes and site icons on demand. The browser exposes previews only. Existing study exports retain their scope. Final individual files and the complete project ZIP must wait for authorized Final Asset Delivery following the case study and guidelines. That future service must verify the approved Identity System and current versions server-side, include original editable artwork, and resolve print specifications. This release grants no Studio, storage or paid-service permissions.
