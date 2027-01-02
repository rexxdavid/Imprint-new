import {runtimeAvaConsentScopes} from "./ava-provider-consent";
import {resolveAIProvider,AIProviderError} from "./ai-provider";
import {withUsageContext,recordUsageWarning} from "./ai-usage";
import {takeRepairs} from "./repair-log";
import {currentOffers, rangeMatchesOffers} from "./product-range";
import { privateAvaText } from "./ava-privacy";
import {strategyEnabled} from "./strategy-store";
import * as store from "./ava-store";
import { randomUUID } from "node:crypto";
import { attachMaterial, MaterialError, MAX_MATERIAL_BYTES, parseMaterialFile, parseMaterials, type AvaMaterialFile } from "./ava-materials";
import { materialStatus } from "./ava-material-status";
import { normalizeStatus, proposeRoute } from "./status";
import { sql, transaction } from "./db";
import { json, sha256, type Visitor } from "./http";
import { allow } from "./limits";
import { setSemanticConsent } from "./sessions";
import { approvedClientRuntime, avaProviderKey } from "./ava-runtime";
import { clientBudget, clientProjection, clientStream, AVA_CLIENT_STREAM_SCOPE, AVA_AUDIO_SCOPE, AVA_STREAM_SCOPE, streamExercise, audioGranted, avaJobs as jobs, eligible, materialName, onlyMaterialFiles, qaEnabled, type Identity } from "./ava-gate";
import { paceInterview, topUpQuestions, spellingReview, initialMemory, supervise, retainUnverifiedAnswer, spokenChoices, ordinarySpeech, acceptSpoken, AvaSupervisorError, AVA_MODEL, MAX_AVA_ANSWER, type AvaMemory, type AvaMode } from "./ava-supervisor";
import { realtimeOpening, realtimeTurn, closeConversation } from "./ava-realtime";
import {reassessInterview, nextReviewQuestion, answerReviewQuestion} from "./ava-reassessment";
import { closingMemory, closingCorrections, saveClosingAnswers, savePendingSpellings } from "./ava-closing-review";
import { readSpellingHeader } from "./ava-spelling";
import { AUDIO_LIMIT_SECONDS, AVA_CLOSING_LINE, FINAL_ANSWER_GRACE_MS } from "./ava-voice-policy";

// Locks are only held for local checks and receipts. Never hold a connection across inference.
type Owner = Identity & { semantic_consent: boolean; semantic_consent_revision: number };
type Row = {
  revision: number; consent_revision: number | null; mode: AvaMode; audio: boolean; memory: AvaMemory;
  attempts: number; voice_attempts: number; lease: string | null; busy: boolean;
  spoken: Record<string, string>; expires_at: Date | null; audit: unknown;
};
type Snapshot = { owner: Owner; row: Row; ai?:Awaited<ReturnType<typeof runtimeAvaConsentScopes>> };
type Body = Record<string, unknown>;
export class Problem extends Error {
  constructor(readonly code: string, readonly status = 409) { super(code); }
}
export const bad = (code: string, status = 409): never => { throw new Problem(code, status); };
const day = 86400000;
export const cleared = () => process.env.IMPRINT_ENABLE_CLIENT_AI === "1" &&
  process.env.IMPRINT_REALTIME_SEMANTIC === "1" && process.env.IMPRINT_SEMANTIC_PROVIDER_CLEARED === "1" &&
  Boolean(avaProviderKey("text"));
const voiceAvailable = () => (qaEnabled() || approvedClientRuntime()) && cleared() && Boolean(avaProviderKey("voice"));
export const consented = ({owner,row,ai}: Snapshot) => owner.semantic_consent &&
  owner.semantic_consent_revision === row.consent_revision && !!ai && Array.isArray(row.audit) && row.audit.at(-1)?.providerScope===ai.providerScope;
const scopeOf = (s:Snapshot) => clientStream(s.owner) ? s.ai?.clientStreamScope :
  streamExercise(s.owner) ? s.ai?.streamScope : s.ai?.audioScope;
const streams = (owner:Owner) => streamExercise(owner) || clientStream(owner);
const voiceConsented = (s: Snapshot) => consented(s) && audioGranted(s.row.audio, s.row.audit,scopeOf(s));
// A follow-up exercise cannot buy the prior greeting again. Bound any
// individual hardware retry to a single attempt, including failures.
const remainingSlots = (s: Snapshot) => {
  if (s.owner.live_ava) return 0;
  const check = /^E441 fictional microphone resume (once )?[a-f0-9-]{36}$/i.exec(s.owner.link_label ?? "");
  return check ? (check[1] ? 1 : 2) : 0;
};
const followUpCheck = (s: Snapshot) => remainingSlots(s) > 0;
const micCheck = (s: Snapshot) => streamExercise(s.owner) || followUpCheck(s) || !s.owner.live_ava && /^E441 fictional microphone [a-f0-9-]+$/i.test(s.owner.link_label ?? "");
const effectiveMode = (s: Snapshot) => voiceConsented(s) && voiceAvailable() ? s.row.mode : "write";
// Preparing materials takes no interview time. A null expiry permits intake,
// but it never authorizes an answer until the session clock starts.
export const deadline = (row: Row) => row.expires_at?.getTime() ?? Infinity;
const wrapWindow = 120_000;
function hardDeadline(row: Row) {
  // Five minutes changes pacing. Never withdraw time to answer a question
  // already offered. The supervisor can still finish as soon as discovery ends.
  return deadline(row) + (row.memory.done ? 0 : wrapWindow);
}

const maxPcmBytes = AUDIO_LIMIT_SECONDS * 48_000;

// The receipt for a spoken question grants exactly one final answer. A
// cancellation, mode change or another reservation cannot recreate it.
function finalAnswerUntil(s:Snapshot, receipts:Awaited<ReturnType<typeof store.receiptsFor>>) {
  const {row,owner} = s;
  const prior = receipts.at(-1);
  if (!owner.live_ava || !row.expires_at || row.busy || row.lease || row.memory.done ||
      !row.memory.question || effectiveMode(s)!=="voice" || !prior ||
      prior.revision+1!==row.revision || !["opening","voice"].includes(prior.mode) ||
      !["complete","speech_drift","audio_interrupted"].includes(prior.outcome) || !prior.ended_at) return null;
  const end = hardDeadline(row);
  // Include playback of an already approved question if synthesis straddled
  // the deadline. Anchor the allowance to the receipt, never to page reload.
  const delivered = new Date(prior.ended_at).getTime();
  if (!Number.isFinite(delivered) || !(new Date(prior.started_at).getTime()<end)) return null;
  return new Date(Math.max(end,delivered)+FINAL_ANSWER_GRACE_MS);
}

export async function snapshot(token: string, lock = false, create = false): Promise<Snapshot> {
  const [owner] = await sql<Owner>(`select s.id,s.respondent_name,s.respondent_email,s.semantic_consent,
    s.semantic_consent_revision,l.label as link_label,${clientProjection} from sessions s join links l on s.link_id=l.id
    where resume_token_hash=$1 and s.phase='status' and l.repeat_of_session_id is null
    and not exists(select 1 from answers where session_id=s.id)` + (lock ? " for update of s" : ""), [sha256(token)]);
  if (!owner || !eligible(owner) || !await onlyMaterialFiles(owner.id)) return bad("unavailable",404);
  if (create) await store.ensureState(owner.id,initialMemory());
  const [row] = await sql<Row>(store.readState + (lock ? " for update" : ""),[owner.id]);
  const ai=await runtimeAvaConsentScopes();
  return { owner, ai, row: row ?? { revision:0, consent_revision:null, mode:"write", audio:false, memory:initialMemory(),
    attempts:0, voice_attempts:0, lease:null, busy:false, spoken:{}, expires_at:null, audit:[] } };
}

// The caller holds both session and interview locks. GET requests never
// create a brief. A completed correction, spelling review or reconsent
// produces a fresh reference in the same transaction as the Ava revision.
async function completedState(s:Snapshot){
  if(consented(s)&&s.row.memory.done&&s.row.memory.turns.length&&!s.row.lease&&!s.row.busy){
    const {saveFoundation}=await import("./shared-brief");
    await saveFoundation(sql,s.owner.id,s.row.memory,s.owner.semantic_consent_revision,s.row.revision);
  }
  return state(s);
}

// A later stage binds to the interview revision. A stale tab must never
// silently replace the evidence under a direction, name or identity.
async function reviewLocked(id:string){
  const rows=await sql("select 1 from discovery_assessment_groups where session_id=$1 and group_no=3 and evidence_key in ('strategy:v1:direction','naming:v1:studio','identity:v1:state','identity:v1:logo-review') limit 1",[id]);
  return !!rows.length;
}
export async function state(s: Snapshot) {
  const {owner,row} = s;
  const semantic = consented(s);
  const receipts = await store.receiptsFor(owner.id);
  return { aiProvider:s.ai?.provider,aiProviderLabel:s.ai?.providerLabel,aiModels:s.ai?.models,providerScope:s.ai?.providerScope,audioScope:scopeOf(s),reviewScope:s.ai?.reviewScope,...(semantic&&row.memory.done&&row.memory.turns.length&&!row.busy&&!row.lease&&strategyEnabled()?{strategyAvailable:true}:{}),revision:row.revision, liveInterview:owner.live_ava===true, mode:effectiveMode(s), voiceCheck:micCheck(s), streamExercise:streams(owner), followUpCheck:followUpCheck(s), checkSlots:remainingSlots(s),
    semantic, audio:voiceConsented(s), voiceAvailable:voiceAvailable(), busy:row.busy,
    memory:semantic && !row.busy && !row.lease ? closingMemory(row.memory) : row.memory,
    topUp:semantic && !row.busy && !row.lease ? topUpQuestions(row.memory) : [],
    ...(semantic && row.memory.done && !row.busy && !row.lease
      ? {reviewLocked:await reviewLocked(owner.id),reviewQuestion:nextReviewQuestion(row.memory),
         corrections:closingCorrections(row.memory)} : {}),
    topUpSaved:!!row.memory.topUp?.length,
    spoken:row.spoken, expiresAt:row.expires_at, hardEndsAt:row.expires_at ? new Date(hardDeadline(row)) : null,
    finalAnswerUntil:finalAnswerUntil(s,receipts), receipts };
}

const reviewClosed=(s:Snapshot)=>s.row.memory.done || (micCheck(s) && s.row.attempts >= (remainingSlots(s)||3));

const reviewActions=["editAnswer","reassess","clarify","spellings","topup","range"];
async function preferences(token: string, body: Body) {
  return transaction(async () => {
    const review=typeof body.action==="string"&&reviewActions.includes(body.action);
    const s = await snapshot(token,true,!review);
    const {owner,row} = s;
    if (body.revision !== row.revision) return bad("stale_revision");
    if(review&&consented(s)&&await reviewLocked(owner.id))return bad("review_locked");
    if(body.action==="editAnswer"||body.action==="reassess"||body.action==="clarify"){
      if(!consented(s))return bad("consent_required",403);
      if(row.busy||row.lease||!row.memory.done||!row.memory.turns.length)return bad("review_unavailable");
      const fields=body.action==="editAnswer"?["turn","answer"]:body.action==="clarify"?["field","answer"]:[];
      if(Object.keys(body).some(k=>!["action","revision",...fields].includes(k))||fields.some(k=>!Object.hasOwn(body,k)))
        return bad("invalid_review",400);
      if(body.action==="editAnswer"&&(!Number.isSafeInteger(body.turn)||typeof body.answer!=="string"))
        return bad("invalid_review",400);
      if(typeof body.answer==="string"&&privateAvaText(body.answer))return bad("private_answer",400);
      if(body.action==="reassess"&&row.memory.review?.checked)return completedState(s);
      const next=body.action==="clarify"?answerReviewQuestion(row.memory,body.field,body.answer):
        reassessInterview(row.memory,body.action==="editAnswer"?{turn:Number(body.turn),answer:String(body.answer)}:undefined);
      if(!next)return bad("invalid_review",400);
      await store.replaceIntake(owner.id,next);
      await sql("update sessions set updated_at=now() where id=$1",[owner.id]);
    } else if (body.action === "topup") {
      // A written correction uses the same lease and consent checks on every
      // revision, without reopening the voice clock or making a provider call.
      if (!consented(s)) return bad("consent_required",403);
      if (row.busy || row.lease || !row.memory.done) return bad("review_unavailable");
      if (Object.keys(body).some(k=>!["action","revision","answers","confirm"].includes(k)) ||
          body.confirm!==undefined && body.confirm!==true) return bad("invalid_topup",400);
      const topUp = saveClosingAnswers(row.memory,body.answers,body.confirm===true);
      if (!topUp?.length) return bad("invalid_topup",400);
      const next={...row.memory,topUp};
      // An offer correction always requires a fresh explicit selection.
      if(next.range && topUp.find(n=>n.field==="offer")?.answer!==row.memory.topUp?.find(n=>n.field==="offer")?.answer)
        delete next.range;
      await store.replaceIntake(owner.id,next);
      await sql("update sessions set updated_at=now() where id=$1",[owner.id]);
    } else if (body.action==="range") {
      if (!consented(s)) return bad("consent_required",403);
      if (row.busy || row.lease || !row.memory.done || !row.memory.turns.length) return bad("review_unavailable");
      if (body.confirm!==true || Object.keys(body).some(k=>!["action","revision","confirm","range"].includes(k)))
        return bad("invalid_range",400);
      const next={...row.memory};
      if (body.range===null && next.range) delete next.range;
      else if (rangeMatchesOffers(body.range,currentOffers(row.memory))) next.range=body.range;
      else return bad("invalid_range",400);
      await store.replaceIntake(owner.id,next);
      await sql("update sessions set updated_at=now() where id=$1",[owner.id]);
    } else if (body.action === "spellings") {
      if (!consented(s)) return bad("consent_required",403);
      if (row.busy || row.lease || !reviewClosed(s)) return bad("review_unavailable");
      const spellings = savePendingSpellings(row.memory,body.values);
      if (!spellings || Object.keys(body).some(k=>!["action","revision","values"].includes(k))) return bad("invalid_spelling",400);
      await store.replaceIntake(owner.id,{...row.memory,spellings});
      await sql("update sessions set updated_at=now() where id=$1",[owner.id]);
    } else if (body.action === "begin") {
      if (!consented(s) || !cleared()) return bad("consent_required",403);
      if (row.busy) return bad("busy");
      if (row.memory.done) return bad("session_closed");
      if (!row.expires_at) await store.beginClock(owner.id);
    } else if (body.action === "consent") {
      const {semantic,audio,prepare=false} = body;
      if (typeof semantic !== "boolean" || typeof audio !== "boolean" || typeof prepare !== "boolean" ||
          (!semantic && audio)) return bad("invalid_consent",400);
      // An explicit first-intake preference, never inferred from an empty upload
      // list, a fresh browser session or a privacy change on an existing draft.
      if (body.startingFromScratch!==undefined && typeof body.startingFromScratch!=="boolean")
        return bad("invalid_intake",400);
      const scratch=body.startingFromScratch===true;
      if (scratch && (!semantic || micCheck(s) || row.revision!==0 || row.expires_at || row.attempts ||
          row.memory.done || row.memory.turns.length || row.memory.materials || row.lease))
        return bad("intake_closed");
      if (prepare && micCheck(s)) return bad("materials_closed");
      if (semantic && body.providerScope!==s.ai?.providerScope) return bad("provider_consent_required",403);
      if (semantic) await resolveAIProvider("ava");
      if (audio && body.audioScope !== scopeOf(s)) return bad("audio_consent_required",403);
      if ((semantic && !cleared() && !consented(s)) || (audio && !voiceAvailable())) return bad("provider_disabled",403);
      // Use the existing epoch and invalidation path, including on withdrawal.
      closeConversation(owner.id);
      if (!await setSemanticConsent(token,semantic,"ava")) return bad("consent_disabled",403);
      const current = await snapshot(token);
      if (row.lease) {
        jobs.get(owner.id)?.abort();
        await store.endReceipt(owner.id,row.lease,"cancelled");
      }
      await store.setGrant(owner.id,semantic ? current.owner.semantic_consent_revision : null,
        audio,semantic,audio ? scopeOf(s)??null : null,prepare,s.ai?.providerScope);
      if (scratch) await store.replaceIntake(owner.id,initialMemory(undefined,undefined,true));
    } else {
      if (row.busy) return bad("busy");
      if (body.mode !== "write" && body.mode !== "voice") return bad("invalid_mode",400);
      if (body.mode === "voice" && (!voiceConsented(s) || !voiceAvailable())) return bad("audio_consent_required",403);
      closeConversation(owner.id);
      await store.changeMode(owner.id,body.mode);
    }
    return completedState(await snapshot(token));
  });
}

type Attempt = { token:string; session:string; id:string; revision:number; voice:boolean };
// One physical QA check in the original window, after 22 recorded voice attempts.
// Earlier labels are spent. Client and ordinary QA ceilings stay unchanged.
async function voiceSlots(s:Snapshot) {
  const {owner,row}=s;
  if (owner.live_ava || !streamExercise(owner) || row.attempts>=3) return 16;
  const prefix="E441 fictional microphone stream ";
  const before=owner.link_label===prefix+"c12bab37-31a5-4978-bc4c-32b88f93fb60" ? 22 : 0;
  if (!before) return 16;
  const rows=await sql("select 1 from request_limits where bucket='ava:voice' and hits=$1 "+
    "and window_start='2026-12-22 11:12:18.131600+00' and now()<window_start+interval '24 hours' for update",
    [before+row.voice_attempts]);
  if (rows.length!==1) return bad("spend_limit",429);
  return before+row.voice_attempts+1;
}
async function reserve(token:string, body:Body, voice:boolean, visitor: Visitor, submittedAt:number,recordedBytes=0) {
  const id = typeof body.id === "string" ? body.id.toLowerCase() : body.id;
  if (typeof id !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) return bad("request_id",400);
  return transaction(async () => {
    const s = await snapshot(token,true);
    const {owner,row} = s;
    if (!consented(s) || !cleared()) return bad("consent_required",403);
    if (voice && (!voiceConsented(s) || !voiceAvailable())) return bad("audio_consent_required",403);
    if (row.revision !== body.revision || row.busy) return bad(row.busy ? "busy" : "stale_revision");
    if (row.memory.done) return bad("session_closed");
    const finish = body.action === "finish";
    const intro = body.action === "opening";
    const streaming = voice && streams(owner);
    if (voice && !intro && streaming !== (body.stream===true)) return bad("audio_consent_required",403);
    if (intro && (!voice || row.memory.turns.length || !row.memory.question)) return bad("opening_closed");
    if (intro && row.attempts) {
      // Clients may explicitly restart failed openings. Never repeat a delivered
      // greeting, retry a QA exercise or reset any count or spending limit.
      const prior = await store.receiptsFor(owner.id);
      const openings = prior.filter(item => item.mode === "opening");
      if (!owner.live_ava || openings.length !== row.attempts ||
          openings.some(r=>["complete","reserved"].includes(r.outcome))) return bad("opening_closed");
    }
    if (micCheck(s)) {
      const records = await store.receiptsFor(owner.id);
      // Each typed answer replaces a voice slot. Failed requests count too.
      const resume = followUpCheck(s);
      const max = remainingSlots(s) || 3;
      if (finish || (resume && intro) || row.attempts >= max || records.length >= max ||
          records.some(r => r.outcome !== "complete" && !(streamExercise(owner) && r.outcome==="listening_cancelled")) ||
          (!resume && !intro && records[0]?.mode !== "opening")) return bad("spend_limit",429);
    }
    if (!row.expires_at) return bad("session_not_started");
    if (finish && !row.memory.turns.length) return bad("answer_required",400);
    if (!finish && effectiveMode(s) !== (voice ? "voice" : "write")) return bad("switch_mode");
    const hardEnd = hardDeadline(row);
    if (!finish && submittedAt >= hardEnd) {
      const until = voice && !intro ? finalAnswerUntil(s,await store.receiptsFor(owner.id)) : null;
      // Streaming opens at speech onset. A recorded utterance arrives only
      // after its final syllable, so also allow its bounded capture interval.
      const recordedMs = streaming ? 0 : recordedBytes/48;
      if (!until || submittedAt >= until.getTime() + recordedMs) return bad("time_limit");
    }
    if (row.lease) await store.endReceipt(owner.id,row.lease,"interrupted");
    if (!await store.beginReceipt(owner.id,id,row.revision,intro?"opening":voice?"voice":finish?"finish":"write")) return bad("duplicate");
    // Only isolated QA has a test allowance. Live attempts still get a receipt,
    // an exclusive lease and the shared provider budget check before transfer.
    if (!owner.live_ava && (row.attempts >= (finish ? 21 : 20) || (voice && row.voice_attempts>=12) ||
        !await allow("ava:visitor:"+visitor.id,64,day) || !await allow("ava:all",64,day) ||
        (voice && !await allow("ava:voice",await voiceSlots(s),day)))) return bad("spend_limit",429);
    await store.lease(owner.id,id,voice?"voice":"write");
    const attempt: Attempt = {token,session:owner.id,id,revision:row.revision,voice};
    const lastCheck=micCheck(s) && row.attempts+1 >= (remainingSlots(s)||3);
    const lastVoiceSlot=lastCheck || (!owner.live_ava && (row.voice_attempts+1>=12 || row.attempts+1>=20));
    return { attempt, memory:row.memory, streaming, finish, checkOnly:micCheck(s), softEnd:deadline(row), hardEnd, lastCheck, lastVoiceSlot };
  });
}

async function recheck(a:Attempt, lock=false) {
  const s = await snapshot(a.token,lock);
  if (s.owner.id!==a.session || !consented(s) || !cleared() || (a.voice && !voiceConsented(s)) ||
      !s.row.busy || s.row.lease!==a.id || s.row.revision!==a.revision) return bad("consent_changed",403);
  return s;
}

async function settle(a:Attempt, usage:unknown[], outcome:string, memory?:AvaMemory, spoken?:string) {
  return transaction(async () => {
    if (memory) {
      const current = await recheck(a,true);
      if (memory.done || reviewClosed(current)) {
        const spellings = spellingReview(memory);
        if (spellings.length) memory={...memory,spellings};
      }
    }
    if (!await store.releaseLease(a.session,a.id,memory,spoken)) return bad("cancelled");
    await store.endReceipt(a.session,a.id,outcome,usage);
    if (memory) {
      await sql("update sessions set updated_at=now() where id=$1",[a.session]);
      return completedState(await snapshot(a.token));
    }
  });
}

function sanitized(error:unknown): Problem {
  if (error instanceof Problem) return error;
  if (error instanceof MaterialError) return new Problem(error.code,error.status);
  if (error instanceof AvaSupervisorError) return new Problem(error.code,502);
  if(error instanceof AIProviderError)return new Problem(error.code,error.code==="ai_provider_key_missing"?503:502);
  if (error instanceof Error && /^(realtime_[a-z_]+|invalid_realtime_event)$/.test(error.message)) return new Problem(error.message,502);
  return new Problem("consultation_unavailable",503);
}

export async function bounded(request:Request, max:number) {
  const reader = request.body?.getReader();
  if (!reader) return bad("empty",400);
  const chunks:Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const {done,value} = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { await reader.cancel(); return bad("too_large",413); }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

function intakeOpen(s: Snapshot) {
  if (micCheck(s)) return bad("materials_closed");
  if (!consented(s) || !cleared()) return bad("consent_required", 403);
  if (s.row.busy) return bad("busy");
  if (s.row.memory.done || s.row.memory.turns.length) return bad("materials_closed");
  if (Date.now() >= deadline(s.row)) return bad("time_limit");
}

async function saveMaterials(token: string, visitor: Visitor, revision: unknown, context: unknown, file?: AvaMaterialFile) {
  return transaction(async () => {
    const s = await snapshot(token, true);
    const { owner, row } = s;
    intakeOpen(s);
    if (revision !== row.revision) return bad("stale_revision");
    const previous = row.memory.materials;
    const materials = file ? attachMaterial(previous, file) : parseMaterials(context, previous);
    if (file) {
      const bucket = visitor.trusted ? "file-upload:" + visitor.id : "file-upload:global";
      if (!await allow(bucket, visitor.trusted ? 40 : 20, 3600000)) return bad("upload_limit", 429);
      const id = randomUUID();
      await sql("insert into files (id,session_id,kind,asset_key,question_id,sub_key,filename,mime,data) " +
        "values ($1,$2,'asset',$3,null,$4,$5,$6,$7)", [id, owner.id, file.upload.kind, "ava-" + id.slice(0,16),
        materialName(materials.uploads.length - 1, file.upload), file.upload.type, file.bytes.toString("base64")]);
    }
    // Replacing notes can never replace a file, add a review or erase its provenance.
    // Preserve the existing consent audit and the attempt ledger.
    const memory = initialMemory(materials,undefined,row.memory.startingFromScratch);
    const status = normalizeStatus(materialStatus(materials));
    await sql("update sessions set brand_status=$2::jsonb,proposed_route=$3::jsonb,updated_at=now() where id=$1",
      [owner.id, JSON.stringify(status), JSON.stringify(proposeRoute(status))]);
    await store.replaceIntake(owner.id,memory);
    return state(await snapshot(token));
  });
}

// The private proxy is HTTP/1.1. One open response carries events back to the
// browser. Ordered finite POSTs feed that answer's one authenticated socket.
// No frame can create a reservation or select a different provider.
function microphone(a:Attempt, signal:AbortSignal, cancel:AbortController) {
  let sequence=0, total=0, ended=false, wake:(()=>void)|undefined;
  const queue:Buffer[]=[];
  let started=0;
  // Production checks the live meter before "ready". Starting the six-second
  // packet watchdog before that check can cancel a valid eight-second lookup.
  let watchdog:ReturnType<typeof setTimeout>|undefined;
  function close() {
    ended=true;
    clearTimeout(watchdog);
    for (const b of queue.splice(0)) b.fill(0);
    wake?.();
    wake=undefined;
  }
  signal.addEventListener("abort",close,{once:true});
  return {
    id:a.id, revision:a.revision, close,
    arm() {
      signal.throwIfAborted();
      started=Date.now();
      watchdog=setTimeout(()=>cancel.abort(),6000);
    },
    push(seq:number,data:Buffer) {
      if (ended) { data.fill(0); return false; }
      const now=Date.now();
      if (signal.aborted || now-started>AUDIO_LIMIT_SECONDS*1000+6000 || seq!==sequence ||
          data.length<960 || data.length%480 || total+data.length>maxPcmBytes || queue.length>=80 ||
          total+data.length > (now-started+8000)*48) {
        data.fill(0); cancel.abort(); return bad("invalid_frame",409);
      }
      sequence++;
      total+=data.length;
      queue.push(data);
      clearTimeout(watchdog);
      watchdog=setTimeout(()=>cancel.abort(),5000);
      wake?.();
      wake=undefined;
      return true;
    },
    async *read() {
      while (!ended) {
        if (!queue.length) await new Promise<void>(resolve=>{wake=resolve;});
        if (ended) break;
        const b=queue.shift()!;
        try {
          await recheck(a);
          if (!ended && !signal.aborted) yield b;
        } finally { b.fill(0); }
      }
      signal.throwIfAborted();
    }
  };
}
const feeds=new Map<string,ReturnType<typeof microphone>>();

export async function handleAva(request:Request, token:string, visitor:Visitor, voice:boolean, material=false) {
  // Use server receipt time, never a client timestamp. An audio request that
  // arrived in time remains eligible while its bytes and transcription arrive.
  const submittedAt = Date.now();
  try {
    if (!qaEnabled() && !approvedClientRuntime()) return bad("unavailable",404);
    const frame = request.headers.get("x-ava-stream");
    if (frame!==null && !voice) return bad("unavailable",404);
    if (!voice && request.headers.has("x-ava-terms")) return bad("invalid_spelling",400);
    if (request.method==="GET" && !voice && !material) {
      // Read the epoch, lease, transcript and receipts at one consistent revision.
      const current = await transaction(async () => state(await snapshot(token,true)));
      return json({state:current});
    }
    if (request.method!=="POST") return bad("method",405);
    const contentType = request.headers.get("content-type")?.split(";")[0];
    if (material) {
      if (contentType !== "multipart/form-data") return bad("format", 415);
      intakeOpen(await snapshot(token));
      // Bound the entire request before allowing the multipart parser to allocate.
      // Recheck consent, revision and lease under lock after reading the bytes.
      const data = await bounded(request, MAX_MATERIAL_BYTES + 16384);
      let form: FormData;
      try {
        form = await new Response(new Uint8Array(data), {
          headers: { "content-type": request.headers.get("content-type")! },
        }).formData();
      } catch { return bad("invalid_material", 400); }
      const file = await parseMaterialFile(form);
      return json({ state: await saveMaterials(token, visitor, file.revision, null, file) });
    }
    let audio:Uint8Array|undefined;
    let recognitionTerms: string[] | undefined;
    let body:Body;
    if (voice) {
      if (contentType!=="application/octet-stream") return bad("format",415);
      const s = await snapshot(token);
      if (!voiceConsented(s) || !voiceAvailable()) return bad("audio_consent_required",403);
      if (!s.row.expires_at) return bad("session_not_started");
      const version = request.headers.get("x-ava-revision");
      if (!version || !/^\d+$/.test(version)) return bad("revision",400);
      body = {action:"answer",revision:Number(version),id:request.headers.get("x-ava-id")};
      if (streams(s.owner) !== (frame!==null)) return bad("audio_consent_required",403);
      if (frame!==null) {
        if (frame!=="open") {
          if (!/^(0|[1-9][0-9]{0,3})$/.test(frame) || request.headers.has("x-ava-terms")) return bad("invalid_frame",400);
          const entry=feeds.get(s.owner.id);
          if (!entry || entry.id!==body.id || entry.revision!==body.revision ||
              s.row.lease!==entry.id || s.row.revision!==entry.revision || !s.row.busy ||
              effectiveMode(s)!=="voice") return bad("stale_revision");
          const bytes=await bounded(request,48000);
          return json({listening:entry.push(Number(frame),bytes)});
        }
        if (request.body && (await bounded(request,1)).length) return bad("invalid_frame",400);
        body.stream=true;
      } else {
        audio = await bounded(request,maxPcmBytes);
        if (audio.length<12000 || audio.length%2) return bad("audio_length",400);
      }
      const names = readSpellingHeader(request.headers.get("x-ava-terms"));
      if (names === null) return bad("invalid_spelling",400);
      if (names.length) recognitionTerms = names;
    } else {
      if (contentType!=="application/json") return bad("format",415);
      const bytes = await bounded(request,16384);
      try { body = JSON.parse(bytes.toString("utf8")); } catch { return bad("json",400); }
      if (!body || !Number.isSafeInteger(body.revision)) return bad("revision",400);
      if (body.action === "materials") {
        return json({ state: await saveMaterials(token, visitor, body.revision, body.context) });
      }
      if (bytes.length > 8192 && body.action!=="topup" && body.action!=="range") return bad("too_large",413);
      if (typeof body.action==="string" && reviewActions.includes(body.action) || body.action==="mode" || body.action==="consent" || body.action==="begin") {
        return json({state:await preferences(token,body)});
      }
      if (body.action === "opening") {
        if (Object.keys(body).some(k => !["action","revision","id"].includes(k))) return bad("invalid_opening",400);
        const {attempt:a,memory,hardEnd,streaming} = await reserve(token,body,true,visitor,submittedAt);
        const cancel = new AbortController();
        const signal = AbortSignal.any([request.signal,cancel.signal,AbortSignal.timeout(75000)]);
        jobs.set(a.session,cancel);
        const usage:unknown[] = [];
        try {
          if (!await clientBudget()) return bad("spend_limit",429);
          const prefix = "Welcome to IMPRINT. I’m Ava, your brand strategist. ";
          const script = memory.question.startsWith(prefix) ? memory.question : prefix + memory.question;
          const gate = async (issued=false) => {
            const fresh = await recheck(a);
            signal.throwIfAborted();
            if (effectiveMode(fresh) !== "voice" || (!issued && Date.now() >= hardEnd)) return bad("opening_closed");
          };
          await gate();
          closeConversation(a.session);
          const result = await withUsageContext({engine:"ava",sessionId:a.session,runId:a.id},()=>realtimeOpening(script,signal,gate,{session:a.session,revision:a.revision,streaming}));
          usage.push(result.usage);
          await gate(true);
          if (!result.usage.matchedScript || !result.pcm) return bad("speech_drift",502);
          const saved = await settle(a,usage,"complete",memory,result.reply);
          if (!saved) return bad("opening_closed");
          return json({state:saved,pcm:result.pcm});
        } catch (error) {
          closeConversation(a.session);
          const problem = sanitized(error);
          await settle(a,usage,problem.code).catch(()=>undefined);
          throw problem;
        } finally {
          cancel.abort();
          if (jobs.get(a.session)===cancel) jobs.delete(a.session);
        }
      }
      if (body.action==="finish") {
        if (body.text && body.text!=="") return bad("finish_separately",400);
      } else if (body.action!=="answer" || typeof body.text!=="string" || !body.text.trim() ||
          body.text.length>MAX_AVA_ANSWER) return bad("invalid_answer",400);
      // No attempt, lease, user content or provider transfer for a rejected draft.
      else if (privateAvaText(body.text)) return bad("private_answer",400);
    }

    const {attempt:a,memory,finish,checkOnly,softEnd,hardEnd,lastCheck,lastVoiceSlot,streaming} = await reserve(token,body,voice,visitor,submittedAt,audio?.length);
    const cancel = new AbortController();
    const signal = AbortSignal.any([request.signal,cancel.signal,AbortSignal.timeout(streaming ? AUDIO_LIMIT_SECONDS*1000+50_000 : 75000)]);
    jobs.set(a.session,cancel);
    const usage:unknown[] = [];
    const feed=streaming ? microphone(a,signal,cancel) : undefined;
    const execute = async (send:(data:Body)=>void) => {
      let next:AvaMemory | undefined;
      let reply:string|undefined;
      let supervisorFailure: AvaSupervisorError | undefined;
      let outcome = "complete";
      let detected=false;
      let assessment: Promise<string> | undefined;
      try {
        if (!await clientBudget()) return bad("spend_limit",429);
        const evaluate = async (answer:string,direct=false) => {
          await recheck(a);
          try {
            const now = Date.now();
            next = await withUsageContext({engine:"ava",sessionId:a.session,runId:a.id},async()=>{
              const assessed=await supervise(memory,answer,voice?"voice":"write",finish || now >= hardEnd,signal,
                now >= softEnd - wrapWindow,now >= softEnd,direct,true);
              for (const repair of takeRepairs()) await recordUsageWarning({step:repair.step,provider:"local",model:"ava-repair",errorCode:"repaired_output"});
              return assessed;
            });
          } catch (error) {
            if (!(error instanceof AvaSupervisorError)) throw error;
            // Keep the client's own words independently from the model's claims.
            // Retention requires a valid usage receipt and a current consent epoch.
            next = !signal.aborted ? retainUnverifiedAnswer(memory,answer,voice?"voice":"write",error,
              finish || Date.now() >= hardEnd, Date.now() >= softEnd) : undefined;
            if (!next) {
              supervisorFailure = error;
              throw error;
            }
          }
          // Locally handled requests to clarify or repeat add no model usage.
          usage.push(...next.usage.slice(memory.usage.length));
          await recheck(a);
          // Include provider and consent-check latency before offering a
          // question. Only the isolated microphone exercise may speculate.
          if (!checkOnly && !direct) next=paceInterview(next,hardEnd-Date.now());
          return next.done ? AVA_CLOSING_LINE : next.question;
        };
        if (audio || feed) {
          await recheck(a);
          // A continuous reply must reflect the actual request, including a change
          // of topic or a request to rephrase. Wait for assessment before speech
          // so a speculative question cannot override it or require a second call.
          const options = checkOnly && !streaming && Date.now()<softEnd-wrapWindow ? spokenChoices(memory) : [];
          if (feed) {
            feed.arm();
            feeds.set(a.session,feed);
            send({type:"ready"});
          }
          const result = await withUsageContext({engine:"ava",sessionId:a.session,runId:a.id},()=>realtimeTurn({audio:feed ? feed.read() : audio!,signal,recognitionTerms,endAfterReply:lastVoiceSlot,
            previousQuestion:streaming ? memory.question : undefined,
            binding: {session:a.session,revision:a.revision,streaming},
            onDetection:feed ? state=>{
              if (state==="stopped") feed.close();
              else detected=true;
              send({type:state});
            } : undefined,
            direct: options.length ? {questions:options.map(q=>q.question),allow:t=>ordinarySpeech(memory,t)} : undefined,
            beforeTransfer: async () => {
              await recheck(a); signal.throwIfAborted();
            },
            onDelivered: lastCheck || request.headers.get("x-ava-local")!=="1" ? undefined : async () => {
              const checked = await recheck(a);
              if (!signal.aborted && effectiveMode(checked)==="voice" &&
                  (checked.owner.live_ava || (checked.row.voice_attempts<12 && checked.row.attempts<20)) && Date.now()<hardEnd && !next?.done)
                send({type:"delivered",revision:a.revision+1});
            },
            onInterrupted: receipt => { usage.push(receipt); },
            supervise: async (transcript,direct) => {
              if (privateAvaText(transcript)) return bad("realtime_private_answer",400);
              send({type:"heard",transcript});
              assessment=evaluate(transcript,direct);
              return assessment;
            },
            onAudio: data => send({type:"audio",data}),
            onText: delta => send({type:"text",delta}),
          }));
          if (privateAvaText(result.reply)) return bad("realtime_unapproved_line",502);
          reply = result.usage.matchedScript ? result.reply : undefined;
          usage.push(result.usage);
          if (!result.usage.matchedScript) outcome = "speech_drift";
          if (result.usage.directSpeech) {
            const picked=options.find(q=>q.question===reply);
            if (!next || !picked || !acceptSpoken(next,picked)) outcome="speech_drift";
          }
          if (lastCheck || outcome!=="complete" || (next as AvaMemory|undefined)?.done) closeConversation(a.session);
        } else await evaluate(typeof body.text==="string" ? body.text : "");
        signal.throwIfAborted();
        if (!next) return bad("missing_assessment",502);
        return await settle(a,usage,outcome,next,reply);
      } catch (error) {
        closeConversation(a.session);
        // A dropped socket must not lose the concurrent assessment's receipt.
        if (assessment) await (assessment as Promise<string>).catch(()=>{});
        if (supervisorFailure?.usage) usage.push(supervisorFailure.usage);
        const problem = sanitized(supervisorFailure ?? error);
        // An approved transcript is still a successful answer if narration
        // fails. Return the saved revision so the device can read it locally
        // without a retry, a second inference or a misleading interruption.
        if (next && voice && !reply) {
          const saved = await settle(a,usage,"audio_interrupted",next).catch(()=>undefined);
          if (saved) return saved;
        }
        const cancelled=feed && !detected && !assessment && signal.aborted;
        await settle(a,usage,cancelled ? "listening_cancelled" : problem.code).catch(()=>undefined);
        throw problem;
      } finally {
        if (feed && feeds.get(a.session)===feed) feeds.delete(a.session);
        cancel.abort();
        if (jobs.get(a.session)===cancel) jobs.delete(a.session);
      }
    };
    if (!voice) return json({state:await execute(()=>{})});
    const stream = new ReadableStream({
      start(controller) {
        const emit = (data:Body) => {
          if (!cancel.signal.aborted || data.type==="done" || data.type==="error") {
            try { controller.enqueue(new TextEncoder().encode(JSON.stringify(data)+"\n")); }
            catch { cancel.abort(); }
          }
        };
        void execute(emit).then(state=>emit({type:"done",state}),error=>emit({type:"error",code:sanitized(error).code}))
          .finally(()=>{ try { controller.close(); } catch { /* browser left */ } });
      },
      cancel(){ cancel.abort(); },
    });
    return new Response(stream,{headers:{"Content-Type":"application/x-ndjson","Cache-Control":"no-store, no-transform","X-Accel-Buffering":"no"}});
  } catch (error) {
    const p = sanitized(error);
    return json({error:p.code},p.status);
  }
}
