import {withUsageContext} from "./ai-usage";
import {AIProviderError,providerFailureMessage} from "./ai-provider";
import * as store from "./ava-store";
import { randomUUID } from "node:crypto";
import { sql, transaction } from "./db";
import { json, type Visitor } from "./http";
import { allow } from "./limits";
import { approvedClientRuntime, avaProviderKey } from "./ava-runtime";
import { clientBudget, avaJobs, qaEnabled, storedMaterial } from "./ava-gate";
import { bad, bounded, cleared, consented, deadline, Problem, snapshot, state } from "./ava-api";
import { initialMemory, type AvaUsage } from "./ava-supervisor";
import { materialEvidence } from "./ava-materials";
import { AvaVisionError, reviewAsset } from "./ava-vision";


type Review = Awaited<ReturnType<typeof reviewAsset>>;
type Selection = { index:number; revision:number; scope:string };
type Reservation = Selection & { id:string; session:string; fileId:string; epoch:number };

async function intent(request: Request): Promise<Selection> {
  if (request.method !== "POST") return bad("method",405);
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return bad("format",415);
  const bytes = await bounded(request,1024);
  let body;
  try { body = JSON.parse(bytes.toString("utf8")); }
  catch { return bad("invalid_review",400); }
  if (typeof body?.reviewConsent!=="string"||body.reviewConsent.length>100) return bad("file_consent_required",403);
  if (!Number.isSafeInteger(body.revision) || body.revision < 0 || !Number.isSafeInteger(body.index) ||
      body.index < 0 || body.index >= 3 ||
      Object.keys(body).some(k => !["revision","index","reviewConsent"].includes(k))) return bad("invalid_review",400);
  return { index:body.index, revision:body.revision,scope:body.reviewConsent };
}

// No client-supplied filename, source URL, file bytes or arbitrary file identifier.
// Serialise the one-time grant against the session, including failed attempts.
async function reserve(token:string, selected:Selection, visitor:Visitor): Promise<Reservation> {
  return transaction(async () => {
    const s = await snapshot(token,true);
    const { row, owner } = s;
    if(selected.scope!==s.ai?.reviewScope)return bad("file_consent_required",403);
    if (!consented(s) || !cleared()) return bad("consent_required",403);
    if (row.busy || row.revision !== selected.revision) return bad(row.busy ? "busy" : "stale_revision");
    if (row.memory.done || row.attempts || row.memory.turns.length) return bad("intake_closed");
    if (!owner.live_ava && Date.now() >= deadline(row)) return bad("time_limit");
    const slot = "file:" + selected.index;
    if (await store.reviewed(owner.id,slot)) return bad("review_attempted");
    const file = await storedMaterial(owner.id,selected.index,row.memory.materials);
    if (!file) return bad("unavailable",404);
    const day = 86_400_000;
    if (!owner.live_ava && (!await allow("ava:visitor:"+visitor.id,64,day) || !await allow("ava:all",64,day) ||
        !await allow("ava:visual",8,day))) return bad("spend_limit",429);
    if (row.lease) await store.endReceipt(owner.id,row.lease,"interrupted");
    const id=randomUUID();
    const epoch=owner.semantic_consent_revision;
    if (!await store.beginReceipt(owner.id,id,row.revision,slot,[{scope:selected.scope,epoch,index:selected.index}])) return bad("duplicate");
    await store.lease(owner.id,id,"file");
    return { ...selected,id,session:owner.id,epoch,fileId:file.id };
  });
}
async function active(token:string, a:Reservation, lock=false) {
  const s=await snapshot(token,lock);
  const materials=s.row.memory.materials;
  if (!s.row.busy || s.row.lease!==a.id || s.owner.id!==a.session || s.row.revision!==a.revision ||
      !consented(s) || !cleared() || s.owner.semantic_consent_revision!==a.epoch ||
      !materials?.uploads[a.index] || s.row.memory.turns.length || s.row.memory.done) return bad("consent_changed",403);
  return { materials, row:s.row, live:s.owner.live_ava };
}

async function settle(token:string, a:Reservation, review:Review | null, cause?:AvaVisionError|AIProviderError) {
  return transaction(async () => {
    const { materials, row } = await active(token,a,true);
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
    const usage:AvaUsage | null=review?.usage ?? (cause instanceof AvaVisionError ? cause.usage : null);
    const memory=initialMemory(materials,review ? a.index : undefined,row.memory.startingFromScratch);
    if (!await store.releaseLease(a.session,a.id,memory)) return bad("cancelled");
    await store.endReceipt(a.session,a.id,outcome,[{scope:a.scope,epoch:a.epoch,index:a.index,...(usage ?? {})}]);
    await sql("update sessions set updated_at=now() where id=$1",[a.session]);
    const saved=await state(await snapshot(token));
    return review ? json({state:saved}) : json({error:outcome,state:saved,
      ...(cause instanceof AIProviderError?{provider:cause.provider,message:providerFailureMessage(cause)}:{})},502);
  });
}

export async function handleReview(request:Request, token:string, visitor:Visitor):Promise<Response> {
  try {
    if (!qaEnabled() && !(approvedClientRuntime() && avaProviderKey("files"))) return bad("unavailable",404);
    const selected=await intent(request);
    const a=await reserve(token,selected,visitor);
    const cancel=new AbortController();
    const signal=AbortSignal.any([request.signal,cancel.signal,AbortSignal.timeout(38_000)]);
    avaJobs.set(a.session,cancel);
    try {
      let review:Review;
      try {
        if (!await clientBudget()) throw new AvaVisionError("spend_limit");
        const { materials } = await active(token,a);
        const file=await storedMaterial(a.session,a.index,materials);
        if (!file || file.id!==a.fileId) throw new AvaVisionError("invalid_material");
        const { row, live }=await active(token,a);
        if (!live && Date.now()>=deadline(row)) throw new AvaVisionError("time_limit");
        signal.throwIfAborted();
        review=await withUsageContext({engine:"ava",sessionId:a.session,runId:a.id},()=>reviewAsset({mime:file.mime,base64:file.data,kind:materials.uploads[a.index].kind,signal}));
        signal.throwIfAborted();
      } catch (error) {
        if (error instanceof Problem) throw error;
        return await settle(token,a,null,error instanceof AvaVisionError||error instanceof AIProviderError ? error : new AvaVisionError("review_interrupted"));
      }
      return await settle(token,a,review);
    } finally {
      cancel.abort();
      if (avaJobs.get(a.session)===cancel) avaJobs.delete(a.session);
    }
  } catch (error) {
    return error instanceof Problem ? json({error:error.code},error.status) : error instanceof AIProviderError
      ?json({error:error.code,provider:error.provider,message:providerFailureMessage(error)},503):json({error:"review_unavailable"},503);
  }
}
