import { closingMemory } from "../ava-closing-review";
import { clientProjection, eligible, onlyMaterialFiles, type Identity } from "../ava-gate";
import { readState } from "../ava-store";
import type { AvaMemory } from "../ava-supervisor";
import { sql, transaction } from "../db";
import { sha256 } from "../http";
import { namingInputs, type NamingState } from "../naming-state";
import { digestOf } from "./digest";
import type { LogoProject } from "./logo-contract";
import { ensure, initialBrief, LogoError } from "./logo-engine";
import { logoPublicTopic } from "./logo-research";
import { cleanLogoText, resolveLogoSource } from "./logo-source";
import { createIdentityStore, IDENTITY_STATE_GROUP } from "./store";
import { IDENTITY_SCHEMA_VERSION, type CreativeResearchDossier, type IdentityState } from "./types";

type Interview = {
  revision:number; consent_revision:number|null; memory:AvaMemory; lease:string|null; busy:boolean;
};
type Owner = Identity & {semantic_consent:boolean;semantic_consent_revision:number};
type Records = {
  owner:Owner;
  interview:Interview;
  naming:Pick<NamingState,"rounds"|"finalist"|"pending">|null;
  identity:IdentityState;
  logoApproved:boolean;
};

const unavailable = "Choose an available IMPRINT interview.";
function safe(value:unknown) {
  const text = cleanLogoText(value);
  return /[\p{Cs}\u0000-\u001f]|\b(?:private|confidential|sk-(?:or|proj)-|api[_ -]?key|access[_ -]?token|developer message)\b|[a-z0-9-]+\.[a-z]{2,24}\b/iu.test(text) ? "" : text;
}
function excerpts(limit:number,...values:unknown[]) {
  const parts = values.flatMap(v => typeof v === "string" ? v.split(" · ") : []).map(safe).filter(Boolean);
  return [...new Set(parts)].join(" · ").slice(0,limit).replace(/[\uD800-\uDBFF]$/,"").trim();
}
function publicSearch(category:string|undefined,market:string|undefined,name:string) {
  // Never search for a name, an interview quote or a free-form business description.
  const topic = [safe(category),safe(market)].filter(Boolean).join(" ");
  if (!safe(category) || topic.toLowerCase().includes(name.toLowerCase())) return "";
  try { return logoPublicTopic(topic); } catch { return ""; }
}

// Kept names skip Naming. Admit only direct, verified Ava facts through the
// same transcript, correction and spelling filters used in Naming review.
function confirmedMemory(memory:AvaMemory,inputs:ReturnType<typeof namingInputs>) {
  const coverage = memory.coverage.flatMap(row => {
    const i = inputs.fields.indexOf(row.field);
    if (i < 0 || inputs.evidence[i].split(" · ")[1] !== "Direct") return [];
    const quote = safe(inputs.evidence[i].split(" · ").slice(2).join(" · "));
    const turn = inputs.refs[i]?.turn;
    if (!quote || !turn) return [];
    return [{...row,status:"confirmed" as const,evidence:[{turn,quote}]}];
  });
  return {...memory,coverage};
}

export function projectLogoBrief(sessionId:string, records:Records):LogoProject {
  const {owner,interview,naming,identity,logoApproved} = records;
  ensure(owner.id === sessionId && identity.schema === IDENTITY_SCHEMA_VERSION &&
    (!identity.context || identity.context.session_id === sessionId),unavailable,"project_unavailable",404);
  ensure(owner.semantic_consent === true && Number.isSafeInteger(interview.consent_revision) &&
    interview.consent_revision === owner.semantic_consent_revision,
    "Renew consent in the interview before loading this brief.","consent_required",403);
  const {memory,lease,busy} = interview;
  ensure(memory?.done && memory.turns.length && !lease && !busy,
    "Finish the interview before loading this brief.","brief_unavailable",409);
  ensure(!naming?.pending,"Finish or stop the current Naming run first.","naming_busy",409);
  const intake = [...(memory.materials?.assets ?? []),...(memory.materials?.uploads ?? [])];
  const protectedLogo = intake.some(a=>a.kind === "logo" && a.disposition === "keep") ||
    identity.context?.asset_locks.some(a=>a.asset === "logo" && a.disposition === "keep") ||
    identity.visual_discovery?.asset_decisions.some(a=>a.asset === "logo" && a.disposition === "keep");
  ensure(!protectedLogo,"The existing logo is marked for retention.","logo_kept",409);
  ensure(!logoApproved && !identity.context?.selected_logo && !identity.reconstruction &&
    !identity.approvals?.customer.length && !identity.production_handoff &&
    ![...identity.assets,...(identity.asset_registry?.assets ?? [])].some(a=>
      a.kind.includes("logo") && (a.status === "approved" || a.status === "production_ready")),
    "This project has a protected logo or identity. Use its review process.","existing_identity",409);

  const chosen = naming?.finalist;
  const kept = intake.some(a=>a.kind === "name" && a.disposition === "keep");
  // Do not infer a name from a prior admin entry or an interview sentence.
  const needsName = "Choose a finalist in Naming or confirm an existing name in the interview.";
  ensure(chosen ? !kept : kept,needsName,"name_required",409);
  const inputs = namingInputs(closingMemory(memory));
  const evidence = chosen ? memory : confirmedMemory(memory,inputs);
  const stale = [...identity.stale_decisions,...(identity.context?.stale_decisions ?? [])];
  const current = stale.some(s=>/name|naming|dna|discovery|research|context/i.test(s.stage)) ? null :
    identity.gate1 && (identity.gate1.technical.status !== "pass" || identity.gate1.supervisor.decision !== "pass")
    ? {...identity,research:undefined} : identity;
  const {source,selected,brief:round,ctx,intelligence,discovery,research} =
    resolveLogoSource(sessionId,{memory:evidence,naming,identity:current});
  ensure(source.lockedName && source.name === safe(source.name) && source.name.length <= 48 &&
    (!chosen || (selected && round?.run && round.evidence?.length)),needsName,"name_required",409);
  ensure(!round || round.evidence.every(line=>inputs.evidence.includes(line)),
    "The interview changed. Review the selected brief in Naming first.","stale_naming",409);
  const brief = initialBrief(source);
  const nameSource = chosen ? "naming" : "kept";
  const sources = ["Ava interview", chosen ? "Selected name" : "Kept name"];
  if (ctx) sources.push("Shared Identity Context");
  if (intelligence) sources.push("Name Intelligence");
  if (discovery) sources.push("Visual Discovery");
  if (research) sources.push("Creative Research");

  brief.business = excerpts(320,source.business);
  brief.audience = excerpts(320,source.audience);
  brief.personality = excerpts(320,source.personality,...(ctx?.values.value ?? []),...(ctx?.emotional_objectives.value ?? []));
  brief.positioning = excerpts(320,source.positioning);
  brief.meaning = excerpts(320,source.meaning,selected?.why);
  const say = safe(selected?.say);
  const language = safe(round?.language);
  brief.research = excerpts(800,language && "Naming language — "+language,
    say && "Pronunciation from Naming — "+say,
    ...(intelligence?.d06_visual_metaphors.value ?? []),source.research,
    ...(intelligence?.d07_narrative_opportunities.value ?? []),
    ...(intelligence?.d09_unexpected_interpretations.value ?? []));
  brief.avoid = excerpts(320,source.avoid);
  // A sales channel does not establish where the logo will be applied.
  brief.use = excerpts(320,...(ctx?.applications ?? []));
  const publicTopic = publicSearch(round?.scope.subcategory,round?.scope.market,brief.name);
  const sourceRevision = digestOf({version:"logo-project/v1",sessionId,source:source.fingerprint,
    consent:interview.consent_revision,interview:interview.revision,nameSource,
    approvedEvidence:round?.evidence,scope:round?.scope,brief,publicTopic,sources});
  return {sessionId,sourceRevision,nameSource,brief,publicTopic,sources};
}

// Admin lookup accepts an interview ID only after admin authentication.
export async function loadLogoProject(sessionId:string):Promise<LogoProject> {
  ensure(typeof sessionId==="string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(sessionId),
    unavailable,"project_unavailable",404);
  return readProject({sessionId});
}

const resume = "Open your saved interview to continue.";
export async function loadClientLogoProject(token:string):Promise<LogoProject> {
  ensure(token,resume,"sign_in_required",401);
  return readProject({tokenHash:sha256(token)});
}

// The client path always resolves the credential in the locked owner query.
// Neither a caller-supplied ID nor a second session cookie can select a project.
async function readProject(access:{sessionId:string}|{tokenHash:string}):Promise<LogoProject> {
  const client="tokenHash" in access;
  try {
    return await transaction(async()=>{
      const [owner] = await sql<Owner>(
        "select s.id,s.respondent_name,s.respondent_email,s.semantic_consent,s.semantic_consent_revision," +
        "l.label as link_label," + clientProjection + " from sessions s join links l on s.link_id=l.id " +
        (client ? "where s.resume_token_hash=$1 " : "where s.id=$1 ") +
        "and s.phase='status' and l.repeat_of_session_id is null " +
        "and not exists(select 1 from answers where session_id=s.id) for update of s",
        [client ? access.tokenHash : access.sessionId]);
      if(client)ensure(owner,resume,"sign_in_required",401);
      ensure(owner && eligible(owner) && await onlyMaterialFiles(owner.id),unavailable,"project_unavailable",404);
      const [interview] = await sql<Interview>(readState+" for update",[owner.id]);
      ensure(interview,"Finish the interview before loading this brief.","brief_unavailable",409);
      const [result] = await sql<Pick<Records,"naming"|"logoApproved">>(
        "select (select payload - 'previous' - 'costs' from discovery_assessment_groups " +
        "where session_id=$1 and evidence_key='naming:v1:studio' and group_no=3) as naming, " +
        "exists(select 1 from discovery_assessment_groups where session_id=$1 and group_no=$2 " +
        "and evidence_key='identity:v1:logo-review' and payload->>'approval' is not null) as \"logoApproved\"",
        [owner.id,IDENTITY_STATE_GROUP]);
      const store = createIdentityStore(owner.id,{sql,transaction});
      const identity = await store.readState(true);
      // A compacted identity stores the research separately. The shared resolver
      // checks its name, revision and all upstream references before use.
      if (!identity.research && identity.context?.research?.version) {
        identity.research = await store.getSnapshot<CreativeResearchDossier>("research",identity.context.research.version) ?? undefined;
      }
      return projectLogoBrief(owner.id,{owner,interview,identity,...result});
    });
  } catch (error) {
    if (error instanceof LogoError) throw error;
    throw new LogoError("project_unavailable","Could not read this project. Check the interview and try again.",503);
  }
}
