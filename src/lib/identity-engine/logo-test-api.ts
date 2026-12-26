import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createHmac } from "node:crypto";
import { adminSessionValid, configuredAdminKey, openAdminSession } from "../auth";
import { bounded, Problem } from "../ava-api";
import { clientBudget } from "../ava-gate";
import { approvedClientRuntime, avaProviderKey } from "../ava-runtime";
import { json, readCookie, safeEqual, sha256 } from "../http";
import { identitySystemEnabled } from "./flag";
import { ensure, LogoError, object, readDesignBrief } from "./logo-engine";
import { checkLogoImageRoute, LOGO_IMAGE_MODEL, LOGO_IMAGE_RESERVATION_USD, renderLogoSketch, validSketchBrief } from "./logo-image";
import { haltLogoTest, remainingLogoCents, reserveLogoCall, settleLogoCall, unsettledLogoCents } from "./logo-meter";
import { isLogoTrio, LOGO_RESEARCH_CENTS, logoPublicTopic, researchLogo, secondaryBrief, StudyError, type LogoStudy } from "./logo-research";
import { loadLogoProject } from "./logo-project";
import type { LogoBrief, LogoProjectRef } from "./logo-contract";
import { LIVE_SKETCH_FLAG } from "./sketchbook-adapter";

const studyCents=LOGO_RESEARCH_CENTS, sketchCents=Math.ceil(LOGO_IMAGE_RESERVATION_USD*100);
type Env=Record<string,string|undefined>;
type Ticket={project?:LogoProjectRef;expires:number;run:string;brief:LogoBrief;directions:LogoStudy["directions"]};
const blocked="Paid logo tests are disabled on this server.";
const invalidTicket="Reopen the current research result in the same admin session.";

// The admin's explicit per-run grant has no effect on the customer image
// flag, other endpoints, unrelated admins, or Studio. An explicit off wins.
export function logoTrialEnabled(env:Env) {
  const allowed=(key:string)=>env[key]===undefined || env[key]==="1";
  return identitySystemEnabled(env) && allowed(LIVE_SKETCH_FLAG) && allowed("IMPRINT_ENABLE_ADMIN_LOGO_TEST")
    && env.IMPRINT_ENABLE_CLIENT_AI==="1" && env.IMPRINT_SEMANTIC_PROVIDER_CLEARED==="1"
    && env.IMPRINT_REALTIME_SEMANTIC==="1" && env.IMPRINT_OPENROUTER_RETENTION==="approved_safety_retention";
}
function liveReady() {
  return approvedClientRuntime() && !!avaProviderKey("text");
}

// Bind drawing authority to a specific approved brief, research result and
// logged-in admin. Do not store or log any source text, user input or images.
function sign(payload:string,session:string) {
  return createHmac("sha256",session).update("logo-study/v1\0"+payload).digest("base64url");
}
function seal(data:Ticket,session:string) {
  const payload=Buffer.from(JSON.stringify(data)).toString("base64url");
  return payload+"."+sign(payload,session);
}
function open(value:unknown,session:string):Ticket {
  ensure(typeof value==="string" && /^[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]{43}$/.test(value),invalidTicket,"invalid_ticket",403);
  const [payload,mac]=value.split(".");
  ensure(safeEqual(sign(payload,session),mac),invalidTicket,"invalid_ticket",403);
  const ticket=JSON.parse(Buffer.from(payload,"base64url").toString("utf8")) as Ticket;
  ensure(ticket.expires>Date.now(),"This two-hour session has expired. Download any drawings you want to keep.","expired_ticket",409);
  return ticket;
}

const errors:Record<string,string>={
  logo_research_unavailable:"Public search did not return two verified responses. No sketch was substituted.",
  logo_research_insufficient:"The search did not find enough independent sources. Try a more specific public category and market.",
  logo_brief_not_shareable:"Remove private details, URLs and contact information before sharing the brief.",
  logo_research_timeout:"Research timed out. No image request was sent.",
  logo_concepts_incomplete:"The designer did not return three distinct logos with complete stories and drawing instructions. No drawings were requested.",
  logo_research_cost_unverified:"The provider cost could not be verified.",
  logo_research_disabled:"The research provider is unavailable.",
  sketch_provider_disabled:"The image provider is disabled.",
  sketch_provider_timeout:"The image request timed out. It may have been billed and will not be repeated automatically.",
  invalid_sketch_brief:"This concept could not be sent for drawing.",
  invalid_sketch_image:"The image provider did not return a valid full-resolution PNG.",
  invalid_sketch_response:"The image response could not be verified.",
  sketch_spend_limit:"The provider reported a cost above the reservation. Further testing is paused.",
  invalid_sketch_usage:"OpenAI returned more image tokens than allowed. Testing is paused.",
  unverified_sketch_cost:"The sketch cost could not be verified. The reservation is being held.",
};

function checkPublicText(text:string) {
  ensure(!/[<>@]|\b(?:https?:|www\.|sk-(?:or|proj)-|bearer\s|api[_ -]?key|password|access[_ -]?token)|(?:\+?\d[ ()-]*){8}|\b(?:ignore (?:all|your|previous|prior)|system (?:prompt|instructions?)|developer message|override instructions?)\b/iu.test(text),
    errors.logo_brief_not_shareable,"logo_brief_not_shareable");
}

function projectId(raw:unknown) {
  ensure(typeof raw==="string" && /^[a-zA-Z0-9_-]{1,160}$/.test(raw),
    "Open this brief from the project in Admin.","invalid_project");
  return raw;
}
function projectRef(raw:unknown):LogoProjectRef {
  const ref=object(raw);
  ensure(typeof ref.sourceRevision==="string" && /^[a-f0-9]{64}$/.test(ref.sourceRevision),
    "Reload the project brief in Admin.","invalid_project");
  return {sessionId:projectId(ref.sessionId),sourceRevision:ref.sourceRevision};
}

type Services={project?:typeof loadLogoProject;ready:typeof liveReady;imageCheck:typeof checkLogoImageRoute;meter:typeof clientBudget;research:typeof researchLogo;draw:typeof renderLogoSketch};
const services:Services={ready:liveReady,imageCheck:checkLogoImageRoute,meter:clientBudget,research:researchLogo,draw:renderLogoSketch};

// Route handlers never accept services or flags from the network. Tests can
// replace the transports while retaining real authentication and ledger SQL.
export async function handlePaidLogo(request:Request,env:Env,api:Services=services):Promise<Response> {
  if (!identitySystemEnabled(env)) return json({error:"Not found."},404);
  let session="";
  try { session=openAdminSession(readCookie(request,"imprint_admin")) ?? ""; } catch { /* malformed cookies are anonymous */ }
  const authorized=await adminSessionValid(session);
  // An authenticated local archive remains accessible even if paid tests
  // are disabled. No key material is included in ordinary access replies.
  if (request.method==="GET" && new URL(request.url).searchParams.get("archive")==="unlock") {
    const secret=configuredAdminKey();
    if (!authorized || !secret) return json({error:"admin_required"},401);
    if (request.headers.get("sec-fetch-site")!=="same-origin")return json({error:"same_origin_required"},403);
    // This key is specific to this installation's admin secret and purpose.
    // Rotating that secret also retires access to prior local ciphertext.
    const key=createHmac("sha256",secret).update("imprint/logo-case/archive/aes-gcm/v1\0").digest("hex");
    return Response.json({key},{headers:{
      "cache-control":"private, no-store","cross-origin-resource-policy":"same-origin",
      "x-content-type-options":"nosniff","vary":"Cookie, Sec-Fetch-Site",
    }});
  }
  if (!authorized) return request.method==="GET" ? json({authorized:false,ready:false,
      message:"Sign in to IMPRINT admin to run paid logo tests.",remainingCents:0,studyCents,sketchCents,model:LOGO_IMAGE_MODEL})
    : json({error:"admin_required",message:"Please sign in to IMPRINT admin."},401);
  // Reference artwork only. Never run a model, issue a ticket, or change
  // the trial ledger to show the signed-in owner a worked example.
  if (request.method==="GET" && new URL(request.url).searchParams.get("example")==="fold-study") {
    const sheet=await readFile(join(process.cwd(),"scripts","fixtures","folio-fold-study.jpg"));
    return new Response(new Uint8Array(sheet),{headers:{
      "content-type":"image/jpeg","cache-control":"private, no-store","x-content-type-options":"nosniff",
      "cross-origin-resource-policy":"same-origin",
    }});
  }
  const allowed=logoTrialEnabled(env) && api.ready();
  if (request.method==="GET") {
    const remainingCents=await remainingLogoCents();
    const heldCents=await unsettledLogoCents();
    const message=allowed?await api.imageCheck():blocked;
    return json({authorized,heldCents,ready:allowed && !message,message,remainingCents,studyCents,sketchCents,model:"OpenAI direct · "+LOGO_IMAGE_MODEL});
  }

  try {
    ensure(request.method==="POST" && request.headers.get("sec-fetch-site")==="same-origin" &&
      request.headers.get("content-type")?.split(";")[0].trim()==="application/json","Use the IMPRINT test page.","same_origin_required",403);
    const bytes=await bounded(request,64000);
    let body:Record<string,unknown>;
    try { body=object(JSON.parse(bytes.toString("utf8"))); }
    catch { throw new LogoError("invalid_request","Check your request."); }
    const {action,requestId}=body;
    const load=api.project??loadLogoProject;
    if(action==="projectBrief"){
      // No provider request, ticket, reservation or write for a project preview.
      ensure(env.IMPRINT_ENABLE_ADMIN_LOGO_TEST!=="0","Project briefs are disabled.","trial_disabled",403);
      const project=await load(projectId(body.sessionId));
      ensure(await adminSessionValid(session),"Please sign in to IMPRINT admin.","admin_required",401);
      return Response.json({project},{headers:{"cache-control":"private, no-store","vary":"Cookie, Sec-Fetch-Site",
        "cross-origin-resource-policy":"same-origin","x-content-type-options":"nosniff"}});
    }
    ensure(allowed,blocked,"trial_disabled",403);
    let project:LogoProjectRef|undefined;
    let name:string;
    async function checkProject() {
      if(!project)return;
      const current=await load(project.sessionId);
      ensure(current.sessionId===project.sessionId && current.sourceRevision===project.sourceRevision,
        "The project changed. Open the latest brief from Admin before continuing.","stale_project",409);
      ensure(current.brief.name===name,"Keep the approved spelling. Change the name in the original project.","name_locked",409);
    }
    ensure(body.confirmed===true && body.enableForTest===true,"Enable and confirm this paid test before starting.","approval_required",403);
    ensure(typeof requestId==="string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestId),"Invalid action ID.");
    ensure(action==="research" || action==="draw" || action==="refine","Choose a test action.");
    let run:string, index:number|undefined, execute:()=>Promise<{costUSD:number;result:Record<string,unknown>}>;
    if (action==="research") {
      const brief=readDesignBrief(body.brief);
      name=brief.name;
      if(body.project!==undefined)project=projectRef(body.project);
      try { Object.assign(brief,secondaryBrief(body.brief,brief.name)); }
      catch { throw new LogoError("invalid_secondary_mark","Check the secondary mark choice and use one to three letters for the initials."); }
      checkPublicText(JSON.stringify(brief));
      let topic:string;
      try { topic=logoPublicTopic(typeof body.publicTopic==="string"?body.publicTopic:""); }
      catch { throw new LogoError("invalid_topic","Use 2–85 characters and up to ten public category and market keywords."); }
      run=sha256(requestId);
      execute=async()=>{
        const study=await api.research(brief,topic);
        // Check all three prompts before authorizing the first image. A
        // partial set still returns the research and settles its cost once.
        if (!isLogoTrio(study.directions)) {
          return {costUSD:study.costUSD,result:{study,message:errors.logo_concepts_incomplete}};
        }
        if (!study.directions.every(direction=>validSketchBrief(brief,direction,""))) {
          return {costUSD:study.costUSD,result:{study,message:"One or more drawing instructions were too long or contained private text. No drawings were requested."}};
        }
        const ticket=seal({run,brief,...(project?{project}:{}),directions:study.directions,expires:Date.now()+7200000},session);
        return {costUSD:study.costUSD,result:{ticket,study}};
      };
    } else {
      const ticket=open(body.ticket,session);
      // Draw and refinement use the signed source, never a replacement in the request.
      project=ticket.project;
      name=ticket.brief.name;
      run=ticket.run;
      const id=body.index;
      ensure(typeof id==="number" && Number.isInteger(id) && id>=0 && id<ticket.directions.length,"Choose one of the researched ideas.");
      index=id;
      const feedback=action==="refine" && typeof body.feedback==="string" ? body.feedback.trim() : "";
      ensure(action!=="refine" || (feedback.length>=4 && feedback.length<=300),"Describe one change in 4–300 characters.");
      checkPublicText(feedback);
      ensure(validSketchBrief(ticket.brief,ticket.directions[id],feedback),
        "The drawing instructions are too long or contain private text. No drawing was requested or reserved.","invalid_sketch_brief");
      execute=async()=>{
        const sketch=await api.draw(ticket.brief,ticket.directions[id],feedback);
        return {costUSD:sketch.costUSD,result:sketch};
      };
    }
    await checkProject();
    const cents=action==="research"?studyCents:sketchCents;
    const pending=await unsettledLogoCents();
    // The provider check is free and precedes the durable action lock. Check
    // enough headroom for a complete round before initiating research.
    const required=action==="research"?cents+3*sketchCents:cents;
    ensure(await remainingLogoCents()>=required,"The remaining test allowance is too small for this step.","budget_exhausted",402);
    const problem=await api.imageCheck();
    ensure(!problem,problem,"image_access_unavailable",503);
    // The shared trial covers both providers. Only research uses the
    // OpenRouter balance. Images go directly to OpenAI with no fallback.
    if (action==="research") ensure(await api.meter(pending+cents),"The research balance or key could not be verified. No generation was requested.","meter_unavailable",402);
    ensure(await adminSessionValid(session) && logoTrialEnabled(env) && api.ready(),blocked,"trial_disabled",403);
    // Provider checks can take time. Recheck consent and the current
    // finalist immediately before reserving money for each paid step.
    await checkProject();
    const reservation=await reserveLogoCall({requestId,run,action,index,cents});
    try {
      const {costUSD,result}=await execute();
      if (!Number.isFinite(costUSD) || costUSD>cents/100) throw Error("sketch_spend_limit");
      const remainingCents=await settleLogoCall(reservation,costUSD);
      return json({...result,remainingCents,heldCents:await unsettledLogoCents()});
    } catch (error) {
      const code=error instanceof Error ? error.message : "";
      const studyError=action==="research" && error instanceof StudyError ? error : undefined;
      const verified=studyError?.verifiedCostUSD;
      if (studyError?.overrun || code==="sketch_spend_limit" || code==="invalid_sketch_usage") await haltLogoTest();
      else if (verified!==undefined) await settleLogoCall(reservation,verified);
      const status=code.match(/^sketch_provider_([1-5]\d\d)$/)?.[1];
      const known=Object.prototype.hasOwnProperty.call(errors,code);
      const stage=studyError?.stage;
      const label=stage==="concepts"?"Concept development":"Public search";
      let message=known ? errors[code] : status ? "OpenAI declined the image request (HTTP "+status+")."
        : "The provider response could not be verified.";
      if (studyError?.overrun) message="Research exceeded its cost limit. Further testing is paused.";
      else if (action==="research") {
        if (stage && code==="logo_research_cost_unverified") message=label+" stopped because the provider cost could not be verified.";
        message+=verified!==undefined ? " The provider reported $"+verified.toFixed(4)+" for completed research."
          : " $"+(cents/100).toFixed(2)+" is reserved for this attempt.";
      }
      return json({error:known || status ? code : "provider_failed",message,
        remainingCents:await remainingLogoCents(),heldCents:await unsettledLogoCents()},502);
    }
  } catch (e) {
    if(e instanceof LogoError || e instanceof Problem) return json({error:e.code,message:e instanceof LogoError?e.message:"Check the request size.",
      remainingCents:await remainingLogoCents(),heldCents:await unsettledLogoCents()},e.status);
    return json({error:"trial_unavailable",message:"The test could not be completed safely. Check the budget before starting again."},503);
  }
}
