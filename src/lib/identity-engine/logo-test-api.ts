import {clientTesting} from "../client-testing";
import {readAISettings} from "../ai-settings";
import {avaConsentScopes} from "../ava-provider-consent";
import {withAISettings,AIProviderError,providerFailureMessage} from "../ai-provider";
import {recordUsageFailure,recordUsageWarning,withUsageContext,type UsageOperation} from "../ai-usage";
import {takeRepairs} from "../repair-log";
import {withoutPublicPrices} from "../naming-terms";
import { assignLogoSlots, readLogoIntent, matchesRequestedSlots, type ClientBrief } from "./logo-intent";
import {planLogo} from "./logo-strategy";
import {distinct} from "./logo-trio";
import {withLogoDiagnostics,finishLogoDiagnostics} from "./logo-diagnostics";
import { offerTopic, marketQueries } from "./logo-market";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createHmac, createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { adminSessionValid, configuredAdminKey, openAdminSession } from "../auth";
import { bounded, Problem } from "../ava-api";
import { clientBudget } from "../ava-gate";
import { approvedClientRuntime, avaProviderKey } from "../ava-runtime";
import { transaction } from "../db";
import { isSameOriginRequest, clientToken, json, readCookie, safeEqual, sha256 } from "../http";
import { identitySystemEnabled } from "./flag";
import { ensure, LogoError, object, readDesignBrief } from "./logo-engine";
import { finishStudy,studyRoughs,PHASE_CENTS,ReviewError,type Continuation } from "./logo-review";
import { checkLogoImageRoute, ADMIN_SUNBURST, type DrawingModel, type DrawingPlanner, validDevelopmentBrief, LOGO_IMAGE_MODEL, LOGO_SKETCH_RESERVATION_USD, renderLogoSketch, validSketchBrief } from "./logo-image";
import {redrawRecovery} from "./logo-recovery";
import { withLogoScope, haltLogoTest, remainingLogoCents, reserveLogoCall, settleLogoCall, unsettledLogoCents } from "./logo-meter";
import { VISUAL_RESEARCH_CENTS, LOGO_COMPLETION_CENTS, selectLogoDirections, isLogoTrio, LOGO_RESEARCH_CENTS, logoPublicTopic, researchLogo, researchSymbols, validateSymbolInput, secondaryBrief, StudyError, type LogoStudy } from "./logo-research";
import { loadClientLogoProject, loadLogoProject } from "./logo-project";
import type { LogoBrief, LogoProject, LogoProjectRef, SymbolInput } from "./logo-contract";
import { LIVE_SKETCH_FLAG } from "./sketchbook-adapter";

const studyCents=LOGO_RESEARCH_CENTS, sketchCents=Math.ceil(LOGO_SKETCH_RESERVATION_USD*100);
type Env=Record<string,string|undefined>;
const fullStudy=VISUAL_RESEARCH_CENTS+6*PHASE_CENTS;
type Ticket={providerScope?:string;imageModel?:typeof ADMIN_SUNBURST;planner?:DrawingPlanner;visual?:true;partial?:true;next?:(Continuation & {index:number;nonce:string});project?:LogoProjectRef;sourceRevision?:string;expires:number;run:string;brief:LogoBrief;directions:LogoStudy["directions"]};
type Completion={providerScope:string;sourceRevision:string;expires:number;brief:ClientBrief;topic:string;reviewed:string[];study:LogoStudy;drawRun?:string};
const blocked="Paid logo tests are disabled on this server.";
const invalidTicket="Reopen the current research result in the same session.";

// Either route requires explicit confirmation and the approved runtime.
// A server shutdown for the trial or sketches applies to both. No Studio grant.
export function logoTrialEnabled(env:Env) {
  const allowed=(key:string)=>env[key]===undefined || env[key]==="1";
  return identitySystemEnabled(env) && allowed(LIVE_SKETCH_FLAG) && allowed("IMPRINT_ENABLE_ADMIN_LOGO_TEST")
    && env.IMPRINT_ENABLE_CLIENT_AI==="1" && env.IMPRINT_SEMANTIC_PROVIDER_CLEARED==="1"
    && env.IMPRINT_REALTIME_SEMANTIC==="1";
}
function liveReady() {
  return approvedClientRuntime() && !!avaProviderKey("text");
}

// Bind drawing authority to a specific approved brief, research result and
// authenticated actor. Client signing keys are server-derived, never the
// browser-held interview credentials or archive encryption keys.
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

// The completion grant buys one design pass only. A separate drawing ticket
// covers only directions that have actually passed review.
function completionKey(session:string){
  return createHmac("sha256",session).update("imprint/logo-completion/v1").digest();
}
function sealCompletion(data:Completion,session:string){
  const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",completionKey(session),iv);
  const body=deflateRawSync(Buffer.from(JSON.stringify(data)));
  const token=Buffer.concat([iv,cipher.update(body),cipher.final(),cipher.getAuthTag()]).toString("base64url");
  ensure(token.length<=62700,invalidTicket,"invalid_ticket",403);
  return token;
}
function openCompletion(value:unknown,session:string){
  ensure(typeof value==="string"&&value.length<=62700&&/^[a-zA-Z0-9_-]+$/.test(value),invalidTicket,"invalid_ticket",403);
  let data:Completion;
  try{
    const bytes=Buffer.from(value,"base64url");
    // Canonical encoding also makes the single-use reservation key unique.
    if(bytes.toString("base64url")!==value)throw Error();
    const decipher=createDecipheriv("aes-256-gcm",completionKey(session),bytes.subarray(0,12));
    decipher.setAuthTag(bytes.subarray(-16));
    const body=Buffer.concat([decipher.update(bytes.subarray(12,-16)),decipher.final()]);
    data=JSON.parse(inflateRawSync(body,{maxOutputLength:131072}).toString("utf8"));
  }catch{throw new LogoError("invalid_ticket",invalidTicket,403);}
  ensure(data.expires>Date.now(),"This two-hour study has expired. Start a fresh study to continue.","expired_ticket",409);
  return data;
}

const errors:Record<string,string>={
  logo_research_unavailable:"Public search did not return two verified responses. No sketch was substituted.",
  logo_research_insufficient:"The search did not find enough independent sources. Try a more specific product or service category.",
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
  invalid_sketch_usage:"The selected provider returned more image tokens than allowed. Testing is paused.",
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

type Services={rough?:typeof studyRoughs;finish?:typeof finishStudy;symbols?:typeof researchSymbols;project?:typeof loadLogoProject;ready:typeof liveReady;imageCheck:typeof checkLogoImageRoute;meter:typeof clientBudget;research:typeof researchLogo;draw:typeof renderLogoSketch};
const services:Services={rough:studyRoughs,finish:finishStudy,ready:liveReady,imageCheck:checkLogoImageRoute,meter:clientBudget,research:researchLogo,draw:renderLogoSketch};

function primaryOnly({mark: _mark,...primary}:LogoStudy["directions"][number]){
  return primary;
}

// Use the same vetted project evidence exposed to the owner for a symbol
// study. Never include raw interview turns, contact data or style controls.
// Bound this separately from public excerpts and the editable brief.
function designEvidence(facts:string[]=[]){
  const rows:string[]=[];
  let total=0;
  for(const line of facts){
    if(!line || line.length>420 || /[\p{Cf}\p{Cs}\u0000]/u.test(line))continue;
    try {checkPublicText(line);}catch{continue;}
    total+=Buffer.byteLength(JSON.stringify(line));
    if(total>3200 || rows.length>=12)break;
    rows.push(line);
  }
  return rows;
}

const unavailable="Logo generation is unavailable right now. You can still review your brief.";
const changed="Your project changed. Open the latest brief before continuing.";
const resume="Open your saved interview to continue.";
function clientReply(data:unknown,status=200) {
  return Response.json(data,{status,headers:{"cache-control":"private, no-store",
    "cross-origin-resource-policy":"same-origin","x-content-type-options":"nosniff",
    "vary":"Cookie, Authorization, Sec-Fetch-Site, Origin, Referer"}});
}
function clientError(error:unknown) {
  if(error instanceof AIProviderError)return clientReply({error:error.code,provider:error.provider,message:providerFailureMessage(error)},503);
  if(error instanceof LogoError) {
    const paused=["trial_disabled","meter_unavailable","budget_exhausted","image_access_unavailable"];
    return clientReply({error:error.code,message:paused.includes(error.code)?unavailable:error.message},error.status);
  }
  if(error instanceof Problem)return clientReply({error:error.code,message:"Check the request size."},error.status);
  return clientReply({error:"logo_unavailable",message:"We couldn’t open the logo brief. Please try again."},503);
}

// Only the authenticated interview can identify a client project. Free reads
// never call a provider or expose admin controls, internal IDs or the meter.
export async function handleClientLogo(request:Request,env:Env,api:Services=services):Promise<Response> {
  if(!identitySystemEnabled(env))return json({error:"Not found."},404);
  try {
    ensure(isSameOriginRequest(request),"Open IMPRINT on this site.","same_origin_required",403);
    const query=new URL(request.url).searchParams;
    const unlock=request.method==="GET" && query.toString()==="archive=unlock";
    ensure(unlock || !query.toString(),"Use your current project.","invalid_project");
    let token="";
    try { token=clientToken(request); } catch { /* malformed cookies are anonymous */ }
    ensure(token,resume,"sign_in_required",401);
    const secret=configuredAdminKey();
    if(request.method==="GET"){
      const {sessionId,symbolEvidence,...project}=await loadClientLogoProject(token,!unlock);
      const archiveScope=sha256("imprint/client-logo/archive-scope/v1\0"+sessionId);
      if(unlock){
        ensure(secret,"This project’s archive is unavailable.","archive_unavailable",503);
        const key=createHmac("sha256",secret).update("imprint/client-logo/archive/aes-gcm/v1\0"+sessionId).digest("hex");
        return clientReply({archiveScope,key});
      }
      const enabled=!!secret && logoTrialEnabled(env) && api.ready();
      const ready=enabled && (clientTesting(env)||await remainingLogoCents()>=fullStudy);
      const ai=avaConsentScopes(await readAISettings());
      return clientReply({testing:clientTesting(env),providerLabel:ai.providerLabel,providerScope:ai.providerScope,project:{...project,designEvidence:designEvidence(symbolEvidence)},archiveScope,ready,message:ready?"":enabled?"The shared test allowance is too low for a complete visual study. Your previous sketches are still available.":unavailable});
    }
    ensure(secret,unavailable,"trial_disabled",403);
    const session=createHmac("sha256",secret).update("imprint/client-logo/ticket/v1\0"+token).digest("hex");
    return await handleLogoAction(request,env,api,session,token);
  } catch(e) {return clientError(e);}
}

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
    if (!isSameOriginRequest(request))return json({error:"same_origin_required"},403);
    // This key is specific to this installation's admin secret and purpose.
    // Rotating that secret also retires access to prior local ciphertext.
    const key=createHmac("sha256",secret).update("imprint/logo-case/archive/aes-gcm/v1\0").digest("hex");
    return Response.json({key},{headers:{
      "cache-control":"private, no-store","cross-origin-resource-policy":"same-origin",
      "x-content-type-options":"nosniff","vary":"Cookie, Sec-Fetch-Site, Origin, Referer",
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
  if (request.method==="GET") {
    const allowed=logoTrialEnabled(env) && api.ready();
    const remainingCents=await remainingLogoCents();
    const heldCents=await unsettledLogoCents();
    const selected=new URL(request.url).searchParams.get("imageModel")===ADMIN_SUNBURST ? ADMIN_SUNBURST : LOGO_IMAGE_MODEL;
    const message=allowed?await api.imageCheck(selected):blocked;
    const settings=await readAISettings(),ai=avaConsentScopes(settings);
    const model=selected===ADMIN_SUNBURST?(ai.provider==="openrouter"?"openai/":"")+selected:settings.models[ai.provider].image;
    return json({authorized,providerLabel:ai.providerLabel,providerScope:ai.providerScope,heldCents,ready:allowed && !message,message,remainingCents,studyCents,sketchCents,model:ai.providerLabel+" · "+model});
  }

  return handleLogoAction(request,env,api,session);
}

// Construct both preview and paid input on the server. The session owns the
// project. Wordmark intent is owner-provided because saved drawings are
// encrypted on the device. It grants no production approval or image ticket.
async function symbolPreview(token:string,session:string,body:Record<string,unknown>){
  const project=await loadClientLogoProject(token,true);
  ensure(project.sourceRevision===body.sourceRevision,changed,"stale_project",409);
  const brief=readDesignBrief(body.brief);
  ensure(brief.name===project.brief.name,"Change your name in the original project first.","name_locked",409);
  const w=object(body.wordmark);
  const focus=body.focus??"";
  ensure(typeof focus==="string" && focus.length<=300,"Give a short symbol direction.");
  checkPublicText(focus);
  let input:SymbolInput;
  try{
    const full={...brief,...secondaryBrief(body.brief,brief.name)};
    const topic=logoPublicTopic(typeof body.publicTopic==="string"?body.publicTopic:"");
    const facts=[...new Set([...(project.symbolEvidence??[]),...[
      ["Business",brief.business],["Audience",brief.audience],["Character",brief.personality],
      ["Positioning",brief.positioning],["Use",brief.use]
    ].filter(([,detail])=>detail && !project.symbolEvidence?.some(line=>line.endsWith(" — "+detail)))
      .map(([label,detail])=>label+" — "+detail)])];
    const wordmark={index:w.index,version:w.version,title:w.title,idea:w.idea,
      construction:w.construction,feedback:w.feedback,primary:w.primary,optics:w.optics} as SymbolInput["wordmark"];
    input={brief:full,topic,wordmark,facts};
    input.wordmark=validateSymbolInput(input,focus).wordmark;
    checkPublicText(JSON.stringify(input));
  }catch{
    throw new LogoError("invalid_symbol_brief","Check the selected logo and symbol brief. Use public category keywords without your brand name or contact details. Location is optional.");
  }
  const preview=sign(JSON.stringify({scope:"symbol/v1",revision:project.sourceRevision,input}),session);
  return {input,preview,focus};
}

// Both entry points share the same research, drawing, verification and meter.
// No client can opt into the admin mode through request parameters.
async function handleLogoAction(request:Request,env:Env,api:Services,session:string,token?:string) {
  const client=token!==undefined;
  const testing=client&&clientTesting(env);
  try {
    ensure(request.method==="POST" && isSameOriginRequest(request) &&
      request.headers.get("content-type")?.split(";")[0].trim()==="application/json","Use the IMPRINT test page.","same_origin_required",403);
    const bytes=await bounded(request,64000);
    let body:Record<string,unknown>;
    try { body=object(JSON.parse(bytes.toString("utf8"))); }
    catch { throw new LogoError("invalid_request","Check your request."); }
    const {action,requestId}=body;
    // Only an authorized admin may opt into this model, once, at research.
    // Refuse a supplied model on subsequent steps. Older tickets use Flare.
    ensure(body.imageModel===undefined || (!client && action==="research" && body.imageModel===ADMIN_SUNBURST),
      "Choose a supported model at the beginning of an admin study.");
    ensure(body.researchMode===undefined || (body.researchMode==="auto" && !client &&
      action==="research" && body.project===undefined),"Automatic topics require a new standalone admin study.");
    let imageModel:DrawingModel=LOGO_IMAGE_MODEL;
    const load=api.project??loadLogoProject;
    if(client){
      ensure(body.project===undefined && body.sessionId===undefined && body.projectId===undefined &&
        body.enableForTest===undefined,"Use your current project.","invalid_project");
    }
    if(client && action==="symbolBrief"){
      const {input,preview}=await symbolPreview(token,session,body);
      const ready=logoTrialEnabled(env) && api.ready() && (testing||await remainingLogoCents()>=studyCents);
      const ai=avaConsentScopes(await readAISettings());
      return clientReply({input,preview,ready,providerLabel:ai.providerLabel,providerScope:ai.providerScope});
    }
    if(!client && action==="projectBrief"){
      // No provider request, ticket, reservation or write for a project preview.
      ensure(env.IMPRINT_ENABLE_ADMIN_LOGO_TEST!=="0","Project briefs are disabled.","trial_disabled",403);
      const project=await load(projectId(body.sessionId));
      ensure(await adminSessionValid(session),"Please sign in to IMPRINT admin.","admin_required",401);
      return Response.json({project},{headers:{"cache-control":"private, no-store","vary":"Cookie, Sec-Fetch-Site, Origin, Referer",
        "cross-origin-resource-policy":"same-origin","x-content-type-options":"nosniff"}});
    }
    ensure(logoTrialEnabled(env) && api.ready(),blocked,"trial_disabled",403);
    const providerSettings=await readAISettings(),ai=avaConsentScopes(providerSettings);
    let completion:Completion|undefined;
    if(body.completionTicket!==undefined){
      ensure(client&&action==="research"&&body.ticket===undefined,invalidTicket,"invalid_ticket",403);
      completion=openCompletion(body.completionTicket,session);
      ensure(completion.providerScope===ai.providerScope,"Reload the brief and approve the current provider.","provider_consent_required",403);
      // Revalidate the original grant, evidence, intent and spelling below.
      body={...body,brief:completion.brief,publicTopic:completion.topic,designEvidence:completion.reviewed,
        sourceRevision:completion.sourceRevision,scopeConfirmed:completion.sourceRevision};
    }
    let ticketProviderScope:string|undefined;
    let project:LogoProjectRef|undefined;
    let sourceRevision:string|undefined;
    let usageSessionId:string|undefined;
    let name:string;
    let reviewed:string[]=[];
    let namingCulture:string|undefined;
    function verifyScope(current:LogoProject){
      // Pull the direction from the same revision as the approved name.
      // Discard any free-form override from the browser.
      namingCulture=current.namingCulture;
      const scope=current.scope;
      if(!scope||action!=="research")return;
      ensure(!scope.missingDetail,"Review the original logo description before starting.","logo_detail_required",409);
      if(scope.resolve.length)ensure(client&&body.scopeConfirmed===current.sourceRevision,
        "The founder needs to decide which materials may change.","scope_required",409);
      if(scope.decision==="refine")ensure(readDesignBrief(body.brief).research===current.brief.research,
        "Keep the original logo instructions in this brief.","scope_changed",409);
    }
    async function checkProject() {
      if(token!==undefined){
        if(action==="symbol"){
          const current=await symbolPreview(token,session,body);
          ensure(current.preview===body.preview,changed,"stale_project",409);
          return;
        }
        const current=await loadClientLogoProject(token,reviewed.length>0);
        usageSessionId=current.sessionId;
        verifyScope(current);
        if(reviewed.length)ensure(JSON.stringify(designEvidence(current.symbolEvidence))===JSON.stringify(reviewed),changed,"stale_project",409);
        ensure(current.sourceRevision===sourceRevision,changed,"stale_project",409);
        ensure(current.brief.name===name,"Change the name in your original project first.","name_locked",409);
        return;
      }
      if(!project)return;
      const current=await load(project.sessionId);
      usageSessionId=current.sessionId;
      verifyScope(current);
      ensure(current.sessionId===project.sessionId && current.sourceRevision===project.sourceRevision,
        "The project changed. Open the latest brief from Admin before continuing.","stale_project",409);
      ensure(current.brief.name===name,"Keep the approved spelling. Change the name in the original project.","name_locked",409);
    }
    ensure(body.confirmed===true && (client || body.enableForTest===true),
      client?"Review and confirm your brief before starting.":"Enable and confirm this paid test before starting.","approval_required",403);
    ensure(typeof requestId==="string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestId),"Invalid action ID.");
    ensure(action==="research" || action==="draw" || action==="refine" || (client && (action==="symbol" || action==="develop")),"Choose a test action.");
    let visual=false;
    let run:string, index:number|undefined, execute:()=>Promise<{costUSD:number;result:Record<string,unknown>}>;
    if(action==="symbol"){
      ensure(token,"Open your saved interview.","sign_in_required",401);
      const {input,preview,focus}=await symbolPreview(token,session,body);
      usageSessionId=(await loadClientLogoProject(token,true)).sessionId;
      ensure(body.preview===preview,changed,"stale_project",409);
      name=input.brief.name;
      run=sha256(session+"."+requestId);
      execute=async()=>{
        const study=await (api.symbols??researchSymbols)(input,focus);
        return {costUSD:study.costUSD,result:{study}};
      };
    } else if (action==="research") {
      if(client)ensure(body.visualConsent===true,"Reload the logo brief to review the new visual research and drawing steps.","approval_required",403);
      visual=client;
      const brief=readDesignBrief(body.brief);
      name=brief.name;
      if(client) {
        ensure(typeof body.sourceRevision==="string" && /^[a-f0-9]{64}$/.test(body.sourceRevision),changed,"invalid_project");
        sourceRevision=body.sourceRevision;
      } else if(body.project!==undefined)project=projectRef(body.project);
      let companion:ReturnType<typeof secondaryBrief>;
      try { companion=secondaryBrief(body.brief,brief.name); }
      catch { throw new LogoError("invalid_secondary_mark","Check the secondary mark choice and use one to three letters for the initials."); }
      // Companion choice controls a separate, later deliverable. It must
      // never constrain the primary's layout or silently generate a second asset.
      if(client && body.designEvidence!==undefined){
        ensure(Array.isArray(body.designEvidence) && body.designEvidence.length<=12 &&
          body.designEvidence.every(v=>typeof v==="string" && v.length<=420),changed,"invalid_project");
        reviewed=body.designEvidence;
      }
      if(client)brief.format="open";
      const adaptive=client || (!companion.secondary && brief.format==="open");
      // PD05 applies only to newly commissioned open admin work. Never read a planner
      // choice from the browser. Bind it to the existing signed study ticket.
      const planner=!client && adaptive ? "PD05" as const : undefined;
      if(body.imageModel!==undefined){
        ensure(planner==="PD05" && !project,"Sunburst requires a new standalone open admin test.");
        imageModel=ADMIN_SUNBURST;
      }
      const variant=imageModel===ADMIN_SUNBURST ? {imageModel:ADMIN_SUNBURST} as const : {};
      const drawingBrief:ClientBrief={...brief,...companion};
      if(client){
        try{
          const intent=readLogoIntent(object(body.brief).logoIntent,drawingBrief);
          if(intent)drawingBrief.logoIntent=intent;
        }catch{throw new LogoError("invalid_logo_intent","Choose up to three available logo types and feelings.");}
      }
      checkPublicText(JSON.stringify(drawingBrief));
      const automatic=body.researchMode==="auto";
      if(automatic){
        // publicTopic is the approved preview. Do not trust it as a search
        // instruction or silently substitute new terms after a brief edit.
        const derived=offerTopic(brief.name,brief.business);
        ensure(planner==="PD05" && !!derived && body.publicTopic===derived,
          "Review the public search terms for this offer before starting.","invalid_topic");
      }
      let topic:string;
      try { topic=logoPublicTopic(typeof body.publicTopic==="string"?body.publicTopic:""); }
      catch { throw new LogoError("invalid_topic","Use 2–85 characters and up to ten public category keywords. Location is optional."); }
      run=sha256(client?session+"."+requestId:requestId);
      execute=async()=>{
        if(namingCulture)drawingBrief.namingCulture=namingCulture;
        else delete drawingBrief.namingCulture;
        const prior=completion?.study;
        const result=prior?await api.research(drawingBrief,topic,"visual",reviewed,undefined,prior):
          adaptive ? await api.research(drawingBrief,topic,client?"visual":"experience",reviewed) : await api.research(drawingBrief,topic);
        const evidence=prior??result;
        const facts=new Set(planLogo(drawingBrief,reviewed).anchors.map(a=>a.label+" — "+a.value));
        if(namingCulture)facts.add("Approved cultural direction — "+namingCulture);
        const hasEvidence=(d:LogoStudy["directions"][number])=>d.source===undefined
          ? !!d.strategy?.basis && facts.has(d.strategy.basis) && !d.strategy.insight
          : evidence.references?.some(r=>r.source===d.source && !!evidence.sources[r.source-1]);
        const verified=client?result.directions.map(primaryOnly).filter(d=>d.strategy?.presentation &&
          hasEvidence(d) && validDevelopmentBrief(drawingBrief,d,"")):[];
        const chosen=client?selectLogoDirections(verified,drawingBrief.logoIntent,prior?.directions):[];
        const study=client ? {...evidence,directions:chosen,explored:chosen.length,
          costUSD:Number(((prior?.costUSD??0)+result.costUSD).toFixed(9))} : planner ? {...result,planner,...variant,
          ...(automatic?{researchMode:"auto",queries:marketQueries(topic).map(query=>withoutPublicPrices(query)).filter(Boolean)}:{})} : result;
        if(client)finishLogoDiagnostics(study.directions);
        // A completion is a new research operation, but retained drawings must
        // keep their original one-use run/index even across repeated finishes.
        const drawRun=completion?.drawRun??run;
        const expires=Date.now()+7200000;
        if(client&&!isLogoTrio(study.directions)&&study.references?.length&&study.references.every(r=>study.sources[r.source-1])){
          const completionTicket=sealCompletion({providerScope:ai.providerScope,sourceRevision:sourceRevision!,
            brief:drawingBrief,topic,reviewed,study,expires,drawRun},session);
          const count=study.directions.length;
          const missing=assignLogoSlots(drawingBrief.logoIntent,study.directions).missing.map(slot=>slot.kind);
          const needed=missing.length===3-count?new Intl.ListFormat("en").format(missing):
            count===0?"three distinct logo ideas":count===1?"two more":"one more";
          const saved=prior?.directions.length===count?"This pass added no new ideas. Your work is saved.":
            count===0?"We saved the research.":count===1?"We saved one logo idea.":"We saved two logo ideas.";
          const message=saved+" We still need "+needed+".";
          const partial=count>0 && count<3 && distinct(study.directions) &&
            study.directions.every(d=>d.strategy?.presentation && hasEvidence(d) && validDevelopmentBrief(drawingBrief,d,""));
          const ticket=partial?seal({providerScope:ai.providerScope,run:drawRun,brief:drawingBrief,sourceRevision,
            visual:true,partial:true,directions:study.directions,expires},session):undefined;
          return {costUSD:result.costUSD,result:{completionTicket,ticket,study,message}};
        }
        // Admin comparisons and completed founder studies still require three.
        if(planner && result.exploration?.issue && !study.directions.length){
          return {costUSD:result.costUSD,result:{study,message:result.exploration.issue+" No drawings were requested."}};
        }
        if (!isLogoTrio(study.directions) || (client && (!study.references?.length || study.directions.some(d=>!d.strategy?.presentation || !hasEvidence(d))))) {
          return {costUSD:result.costUSD,result:{study,message:errors.logo_concepts_incomplete}};
        }
        if(client && drawingBrief.logoIntent && !matchesRequestedSlots(drawingBrief.logoIntent,study.directions)){
          return {costUSD:result.costUSD,result:{study,message:"These proposals missed a requested logo type. No drawings were requested."}};
        }
        if (!study.directions.every(direction=>visual?validDevelopmentBrief(drawingBrief,direction,""):validSketchBrief(drawingBrief,direction,"",planner))) {
          return {costUSD:result.costUSD,result:{study,message:"One or more drawing instructions were too long or contained private text. No drawings were requested."}};
        }
        const exploration=result.exploration;
        if(planner && (!exploration || exploration.issue || result.explored!==exploration.candidates.length ||
          result.explored<3 || result.explored>12 ||
          new Set(exploration.candidates.map(c=>c.id)).size!==result.explored ||
          exploration.selected.length!==3 || new Set(exploration.selected).size!==3 ||
          !exploration.selected.every((id,i)=>exploration.candidates.find(c=>c.id===id)?.hook===study.directions[i].strategy?.feature))){
          return {costUSD:result.costUSD,result:{study,message:errors.logo_concepts_incomplete}};
        }
        const ticket=seal({providerScope:ai.providerScope,run:drawRun,planner,...variant,brief:drawingBrief,...(client?{sourceRevision,visual:true as const}:project?{project}:{}),
          directions:study.directions,expires},session);
        return {costUSD:result.costUSD,result:{ticket,study}};
      };
    } else {
      const ticket=open(body.ticket,session);
      ticketProviderScope=ticket.providerScope;
      if(ticket.imageModel!==undefined){
        ensure(!client && !ticket.visual && !ticket.project && (ticket.planner==="PD04" || ticket.planner==="PD05") &&
          ticket.imageModel===ADMIN_SUNBURST,invalidTicket,"invalid_ticket",403);
        imageModel=ADMIN_SUNBURST;
      }
      // Draw and refinement use the signed source, never a replacement in the request.
      visual=client && ticket.visual===true;
      if(visual&&!ticket.next){
        const valid=ticket.partial? action==="draw" && ticket.directions.length>0 &&
          ticket.directions.length<3 && distinct(ticket.directions) : isLogoTrio(ticket.directions);
        ensure(valid,invalidTicket,"invalid_ticket",403);
      }
      ensure(!ticket.next? action!=="develop":visual && action==="develop" && body.index===ticket.next.index,
        invalidTicket,"invalid_ticket",403);
      project=ticket.project;
      sourceRevision=ticket.sourceRevision;
      name=ticket.brief.name;
      run=ticket.run;
      const id=body.index;
      // One-use continuations need only their signed direction. Older tickets
      // carried all three. The stage and original index are bound above.
      const compact=ticket.next && ticket.directions.length===1;
      ensure(typeof id==="number" && Number.isInteger(id) && id>=0 && id<3 &&
        (compact || id<ticket.directions.length),"Choose one of the researched ideas.");
      index=id;
      const feedback=action==="refine" && typeof body.feedback==="string" ? body.feedback.trim() : "";
      ensure(action!=="refine" || (feedback.length>=2 && feedback.length<=600),"Describe one change.");
      checkPublicText(feedback);
      // Also isolate primary redraws made with an unexpired pre-change ticket.
      const original=ticket.directions[compact?0:id];
      const direction=client && ticket.brief.secondary && ticket.brief.secondary!=="none"
        ? primaryOnly(original) : original;
      const planner=client?undefined:ticket.planner;
      ensure(visual?validDevelopmentBrief(ticket.brief,direction,feedback):validSketchBrief(ticket.brief,direction,feedback,planner),
        "The drawing instructions are too long or contain private text. No drawing was requested or reserved.","invalid_sketch_brief");
      if(visual && ticket.next){
        const next=ticket.next;
        run=sha256(ticket.run+"."+next.nonce);
        execute=async()=>{
          const result=await (api.finish??finishStudy)(ticket.brief,direction,next);
          return {costUSD:result.costUSD,result};
        };
      }else if(visual){
        execute=async()=>{
          const {sample,...result}=await (api.rough??studyRoughs)(ticket.brief,direction,feedback);
          // A rejected pair still has a real receipt. Settle only this phase.
          // No signed authority to buy an edit leaves the server.
          if(result.chosen==="neither")return {costUSD:result.costUSD,result};
          if(!sample || (result.chosen!=="left" && result.chosen!=="right"))throw new ReviewError(result.costUSD);
          // Keep the selected image in a signed, short-lived continuation. No
          // client-selected image, URL, revision or substitute can reach edits.
          const continuation=seal({...ticket,directions:[direction],next:{index:id,nonce:requestId,sample,revision:result.revision,feedback}},session);
          if(continuation.length>62700)throw new ReviewError(result.costUSD);
          return {costUSD:result.costUSD,result:{...result,continuation}};
        };
      }else execute=async()=>{
        const sketch=await api.draw(ticket.brief,direction,feedback,planner,imageModel);
        return {costUSD:sketch.costUSD,result:sketch};
      };
    }
    if(action!=="symbol")await checkProject();
    const isStudy=action==="research" || action==="symbol";
    const cents=completion?LOGO_COMPLETION_CENTS:visual?(isStudy?VISUAL_RESEARCH_CENTS:PHASE_CENTS):isStudy?studyCents:sketchCents;
    // A different browser UUID must not commission this same refill twice.
    const id=completion?sha256(session+".completion."+body.completionTicket):client?sha256(session+"."+requestId):requestId;
    // A first drawing may only be recovered from a project-bound ticket.
    // Check the current consent and revision under the same lock as the read.
    // Standalone admin sketches retain their original one-use behaviour.
    const first=action==="draw"&&(client||!!project);
    const recovery=first||action==="refine"||action==="develop"?redrawRecovery(session,id,body):undefined;
    ensure(!body.recoverOnly||body.recoverOnly===true&&!!recovery,"Select a saved drawing to recover.","invalid_request");
    const retryOf=body.retryOf;
    ensure(retryOf===undefined||client&&recovery&&!body.recoverOnly&&typeof retryOf==="string"&&retryOf!==requestId&&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(retryOf),
      "Select a failed drawing to retry.","invalid_request");
    const retry=retryOf===undefined?undefined:redrawRecovery(session,sha256(session+"."+retryOf),body);
    // Draw, development and refinement replies all carry project data.
    // Re-read the grant and signed revision while the saved reply is read.
    const prior=recovery?await transaction(async()=>{
      await checkProject();
      return recovery.lookup();
    }):undefined;
    if(first&&prior)ensure(body.recoverOnly===true,"This drawing was already requested.","duplicate_request",409);
    // A lookup must never fall through to availability checks or dispatch.
    ensure(!body.recoverOnly||prior,"No matching drawing was found.","redraw_not_found",409);
    if(prior)return client?clientReply(prior):json({...prior,remainingCents:await remainingLogoCents(),heldCents:await unsettledLogoCents()});
    const pending=await unsettledLogoCents();
    // The provider check is free and precedes the durable action lock. Check
    // enough headroom for a complete round before initiating research.
    const remainingDirections=completion?.drawRun ? 3-completion.study.directions.length : 3;
    const required=completion?cents+2*remainingDirections*PHASE_CENTS:visual?(action==="research"?fullStudy:action==="develop"?cents:2*cents):action==="research"?cents+3*sketchCents:cents;
    ensure(testing||await remainingLogoCents()>=required,"The remaining test allowance is too small for this step.","budget_exhausted",402);
    ensure((isStudy?body.providerScope:ticketProviderScope)===ai.providerScope,
      "The AI provider settings changed, or this study has an older permission. Reload the brief and approve the current provider before starting a new study.","provider_consent_required",403);
    const problem=action==="symbol"?"":await api.imageCheck(imageModel);
    ensure(!problem,problem,"image_access_unavailable",503);
    // Reserve the maximum for the chosen provider's drawing and visual review.
    // One approved provider/model snapshot remains pinned for this operation.
    if (isStudy || visual) ensure(await api.meter(pending+(visual&&!isStudy?10:cents)),"The research balance or key could not be verified. No generation was requested.","meter_unavailable",402);
    ensure((client || await adminSessionValid(session)) && logoTrialEnabled(env) && api.ready(),blocked,"trial_disabled",403);
    // Keep the interview locked from the final consent/revision check until
    // funds are reserved. Never hold the transaction during provider work.
    const reservation=await transaction(async()=>{
      await checkProject();
      ensure(avaConsentScopes(await readAISettings()).providerScope===ai.providerScope,
        "The AI provider changed. Reload this brief and approve the current provider.","provider_consent_required",403);
      const hold=await reserveLogoCall({requestId:id,run,action,index,cents},testing,retry?.claimRetry);
      await recovery?.reserve();
      return hold;
    });
    // The signed study is shared by three drawings. A successful second
    // direction must never resolve a failed first one. Development already
    // has a run bound to its signed continuation.
    const operation:UsageOperation|undefined=isStudy?undefined:{
      id:sha256(run+"."+action+"."+index).slice(0,24),attempt:reservation.attempt,
    };
    const usage={engine:"logo" as const,sessionId:usageSessionId,runId:run,brandName:name,operation};
    try {
      const {costUSD,result}=await withAISettings(providerSettings,()=>withUsageContext(usage,async()=>{
        const outcome=await withLogoScope(testing,()=>withLogoDiagnostics({
          enabled:testing&&action==="research",sessionId:usageSessionId,runId:run,completion:!!completion,checkProject,
        },execute));
        const study=outcome.result.study as {directions?:unknown[]}|undefined;
        const incomplete=action==="research"&&(typeof outcome.result.message==="string"||!Array.isArray(study?.directions)||study.directions.length!==3);
        const missingFinal=(action==="draw"||action==="refine"||action==="develop")
          && typeof outcome.result.image!=="string"
          && outcome.result.chosen!=="neither"
          && typeof outcome.result.rough!=="string";
        if(incomplete||missingFinal)await recordUsageFailure({step:action==="research"?"research-search":action==="refine"?"logo_refinement":"logo_generation",provider:"local",model:"logo-policy",errorCode:incomplete?"logo_concepts_incomplete":"logo_output_incomplete"});
        for(const repair of takeRepairs())await recordUsageWarning({step:repair.step,provider:"local",model:"logo-repair",errorCode:"repaired_output"});
        return outcome;
      }));
      if (!Number.isFinite(costUSD) || costUSD<0 || !testing&&costUSD>cents/100) throw Error("sketch_spend_limit");
      // Approval can change during a provider call. Recheck under the owner
      // lock and retain only the financial receipt if access has changed.
      // No artwork, ticket or reusable reply leaves a withdrawn project.
      return await transaction(async()=>{
        try {
          await checkProject();
          if(!client&&project)ensure(await adminSessionValid(session),"Please sign in to IMPRINT admin.","admin_required",401);
        }catch(error){
          if(!(error instanceof LogoError))throw error;
          await settleLogoCall(reservation,costUSD);
          return client?clientError(error):json({error:error.code,message:error.message},error.status);
        }
        await recovery?.save(result);
        const remainingCents=await settleLogoCall(reservation,costUSD);
        if(client)return clientReply(result);
        return json({...result,remainingCents,heldCents:await unsettledLogoCents()});
      });
    } catch (error) {
      const code=error instanceof Error ? error.message : "";
      // Provider calls can return 200 and still fail cost or result checks.
      // Do not count a recorded HTTP rejection again as a local policy failure.
      if(operation?.lastStatus!=="failed"){
        try{
          const step=action==="research"?"research-search":action==="refine"?"logo_refinement":"logo_generation";
          await withUsageContext(usage,()=>recordUsageFailure({step,provider:"local",model:"logo-policy",errorCode:error instanceof ReviewError?error.inspectionCode??code:code}));
        }catch{/* keep the generation error */}
      }
      const studyError=isStudy && error instanceof StudyError ? error : undefined;
      const verified=error instanceof ReviewError?error.settledUSD:studyError?.verifiedCostUSD;
      // A rejected HTTP request or a settled review failure has a definite
      // outcome. Never unlock a lost response, timeout or invalid receipt.
      // A provider refusal without a verified cost retains its original hold.
      if (!testing&&(studyError?.overrun || code==="sketch_spend_limit" || code==="invalid_sketch_usage")) await haltLogoTest();
      else if(client&&recovery&&(error instanceof ReviewError||/^sketch_provider_(400|401|403|404|413|415|422|429|503)$/.test(code))){
        await transaction(async()=>{
          if(verified!==undefined)await settleLogoCall(reservation,verified);
          await recovery.markFailed(reservation.attempt);
        });
        return clientReply({error:"redraw_retry_available",message:action==="develop"?
          "We couldn’t finish the ink drawing. Your pencil studies are saved.":"This drawing failed. Your earlier work is saved."},502);
      }else if(verified!==undefined)await settleLogoCall(reservation,verified);
      if(error instanceof AIProviderError)return client?clientError(error):json({error:error.code,provider:error.provider,message:providerFailureMessage(error),remainingCents:await remainingLogoCents(),heldCents:await unsettledLogoCents()},503);
      if(client){
        const message=action==="symbol"?"The symbol study couldn’t be completed. Your saved choices are unchanged. No automatic retry was made.":
          code==="logo_visual_evidence_missing"?"The sources didn’t yield a usable visual reference. No sketch was commissioned. Try more specific public design keywords.":
          action==="research"?"The research couldn’t be completed. No sketches were requested.":
          code==="invalid_visual_review"?"The visual review could not be completed reliably. No automatic retry was made.":
          action==="develop"?"The ink or its review couldn’t be completed. Your pencil studies are saved. No automatic retry was made.":
          "This sketch couldn’t be completed. Your earlier work is saved.";
        return clientReply({error:"generation_failed",message},502);
      }
      const status=code.match(/^sketch_provider_([1-5]\d\d)$/)?.[1];
      const known=Object.prototype.hasOwnProperty.call(errors,code);
      const stage=studyError?.stage;
      const label=stage==="concepts"?"Concept development":"Public search";
      let message=known ? errors[code] : status ? ai.providerLabel+" declined the image request (HTTP "+status+")."
        : "The provider response could not be verified.";
      if (studyError?.overrun) message="Research exceeded its cost limit. Further testing is paused.";
      else if (action==="research") {
        if (stage && code==="logo_research_cost_unverified") message=label+" stopped because the provider cost could not be verified.";
        message+=verified!==undefined ? (studyError?.costBasis==="conservative_hold"?" The completed research retains a conservative $"+verified.toFixed(4)+" allowance, including unpriced search credits.":studyError?.costBasis==="estimated"?" Completed research is estimated at $"+verified.toFixed(4)+".":" The provider reported $"+verified.toFixed(4)+" for completed research.")
          : " $"+(cents/100).toFixed(2)+" is reserved for this attempt.";
      }
      return json({error:known || status ? code : "provider_failed",message,
        remainingCents:await remainingLogoCents(),heldCents:await unsettledLogoCents()},502);
    }
  } catch (e) {
    if(client)return clientError(e);
    if(e instanceof AIProviderError)return json({error:e.code,provider:e.provider,message:providerFailureMessage(e)},503);
    if(e instanceof LogoError || e instanceof Problem) return json({error:e.code,message:e instanceof LogoError?e.message:"Check the request size.",
      remainingCents:await remainingLogoCents(),heldCents:await unsettledLogoCents()},e.status);
    return json({error:"trial_unavailable",message:"The test could not be completed safely. Check the budget before starting again."},503);
  }
}
