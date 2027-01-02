import {currentExcerpt} from "../ava-current";
import {restrictedUse} from "../ava-publication";
import {privateAvaText} from "../ava-privacy";
import type { AvaMemory } from "../ava-supervisor";
import { namingInputs, type NamingState } from "../naming-state";
import { refinedBrief, usableBuyingDetail } from "../ava-refinement";
import { namingEntry } from "../naming-access";
import { digestOf, versionRef } from "./digest";
import { normalizeIntakeLocks } from "./assets";
import { buildNameIntelligenceProfile } from "./name-intelligence";
import { buildVisualLanguageProfile } from "./visual-language";
import {
  CONTEXT_VERSION,
  type BuyingDecisions,
  type PrivateReviewEvidence,
  type DnaSnapshot,
  type IntakeAssetInput,
  type InterpretedNameFields,
  type NameSource,
  type SharedIdentityContext,
  type Tagged,
  type VersionRef,
} from "./types";

function tagged<T>(value: T, provenance: Tagged<T>["provenance"] = "supplied"): Tagged<T> {
  return { value, provenance };
}

function publishable(value?:string) {
  return value && !restrictedUse(value) && !privateAvaText(value) ? value : "";
}

// A historical answer can be private even when a short extracted quote looks
// innocent. Recheck the source turn and never fall back to a superseded claim.
export function coverageQuote(memory: AvaMemory | undefined, field: string): string {
  if(memory?.topUp?.some(note=>note.field===field && note.reviewed)){
    const current=refinedBrief(memory)?.sections.flatMap(section=>section.sources)
      .find(item=>item.field===field && item.note!==undefined);
    return publishable(current?.quote);
  }
  const row = memory?.coverage.find(item=>item.field===field);
  if (!memory || !row || !["confirmed","corrected","planned","founder_note"].includes(row.status)) return "";
  const corrected=row.status==="corrected";
  const evidence=corrected?row.evidence.reduce<typeof row.evidence>((latest,item)=>
    !latest.length || item.turn>=latest[0].turn ? [item] : latest,[]):row.evidence;
  const quotes=evidence.flatMap(item=>{
    const source=memory?.turns?.find(t=>t.id===item.turn);
    if(source && (source.reviewRequired || !publishable(source.answer)))return [];
    if(!source && memory?.turns?.length && row.status!=="founder_note")return [];
    const excerpt=currentExcerpt(field,publishable(item.quote),corrected);
    if(!excerpt || !publishable(excerpt) || !usableBuyingDetail(field,excerpt,memory,item.turn))return [];
    return [excerpt];
  });
  return publishable(quotes.join(" ").trim());
}

function safeSnapshot(dna:DnaSnapshot):DnaSnapshot {
  const fields=Object.entries(dna).flatMap(([field,value])=>{
    if(typeof value==="string" && value && !publishable(value))return [];
    if(Array.isArray(value))return [[field,value.filter(item=>typeof item==="string" && publishable(item))]];
    return [[field,value]];
  });
  return Object.fromEntries(fields);
}

export function dnaFromMemory(memory?: AvaMemory, supplied?: DnaSnapshot): DnaSnapshot {
  if (supplied) return safeSnapshot(supplied);
  if (!memory) return {};
  const personality = [coverageQuote(memory, "personality"), coverageQuote(memory, "feeling")].filter(Boolean);
  return {
    brand: coverageQuote(memory, "brand") || publishable(memory.materials?.business) || undefined,
    audience: coverageQuote(memory, "audience"),
    positioning: coverageQuote(memory, "difference") || coverageQuote(memory, "offer"),
    personality,
    values: coverageQuote(memory, "values") ? [coverageQuote(memory, "values")] : [],
    emotional_objectives: coverageQuote(memory, "feeling") ? [coverageQuote(memory, "feeling")] : [],
    founder_story: coverageQuote(memory, "founder") || coverageQuote(memory, "origin"),
    industry: coverageQuote(memory, "offer") || coverageQuote(memory, "brand"),
    business_model: coverageQuote(memory, "channels"),
    applications: [],
  };
}

export function resolveApprovedName(input: {
  memory?: AvaMemory;
  naming?: NamingState | null;
  supplied_name?: string;
  admin_entered?: boolean;
}): { name: string; source: NameSource } | null {
  const naming = input.naming;
  if (naming?.finalist) {
    const round = naming.rounds[naming.finalist.mode];
    const idea = round?.ideas[naming.finalist.index];
    if (idea?.name?.trim() && publishable(idea.name)) return { name: idea.name.normalize("NFC").trim(), source: "naming_finalist" };
  }
  if (input.admin_entered && input.supplied_name?.trim() && publishable(input.supplied_name)) {
    return { name: input.supplied_name.normalize("NFC").trim(), source: "admin_entered" };
  }
  const materials = input.memory?.materials;
  const nameAsset = [...(materials?.assets ?? []), ...(materials?.uploads ?? [])]
    .find((asset) => asset.kind === "name" && asset.disposition === "keep");
  const keptName = !!nameAsset || /\bname\b/i.test(materials?.keep ?? "");
  const keptValue = input.supplied_name?.trim()
    || (nameAsset?.note && nameAsset.note.trim().split(/\s+/).length <= 6 ? nameAsset.note.trim() : "")
    || materials?.business?.trim()
    || "";
  if (keptName && publishable(keptValue)) return { name: keptValue.normalize("NFC").trim(), source: "kept_existing_name" };
  const brand = input.supplied_name?.trim() || materials?.business?.trim() || coverageQuote(input.memory, "brand") || "";
  if (input.memory && namingEntry(input.memory) === "closed" && publishable(brand) && !naming?.finalist) {
    return { name: brand.normalize("NFC").trim(), source: "kept_existing_name" };
  }
  if (input.supplied_name?.trim() && publishable(input.supplied_name) && !naming?.finalist) {
    return { name: input.supplied_name.normalize("NFC").trim(), source: "kept_existing_name" };
  }
  return null;
}

export function intakeFromMemory(memory?: AvaMemory, extra: IntakeAssetInput[] = []): IntakeAssetInput[] {
  const materials = memory?.materials;
  const fromMaterials: IntakeAssetInput[] = [
    ...(materials?.assets ?? []).map((asset) => ({ kind: asset.kind, note: publishable(asset.note) || undefined, disposition: asset.disposition })),
    ...(materials?.uploads ?? []).map((asset) => ({
      kind: asset.kind, note: publishable(asset.note) || undefined, disposition: asset.disposition, mime: asset.type,
    })),
  ];
  return [...fromMaterials, ...extra];
}

// Reuse Naming’s vetted excerpts and exact selection, not public search
// terms, a provider proposal, or an answer the owner deselected.
export function privateReviewEvidence(inputs:ReturnType<typeof namingInputs>, selected?:readonly string[]):PrivateReviewEvidence {
  const buying:BuyingDecisions={};
  const result:PrivateReviewEvidence={buying};
  for(const field of ["price","channels","launch","personality","feeling","values"] as const) {
    const i=inputs.fields.indexOf(field);
    if(i<0 || (selected && !selected.includes(inputs.evidence[i])))continue;
    const [,kind,...parts]=inputs.evidence[i].split(" · ");
    const value=publishable(parts.join(" · "));
    const ref=inputs.refs[i];
    if(!value || !ref || !["Note","Plan","Direct"].includes(kind))continue;
    const source=tagged(value);
    source.evidence=[kind==="Note"?"Founder note "+ref.note:kind+" · Answer "+ref.turn];
    if(field==="launch")result.launch=source;
    else if(field==="price"||field==="channels")buying[field]=source;
    // Other character evidence is already represented in the approved DNA.
    // Supplemental notes remain private and never become a verified trait.
    else if(kind==="Note")(result.character_notes??={})[field]=source;
  }
  return result;
}

export function buildSharedIdentityContext(input: PrivateReviewEvidence & {
  session_id: string;
  // The server has already verified this finalist against the approved
  // Naming round. Registration does not receive the other candidate names.
  registeredFinalist?:string;
  memory?: AvaMemory;
  naming?: NamingState | null;
  dna?: DnaSnapshot;
  supplied_name?: string;
  admin_entered?: boolean;
  intake?: IntakeAssetInput[];
  interpreted?: InterpretedNameFields;
  visual_language?: Parameters<typeof buildVisualLanguageProfile>[0];
  previous?: SharedIdentityContext;
}): { context: SharedIdentityContext; name_profile: ReturnType<typeof buildNameIntelligenceProfile> } {
  const dna = dnaFromMemory(input.memory, input.dna);
  const finalist=publishable(input.registeredFinalist)?.trim();
  const resolved = finalist ? {name:finalist.normalize("NFC"),source:"naming_finalist" as const} : resolveApprovedName(input);
  const intake = input.intake ?? intakeFromMemory(input.memory);
  const locks = normalizeIntakeLocks(intake);
  const dnaDigest = digestOf(dna);
  const dnaVersion = !input.previous ? 1 : input.previous.dna.digest === dnaDigest ? input.previous.dna.version : input.previous.dna.version + 1;
  const dnaRef = versionRef("brand-dna", dnaVersion, dna);
  const nameValue = resolved?.name ?? "";
  const namePayload = { name: nameValue, source: resolved?.source ?? null };
  const nameDigest = digestOf(namePayload);
  const nameVersion = !input.previous ? 1 : input.previous.upstream.approved_name.digest === nameDigest ? input.previous.upstream.approved_name.version : input.previous.upstream.approved_name.version + 1;
  const nameRef = versionRef("approved-name", nameVersion, namePayload);
  const intakeDigest = digestOf(intake);
  const intakeVersion = !input.previous ? 1 : input.previous.upstream.intake.digest === intakeDigest ? input.previous.upstream.intake.version : input.previous.upstream.intake.version + 1;
  const intakeRef = versionRef("intake", intakeVersion, intake);

  const name_profile = buildNameIntelligenceProfile({
    name: nameValue || "Pending name",
    name_source: resolved?.source ?? "kept_existing_name",
    approved_name_ref: nameRef,
    brand_dna_ref: dnaRef,
    version: !input.previous ? 1 : input.previous.approved_name.value === nameValue ? input.previous.name_profile.version : input.previous.name_profile.version + 1,
    interpreted: input.interpreted,
  });

  const visual_language = buildVisualLanguageProfile({
    ...input.visual_language,
    version: input.previous?.visual_language.profile.version ?? 1,
  });
  const visualDiscoveryRef = versionRef("visual-discovery", 1, { pending: true });
  const researchRef = versionRef("research", 1, { pending: true });

  const selected=input.naming?.finalist ? input.naming.rounds[input.naming.finalist.mode]?.evidence??[] : undefined;
  const {buying,launch,character_notes}=input.memory?.done
    ? privateReviewEvidence(namingInputs(input.memory),selected) : input;
  const missing: SharedIdentityContext["missing_information"] = [];
  if(buying) {
    const decisions={...buying,launch};
    for(const field of ["price","channels","launch"] as const) {
      if(!decisions[field])missing.push({field,blocking:false,reason:"not_answered"});
    }
  }
  if (!resolved) missing.push({ field: "approved_name", blocking: true });
  if (!dna.audience) missing.push({ field: "audience", blocking: false });
  if (!dna.industry) missing.push({ field: "industry", blocking: false });

  const version = (input.previous?.context.version ?? 0) + 1;
  const draft = {
    session_id: input.session_id,
    dna: dnaRef,
    name_profile: name_profile.profile,
    visual_discovery: visualDiscoveryRef,
    research: researchRef,
    visual_language,
    asset_locks: locks,
    approved_name: tagged(nameValue, resolved?.source === "naming_finalist" ? "verified" : "supplied"),
    audience: tagged(dna.audience ?? ""),
    positioning: tagged(dna.positioning ?? ""),
    personality: tagged(dna.personality ?? []),
    values: tagged(dna.values ?? []),
    emotional_objectives: tagged(dna.emotional_objectives ?? []),
    founder_story: dna.founder_story ? tagged(dna.founder_story) : undefined,
    industry: tagged(dna.industry ?? ""),
    business_model: dna.business_model && (!buying || buying.channels) ? tagged(dna.business_model) : undefined,
    ...(buying?{buying}:{}),
    ...(launch?{launch}:{}),
    ...(character_notes?{character_notes}:{}),
    applications: dna.applications ?? [],
    previous_feedback: input.previous?.previous_feedback ?? [],
    approved_decisions: input.previous?.approved_decisions ?? [],
    selected_logo: input.previous?.selected_logo,
    missing_information: missing,
    calibration_refs: [] as VersionRef[],
    upstream: { dna: dnaRef, approved_name: nameRef, intake: intakeRef },
    stale_decisions: input.previous?.stale_decisions ?? [],
  };

  const context: SharedIdentityContext = {
    schema: CONTEXT_VERSION,
    context: versionRef("shared-identity-context", version, draft),
    ...draft,
  };
  return { context, name_profile };
}
