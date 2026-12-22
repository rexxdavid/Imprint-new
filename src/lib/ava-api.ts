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
import { clientBudget, clientProjection, AVA_AUDIO_SCOPE, audioGranted, avaJobs as jobs, eligible, materialName, onlyMaterialFiles, qaEnabled, type Identity } from "./ava-gate";
import { initialMemory, supervise, retainUnassessed, spokenChoices, ordinarySpeech, acceptSpoken, hasImportantGap, hasMeaningfulAnswer, AvaSupervisorError, AVA_MODEL, MAX_AVA_ANSWER, type AvaMemory, type AvaMode } from "./ava-supervisor";
import { realtimeOpening, realtimeTurn, closeConversation } from "./ava-realtime";
import { readSpellingHeader } from "./ava-spelling";

// Locks are only held for local checks and receipts. Never hold a connection across inference.
type Owner = Identity & { semantic_consent: boolean; semantic_consent_revision: number };
type Row = {
  revision: number; consent_revision: number | null; mode: AvaMode; audio: boolean; memory: AvaMemory;
  attempts: number; voice_attempts: number; lease: string | null; busy: boolean;
  spoken: Record<string, string>; expires_at: Date | null; audit: unknown;
};
type Snapshot = { owner: Owner; row: Row };
type Body = Record<string, unknown>;
export class Problem extends Error {
  constructor(readonly code: string, readonly status = 409) { super(code); }
}
export const bad = (code: string, status = 409): never => { throw new Problem(code, status); };
const day = 86400000;
export const cleared = () => process.env.IMPRINT_ENABLE_CLIENT_AI === "1" &&
  process.env.IMPRINT_REALTIME_SEMANTIC === "1" && process.env.IMPRINT_SEMANTIC_PROVIDER_CLEARED === "1" &&
  process.env.IMPRINT_OPENROUTER_MODELS?.trim() === AVA_MODEL &&
  process.env.IMPRINT_OPENROUTER_RETENTION === "approved_safety_retention" &&
  Boolean(avaProviderKey("text"));
const voiceAvailable = () => (qaEnabled() || approvedClientRuntime()) && cleared() && Boolean(avaProviderKey("voice"));
export const consented = ({owner,row}: Snapshot) => owner.semantic_consent &&
  owner.semantic_consent_revision === row.consent_revision;
const voiceConsented = (s: Snapshot) => consented(s) && audioGranted(s.row.audio, s.row.audit);
// A follow-up exercise cannot buy the prior greeting again. Bound any
// individual hardware retry to a single attempt, including failures.
const remainingSlots = (s: Snapshot) => {
  if (s.owner.live_ava) return 0;
  const check = /^E441 fictional microphone resume (once )?[a-f0-9-]{36}$/i.exec(s.owner.link_label ?? "");
  return check ? (check[1] ? 1 : 2) : 0;
};
const followUpCheck = (s: Snapshot) => remainingSlots(s) > 0;
const micCheck = (s: Snapshot) => followUpCheck(s) || !s.owner.live_ava && /^E441 fictional microphone [a-f0-9-]+$/i.test(s.owner.link_label ?? "");
const effectiveMode = (s: Snapshot) => voiceConsented(s) && voiceAvailable() ? s.row.mode : "write";
// Preparing materials takes no interview time. A null expiry permits intake,
// but it never authorizes an answer until the session clock starts.
export const deadline = (row: Row) => row.expires_at?.getTime() ?? Infinity;
const wrapWindow = 120_000;
function hardDeadline(row: Row) {
  const { memory } = row;
  const extend = !memory.done && (!hasMeaningfulAnswer(memory) || hasImportantGap(memory));
  return deadline(row) + (extend ? wrapWindow : 0);
}

export async function snapshot(token: string, lock = false, create = false): Promise<Snapshot> {
  const [owner] = await sql<Owner>(`select s.id,s.respondent_name,s.respondent_email,s.semantic_consent,
    s.semantic_consent_revision,l.label as link_label,${clientProjection} from sessions s join links l on s.link_id=l.id
    where resume_token_hash=$1 and s.phase='status' and l.repeat_of_session_id is null
    and not exists(select 1 from answers where session_id=s.id)` + (lock ? " for update of s" : ""), [sha256(token)]);
  if (!owner || !eligible(owner) || !await onlyMaterialFiles(owner.id)) return bad("unavailable",404);
  if (create) await store.ensureState(owner.id,initialMemory());
  const [row] = await sql<Row>(store.readState + (lock ? " for update" : ""),[owner.id]);
  return { owner, row: row ?? { revision:0, consent_revision:null, mode:"write", audio:false, memory:initialMemory(),
    attempts:0, voice_attempts:0, lease:null, busy:false, spoken:{}, expires_at:null, audit:[] } };
}

export async function state(s: Snapshot) {
  const {owner,row} = s;
  const semantic = consented(s);
  const receipts = await store.receiptsFor(owner.id);
  return { revision:row.revision, mode:effectiveMode(s), voiceCheck:micCheck(s), followUpCheck:followUpCheck(s), checkSlots:remainingSlots(s),
    semantic, audio:voiceConsented(s), voiceAvailable:voiceAvailable(), busy:row.busy, memory:row.memory,
    spoken:row.spoken, expiresAt:row.expires_at, hardEndsAt:row.expires_at ? new Date(hardDeadline(row)) : null, receipts };
}

async function preferences(token: string, body: Body) {
  return transaction(async () => {
    const s = await snapshot(token,true,true);
    const {owner,row} = s;
    if (body.revision !== row.revision) return bad("stale_revision");
    if (body.action === "begin") {
      if (!consented(s) || !cleared()) return bad("consent_required",403);
      if (row.busy) return bad("busy");
      if (row.memory.done) return bad("session_closed");
      if (!row.expires_at) await store.beginClock(owner.id);
    } else if (body.action === "consent") {
      const {semantic,audio,prepare=false} = body;
      if (typeof semantic !== "boolean" || typeof audio !== "boolean" || typeof prepare !== "boolean" ||
          (!semantic && audio)) return bad("invalid_consent",400);
      if (prepare && micCheck(s)) return bad("materials_closed");
      if (audio && body.audioScope !== AVA_AUDIO_SCOPE) return bad("audio_consent_required",403);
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
        audio,semantic,audio ? AVA_AUDIO_SCOPE : null,prepare);
    } else {
      if (row.busy) return bad("busy");
      if (body.mode !== "write" && body.mode !== "voice") return bad("invalid_mode",400);
      if (body.mode === "voice" && (!voiceConsented(s) || !voiceAvailable())) return bad("audio_consent_required",403);
      closeConversation(owner.id);
      await store.changeMode(owner.id,body.mode);
    }
    return state(await snapshot(token));
  });
}

type Attempt = { token:string; session:string; id:string; revision:number; voice:boolean };
async function reserve(token:string, body:Body, voice:boolean, visitor: Visitor, submittedAt:number) {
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
    if (intro && (!voice || row.memory.turns.length || !row.memory.question)) return bad("opening_closed");
    if (intro && row.attempts) {
      // A client may explicitly restart a failed opening once. Never repeat a delivered
      // greeting, retry a QA exercise or reset any count or spending limit.
      const prior = await store.receiptsFor(owner.id);
      const openings = prior.filter(item => item.mode === "opening");
      if (!owner.live_ava || row.attempts !== 1 || openings.length !== 1 ||
          ["complete","reserved"].includes(openings[0].outcome)) return bad("opening_closed");
    }
    if (micCheck(s)) {
      const records = await store.receiptsFor(owner.id);
      // Each typed answer replaces a voice slot. Failed requests count too.
      const resume = followUpCheck(s);
      const max = remainingSlots(s) || 3;
      if (finish || (resume && intro) || row.attempts >= max || records.length >= max ||
          records.some(r => r.outcome !== "complete") ||
          (!resume && !intro && records[0]?.mode !== "opening")) return bad("spend_limit",429);
    }
    if (!row.expires_at) return bad("session_not_started");
    if (finish && !row.memory.turns.length) return bad("answer_required",400);
    if (!finish && effectiveMode(s) !== (voice ? "voice" : "write")) return bad("switch_mode");
    const hardEnd = hardDeadline(row);
    if (!finish && submittedAt >= hardEnd) return bad("time_limit");
    if (row.lease) await store.endReceipt(owner.id,row.lease,"interrupted");
    if (!await store.beginReceipt(owner.id,id,row.revision,intro?"opening":voice?"voice":finish?"finish":"write")) return bad("duplicate");
    // Attempts include failed and disconnected calls. The last slot is only for a summary.
    if (row.attempts >= (finish ? 21 : 20) || (voice && row.voice_attempts>=12) ||
        !await allow("ava:visitor:"+visitor.id,64,day) || !await allow("ava:all",64,day) ||
        (voice && !await allow("ava:voice",16,day))) return bad("spend_limit",429);
    await store.lease(owner.id,id,voice?"voice":"write");
    const attempt: Attempt = {token,session:owner.id,id,revision:row.revision,voice};
    const lastCheck=micCheck(s) && row.attempts+1 >= (remainingSlots(s)||3);
    return { attempt, memory:row.memory, finish, softEnd:deadline(row), hardEnd, lastCheck };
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
    if (memory) await recheck(a,true);
    if (!await store.releaseLease(a.session,a.id,memory,spoken)) return bad("cancelled");
    await store.endReceipt(a.session,a.id,outcome,usage);
    if (memory) {
      await sql("update sessions set updated_at=now() where id=$1",[a.session]);
      return state(await snapshot(a.token));
    }
  });
}

function sanitized(error:unknown): Problem {
  if (error instanceof Problem) return error;
  if (error instanceof MaterialError) return new Problem(error.code,error.status);
  if (error instanceof AvaSupervisorError) return new Problem(error.code,502);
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
    const memory = initialMemory(materials);
    const status = normalizeStatus(materialStatus(materials));
    await sql("update sessions set brand_status=$2::jsonb,proposed_route=$3::jsonb,updated_at=now() where id=$1",
      [owner.id, JSON.stringify(status), JSON.stringify(proposeRoute(status))]);
    await store.replaceIntake(owner.id,memory);
    return state(await snapshot(token));
  });
}

export async function handleAva(request:Request, token:string, visitor:Visitor, voice:boolean, material=false) {
  // Use server receipt time, never a client timestamp. An audio request that
  // arrived in time remains eligible while its bytes and transcription arrive.
  const submittedAt = Date.now();
  try {
    if (!qaEnabled() && !approvedClientRuntime()) return bad("unavailable",404);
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
      audio = await bounded(request,1200000);
      if (audio.length<12000 || audio.length%2) return bad("audio_length",400);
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
      if (bytes.length > 8192) return bad("too_large",413);
      if (body.action==="mode" || body.action==="consent" || body.action==="begin") {
        return json({state:await preferences(token,body)});
      }
      if (body.action === "opening") {
        if (Object.keys(body).some(k => !["action","revision","id"].includes(k))) return bad("invalid_opening",400);
        const {attempt:a,memory,hardEnd} = await reserve(token,body,true,visitor,submittedAt);
        const cancel = new AbortController();
        const signal = AbortSignal.any([request.signal,cancel.signal,AbortSignal.timeout(75000)]);
        jobs.set(a.session,cancel);
        const usage:unknown[] = [];
        try {
          if (!await clientBudget()) return bad("spend_limit",429);
          const prefix = "Welcome to IMPRINT. I’m Ava, your brand strategist. ";
          const script = memory.question.startsWith(prefix) ? memory.question : prefix + memory.question;
          const gate = async () => {
            const fresh = await recheck(a);
            signal.throwIfAborted();
            if (effectiveMode(fresh) !== "voice" || Date.now() >= hardEnd) return bad("opening_closed");
          };
          await gate();
          closeConversation(a.session);
          const result = await realtimeOpening(script,signal,gate,{session:a.session,revision:a.revision});
          usage.push(result.usage);
          await gate();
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
    }

    const {attempt:a,memory,finish,softEnd,hardEnd,lastCheck} = await reserve(token,body,voice,visitor,submittedAt);
    const cancel = new AbortController();
    const signal = AbortSignal.any([request.signal,cancel.signal,AbortSignal.timeout(75000)]);
    jobs.set(a.session,cancel);
    const usage:unknown[] = [];
    const execute = async (send:(data:Body)=>void) => {
      let next:AvaMemory | undefined;
      let reply:string|undefined;
      let supervisorFailure: AvaSupervisorError | undefined;
      let outcome = "complete";
      let assessment: Promise<string> | undefined;
      try {
        if (!await clientBudget()) return bad("spend_limit",429);
        const evaluate = async (answer:string,direct=false) => {
          await recheck(a);
          try {
            const now = Date.now();
            next = await supervise(memory,answer,voice?"voice":"write",finish || now >= hardEnd,signal,
              now >= softEnd - wrapWindow,now >= softEnd,direct);
          } catch (error) {
            if (error instanceof AvaSupervisorError) {
              supervisorFailure = error;
              // Only a directly spoken question has a separate, server-approved
              // source. Defer recovery until the complete voice receipt is verified.
              if (direct && error.code==="invalid_assessment" && error.usage?.formatIssue &&
                  !signal.aborted && Date.now()<softEnd-wrapWindow) return "";
            }
            throw error;
          }
          usage.push(next.usage.at(-1));
          await recheck(a);
          return next.question || "Thank you for sharing this with me. Your draft is ready to review together.";
        };
        if (audio) {
          await recheck(a);
          const options = Date.now()<softEnd-wrapWindow ? spokenChoices(memory) : [];
          const result = await realtimeTurn({audio,signal,recognitionTerms,endAfterReply:lastCheck,
            binding: {session:a.session,revision:a.revision},
            direct: options.length ? {questions:options.map(q=>q.question),allow:t=>ordinarySpeech(memory,t)} : undefined,
            beforeTransfer: async () => { await recheck(a); signal.throwIfAborted(); },
            onDelivered: lastCheck || request.headers.get("x-ava-local")!=="1" ? undefined : async () => {
              const checked = await recheck(a);
              if (!signal.aborted && effectiveMode(checked)==="voice" && checked.row.voice_attempts<12 &&
                  checked.row.attempts<20 && Date.now()<softEnd && !next?.done)
                send({type:"delivered",revision:a.revision+1});
            },
            onInterrupted: receipt => { usage.push(receipt); },
            supervise: async (transcript,direct) => {
              send({type:"heard",transcript});
              assessment=evaluate(transcript,direct);
              return assessment;
            },
            onAudio: data => send({type:"audio",data}),
            onText: delta => send({type:"text",delta}),
          });
          reply = result.reply;
          const failure=supervisorFailure as AvaSupervisorError|undefined;
          if (failure) {
            signal.throwIfAborted();
            const saved=result.usage.directSpeech && result.usage.matchedScript &&
              Date.now()<softEnd-wrapWindow && retainUnassessed(memory,result.transcript,reply,failure);
            if (!saved) { usage.push(result.usage); throw failure; }
            await recheck(a);
            next=saved;
            usage.push(failure.usage);
            supervisorFailure=undefined;
          }
          usage.push(result.usage);
          if (!result.usage.matchedScript) outcome = "speech_drift";
          if (result.usage.directSpeech && !failure) {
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
        // A validated turn still belongs to the founder if the voice output
        // disconnects. Recovery shows the saved text and flags the failed audio.
        if (next && voice && !reply) {
          const saved = await settle(a,usage,"audio_interrupted",next).catch(()=>undefined);
          if (saved) throw problem;
        }
        await settle(a,usage,problem.code).catch(()=>undefined);
        throw problem;
      } finally {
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
