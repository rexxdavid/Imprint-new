// Conversational Part 9 visual discovery planner for Ava. Preferences are
// inputs, not final decisions. Customer "no's" become hard constraints.
// Live Ava routes stay unchanged; this module is reached only behind the
// default-off Identity System flag.

import type { AvaMemory } from "../ava-supervisor";
import { resolveApprovedName, dnaFromMemory, intakeFromMemory } from "./context";
import { versionRef } from "./digest";
import { requireIdentitySystem } from "./flag";
import { normalizeIntakeLocks } from "./assets";
import { buildVisualLanguageProfile } from "./visual-language";
import {
  VISUAL_DISCOVERY_VERSION,
  type AssetDecisionRecord,
  type DnaSnapshot,
  type IdentityVisualLanguageProfile,
  type IntakeAssetInput,
  type NameSource,
  type Part9QuestionPlan,
  type Part9SkipRecord,
  type ReferenceInspiration,
  type VisualDiscoveryAnswer,
  type VisualDiscoveryRecord,
  type VisualLanguageInputs,
  type VisualQuestionId,
  type VisualWorldValue,
} from "./types";
import type { NamingState } from "../naming-state";

export const PART9_QUESTIONS: VisualQuestionId[] = [
  "visual_world",
  "logo_type",
  "colour_preferences",
  "typography_style",
  "references",
  "absolute_nos",
];

const OPTIONAL_QUESTIONS = new Set<VisualQuestionId>(["references"]);

const PROMPTS: Record<VisualQuestionId, string> = {
  visual_world: "When someone first sees this brand, what kind of visual world should they step into?",
  logo_type: "Should the logo be a wordmark, a monogram, a symbol, a combination, or a surprise?",
  colour_preferences: "Are there colours that already belong here, or colours this brand should avoid?",
  typography_style: "Should the type feel quiet and precise, or more expressive?",
  references: "Are there brands or images whose feeling you admire, even from another industry?",
  absolute_nos: "Is there anything visual that this brand must never do?",
};

const CONFIRM: Record<VisualQuestionId, string> = {
  visual_world: "I already have a sense of the visual world from what you told me, so I will not ask that again.",
  logo_type: "You already told me what to do with the current logo, so I will not ask that again.",
  colour_preferences: "The colour decision is already on file, so I will not ask that again.",
  typography_style: "The typography decision is already on file, so I will not ask that again.",
  references: "I already have the references you shared, so I will not ask that again.",
  absolute_nos: "I already have the visual things you want to avoid, so I will not ask that again.",
};

export interface Part9EvidenceInput {
  memory?: AvaMemory;
  naming?: NamingState | null;
  dna?: DnaSnapshot;
  intake?: IntakeAssetInput[];
  supplied_name?: string;
  admin_entered?: boolean;
  env?: Record<string, string | undefined>;
}

export interface Part9Plan {
  approved_name: string;
  name_source: NameSource;
  questions_to_ask: Part9QuestionPlan[];
  skipped: Part9SkipRecord[];
  inferred_applications: string[];
  asset_decisions: AssetDecisionRecord[];
  record: VisualDiscoveryRecord;
}

function coverageQuote(memory: AvaMemory | undefined, field: string): string {
  const row = memory?.coverage.find((item) => item.field === field);
  return row?.evidence.map((item) => item.quote).filter(Boolean).join(" ").trim() ?? "";
}

function coverageKnown(memory: AvaMemory | undefined, field: string): boolean {
  const row = memory?.coverage.find((item) => item.field === field);
  if (!row) return false;
  const quote = coverageQuote(memory, field);
  return !!quote && ["confirmed", "corrected", "founder_note", "planned"].includes(row.status);
}

function assetOf(intake: IntakeAssetInput[], kind: string): IntakeAssetInput | undefined {
  return intake.find((item) => item.kind === kind);
}

function decided(asset: IntakeAssetInput | undefined): boolean {
  return !!asset && (asset.disposition === "keep" || asset.disposition === "refine" || asset.disposition === "replace");
}

function unanswered(): VisualDiscoveryAnswer {
  return { status: "unanswered", provenance: "supplied" };
}

function emptyAnswers(): VisualDiscoveryRecord["answers"] {
  return {
    visual_world: unanswered(),
    logo_type: unanswered(),
    colour_preferences: unanswered(),
    typography_style: unanswered(),
    references: unanswered(),
    absolute_nos: unanswered(),
  };
}

function inferApplications(dna: DnaSnapshot, memory?: AvaMemory): string[] {
  const applications = [...(dna.applications ?? [])];
  const channels = coverageQuote(memory, "channels") || dna.business_model || "";
  const offer = coverageQuote(memory, "offer") || dna.industry || "";
  const blob = (channels + " " + offer).toLowerCase();
  const add = (label: string, pattern: RegExp) => {
    if (pattern.test(blob) && !applications.includes(label)) applications.push(label);
  };
  add("packaging", /\b(packag|packet|bag|box|label|loaf|bread|snack|product)\b/);
  add("storefront", /\b(shop|store|bakery|cafe|kiosk|retail)\b/);
  add("website", /\b(website|online|app|marketplace)\b/);
  add("social", /\b(social|instagram|wholesale)\b/);
  if (!applications.length && (offer || dna.industry)) applications.push("primary brand applications inferred from the business");
  return applications;
}

function collectCustomerNos(memory: AvaMemory | undefined, intake: IntakeAssetInput[]): string[] {
  const nos: string[] = [];
  for (const ref of memory?.materials?.references ?? []) {
    if (ref.avoid?.trim()) nos.push(ref.avoid.trim());
  }
  const change = memory?.materials?.change?.trim() ?? "";
  if (/\b(avoid|never|no |don't|do not|hate)\b/i.test(change)) nos.push(change);
  for (const asset of intake) {
    if (asset.note && /\b(avoid|never|no extra|no supporting)\b/i.test(asset.note)) nos.push(asset.note.trim());
  }
  return [...new Set(nos)];
}

function collectReferences(memory: AvaMemory | undefined): ReferenceInspiration[] {
  return (memory?.materials?.references ?? []).map((ref, index) => ({
    url: ref.url,
    admire: ref.admire,
    avoid: ref.avoid,
    source_ref: "intake:references:" + index,
  }));
}

function assetDecisionsFromIntake(intake: IntakeAssetInput[]): AssetDecisionRecord[] {
  return normalizeIntakeLocks(intake).map((lock, index) => ({
    asset: lock.asset,
    disposition: lock.disposition === "none" ? "none" : lock.disposition,
    source_ref: "intake:" + (intake[index]?.kind ?? lock.asset),
    note: intake[index]?.note,
  }));
}

function skipVisualWorld(memory: AvaMemory | undefined, dna: DnaSnapshot): Part9SkipRecord | null {
  const personality = coverageQuote(memory, "personality") || (dna.personality ?? []).join(" ");
  const feeling = coverageQuote(memory, "feeling") || (dna.emotional_objectives ?? []).join(" ");
  if ((coverageKnown(memory, "personality") || (dna.personality ?? []).length) && personality.trim()) {
    const value: VisualWorldValue = {
      picks: [personality, feeling].filter(Boolean).slice(0, 3),
      primary: personality,
    };
    return {
      id: "visual_world",
      status: "already_known_from_dna",
      skip_reason: "Brand DNA already records personality" + (feeling ? " and feeling" : "") + ", which is enough to frame the visual world.",
      source_ref: feeling ? "dna:personality+feeling" : "dna:personality",
      value,
      provenance: "supplied",
    };
  }
  return null;
}

function skipLogoType(intake: IntakeAssetInput[]): Part9SkipRecord | null {
  const logo = assetOf(intake, "logo");
  if (!decided(logo) || !logo) return null;
  const value = logo.disposition === "keep"
    ? "wordmark"
    : logo.disposition === "refine"
      ? "combination"
      : "surprise_me";
  return {
    id: "logo_type",
    status: "already_known_from_dna",
    skip_reason: "Intake already records a " + logo.disposition + " decision for the existing logo.",
    source_ref: logo.file_id ? "upload:logo" : "intake:logo",
    value,
    provenance: "supplied",
  };
}

function skipColours(intake: IntakeAssetInput[], memory?: AvaMemory): Part9SkipRecord | null {
  const colours = assetOf(intake, "colours");
  if (decided(colours) && colours) {
    return {
      id: "colour_preferences",
      status: "already_known_from_dna",
      skip_reason: "Intake already records a " + colours.disposition + " decision for brand colours.",
      source_ref: "intake:colours",
      value: { disposition: colours.disposition, note: colours.note ?? "" },
      provenance: "supplied",
    };
  }
  const guidelines = assetOf(intake, "guidelines");
  if (guidelines?.note && /\b(colou?r|palette|hex)\b/i.test(guidelines.note)) {
    return {
      id: "colour_preferences",
      status: "already_known_from_dna",
      skip_reason: "Uploaded guidelines already describe colour behaviour.",
      source_ref: "upload:guidelines",
      value: { note: guidelines.note },
      provenance: "supplied",
    };
  }
  const keep = memory?.materials?.keep ?? "";
  if (/\bcolou?rs?\b/i.test(keep)) {
    return {
      id: "colour_preferences",
      status: "already_known_from_dna",
      skip_reason: "The founder already asked to keep existing colours.",
      source_ref: "intake:keep",
      value: { note: keep },
      provenance: "supplied",
    };
  }
  return null;
}

function skipTypography(intake: IntakeAssetInput[], memory?: AvaMemory): Part9SkipRecord | null {
  const type = assetOf(intake, "typography");
  if (decided(type) && type) {
    return {
      id: "typography_style",
      status: "already_known_from_dna",
      skip_reason: "Intake already records a " + type.disposition + " decision for typography.",
      source_ref: "intake:typography",
      value: { disposition: type.disposition, note: type.note ?? "" },
      provenance: "supplied",
    };
  }
  const keep = memory?.materials?.keep ?? "";
  if (/\b(typography|fonts?|typefaces?|wordmark)\b/i.test(keep)) {
    return {
      id: "typography_style",
      status: "already_known_from_dna",
      skip_reason: "The founder already described the existing type or wordmark as something to keep.",
      source_ref: "intake:keep",
      value: { note: keep },
      provenance: "supplied",
    };
  }
  return null;
}

function skipReferences(memory: AvaMemory | undefined): Part9SkipRecord | null {
  const refs = memory?.materials?.references ?? [];
  if (!refs.length) return null;
  return {
    id: "references",
    status: "already_known_from_dna",
    skip_reason: "The founder already supplied reference inspirations during intake.",
    source_ref: "intake:references",
    value: collectReferences(memory),
    provenance: "supplied",
  };
}

function skipAbsoluteNos(memory: AvaMemory | undefined, intake: IntakeAssetInput[]): Part9SkipRecord | null {
  const nos = collectCustomerNos(memory, intake);
  if (!nos.length) return null;
  const source = (memory?.materials?.references ?? []).some((ref) => ref.avoid?.trim())
    ? "intake:references.avoid"
    : "intake:change";
  return {
    id: "absolute_nos",
    status: "already_known_from_dna",
    skip_reason: "Customer visual dislikes were already captured in intake or references.",
    source_ref: source,
    value: nos,
    provenance: "supplied",
  };
}

function visualLanguageInputsFrom(record: Pick<VisualDiscoveryRecord, "answers" | "customer_nos" | "asset_decisions">): VisualLanguageInputs {
  const world = record.answers.visual_world.value as VisualWorldValue | string | undefined;
  const worldText = typeof world === "string"
    ? world
    : [world?.primary, ...(world?.picks ?? [])].filter(Boolean).join(" ");
  const restrained = /\b(quiet|restrain|editorial|minimal|fashion|precise)\b/i.test(worldText);
  const expressive = /\b(warm|expressive|playful|bold|approachable)\b/i.test(worldText);
  const treatment = restrained && expressive ? "mixed" : restrained ? "restrained" : expressive ? "expressive" : undefined;
  const nos = record.customer_nos;
  const noGraphics = nos.some((item) => /\b(graphic|pattern|icon|illustration|decoration|circle|line)s?\b/i.test(item));
  return {
    supporting_graphics_optional: true,
    treatment,
    photography_imagery_direction: restrained
      ? "Let photography, crop and composition carry the identity."
      : worldText
        ? "Imagery should support the recorded visual world: " + worldText
        : undefined,
    composition_layout_principles: restrained ? ["editorial crop", "generous whitespace"] : worldText ? ["keep the recorded visual world consistent"] : [],
    shapes_patterns_textures: noGraphics ? [] : undefined,
    whitespace_visual_density: restrained ? "open and restrained" : undefined,
    prohibited_decorative_elements: [...nos],
    notes: [
      "Supporting graphics are optional and used only when they belong to this brand.",
      ...(noGraphics ? ["Customer declined extra graphic devices."] : []),
    ],
  };
}

function customerNosFromAnswers(answers: VisualDiscoveryRecord["answers"], existing: string[]): string[] {
  const value = answers.absolute_nos.value;
  const fromAnswer = Array.isArray(value) ? value.map(String) : typeof value === "string" && value.trim() ? [value.trim()] : [];
  return [...new Set([...existing, ...fromAnswer].map((item) => item.trim()).filter(Boolean))];
}

function referencesFromAnswers(answers: VisualDiscoveryRecord["answers"], existing: ReferenceInspiration[]): ReferenceInspiration[] {
  const value = answers.references.value;
  if (!Array.isArray(value)) return existing;
  const mapped = value.map((item, index) => {
    if (item && typeof item === "object") {
      const row = item as Partial<ReferenceInspiration>;
      return {
        url: row.url,
        admire: String(row.admire ?? ""),
        avoid: String(row.avoid ?? ""),
        source_ref: row.source_ref ?? "part9:references:" + index,
      };
    }
    return { admire: String(item), avoid: "", source_ref: "part9:references:" + index };
  });
  return mapped.length ? mapped : existing;
}

function finaliseRecord(input: {
  version: number;
  name_source: NameSource;
  approved_name: string;
  answers: VisualDiscoveryRecord["answers"];
  asked_by_ava: VisualQuestionId[];
  inferred_applications: string[];
  conflicts: VisualDiscoveryRecord["conflicts"];
  asset_decisions: AssetDecisionRecord[];
  customer_nos: string[];
  reference_inspirations: ReferenceInspiration[];
}): VisualDiscoveryRecord {
  const customer_nos = customerNosFromAnswers(input.answers, input.customer_nos);
  const reference_inspirations = referencesFromAnswers(input.answers, input.reference_inspirations);
  const visual_language_inputs = visualLanguageInputsFrom({
    answers: input.answers,
    customer_nos,
    asset_decisions: input.asset_decisions,
  });
  const body = {
    name_source: input.name_source,
    approved_name: input.approved_name,
    answers: input.answers,
    asked_by_ava: input.asked_by_ava,
    inferred_applications: input.inferred_applications,
    conflicts: input.conflicts,
    asset_decisions: input.asset_decisions,
    customer_nos,
    reference_inspirations,
    visual_language_inputs,
  };
  return {
    schema: VISUAL_DISCOVERY_VERSION,
    record: versionRef("visual-discovery", input.version, body),
    ...body,
  };
}

export function planPart9Discovery(input: Part9EvidenceInput): Part9Plan {
  requireIdentitySystem(input.env);
  const resolved = resolveApprovedName(input);
  if (!resolved) throw new Error("approved_name_required");
  const dna = dnaFromMemory(input.memory, input.dna);
  const intake = input.intake ?? intakeFromMemory(input.memory);
  const skipped: Part9SkipRecord[] = [];
  const maybeSkip = (record: Part9SkipRecord | null) => {
    if (record) skipped.push(record);
  };
  maybeSkip(skipVisualWorld(input.memory, dna));
  maybeSkip(skipLogoType(intake));
  maybeSkip(skipColours(intake, input.memory));
  maybeSkip(skipTypography(intake, input.memory));
  maybeSkip(skipReferences(input.memory));
  maybeSkip(skipAbsoluteNos(input.memory, intake));

  const skippedIds = new Set(skipped.map((item) => item.id));
  const questions_to_ask: Part9QuestionPlan[] = PART9_QUESTIONS
    .filter((id) => !skippedIds.has(id))
    .map((id) => ({ id, prompt: PROMPTS[id], optional: OPTIONAL_QUESTIONS.has(id) }));

  const answers = emptyAnswers();
  for (const skip of skipped) {
    answers[skip.id] = {
      status: skip.status,
      value: skip.value,
      provenance: skip.provenance,
      source_ref: skip.source_ref,
      skip_reason: skip.skip_reason,
    };
  }

  const inferred_applications = inferApplications(dna, input.memory);
  const asset_decisions = assetDecisionsFromIntake(intake);
  const record = finaliseRecord({
    version: 1,
    name_source: resolved.source,
    approved_name: resolved.name,
    answers,
    asked_by_ava: questions_to_ask.map((item) => item.id),
    inferred_applications,
    conflicts: [],
    asset_decisions,
    customer_nos: collectCustomerNos(input.memory, intake),
    reference_inspirations: collectReferences(input.memory),
  });

  return {
    approved_name: resolved.name,
    name_source: resolved.source,
    questions_to_ask: questions_to_ask.map((item) => ({ ...item, confirm_instead: undefined })),
    skipped: skipped.map((item) => ({ ...item })),
    inferred_applications,
    asset_decisions,
    record,
  };
}

export function confirmSkippedQuestion(id: VisualQuestionId): string {
  return CONFIRM[id];
}

export function nextPart9Question(plan: Part9Plan, record: VisualDiscoveryRecord = plan.record): Part9QuestionPlan | null {
  for (const question of plan.questions_to_ask) {
    if (record.answers[question.id].status === "unanswered") return question;
  }
  return null;
}

export function recordPart9Answer(
  record: VisualDiscoveryRecord,
  id: VisualQuestionId,
  value: unknown,
  options: { skipped_optional?: boolean; env?: Record<string, string | undefined> } = {},
): VisualDiscoveryRecord {
  requireIdentitySystem(options.env);
  if (record.answers[id].status === "already_known_from_dna") {
    throw new Error("already_known_from_dna");
  }
  const answers = { ...record.answers };
  if (options.skipped_optional) {
    if (!OPTIONAL_QUESTIONS.has(id)) throw new Error("question_not_optional");
    answers[id] = {
      status: "skipped_optional",
      provenance: "supplied",
      skip_reason: "Customer declined an optional visual discovery question.",
      source_ref: "part9:optional",
    };
  } else {
    answers[id] = {
      status: "answered",
      value,
      provenance: "supplied",
      source_ref: "part9:" + id,
    };
  }
  const asked = record.asked_by_ava.includes(id) ? record.asked_by_ava : [...record.asked_by_ava, id];
  return finaliseRecord({
    version: record.record.version + 1,
    name_source: record.name_source,
    approved_name: record.approved_name,
    answers,
    asked_by_ava: asked,
    inferred_applications: record.inferred_applications,
    conflicts: record.conflicts,
    asset_decisions: record.asset_decisions,
    customer_nos: record.customer_nos,
    reference_inspirations: record.reference_inspirations,
  });
}

export function detectPart9Conflicts(record: VisualDiscoveryRecord, dna: DnaSnapshot): VisualDiscoveryRecord["conflicts"] {
  const conflicts: VisualDiscoveryRecord["conflicts"] = [];
  const personality = (dna.personality ?? []).join(" ").toLowerCase();
  const world = record.answers.visual_world.value;
  const worldText = typeof world === "string" ? world.toLowerCase() : JSON.stringify(world ?? "").toLowerCase();
  if (personality && worldText && /\b(loud|playful)\b/.test(worldText) && /\b(quiet|restrain|serious)\b/.test(personality)) {
    conflicts.push({
      question: "visual_world",
      with: "dna:personality",
      note: "Visual-world preference conflicts with recorded brand personality.",
    });
  }
  return conflicts;
}

export function completePart9Discovery(
  record: VisualDiscoveryRecord,
  options: { dna?: DnaSnapshot; env?: Record<string, string | undefined> } = {},
): VisualDiscoveryRecord {
  requireIdentitySystem(options.env);
  const pending = PART9_QUESTIONS.filter((id) => record.answers[id].status === "unanswered" && !OPTIONAL_QUESTIONS.has(id));
  if (pending.length) throw new Error("part9_incomplete:" + pending.join(","));
  const answers = { ...record.answers };
  if (answers.references.status === "unanswered") {
    answers.references = {
      status: "skipped_optional",
      provenance: "supplied",
      skip_reason: "Optional reference question left unanswered.",
      source_ref: "part9:optional",
    };
  }
  const conflicts = options.dna ? detectPart9Conflicts({ ...record, answers }, options.dna) : record.conflicts;
  const bumped = answers.references.status !== record.answers.references.status || conflicts.length !== record.conflicts.length;
  return finaliseRecord({
    version: bumped ? record.record.version + 1 : record.record.version,
    name_source: record.name_source,
    approved_name: record.approved_name,
    answers,
    asked_by_ava: record.asked_by_ava,
    inferred_applications: record.inferred_applications,
    conflicts,
    asset_decisions: record.asset_decisions,
    customer_nos: record.customer_nos,
    reference_inspirations: record.reference_inspirations,
  });
}

export function visualLanguageFromDiscovery(
  record: VisualDiscoveryRecord,
  version = 1,
): IdentityVisualLanguageProfile {
  const inputs = record.visual_language_inputs;
  return buildVisualLanguageProfile({
    version,
    supporting_graphic_devices: {
      optional: true,
      devices: inputs.shapes_patterns_textures ?? [],
      rationale: "Supporting graphics stay optional. Part 9 preferences are inputs, not a requirement to add devices.",
    },
    photography_imagery_direction: inputs.photography_imagery_direction ?? "",
    composition_layout_principles: inputs.composition_layout_principles ?? [],
    shapes_patterns_textures: inputs.shapes_patterns_textures ?? [],
    whitespace_visual_density: inputs.whitespace_visual_density ?? "",
    visual_rhythm_hierarchy: inputs.visual_rhythm_hierarchy ?? [],
    treatment: inputs.treatment ?? "restrained",
    permitted_decorative_elements: inputs.permitted_decorative_elements ?? [],
    prohibited_decorative_elements: inputs.prohibited_decorative_elements,
    brand_specific_visual_rules: [
      "Customer visual no's are hard constraints.",
      "Preferences recorded in Part 9 are inputs, not final design decisions.",
      ...(inputs.brand_specific_visual_rules ?? []),
    ],
  });
}

export function part9QuestionPrompt(id: VisualQuestionId): string {
  return PROMPTS[id];
}
