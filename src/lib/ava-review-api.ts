import { randomUUID } from "node:crypto";
import { sql, transaction } from "./db";
import { json, type Visitor } from "./http";
import { allow } from "./limits";
import { avaJobs, qaEnabled, storedMaterial } from "./ava-gate";
import { bad, bounded, cleared, consented, deadline, Problem, snapshot, state } from "./ava-api";
import { initialMemory, type AvaUsage } from "./ava-supervisor";
import { materialEvidence } from "./ava-materials";
import { AvaVisionError, reviewAsset } from "./ava-vision";

const scope = "openrouter-file-v1";
type Review = Awaited<ReturnType<typeof reviewAsset>>;
type Selection = { index:number; revision:number };
type Reservation = Selection & { id:string; session:string; fileId:string; epoch:number };

async function intent(request: Request): Promise<Selection> {
  if (request.method !== "POST") return bad("method",405);
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return bad("format",415);
  const bytes = await bounded(request,1024);
  let body;
  try { body = JSON.parse(bytes.toString("utf8")); }
  catch { return bad("invalid_review",400); }
  if (body?.reviewConsent !== scope) return bad("file_consent_required",403);
  if (!Number.isSafeInteger(body.revision) || body.revision < 0 || !Number.isSafeInteger(body.index) ||
      body.index < 0 || body.index >= 3 ||
      Object.keys(body).some(k => !["revision","index","reviewConsent"].includes(k))) return bad("invalid_review",400);
  return { index:body.index, revision:body.revision };
}

// No client-supplied filename, source URL, file bytes or arbitrary file identifier.
// Serialise the one-time grant against the session, including failed attempts.
async function reserve(token:string, selected:Selection, visitor:Visitor): Promise<Reservation> {
  return transaction(async () => {
    const s = await snapshot(token,true);
    const { row, owner } = s;
    if (!consented(s) || !cleared()) return bad("consent_required",403);
    if (row.busy || row.revision !== selected.revision) return bad(row.busy ? "busy" : "stale_revision");
    if (row.memory.done || row.attempts || row.memory.turns.length) return bad("intake_closed");
    if (Date.now() >= deadline(row)) return bad("time_limit");
    const slot = "file:" + selected.index;
    if ((await sql("select 1 from ava_receipts where session_id=$1 and mode=$2 limit 1",[owner.id,slot])).length)
      return bad("review_attempted");
    const file = await storedMaterial(owner.id,selected.index,row.memory.materials);
    if (!file) return bad("unavailable",404);
    const day = 86_400_000;
    if (!await allow("ava:visitor:"+visitor.id,64,day) || !await allow("ava:all",64,day) ||
        !await allow("ava:visual",8,day)) return bad("spend_limit",429);
    if (row.lease) await sql("update ava_receipts set outcome='interrupted',ended_at=now() where session_id=$1 and attempt_id=$2",[owner.id,row.lease]);
    const id=randomUUID();
    const epoch=owner.semantic_consent_revision;
    await sql("insert into ava_receipts(session_id,attempt_id,revision,mode,usage) values($1,$2,$3,$4,$5::jsonb)",
      [owner.id,id,row.revision,slot,JSON.stringify([{scope,epoch,index:selected.index}])]);
    await sql("update ava_consultations set lease=$2,lease_until=now()+interval '60 seconds',updated_at=now() where session_id=$1",
      [owner.id,id]);
    return { ...selected,id,session:owner.id,epoch,fileId:file.id };
  });
}
async function active(token:string, a:Reservation, lock=false) {
  const s=await snapshot(token,lock);
  const materials=s.row.memory.materials;
  if (!s.row.busy || s.row.lease!==a.id || s.owner.id!==a.session || s.row.revision!==a.revision ||
      !consented(s) || !cleared() || s.owner.semantic_consent_revision!==a.epoch ||
      !materials?.uploads[a.index] || s.row.memory.turns.length || s.row.memory.done) return bad("consent_changed",403);
  return { materials, row:s.row };
}

async function settle(token:string, a:Reservation, review:Review | null, cause?:AvaVisionError) {
  return transaction(async () => {
    const { materials } = await active(token,a,true);
    const entry=materials.uploads[a.index];
    if (review) {
      entry.review=review;
      const evidence=materialEvidence(materials);
      if (!evidence?.assets[materials.assets.length+a.index]?.review || Buffer.byteLength(JSON.stringify(evidence))>8192) {
        delete entry.review;
        cause=new AvaVisionError("invalid_asset_review",review.usage);
        review=null;
      }
    }
    if (!review) entry.reviewFailed=true;
    const outcome=review ? "complete" : (cause?.code ?? "asset_unreadable");
    const usage:AvaUsage | null=review?.usage ?? cause?.usage ?? null;
    const memory=initialMemory(materials,review ? a.index : undefined);
    await sql("update ava_consultations set memory=$3::jsonb,lease=null,lease_until=null,revision=revision+1,updated_at=now() where session_id=$1 and lease=$2",
      [a.session,a.id,JSON.stringify(memory)]);
    await sql("update ava_receipts set outcome=$3,usage=$4::jsonb,ended_at=now() where session_id=$1 and attempt_id=$2",
      [a.session,a.id,outcome,JSON.stringify([{scope,epoch:a.epoch,index:a.index,...(usage ?? {})}])]);
    await sql("update sessions set updated_at=now() where id=$1",[a.session]);
    const saved=await state(await snapshot(token));
    return review ? json({state:saved}) : json({error:outcome,state:saved},502);
  });
}

export async function handleReview(request:Request, token:string, visitor:Visitor):Promise<Response> {
  try {
    if (!qaEnabled()) return bad("unavailable",404);
    const selected=await intent(request);
    const a=await reserve(token,selected,visitor);
    const cancel=new AbortController();
    const signal=AbortSignal.any([request.signal,cancel.signal,AbortSignal.timeout(38_000)]);
    avaJobs.set(a.session,cancel);
    try {
      let review:Review;
      try {
        const { materials } = await active(token,a);
        const file=await storedMaterial(a.session,a.index,materials);
        if (!file || file.id!==a.fileId) throw new AvaVisionError("invalid_material");
        const { row }=await active(token,a);
        if (Date.now()>=deadline(row)) throw new AvaVisionError("time_limit");
        signal.throwIfAborted();
        review=await reviewAsset({mime:file.mime,base64:file.data,kind:materials.uploads[a.index].kind,signal});
        signal.throwIfAborted();
      } catch (error) {
        if (error instanceof Problem) throw error;
        return await settle(token,a,null,error instanceof AvaVisionError ? error : new AvaVisionError("review_interrupted"));
      }
      return await settle(token,a,review);
    } finally {
      cancel.abort();
      if (avaJobs.get(a.session)===cancel) avaJobs.delete(a.session);
    }
  } catch (error) {
    return error instanceof Problem ? json({error:error.code},error.status) : json({error:"review_unavailable"},503);
  }
}
