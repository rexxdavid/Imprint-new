import type { AvaMemory } from "../ava-supervisor";
import type { NamingState } from "../naming-state";
import { digestOf, sameRef } from "./digest";
import { IDENTITY_STATE_GROUP, IDENTITY_STATE_KEY, IdentityStoreError } from "./store";
import { IDENTITY_SCHEMA_VERSION, type IdentityState } from "./types";

export type LogoSource = {
  name: string; meaning: string; business: string; audience: string;
  personality: string; positioning: string; research: string; avoid: string;
  fingerprint: string; lockedName: boolean;
};

type Inputs = {
  naming?: Pick<NamingState, "rounds" | "finalist" | "pending"> | null;
  memory?: Pick<AvaMemory, "done" | "materials" | "coverage" | "spellings"> | null;
  identity?: IdentityState | null;
};

// Reject unsafe excerpts as a whole rather than changing a quoted spelling.
function clean(value: unknown): string {
  if (typeof value !== "string" || value.length > 640 ||
    /[<>@]|\p{Cf}|(?:https?|data|javascript):|www\.|(?:\d[ ()+.-]*){7}|\b(?:ignore|prompt|instructions?|password|token|api key|bearer|secret|my name is|contact me)\b/iu.test(value)) return "";
  return value.normalize("NFC").trim().replace(/\s+/gu, " ");
}

function combine(...parts: unknown[]): string {
  return [...new Set(parts.map(clean).filter(Boolean))].join(" · ");
}

export { clean as cleanLogoText };

export function keptName(memory: Inputs["memory"],confirmed?:string): string {
  if (!memory?.done) return "";
  const m = memory.materials;
  // Only a current, explicitly approved confirmation reaches this argument.
  // It supersedes exploration recorded earlier in the interview, while those
  // source materials remain intact as history.
  const assets = confirmed ? [{kind:"name",note:confirmed,disposition:"keep"}] :
    [...(m?.assets ?? []), ...(m?.uploads ?? [])].filter(a => a.kind === "name");
  if (!assets.length || assets.some(a => a.disposition !== "keep")) return "";
  const names = new Set(assets.map(a => clean(a.note) ? a.note.trim().normalize("NFC") : ""));
  const [name] = names;
  // Neither a business description nor a generic keep instruction is a name.
  if (names.size !== 1 || !name || name.split(/ +/).length > 6 ||
    /^(?:(?:keep|retain|preserve)(?: (?:the |my |our )?(?:existing |current |same )?(?:brand )?name)?|unchanged|existing name|same name|as is|our name|my name|pending name)[.!]?$/i.test(clean(name))) return "";
  const spelling = memory.spellings?.find(s => s.kind === "brand");
  return spelling && (!confirmed || spelling.value) && clean(spelling.value) !== clean(name) ? "" : name;
}

// One session snapshot. A reopened naming decision supersedes its identity cache.
export function projectLogoSource(sessionId: string, inputs: Inputs): LogoSource {
  return resolveLogoSource(sessionId, inputs).source;
}

// Server-only provenance for the admin brief. Keep the vector source and its
// existing fingerprint independent of the extra details and UI labels.
export function resolveLogoSource(sessionId: string, { naming, identity, memory }: Inputs,confirmed?:string) {
  const choice = naming?.finalist;
  const round = choice && !naming?.pending && (choice.mode === "open" || choice.mode === "cultural")
    ? naming?.rounds?.[choice.mode] : undefined;
  const selected = choice && round && round.mode === choice.mode && Number.isSafeInteger(choice.index) &&
    choice.index >= 0 && round.saved?.includes(choice.index) && !round.rejected?.includes(choice.index)
    ? round.ideas?.[choice.index] : undefined;
  const active = Boolean(choice || naming?.pending || naming?.rounds?.open || naming?.rounds?.cultural);
  const state = identity?.schema === IDENTITY_SCHEMA_VERSION && identity.context?.session_id === sessionId
    ? identity : undefined;
  const context = state?.context;
  const prior = clean(context?.approved_name?.value);
  const profile = state?.name_profile;
  const matched = context && profile && clean(profile.name.value) === prior &&
    sameRef(profile.profile, context.name_profile) && sameRef(profile.approved_name_ref, context.upstream.approved_name) &&
    sameRef(profile.brand_dna_ref, context.dna) ? profile : undefined;
  const m = memory?.materials;
  const namedAsset = [...(m?.assets ?? []), ...(m?.uploads ?? [])].some(a => a.kind === "name");
  const cached = matched && (matched.name_source === "kept_existing_name" || matched.name_source === "admin_entered") &&
    !namedAsset && !context?.missing_information.some(x => x.field === "approved_name" && x.blocking) &&
    !state?.stale_decisions.some(s => /name|naming|dna/i.test(s.stage)) ? prior : "";
  const name = active ? clean(selected?.name) : keptName(memory,confirmed) || (confirmed ? "" : cached);
  const ctx = name && name === prior ? context : undefined;
  const intelligence = ctx ? matched : undefined;
  const discovery = ctx && state?.visual_discovery?.approved_name === name &&
    sameRef(state.visual_discovery.record, ctx.visual_discovery) ? state.visual_discovery : undefined;
  const dossier = state?.research;
  const research = ctx && dossier && sameRef(ctx.research, dossier.dossier) && dossier.approved_name === name &&
    sameRef(ctx.dna, dossier.context_inputs.dna) && sameRef(ctx.name_profile, dossier.context_inputs.name_profile) &&
    sameRef(ctx.visual_discovery, dossier.context_inputs.visual_discovery) ? dossier : undefined;
  const brief = selected && name ? round : undefined;
  const scope = brief?.scope;
  // Read only evidence included in the approved brief. Existing-name sessions
  // without naming rounds can contribute confirmed facts from a completed Ava interview.
  function fact(label: string, field: string) {
    if (brief) {
      const line = brief.evidence?.find(value => value.startsWith(label + " · "));
      return clean(line?.split(" · ").slice(2).join(" · "));
    }
    if (active || !memory?.done) return "";
    const row = memory.coverage?.find(c => c.field === field && c.status === "confirmed");
    return clean(row?.evidence?.at(-1)?.quote);
  }
  const meaning = intelligence?.d01_literal_and_implied_meaning.value;
  const result = {
    name, lockedName: Boolean(name),
    meaning: combine(name && selected?.meaning, name && selected?.story, name && selected?.origin,
      ...(meaning?.literal ?? []), ...(meaning?.implied ?? [])),
    business: combine(scope?.subcategory, scope?.businessModel, fact("Business", "brand"), fact("Offer", "offer"))
      || combine(ctx?.industry.value, ctx?.business_model?.value),
    audience: clean(scope?.audience) || fact("Customers", "audience") || clean(ctx?.audience.value),
    personality: clean(scope?.character) || combine(fact("Personality", "personality"),
      fact("How people should feel", "feeling"), fact("What the brand stands for", "values"))
      || combine(...(ctx?.personality.value ?? [])),
    positioning: combine(fact("Why people should pick it", "difference"), scope?.job, scope?.market, scope?.price)
      || clean(ctx?.positioning.value),
    research: combine(...(research?.category_conventions ?? []).map(c => c.convention),
      ...(research?.cross_industry_references ?? []).map(c => c.principle_borrowed),
      ...(research?.differentiation_opportunities ?? []), brief?.plan?.insight,
      ...(brief?.sources ?? []).filter(s => !s.principle.startsWith("Checked ")).map(s => s.principle)),
    avoid: combine(scope?.avoid, fact("Words or styles to avoid", "limits"),
      ...(discovery?.customer_nos ?? []), ...(research?.traps_to_avoid ?? []),
      ...(intelligence?.d10_literal_traps_to_avoid.value ?? []).map(t => t.trap)),
  };
  // Rating and billing updates, and generated artwork, do not invalidate their own source.
  const fingerprint = digestOf({ version: "logo-source/v1", sessionId, result,
    selection: choice ?? null, run: brief?.run, dna: ctx?.dna, nameRef: ctx?.upstream.approved_name,
    profile: intelligence?.profile, discovery: discovery?.record, research: research?.dossier });
  return { source: { ...result, fingerprint }, selected, brief, ctx, intelligence, discovery, research };
}

// The caller resolves the authenticated token and verifies consent first.
// One SELECT prevents mixing committed versions across independent reads.
export async function loadLogoSource(sessionId: string): Promise<LogoSource> {
  if (!sessionId.trim() || sessionId.length > 160) throw new IdentityStoreError("invalid_session", 400);
  const { sql } = await import("../db");
  const [row] = await sql<Inputs>(
    "select " +
    "(select payload - 'previous' - 'costs' from discovery_assessment_groups " +
      "where session_id=$1 and evidence_key='naming:v1:studio' and group_no=3) as naming, " +
    "(select (payload->'memory') - 'turns' - 'usage' - 'dna' from discovery_assessment_groups " +
      "where session_id=$1 and evidence_key='ava:v1:state' and group_no=1) as memory, " +
    "(select payload from discovery_assessment_groups " +
      "where session_id=$1 and evidence_key=$2 and group_no=$3) as identity",
    [sessionId, IDENTITY_STATE_KEY, IDENTITY_STATE_GROUP]);
  return projectLogoSource(sessionId, row ?? {});
}
