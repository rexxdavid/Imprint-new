import {feedback} from "../../../src/lib/journey-feedback";
import {readBrandMemory} from "../../../src/lib/brand-memory-api";
import {testingInsights} from "../../../src/lib/testing-insights";
import {journeyResponse} from "../../../src/lib/journey-report";
import { clientCode, validClientContact } from "../../../src/lib/ava-gate";
import {AIProviderError,providerFailureMessage} from "../../../src/lib/ai-provider";
import { approvedClientRuntime } from "../../../src/lib/ava-runtime";
import { adminNaming, handleNaming } from "../../../src/lib/naming-api";
import { handleAva } from "../../../src/lib/ava-api";
import { handleReview } from "../../../src/lib/ava-review-api";
import {createContinuation,claimContinuation,getContinuation,answerContinuation,continuationRecord,proposeContinuation,revokeContinuation} from "../../../src/lib/continuation";
import {allow} from "../../../src/lib/limits";
import { getFollowupSession, changeFollowupSession } from "../../../src/lib/followup-session";
import {readAISettings} from "../../../src/lib/ai-settings";
import { adminSessionValid, loginAdmin, logoutAdmin, openAdminSession, signAdminSession } from "../../../src/lib/auth";
import { adminCookie, assertSameOrigin, clientToken, clipText, cookie, json, readCookie, readJson, visitorKey } from "../../../src/lib/http";
import {
  adminFile,
  adminSession,
  deleteSession,
  deleteOwnSession,
  latestExtraction,
  createLink,
  createRepeatInterview,
  createSession,
  AvaExclusiveSession,
  InvitationUnavailable,
  exportForToken,
  getSession,
  getReview,
  saveReview,
  listLinks,
  listSessions,
  saveAnswer,
  setSemanticConsent,
  saveFile,
  saveStatus,
  updateProfile,
} from "../../../src/lib/sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const AUDIO = /^audio\//i;
const DOCS = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

async function handle(request: Request, path: string[]): Promise<Response> {
  try {
    return await dispatch(request, path);
  } catch (error) {
    if (error instanceof AvaExclusiveSession) return json({ error: "ava_exclusive" }, 409);
    if (error instanceof AIProviderError)return json({error:providerFailureMessage(error),code:error.code,provider:error.provider},error.code==="ai_provider_http_error"?502:503);
    throw error;
  }
}

async function dispatch(request: Request, path: string[]): Promise<Response> {
  const key = path.join("/");
  const visitor = visitorKey(request);

  if (request.method !== "GET" && request.method !== "HEAD") {
    const csrf = assertSameOrigin(request);
    if (csrf) return csrf;
  }

  if(key.startsWith("continuation/")){
    if(process.env.IMPRINT_AVA_CLIENT||process.env.IMPRINT_ENABLE_FOLLOWUP!=="1")return json({error:"Not available."},404);
    if(key==="continuation/claim"&&request.method==="POST"){
      if(!await allow("continuation-claim:"+visitor.id,20,3600000))return json({error:"Try again later."},429);
      const body=await readJson(request),token=await claimContinuation(clipText(body?.code,64));
      if(!token)return json({error:"Invitation expired or already used."},409);
      const headers=new Headers();headers.append("set-cookie",cookie("imprint_followup",token,request,30*86400));
      return json({ok:true},200,headers);
    }
    if(key==="continuation/current"){
      const token=readCookie(request,"imprint_followup");
      if(!token)return json({error:"Continuation invitation required."},401);
      const session=request.method==="GET"?await getContinuation(token):request.method==="POST"?await answerContinuation(token,(await readJson(request))??{}):null;
      return session?json({session}):json({error:"Unable to continue. Reload or contact your consultant."},409);
    }
    return json({error:"Not found."},404);
  }
  if (request.method === "POST" && key === "sessions") {
    const body = await readJson(request);
    if (typeof body?.linkCode === "string" && body.linkCode.length > 40) return json({error:"Invalid invitation."},400);
    const publicAva = body?.publicAva === true;
    if (publicAva && body?.linkCode !== undefined && body.linkCode !== "") return json({error:"Use one interview entry point."},400);
    if (publicAva && !approvedClientRuntime()) return json({error:"Ava is unavailable right now."},503);
    if ((publicAva || clientCode.test(clipText(body?.linkCode,40))) && !validClientContact(body?.name,body?.email)) {
      return json({error:"Check your name and email address, or leave them blank."},400);
    }
    const mode = body?.mode === "voice" ? "voice" : "write";
    const created = await createSession({
      name: clipText(body?.name, 200),
      email: clipText(body?.email, 200),
      mode,
      publicAva,
      linkCode: clipText(body?.linkCode, 40),
    }, visitor).catch(error => { if(error instanceof InvitationUnavailable) return "invitation-unavailable" as const; throw error; });
    if (created === "invitation-unavailable" && publicAva) return json({ error: "Ava is unavailable right now. Please try again later." }, 503);
    if (created === "invitation-unavailable") return json({ error: "This invitation has already been used or is invalid. Resume on the original browser, or ask your IMPRINT consultant for a new link." }, 409);
    if (!created) return json({ error: "Please wait a few minutes and start again." }, 429);
    const headers = new Headers();
    headers.append("set-cookie", cookie("imprint_resume", created.token, request, 60 * 60 * 24 * 30));
    return json({ token: created.token, view: created.view }, 200, headers);
  }

  if (key === "sessions/current" || key.startsWith("sessions/current/")) {
    const token = clientToken(request);
    if (!token) return json({ error: "This interview link isn't open on this device yet." }, 401);
    if (key === "sessions/current/feedback") return feedback(request,token);
    if (key === "sessions/current/memory") return readBrandMemory(request,token);
    if (key === "sessions/current/ava/naming") return handleNaming(request,token,visitor);
    if (key === "sessions/current/ava/review") return handleReview(request, token, visitor);
    if (key === "sessions/current/ava" || key === "sessions/current/ava/audio" || key === "sessions/current/ava/material") {
      return handleAva(request, token, visitor, key.endsWith("/audio"), key.endsWith("/material"));
    }
    if (request.method === "GET" && key === "sessions/current") return json({ view: await getSession(token) });
    if (request.method === "PATCH" && key === "sessions/current") {
      const body = (await readJson(request)) ?? {};
      return json({ view: await updateProfile(token, body as { name?: string; email?: string; identity?: string; scope?: string; mode?: string }) });
    }
    if (request.method === "POST" && key === "sessions/current/status") {
      const body = (await readJson(request)) ?? {};
      return json({ view: await saveStatus(token, body.status, body.continue === true) });
    }
    if (request.method === "POST" && key === "sessions/current/semantic-consent") {
      const body=await readJson(request);
      if(typeof body?.consent!=="boolean")return json({error:"Choose whether to enable AI-assisted clarification."},400);
      const view=await setSemanticConsent(token,body.consent);
      return view?json({view}):json({error:"AI-assisted clarification is unavailable."},409);
    }
    if (request.method === "POST" && key === "sessions/current/answers") {
      const body = await readJson(request);
      if (!body) return json({ error: "Missing answer." }, 400);
      const view = await saveAnswer(token, body, visitor);
      if (!view) return json({ error: "This answer could not be saved. Your question may have changed; preserve your draft and reload before retrying." }, 409);
      return json({ view });
    }
    if (request.method === "POST" && key === "sessions/current/files") {
      const body = await readJson(request);
      const mime = clipText(body?.mime, 80);
      const data = typeof body?.data === "string" ? body.data : "";
      if (data.length > 1_600_000) return json({ error: "That file is too large." }, 413);
      if (!data || (!AUDIO.test(mime) && !DOCS.has(mime))) return json({ error: "Upload a photo, PDF, or audio file." }, 400);
      const saved = await saveFile(token, {
        kind: body?.kind === "recording" ? "recording" : "asset",
        assetKey: clipText(body?.assetKey, 40),
        questionId: typeof body?.questionId === "number" ? body.questionId : undefined,
        subKey: clipText(body?.subKey, 20),
        filename: clipText(body?.filename, 120) || "upload",
        mime,
        data,
      }, visitor);
      if (saved && "error" in saved) return json(saved, 413);
      return json({ view: saved });
    }
    if (request.method === "DELETE" && key === "sessions/current") {
      const removed = await deleteOwnSession(token);
      if (!removed) return json({ error: "Not found" }, 404);
      return json({ ok: true });
    }
    if (key === "sessions/current/followup" && (request.method === "GET" || request.method === "POST")) {
      if (process.env.IMPRINT_AVA_CLIENT || process.env.IMPRINT_ENABLE_FOLLOWUP !== "1" || process.env.IMPRINT_ENABLE_CLIENT_AI !== "1") return json({error:"AI follow-up is not enabled yet."},404);
      const session = request.method === "GET" ? await getFollowupSession(token) : await changeFollowupSession(token,(await readJson(request))??{},visitor);
      return session ? json({session}) : json({error:"Unable to continue this follow-up. Reload or contact your consultant."},409);
    }
    if (request.method === "GET" && key === "sessions/current/review") {
      const review = await getReview(token);
      return review ? json({review}) : json({error:"Complete the interview before reviewing."},409);
    }
    if (request.method === "POST" && key === "sessions/current/review") {
      const body = await readJson(request);
      const review = body ? await saveReview(token,body) : null;
      return review ? json({review}) : json({error:"Review could not be verified. Your original answers are unchanged. Check your draft and try again; reload only after preserving your edits."},409);
    }
    if (request.method === "GET" && key === "sessions/current/export") {
      const exported = await exportForToken(token);
      if (!exported) return json({ error: "Not found" }, 404);
      return json(exported);
    }
  }

  if (request.method === "POST" && key === "admin/login") {
    const body = await readJson(request);
    const result = await loginAdmin(clipText(body?.key, 200), visitor);
    if (!result.ok) return json({ error: result.error }, result.status);
    const headers = new Headers();
    headers.append("set-cookie", adminCookie("imprint_admin", signAdminSession(result.token), 60 * 60 * 12));
    return json({ ok: true }, 200, headers);
  }
  if (request.method === "POST" && key === "admin/logout") {
    await logoutAdmin(openAdminSession(readCookie(request, "imprint_admin")) ?? "");
    const headers = new Headers();
    headers.append("set-cookie", adminCookie("imprint_admin", "", 0));
    return json({ ok: true }, 200, headers);
  }

  if (key.startsWith("admin/")) {
    const admin = openAdminSession(readCookie(request, "imprint_admin")) ?? "";
    if (!(await adminSessionValid(admin))) return json({ error: "Sign in required." }, 401);
    if (request.method==="GET"&&key==="admin/testing-insights")return testingInsights();
    if (request.method === "GET" && key === "admin/diagnostic") return json(await latestExtraction());
    if (request.method === "GET" && key === "admin/config") {
      const {activeProvider}=await readAISettings();
      const selectedKey=activeProvider==="openai"?process.env.OPENAI_API_KEY:
        process.env.IMPRINT_AVA_CLIENT_KEY||process.env.IMPRINT_OPENROUTER_API_KEY;
      return json({
        llm: Boolean(selectedKey?.trim()),
        ...(approvedClientRuntime() ? { clientAva: true } : {}),
        adminConfigured: Boolean(process.env.IMPRINT_ADMIN_KEY?.trim()),
      });
    }
    if (request.method === "GET" && key === "admin/sessions") return json({ sessions: await listSessions() });
    if (request.method === "GET" && key === "admin/links") return json({ links: await listLinks() });
    if (request.method === "POST" && key === "admin/links") {
      const body = await readJson(request);
      return json({ link: await createLink(clipText(body?.label, 120)) });
    }
    const assessmentMatch=key.match(/^admin\/sessions\/([^/]+)\/followup-assessment$/);
    if(assessmentMatch&&request.method==="POST"){
      if(process.env.IMPRINT_AVA_CLIENT||process.env.IMPRINT_ENABLE_FOLLOWUP!=="1"||process.env.IMPRINT_ENABLE_CLIENT_AI!=="1")return json({error:"Client AI analysis is disabled pending provider privacy clearance."},403);
      const body=await readJson(request);
      if(body?.consentConfirmed!==true)return json({error:"Confirm documented client permission first."},400);
      if(!await allow("admin-followup-assessment:"+assessmentMatch[1],8,3600000))return json({error:"Assessment limit reached."},429);
      const assessment=await proposeContinuation(assessmentMatch[1]);
      return assessment?json({assessment}):json({error:"Assessment unavailable or evidence changed."},409);
    }
    const continuationMatch=key.match(/^admin\/sessions\/([^/]+)\/continuation$/);
    if(continuationMatch){
      if(process.env.IMPRINT_AVA_CLIENT||process.env.IMPRINT_ENABLE_FOLLOWUP!=="1")return json({error:"Follow-up is not enabled."},404);
      if(request.method==="GET")return json({record:await continuationRecord(continuationMatch[1])});
      if(request.method==="DELETE")return json({record:await revokeContinuation(continuationMatch[1])});
      if(request.method==="POST"){
        const body=await readJson(request),link=await createContinuation(continuationMatch[1],body?.questions,body?.evidenceHash,body?.adaptive===true&&process.env.IMPRINT_ENABLE_CLIENT_AI==="1");
        return link?json({link}):json({error:"Invalid questions, changed discovery evidence, incomplete discovery or existing invitation."},409);
      }
    }
    const repeatMatch=key.match(/^admin\/sessions\/([^/]+)\/repeat$/);
    if(repeatMatch&&request.method==="POST"){
      if(!await allow("admin-repeat:"+repeatMatch[1],6,3600000))return json({error:"Repeat invitation limit reached."},429);
      const body=await readJson(request);
      const link=await createRepeatInterview(repeatMatch[1],clipText(body?.label,120));
      return link?json({link}):json({error:"A completed interview is required."},409);
    }
    const journeyMatch=key.match(/^admin\/sessions\/([^/]+)\/journey$/);
    if (request.method==="GET"&&journeyMatch)return journeyResponse(request,journeyMatch[1]);
    const namingMatch=key.match(/^admin\/sessions\/([^/]+)\/naming$/);
    if(request.method==="GET" && namingMatch) {
      const detail=await adminSession(namingMatch[1]);
      if(!detail?.record.ava_consultation)return json({error:"unavailable"},404);
      return adminNaming(namingMatch[1]);
    }
    const sessionMatch = key.match(/^admin\/sessions\/([^/]+)$/);
    if (request.method === "DELETE" && sessionMatch) {
      const removed = await deleteSession(sessionMatch[1]);
      if (!removed) return json({ error: "Not found" }, 404);
      return json({ ok: true });
    }
    if (request.method === "GET" && sessionMatch) {
      const detail = await adminSession(sessionMatch[1]);
      if (!detail) return json({ error: "Not found" }, 404);
      return json(detail);
    }
    const exportMatch = key.match(/^admin\/sessions\/([^/]+)\/export$/);
    if (request.method === "GET" && exportMatch) {
      const detail = await adminSession(exportMatch[1]);
      if (!detail) return json({ error: "Not found" }, 404);
      const format = new URL(request.url).searchParams.get("format");
      if (format === "txt") {
        return new Response(detail.text, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
      }
      return json(detail.record);
    }
    const fileMatch = key.match(/^admin\/files\/([^/]+)$/);
    if (request.method === "GET" && fileMatch) {
      const file = await adminFile(fileMatch[1]);
      if (!file) return json({ error: "Not found" }, 404);
      const bytes = Buffer.from(file.data, "base64");
      const filename = file.filename.replace(/[^A-Za-z0-9._-]/g, "") || "file";
      return new Response(bytes, {
        headers: {
          "content-type": file.mime || "application/octet-stream",
          "content-disposition": `attachment; filename="${filename}"`,
          "cache-control": "no-store",
        },
      });
    }
  }

  return json({ error: "Not found" }, 404);
}

export async function GET(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  return handle(request, path);
}
export async function POST(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  return handle(request, path);
}
export async function PATCH(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  return handle(request, path);
}
export async function DELETE(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  return handle(request, path);
}
