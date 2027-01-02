import * as store from "./ava-store";
import { studioSummary, type AvaReport } from "./ava-report";
import { approvedClientRuntime } from "./ava-runtime";
import { eligible, clientCode, clientProjection, clientIdentity, clientBudget, fictional, appendAva, avaJobs, hasAvaLabel, onlyMaterialFiles } from "./ava-gate";
import { initialMemory } from "./ava-supervisor";
import { continuationRecord } from "./continuation";
import { readInterviewState, pendingFor, consumeInterviewQuestion, saveLiveInterviewProposal, evidenceHash, discoveryHandover } from "./interview-state";
import { interviewPrompt, interviewEvidence } from "./interview-intelligence";
import { followupExport, finalDiscoveryAssessment } from "./followup-session";
import { randomBytes, randomUUID } from "node:crypto";
import { derive, type Coverage, type Derived, type Followup, type Mode, type SavedAnswer } from "./adapt";
import { sql, transaction } from "./db";
import { buildExport, buildText } from "./export";
import { asVisitor, sha256, type Visitor } from "./http";
import { assessLiveDecision } from "./llm";
import {answerWorkKey,enqueueAnalysis,readAnalysisWork,claimAnalysis,finishAnalysis} from "./analysis-work";
import { allow } from "./limits";
import { invalidateCoverage, reviewItems, reviewGaps, sanitizeReview, validateReviewDraft, reviewMatches } from "./review";
import { emptyStatus, normalizeStatus, proposeRoute, type BrandStatus } from "./status";

type SessionRow = {
  id: string;
  semantic_consent?: boolean;
  semantic_consent_revision: number;
  link_id: string | null;
  respondent_name: string;
  respondent_email: string;
  identity_notes: string;
  scope_notes: string;
  creative_freedom: string;
  mode: string;
  phase: string;
  brand_status: unknown;
  followups: unknown;
  suggestions: unknown;
  llm_used: boolean;
  llm_coverage: unknown;
  extraction_source: string;
  llm_error: string;
  llm_calls: number;
  started_at: string;
  updated_at: string;
  completed_at: string | null;
  resolved: unknown;
  link_label: string | null; live_ava?: boolean;
  repeat_of_session_id?: string | null;
};

export type FileMeta = { id: string; kind: string; assetKey: string; filename: string; mime: string; questionId: number | null };

function asJson<T>(value: unknown, fallback: T): T {
  if (value == null) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

function semanticAllowed(row: SessionRow): boolean {
  return !row.live_ava && !process.env.IMPRINT_AVA_CLIENT && process.env.IMPRINT_REALTIME_SEMANTIC === "1" && process.env.IMPRINT_ENABLE_CLIENT_AI === "1" && process.env.IMPRINT_SEMANTIC_PROVIDER_CLEARED === "1" && row.semantic_consent === true;
}

function modeOf(value: string): Mode {
  return value === "voice" ? "voice" : "write";
}

async function loadRow(token: string, lock = false): Promise<SessionRow | null> {
  if (!token) return null;
  const rows = await sql<SessionRow>(
    `select s.*, l.label as link_label, ${clientProjection}, l.repeat_of_session_id from sessions s left join links l on l.id = s.link_id where s.resume_token_hash = $1` +
      (lock ? " for update of s" : ""),
    [sha256(token)],
  );
  return rows[0] ?? null;
}

export class AvaExclusiveSession extends Error {}

// Caller holds the sessions row lock. Protect an existing consultation even
// during a provider shutdown. Never convert a historical interview or a repeat.
async function exclusiveAva(row: SessionRow) {
  if (clientIdentity(row)) return true;
  if (!hasAvaLabel(row.link_label) || row.repeat_of_session_id) return false;
  const [flags] = await sql<{ enrolled: boolean; fresh: boolean }>(
    `select exists(select 1 from discovery_assessment_groups where session_id=$1 and ${store.stateKey}) as enrolled, ` +
    "not exists(select 1 from answers where session_id=$1) and not exists(select 1 from files where session_id=$1) as fresh",
    [row.id]);
  return flags.enrolled || (flags.fresh && row.phase === "status" && fictional(row));
}

async function legacyWrite<T>(token: string, work: (row: SessionRow) => Promise<T>) {
  return transaction(async () => {
    const row = await loadRow(token, true);
    if (!row) return null;
    if (await exclusiveAva(row)) throw new AvaExclusiveSession();
    return work(row);
  });
}

async function loadAnswers(sessionId: string): Promise<SavedAnswer[]> {
  const rows = await sql<{
    question_id: number;
    sub_key: string;
    answer: string;
    source: string;
    presented_lead: string;
    presented_ask: string;
    raw_transcript: string;
  }>("select question_id, sub_key, answer, source, presented_lead, presented_ask, raw_transcript from answers where session_id = $1 order by question_id, sub_key", [sessionId]);
  return rows.map((row) => ({
    questionId: row.question_id,
    subKey: row.sub_key,
    answer: row.answer,
    source: row.source,
    presentedLead: row.presented_lead,
    presentedAsk: row.presented_ask,
    rawTranscript: row.raw_transcript,
  }));
}

async function fileMeta(sessionId: string): Promise<FileMeta[]> {
  const rows = await sql<{ id: string; kind: string; asset_key: string; filename: string; mime: string; question_id: number | null }>(
    "select id, kind, asset_key, filename, mime, question_id from files where session_id = $1 order by created_at",
    [sessionId],
  );
  return rows.map((row) => ({ id: row.id, kind: row.kind, assetKey: row.asset_key, filename: row.filename, mime: row.mime, questionId: row.question_id }));
}

function mergeCoverage(base: Coverage, extra?: Coverage): Coverage {
  const out: Coverage = { ...base };
  for (const [key, cell] of Object.entries(extra ?? {})) {
    const prev = out[key];
    if (!prev || cell.confidence >= prev.confidence) out[key] = cell;
  }
  return out;
}

function deriveFor(row: SessionRow, answers: SavedAnswer[], boost?: Coverage): Derived {
  return derive({
    answers,
    followups: asJson<Followup[]>(row.followups, []),
    freedom: row.creative_freedom,
    mode: modeOf(row.mode),
    status: normalizeStatus(row.brand_status),
    coverageBoost: mergeCoverage(asJson<Coverage>(row.llm_coverage, {}), boost),
    realtimeClarification: process.env.IMPRINT_REALTIME_LOCAL === "1",
  });
}

export type PublicView = ReturnType<typeof present>;

function present(row: SessionRow, answers: SavedAnswer[], files: FileMeta[], derived: Derived | null, interviewRevision: number | null = null) {
  const status = normalizeStatus(row.brand_status);
  const route = derived ? proposeRoute(status, { alsoNaming: derived.alsoNaming }) : proposeRoute(status);
  const phase = row.phase === "status" ? "status" : derived?.prompt.phase ?? "question";
  return {
    id: row.id,
    interviewRevision,
    semanticAvailable: !row.live_ava && !process.env.IMPRINT_AVA_CLIENT && process.env.IMPRINT_REALTIME_SEMANTIC === "1" && process.env.IMPRINT_ENABLE_CLIENT_AI === "1" && process.env.IMPRINT_SEMANTIC_PROVIDER_CLEARED === "1",
    ...(eligible(row) && row.phase === "status" && !answers.length && !files.length ? { avaAvailable: true } : {}),
    semanticConsent: row.semantic_consent === true,
    phase,
    mode: modeOf(row.mode),
    followupEnabled: !row.live_ava && !process.env.IMPRINT_AVA_CLIENT && process.env.IMPRINT_ENABLE_FOLLOWUP === "1",
    respondentName: row.respondent_name,
    respondentEmail: row.respondent_email,
    identity: row.identity_notes,
    scope: row.scope_notes,
    creativeFreedom: row.creative_freedom,
    progress: { done: derived?.resolved.length ?? asJson<number[]>(row.resolved, []).length, total: 20 },
    brandStatus: status,
    route,
    history: derived?.history ?? [],
    prompt: row.phase === "status" ? null : derived?.prompt ?? null,
    research: derived?.research ?? [],
    suggestions: derived?.suggestions ?? [],
    linkLabel: row.link_label ?? "",
    extractionSource: row.extraction_source || "",
    files,
    startedAt: row.started_at,
    completedAt: row.completed_at,
  };
}

async function persist(row: SessionRow, derived: Derived, llmUsed: boolean) {
  const status = normalizeStatus(row.brand_status);
  const route = proposeRoute(status, { alsoNaming: derived.alsoNaming });
  const phase = derived.prompt.phase === "review" ? "review" : "interview";
  await sql(
    `update sessions set phase = $2, proposed_route = $3::jsonb, coverage = $4::jsonb, research = $5::jsonb,
      followups = $6::jsonb, skips = $7::jsonb, resolved = $8::jsonb,
      naming_scope = $9, name_locked = $10, llm_used = $11, creative_freedom = $12,
      llm_coverage = $13::jsonb, extraction_source = $14, llm_error = $15, updated_at = now(),
      completed_at = case when $2 = 'review' then coalesce(completed_at, now()) else null end
     where id = $1`,
    [
      row.id,
      phase,
      JSON.stringify(route),
      JSON.stringify(derived.coverage),
      JSON.stringify(derived.research),
      JSON.stringify(asJson(row.followups, [])),
      JSON.stringify(derived.skips),
      JSON.stringify(derived.resolved),
      derived.namingScope,
      derived.nameLocked,
      llmUsed || row.llm_used,
      row.creative_freedom,
      JSON.stringify(asJson(row.llm_coverage, {})),
      row.extraction_source || "",
      (row.llm_error || "").slice(0, 500),
    ],
  );
}

export class InvitationUnavailable extends Error {
  constructor(){super("This invitation has already been used or is invalid. Resume on the original browser, or contact your IMPRINT consultant for a new link.");}
}

export async function createSession(input: { name: string; email: string; mode: Mode; linkCode?: string; publicAva?: boolean }, visitor: Visitor | string = "test") {
  const who = asVisitor(visitor);
  // Separate live starts from QA and legacy quotas. Only throttle request bursts
  // at entry. A conversation already in progress never consumes this bucket.
  const liveStart = (input.publicAva === true || clientCode.test(input.linkCode ?? "")) && approvedClientRuntime();
  if (!who.trusted) console.error("session-create has no platform client address, using a shared throttle");
  const allowed = liveStart
    ? await allow(who.trusted ? `ava:start-burst:ip:${who.id}` : "ava:start-burst:global", 20, 10_000)
    : who.trusted
      ? await allow(`session-create:${who.id}`, 20, 10 * 60 * 1000)
      : await allow("session-create:global", 20, 60 * 60 * 1000);
  if (!allowed) return null;
  const token = randomBytes(32).toString("hex");
  const id = randomUUID();
  let linkId: string | null = null;
  if (input.publicAva) {
    // The public page can only start fresh consultations on a cleared live runtime.
    // No caller-provided code, label or prior interview can grant access here.
    if (input.linkCode || !approvedClientRuntime() || !await clientBudget(32)) throw new InvitationUnavailable();
    linkId = "public:" + id;
  } else if (input.linkCode) {
    const live = clientCode.test(input.linkCode);
    if (input.linkCode.length > 40 || (live && !approvedClientRuntime())) throw new InvitationUnavailable();
    const links = await sql<{ id: string }>("select id from links where code = $1" +
      (live ? " and repeat_of_session_id is null and claimed_at is null" : ""), [input.linkCode]);
    if (live && links.length && !await clientBudget(32)) throw new InvitationUnavailable();
    linkId = links[0]?.id ?? null;
    if (!linkId) throw new InvitationUnavailable();
  }
  const insert = async () => {
    if (input.publicAva) {
      // Claim the internal marker with the existing single-use trigger in the
      // same transaction. Its random code never needs to leave the server.
      await sql("insert into links (id, code, label) values ($1, $2, $3)",
        [linkId, "ava1" + randomBytes(16).toString("hex"), "Public interview"]);
    }
    await sql(
      `insert into sessions (id, resume_token_hash, link_id, respondent_name, respondent_email, mode, phase, brand_status, proposed_route)
       values ($1, $2, $3, $4, $5, $6, 'status', $7::jsonb, $8::jsonb)`,
      [id, sha256(token), linkId, input.name.slice(0, 200), input.email.slice(0, 200), input.mode, JSON.stringify(emptyStatus()), JSON.stringify(proposeRoute(emptyStatus()))],
    );
  };
  try {
    if (input.publicAva) await transaction(insert);
    else await insert();
  } catch (error) {
    if (error instanceof Error && error.message.includes("IMPRINT_INVITATION_UNAVAILABLE")) throw new InvitationUnavailable();
    throw error;
  }
  return { token, view: await getSession(token) };
}

export async function getSession(token: string) {
  const row = await loadRow(token);
  if (!row) return null;
  const answers = await loadAnswers(row.id);
  let derived = row.phase === "status" ? null : deriveFor(row, answers);
  let revision:number|null=null;
  if(derived && semanticAllowed(row)){
    const state=await readInterviewState(row.id);
    const pending=pendingFor(state,answers,asJson<Followup[]>(row.followups,[]));
    if(state&&pending){if(pending.confirmation){const {applyConfirmation}=await import("./semantic-confirmation");const prompt=applyConfirmation(derived.prompt,pending.confirmation);if(prompt!==derived.prompt){derived={...derived,prompt};revision=state.revision;}}else{derived={...derived,prompt:interviewPrompt(derived.prompt,pending.gap,pending.subKey)};revision=state.revision;}}
  }
  const files = await fileMeta(row.id);
  // The participant gets notes via the consultation. Private original files
  // remain listed only in the authorized consultant's existing attachment view.
  const privateMaterials = files.length && (clientIdentity(row) || fictional(row)) && await onlyMaterialFiles(row.id);
  return present(row, answers, privateMaterials ? [] : files, derived,revision);
}

export async function updateProfile(token: string, input: { name?: string; email?: string; identity?: string; scope?: string; mode?: string }) {
  return legacyWrite(token, async row => {
    await sql(
      `update sessions set respondent_name = $2, respondent_email = $3, identity_notes = $4, scope_notes = $5, mode = $6, updated_at = now() where id = $1`,
      [
        row.id,
        input.name !== undefined ? input.name.slice(0, 200) : row.respondent_name,
        input.email !== undefined ? input.email.slice(0, 200) : row.respondent_email,
        input.identity !== undefined ? input.identity.slice(0, 4000) : row.identity_notes,
        input.scope !== undefined ? input.scope.slice(0, 4000) : row.scope_notes,
        input.mode === "voice" || input.mode === "write" ? input.mode : row.mode,
      ],
    );
    return getSession(token);
  });
}

export async function saveStatus(token: string, raw: unknown, continueInterview: boolean) {
  return legacyWrite(token, async row => {
    const status: BrandStatus = normalizeStatus(raw);
    const route = proposeRoute(status);
    await sql(
      `update sessions set brand_status = $2::jsonb, proposed_route = $3::jsonb, phase = $4, updated_at = now(),
        completed_at = case when $4 = 'status' then null else completed_at end where id = $1`,
      [row.id, JSON.stringify(status), JSON.stringify(route), continueInterview ? "interview" : "status"],
    );
    return getSession(token);
  });
}

const SOURCES = new Set(["typed", "voice", "voice + edited", "deferred"]);

function sourceOf(value: unknown, fallback = "typed"): string {
  return typeof value === "string" && SOURCES.has(value) ? value : fallback;
}

export async function saveAnswer(token: string, body: Record<string, unknown>, visitor: Visitor | string = "test") {
  const submissionId=typeof body.submissionId==="string"&&/^[a-zA-Z0-9_-]{16,80}$/.test(body.submissionId)?body.submissionId:null;
  const requestHash=sha256(JSON.stringify(Object.entries(body).filter(([k])=>k!=="submissionId").sort(([a],[b])=>a.localeCompare(b))));
  const accepted=await transaction(async()=>{
  // Serialize accepted answer turns for this session. No external model calls inside the transaction.
  await sql("select id from sessions where resume_token_hash=$1 for update",[sha256(token)]);
  const row = await loadRow(token);
  if (!row) return null;
  if (await exclusiveAva(row)) throw new AvaExclusiveSession();
  if (row.phase === "status") return null;
  if(submissionId){const [receipt]=await sql<{request_hash:string}>("select request_hash from discovery_submission_receipts where session_id=$1 and submission_id=$2",[row.id,submissionId]);if(receipt)return receipt.request_hash===requestHash?{semantic:false,followup:null}:null;}
  const receipt=async()=>{if(submissionId)await sql("insert into discovery_submission_receipts(session_id,submission_id,request_hash) values($1,$2,$3)",[row.id,submissionId,requestHash]);};
  const answers = await loadAnswers(row.id);
  let derived = deriveFor(row, answers);
  if(semanticAllowed(row)){
    const state=await readInterviewState(row.id);
    const history=asJson<Followup[]>(row.followups,[]);
    const pending=pendingFor(state,answers,history);
    if(state&&pending?.confirmation&&body.replace!==true){const {applyConfirmation,confirmedAnswer,needsOriginalQuestion}=await import("./semantic-confirmation");const prompt=applyConfirmation(derived.prompt,pending.confirmation);if(prompt!==derived.prompt){if(body.revision!==state.revision)return null;derived={...derived,prompt};const original=typeof body.text==="string"?body.text:"";const reuse=body.defer===true?null:confirmedAnswer(pending.confirmation,original);if(body.defer!==true&&needsOriginalQuestion(pending.confirmation,original)){await sql("update discovery_interview_state set revision=revision+1,pending=null,updated_at=now() where session_id=$1 and revision=$2",[row.id,state.revision]);return {semantic:false,followup:null};}body={...body,revision:null,...(reuse?{text:reuse}:{})};}}
    if(state&&pending&&!pending.confirmation){
      if(body.replace===true||typeof body.choice==="string")return null;
      if(!await consumeInterviewQuestion(row.id,state,answers,history,body))return null;
      const fresh=await loadRow(token);
      if(!fresh)return null;
      const updatedAnswers=await loadAnswers(fresh.id);
      await persist(fresh,deriveFor(fresh,updatedAnswers),false);
      await receipt();
      return {semantic:true,followup:body.defer!==true?{questionId:pending.questionId,subKey:pending.subKey}:null};
    }
  }
  if(body.revision!==undefined&&body.revision!==null)return null;
  const prompt = derived.prompt;

  if (typeof body.choice === "string") {
    if (prompt.phase !== "freedom") return {semantic:false,followup:null};
    row.creative_freedom = body.choice.slice(0, 80);
    derived = deriveFor(row, answers);
    await persist(row, derived, false);
    await receipt();
    return {semantic:false,followup:null};
  }

  const replace = body.replace === true;
  if (!replace && ((typeof body.questionId === "number" && body.questionId !== prompt.questionId) || (typeof body.subKey === "string" && body.subKey !== prompt.subKey))) return null;
  if (!replace && prompt.phase === "review") return null;
  const questionId = replace && typeof body.questionId === "number" ? body.questionId : prompt.questionId;
  const subKey = replace && typeof body.subKey === "string" ? body.subKey.slice(0, 20) : prompt.subKey;
  if (questionId < 1 || questionId > 20 || !Number.isInteger(questionId)) return null;
  if (replace && !answers.some(a => a.questionId === questionId && a.subKey === subKey)) return null;
  if (replace || (prompt.phase !== "followup" && answers.some(a => a.questionId === questionId && a.subKey === subKey))) {
    row.llm_coverage = invalidateCoverage(asJson<Coverage>(row.llm_coverage, {}), questionId);
    const previous = asJson<Followup[]>(row.followups, []);
    const obsolete = previous.filter(f => f.questionId === questionId);
    if(obsolete.length) await sql("insert into discovery_followup_history(session_id,question_id,prior_followups) values($1,$2,$3::jsonb)",[row.id,questionId,JSON.stringify(obsolete)]);
    row.followups = previous.filter(f => f.questionId !== questionId);
  }
  const rawTranscript = typeof body.rawTranscript === "string" ? body.rawTranscript.slice(0,8000) : "";
  const text = typeof body.text === "string" ? body.text.slice(0, 8000) : "";
  const source = body.defer === true ? "deferred" : sourceOf(body.source);

  if (prompt.phase === "followup" && !replace) {
    const followups = asJson<Followup[]>(row.followups, []);
    followups.push({ questionId: prompt.questionId, subKey: prompt.subKey, prompt: prompt.ask, answer: text || "Not sure yet", source, rawTranscript: source.includes("voice") ? rawTranscript : "" });
    row.followups = followups;
  } else if (prompt.input === "split10" && !replace) {
    const price = typeof body.price === "string" ? body.price.slice(0, 4000) : "";
    const channel = typeof body.channel === "string" ? body.channel.slice(0, 4000) : "";
    if (body.defer === true || (!price.trim() && !channel.trim())) {
      await upsertAnswer(row.id, 10, "price", "", "deferred", prompt.lead, prompt.ask);
      await upsertAnswer(row.id, 10, "channel", "", "deferred", prompt.lead, "And where will customers buy from you?");
    } else {
      if (price.trim()) await upsertAnswer(row.id, 10, "price", price, sourceOf(body.priceSource, source), prompt.lead, prompt.ask);
      if (channel.trim()) await upsertAnswer(row.id, 10, "channel", channel, sourceOf(body.channelSource, source), prompt.lead, "And where will customers buy from you?");
    }
  } else if (source === "deferred") {
    await upsertAnswer(row.id, questionId, subKey, "", "deferred", prompt.lead, prompt.ask);
  } else if (!text.trim()) {
    await sql("delete from answers where session_id = $1 and question_id = $2 and sub_key = $3", [row.id, questionId, subKey]);
  } else {
    await upsertAnswer(row.id, questionId, subKey === "freedom" ? "" : subKey, text, source, replace ? "" : prompt.lead, replace ? "" : prompt.ask, source.includes("voice") ? rawTranscript : "");
  }

  const nextAnswers = await loadAnswers(row.id);
  // External discovery analysis is exclusively routed through the consent-gated
  // semantic pathway. Keep historical extraction evidence but never call the
  // legacy provider from a new answer submission.
  row.extraction_source = "rules";
  row.llm_error = "";
  derived = deriveFor(row, nextAnswers);
  await persist(row, derived, false);
  await receipt();
  return {semantic:semanticAllowed(row),followup:null};
  });
  if(!accepted)return null;
  if(accepted.semantic){
    if(accepted.followup)await assessOriginalInterview(token,accepted.followup.questionId,accepted.followup.subKey,visitor,true);
    await drainOriginalAnalysis(token,visitor);
  }
  return getSession(token);
}

// Atomically persist the accepted answer and its analysis intent. Revision history
// remains maintained by the existing database trigger. No provider call in this write.
async function upsertAnswer(sessionId: string, questionId: number, subKey: string, answer: string, source: string, lead: string, ask: string, rawTranscript = "") {
  await sql(`with accepted as (
    insert into answers (id,session_id,question_id,sub_key,answer,source,presented_lead,presented_ask,raw_transcript)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
    on conflict(session_id,question_id,sub_key) do update set
      answer=excluded.answer,source=excluded.source,
      presented_lead=case when excluded.presented_lead='' then answers.presented_lead else excluded.presented_lead end,
      presented_ask=case when excluded.presented_ask='' then answers.presented_ask else excluded.presented_ask end,
      raw_transcript=excluded.raw_transcript,updated_at=now()
    returning session_id,question_id,sub_key,answer,source,presented_ask
  ) insert into discovery_analysis_work(session_id,question_id,sub_key,evidence_key,state)
    select a.session_id,a.question_id,a.sub_key,
      encode(sha256(convert_to(concat(octet_length(a.question_id::text),':',a.question_id,octet_length(a.sub_key),':',a.sub_key,octet_length(a.answer),':',a.answer,octet_length(a.source),':',a.source,octet_length(a.presented_ask),':',a.presented_ask),'UTF8')),'hex'),'pending'
    from accepted a join sessions s on s.id=a.session_id
    where s.semantic_consent=true and a.source<>'deferred' and btrim(a.answer)<>'' and not(a.question_id=10 and a.sub_key='')
    on conflict do nothing`,[randomUUID(),sessionId,questionId,subKey,answer,source,lead,ask,rawTranscript]);
}

export async function saveFile(token: string, input: { kind: "asset" | "recording"; assetKey?: string; questionId?: number; subKey?: string; filename: string; mime: string; data: string }, visitor: Visitor | string = "test") {
  return legacyWrite(token, async row => {
    if (input.kind === "recording") return { error: "Raw audio uploads are disabled; submit the reviewed transcript instead." };
    const who = asVisitor(visitor);
    if (!who.trusted) console.error("file-upload has no platform client address; using the global hourly cap");
    const allowed = who.trusted
      ? await allow(`file-upload:${who.id}`, 40, 60 * 60 * 1000)
      : await allow("file-upload:global", 20, 60 * 60 * 1000);
    if (!allowed) return { error: "Please wait a few minutes before sending another file." };
    if (input.data.length > 1_600_000) return { error: "That file is too large." };
    const count = await sql<{ n: string }>("select count(*)::text as n from files where session_id = $1", [row.id]);
    if (Number(count[0]?.n ?? 0) >= 4) return { error: "Too many files on this interview." };
    await sql(
      "insert into files (id, session_id, kind, asset_key, question_id, sub_key, filename, mime, data) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [randomUUID(), row.id, input.kind, (input.assetKey ?? "").slice(0, 40), input.questionId ?? null, (input.subKey ?? "").slice(0, 20), input.filename.slice(0, 120), input.mime.slice(0, 80), input.data],
    );
    return getSession(token);
  });
}

export async function exportForToken(token: string) {
  const row = await loadRow(token);
  if (!row) return null;
  const answers = await loadAnswers(row.id);
  const derived = deriveFor(row, answers);
  const status = normalizeStatus(row.brand_status);
  const record = buildExport({
    sessionId: row.id,
    revisions: await loadRevisions(row.id),
    followups: asJson<Followup[]>(row.followups,[]),
    followupRevisions: await sql("select question_id,prior_followups,recorded_at from discovery_followup_history where session_id=$1 order by id",[row.id]),
    reviewDraft: await readReview(row, answers),
    name: row.respondent_name,
    email: row.respondent_email,
    identity: row.identity_notes,
    scope: row.scope_notes,
    freedom: row.creative_freedom,
    status,
    route: proposeRoute(status, { alsoNaming: derived.alsoNaming }),
    derived,
    answers,
  });
  record.discovery_semantic_handover = discoveryHandover(await readInterviewState(row.id),answers,asJson<Followup[]>(row.followups,[]));
  record.discovery_followup = await followupExport(row.id);
  record.discovery_final = await finalDiscoveryAssessment(row.id);
  record.discovery_continuation = await continuationRecord(row.id);
  const avaText = await appendAva(row, record);
  record.consolidated_review_status = "unapproved evidence; consultant review required";
  return { record, text: avaText || buildText(record) };
}

const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

export async function createLink(label: string) {
  const id = randomUUID();
  let code = "";
  if (process.env.IMPRINT_AVA_CLIENT) {
    if (!approvedClientRuntime() || !await clientBudget(32)) throw new Error("Client AI unavailable");
    code = "ava1" + randomBytes(16).toString("hex");
  } else {
    for (let i = 0; i < 8; i++) code += CODE_ALPHABET[randomBytes(1)[0] % CODE_ALPHABET.length];
  }
  await sql("insert into links (id, code, label) values ($1, $2, $3)", [id, code, label.slice(0, 120)]);
  return { id, code, label: label.slice(0, 120), path: `/i/${code}` };
}

export async function listLinks() {
  return sql<{ id: string; code: string; label: string; created_at: string }>("select id, code, label, created_at from links where id not like 'public:%' order by created_at desc limit 100");
}

export async function listSessions() {
  const rows = await sql<{
    id: string;
    respondent_name: string;
    respondent_email: string;
    started_at: string;
    updated_at: string;
    completed_at: string | null;
    phase: string;
    resolved: unknown;
    link_label: string | null; live_ava?: boolean;
    repeat_of_session_id: string | null;
  }>(
    `select l.repeat_of_session_id, s.id, s.respondent_name, s.respondent_email, s.started_at, s.updated_at, s.completed_at, s.phase, s.resolved, l.label as link_label, ${clientProjection}
     from sessions s left join links l on l.id = s.link_id order by s.started_at desc limit 200`,
  );
  // Only eligible Ava rows get a summary. Keep all quotes and answers out of the index.
  const ids = rows.filter(row => clientIdentity(row) || fictional(row)).map(row=>row.id);
  const reports = ids.length ? await sql<{
    id:string; outline:Parameters<typeof studioSummary>[0];
  }>(`select session_id as id, jsonb_build_object(
      'done', memory->'done',
      'turns', coalesce((select jsonb_agg(jsonb_build_object('mode',t->'mode')) from jsonb_array_elements(memory->'turns') t),'[]'::jsonb),
      'coverage', coalesce((select jsonb_agg(jsonb_build_object(
        'area',c->'area','field',c->'field','status',c->'status',
        'verified',exists (
          select 1 from jsonb_array_elements(c->'evidence') e
          join jsonb_array_elements(memory->'turns') t on t->'id'=e->'turn'
          where jsonb_typeof(e->'quote')='string' and (e->>'quote') ~ '[^[:space:]]'
            and strpos(t->>'answer',e->>'quote')>0
        )
      )) from jsonb_array_elements(memory->'coverage') c),'[]'::jsonb)
    ) as outline from (select session_id,payload->'memory' as memory from discovery_assessment_groups
      where session_id=any($1::text[]) and ${store.stateKey}) ava`,[ids]) : [];
  const summaries = new Map(reports.map(r=>[r.id,studioSummary(r.outline)]));
  return rows.map((row) => ({
    id: row.id,
    ava: summaries.get(row.id),
    name: row.respondent_name,
    email: row.respondent_email,
    startedAt: row.started_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
    phase: row.phase,
    progress: asJson<number[]>(row.resolved, []).length,
    total: 20,
    linkLabel: row.link_label ?? "",
  }));
}

export async function adminSession(id: string) {
  const rows = await sql<SessionRow>(
    `select s.*, l.label as link_label, ${clientProjection}, l.repeat_of_session_id from sessions s left join links l on l.id = s.link_id where s.id = $1`,
    [id],
  );
  const row = rows[0];
  if (!row) return null;
  const answers = await loadAnswers(row.id);
  const derived = deriveFor(row, answers);
  const status = normalizeStatus(row.brand_status);
  const record = buildExport({
    sessionId: row.id,
    revisions: await loadRevisions(row.id),
    followups: asJson<Followup[]>(row.followups,[]),
    followupRevisions: await sql("select question_id,prior_followups,recorded_at from discovery_followup_history where session_id=$1 order by id",[row.id]),
    reviewDraft: await readReview(row, answers),
    name: row.respondent_name,
    email: row.respondent_email,
    identity: row.identity_notes,
    scope: row.scope_notes,
    freedom: row.creative_freedom,
    status,
    route: proposeRoute(status, { alsoNaming: derived.alsoNaming }),
    derived,
    answers,
  });
  record.discovery_semantic_handover = discoveryHandover(await readInterviewState(row.id),answers,asJson<Followup[]>(row.followups,[]));
  record.discovery_repeat_history = await sql("select s.id,s.started_at,s.completed_at,s.phase from sessions s join links l on l.id=s.link_id where l.repeat_of_session_id=$1 order by s.started_at desc",[row.id]);
  record.discovery_repeat_parent = (await sql<{repeat_of_session_id:string|null}>("select repeat_of_session_id from links where id=$1",[row.link_id]))[0]?.repeat_of_session_id??null;
  record.discovery_followup = await followupExport(row.id);
  record.discovery_final = await finalDiscoveryAssessment(row.id);
  record.discovery_continuation = await continuationRecord(row.id);
  const avaText = await appendAva(row, record);
  record.consolidated_review_status = "unapproved evidence; consultant review required";
  const ava = record.ava_consultation as AvaReport | undefined;
  return {
    session: {
      id: row.id,
      name: row.respondent_name,
      email: row.respondent_email,
      startedAt: row.started_at,
      updatedAt: row.updated_at,
      completedAt: row.completed_at,
      phase: row.phase,
      progress: derived.resolved.length,
      ava: ava && studioSummary(ava.memory),
      linkLabel: row.link_label ?? "",
      mode: row.mode,
      extractionSource: row.extraction_source || "rules",
      llmError: row.llm_error || "",
    },
    record,
    text: avaText || buildText(record),
    files: await fileMeta(row.id),
  };
}

export async function latestExtraction() {
  const rows = await sql<{
    id: string;
    respondent_name: string;
    extraction_source: string;
    llm_error: string;
    updated_at: string;
  }>(
    `select id, respondent_name, extraction_source, llm_error, updated_at
     from sessions where extraction_source <> '' order by updated_at desc limit 1`,
  );
  const row = rows[0];
  if (!row) return { extractionSource: "", llmError: "", sessionId: "", name: "" };
  return {
    extractionSource: row.extraction_source,
    llmError: row.llm_error,
    sessionId: row.id,
    name: row.respondent_name,
  };
}

export async function deleteOwnSession(token: string): Promise<boolean> {
  const row = await loadRow(token);
  if (!row) return false;
  return deleteSession(row.id);
}

export async function deleteSession(id: string): Promise<boolean> {
  return transaction(async () => {
    const rows = await sql<{ id: string }>("select id from sessions where id = $1 for update", [id]);
    if (!rows[0]) return false;
    avaJobs.get(id)?.abort();
    await sql("delete from files where session_id = $1", [id]);
    await sql("delete from answers where session_id = $1", [id]);
    // Both Ava tables use ON DELETE CASCADE. A failed delete rolls everything back.
    await sql("delete from sessions where id = $1", [id]);
    return true;
  });
}

export async function adminFile(id: string) {
  const rows = await sql<{ mime: string; filename: string; data: string }>("select mime, filename, data from files where id = $1", [id]);
  return rows[0] ?? null;
}

async function loadRevisions(id: string) {
  return sql("select id,question_id,sub_key,answer,source,raw_transcript,presented_lead,presented_ask,event,recorded_at from answer_revisions where session_id=$1 order by id",[id]);
}
function reviewHash(row: SessionRow, answers: SavedAnswer[]) {
  return sha256(JSON.stringify([answers,row.brand_status,row.identity_notes,row.scope_notes,row.creative_freedom,row.followups]));
}
async function readReview(row: SessionRow, answers: SavedAnswer[]) {
  const evidenceHash = reviewHash(row, answers);
  const [saved] = await sql<{evidence_hash:string;draft:unknown}>("select evidence_hash,draft from discovery_review_drafts where session_id=$1",[row.id]);
  const items = reviewItems(answers);
  return {evidenceHash, status: "unapproved draft", stale: Boolean(saved && saved.evidence_hash !== evidenceHash), items: saved?.evidence_hash === evidenceHash ? sanitizeReview(items,asJson(saved.draft,[])) : items, gaps: reviewGaps(answers,deriveFor(row,answers).coverage)};
}
export async function getReview(token:string) {
  const row=await loadRow(token); if(!row) return null;
  const answers=await loadAnswers(row.id); if(deriveFor(row,answers).prompt.phase!=="review") return null;
  return readReview(row,answers);
}
export async function saveReview(token:string,body:Record<string,unknown>) {
  const row=await loadRow(token); if(!row) return null;
  const answers=await loadAnswers(row.id); if(deriveFor(row,answers).prompt.phase!=="review") return null;
  const evidenceHash=reviewHash(row,answers);
  if(body.evidenceHash!==evidenceHash) return null;
  const items=validateReviewDraft(reviewItems(answers),body.items);
  if (!items) return null;
  await sql("insert into discovery_review_drafts(session_id,evidence_hash,draft) values($1,$2,$3::jsonb) on conflict(session_id) do update set evidence_hash=excluded.evidence_hash,draft=excluded.draft,updated_at=now()",[row.id,evidenceHash,JSON.stringify(items)]);
  // Read back against freshly loaded evidence, not the pre-write snapshot.
  const saved = await getReview(token);
  if (!saved || saved.stale || saved.evidenceHash !== evidenceHash || !reviewMatches(items,saved.items)) return null;
  return saved;
}

export async function setSemanticConsent(token:string, consent:boolean, source:"legacy"|"ava"="legacy") {
  return transaction(async () => {
    const row = await loadRow(token, true);
    if(!row)return null;
    if (consent && source === "legacy" && (process.env.IMPRINT_AVA_CLIENT || row.live_ava)) return null;
    if(consent && !(process.env.IMPRINT_REALTIME_SEMANTIC==="1"&&process.env.IMPRINT_ENABLE_CLIENT_AI==="1"&&process.env.IMPRINT_SEMANTIC_PROVIDER_CLEARED==="1"))return null;
    await sql(`with changed as (
    update sessions set semantic_consent=$2,semantic_consent_revision=semantic_consent_revision+1,updated_at=now()
    where id=$1 and semantic_consent is distinct from $2 returning id
    ), invalidated as (
    update discovery_interview_state set revision=revision+1,pending=null,assessment='[]'::jsonb,updated_at=now()
    where session_id in(select id from changed) returning session_id
    )
    update discovery_analysis_work set state='cancelled',lease_until=null,updated_at=now()
    where session_id in(select id from changed) and state in ('pending','running','unavailable')`,[row.id,consent]);
    // The Ava endpoint handles its own lease and revision within this transaction.
    // A separate naming grant cannot outlive consent to use discovery.
    // Keep completed reviews. Discard any unpublished research and its lease.
    if(!consent) {
      avaJobs.get(row.id)?.abort();
      await sql(`update discovery_assessment_groups set payload=(payload-'pending') ||
        jsonb_build_object('revision',(payload->>'revision')::int+1)
        where session_id=$1 and group_no=3 and evidence_key='naming:v1:studio' and payload ? 'pending'`,[row.id]);
    }
    // A legacy withdrawal must also defeat an older tab's stale positive consent.
    if (source === "legacy" && (!consent || row.semantic_consent !== consent) && await exclusiveAva(row)) {
      avaJobs.get(row.id)?.abort();
      // Match settle's lock order, including the failed or cancelled request path.
      await store.withdraw(row.id,initialMemory());
    }
    return getSession(token);
  });
}
async function assessOriginalInterview(token:string,questionId:number,subKey:string,visitor:Visitor|string,afterFollowup=false){
 const row=await loadRow(token);
 if(!row||!semanticAllowed(row))return;
 const who=asVisitor(visitor);
 if(!who.trusted)return;
 const answers=await loadAnswers(row.id), history=asJson<Followup[]>(row.followups,[]);
 const current=answers.find(a=>a.questionId===questionId&&a.subKey===subKey);
 if(!current||current.source==="deferred")return;
 const state=await readInterviewState(row.id),hash=evidenceHash(answers,history);
 // Allow a full 21-part interview plus six followups and bounded recovery.
 // Shared visitor cap accommodates two full interviews without removing abuse protection.
 if(!await allow("original-semantic-visitor:"+who.id,80,3600000)){
   console.info(JSON.stringify({event:"discovery_live_analysis",stage:"visitor_budget_exhausted"}));return;
 }
 if(!await allow("original-semantic-session:"+row.id,36,3600000)){
   console.info(JSON.stringify({event:"discovery_live_analysis",stage:"session_budget_exhausted"}));return;
 }
 const authorized=await loadRow(token);
 if(!authorized||!semanticAllowed(authorized)||authorized.semantic_consent_revision!==row.semantic_consent_revision)return;
 const currentId=afterFollowup?"follow:"+(history.length-1):"answer:"+questionId+":"+subKey;
 const evidence=interviewEvidence(answers,history);
 const {liveDecisionGap}=await import("./interview-intelligence");
 const nextQuestion=deriveFor(row,answers).prompt;
 const {withUsageContext}=await import("./ai-usage");
 const result=await withUsageContext({engine:"ava",sessionId:row.id},()=>assessLiveDecision(evidence,currentId,[...answers.map(a=>a.presentedAsk),...history.map(f=>f.prompt)],undefined,decision=>
   (decision as {gap:unknown}).gap===null||!!liveDecisionGap(decision,evidence,current,history,currentId),nextQuestion));
 if(result.decision===null)return;
 const fresh=await loadRow(token);
 if(!fresh||!semanticAllowed(fresh)||fresh.semantic_consent_revision!==row.semantic_consent_revision||evidenceHash(await loadAnswers(fresh.id),asJson<Followup[]>(fresh.followups,[]))!==hash)return;
 return await saveLiveInterviewProposal(row.id,state?.revision??0,answers,history,current,result.decision,currentId,row.semantic_consent_revision,nextQuestion);
}

async function drainOriginalAnalysis(token:string,visitor:Visitor|string){
 const row=await loadRow(token);
 if(!row||!semanticAllowed(row)||!asVisitor(visitor).trusted)return;
 const answers=await loadAnswers(row.id),history=asJson<Followup[]>(row.followups,[]);
 for(const a of answers)if(!(a.questionId===10&&a.subKey===""))await enqueueAnalysis(row.id,a);
 if(pendingFor(await readInterviewState(row.id),answers,history))return;
 const work=await readAnalysisWork(row.id);
 // Bound work per HTTP turn; leave remaining items visible in the persistent ledger.
 let claimed=0;
 for(const w of work.filter(x=>x.state==="pending"||x.state==="running")){
   if(claimed>=2)return;
   const fresh=await loadRow(token);
   if(!fresh||!semanticAllowed(fresh))return;
   const currentAnswers=await loadAnswers(row.id),currentHistory=asJson<Followup[]>(fresh.followups,[]);
   if(pendingFor(await readInterviewState(row.id),currentAnswers,currentHistory))return;
   const a=currentAnswers.find(x=>x.questionId===w.question_id&&x.subKey===w.sub_key&&x.source!=="deferred"&&answerWorkKey(x)===w.evidence_key);
   const attempt=await claimAnalysis(row.id,w);
   if(attempt===null)continue;
   claimed++;
   if(!a){await finishAnalysis(row.id,w,attempt,"cancelled");continue;}
   try{
     const saved=await assessOriginalInterview(token,a.questionId,a.subKey,visitor);
     await finishAnalysis(row.id,w,attempt,saved?"complete":"unavailable");
   }catch{
     await finishAnalysis(row.id,w,attempt,"unavailable");
   }
   const view=await getSession(token);
   if(view?.interviewRevision!=null)return;
 }
}

export async function createRepeatInterview(id:string,label:string){
 const [parent]=await sql<{id:string;phase:string}>("select id,phase from sessions where id=$1",[id]);
 if(!parent||parent.phase!=="review")return null;
 const linkId=randomUUID(),code=randomBytes(18).toString("hex");
 const safeLabel=label.trim().slice(0,120)||"Repeat discovery interview";
 const inserted=await sql("insert into links(id,code,label,repeat_of_session_id) select $1,$2,$3,id from sessions where id=$4 and phase='review' returning id",[linkId,code,safeLabel,id]);
 return inserted.length?{id:linkId,code,label:safeLabel,path:"/i/"+code}:null;
}
