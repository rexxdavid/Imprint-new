// Flag-gated Identity HTTP handlers. Disabled systems return 404 so live
// Ava and Naming routes stay unchanged. Client and admin logo requests have
// separate authentication and explicit grants, with a single spend ledger.

import { studioAllowance } from "../studio-live/allowance";
import { approvedProject } from "../studio-live/project";
import { approvedClientRuntime, approvedQaRuntime } from "../ava-runtime";
import { saveExistingName } from "../naming-api";
import { NamingProblem } from "../naming-state";
import { bounded, Problem } from "../ava-api";
import { stateKey } from "../ava-store";
import type {LogoProject} from "./logo-contract";
import { LogoError, object } from "./logo-engine";
import { BriefChanged, studioBrief as checkIdentityBrief } from "../shared-brief-store";
import { clientTesting } from "../client-testing";
import { previewRegistration, registerSubmission, submitSelection } from "./register-submission";
import { applyCustomerDecision } from "./customer-decision";
import { requireIdentityFontCoverage } from "./font-coverage";
import {retainedChoices,retainedDraft} from "./retained-master";
import { loadClientLogoProject, loadReviewLogoProject,loadKeptProject,originalFile } from "./logo-project";
import { maxSubmissionBytes, readReview, reviewStatus, reviewDecision, followUpReview } from "./review-submission";
import { adminSessionValid, openAdminSession } from "../auth";
import { sql, transaction } from "../db";
import { assertSameOrigin, isSameOriginRequest, clientToken, json, readCookie, readJson, sha256 } from "../http";
import { emptyApprovalLedger, recordAdminException } from "./approvals";
import { IdentityDisabledError, identitySystemEnabled, requireIdentitySystem } from "./flag";
import { handleClientLogo, handlePaidLogo } from "./logo-test-api";
import { handleLogoRequest } from "./logo-api";
import { liveSketchGenerationAuthorised } from "./sketchbook-adapter";
import { persistPhase6Records } from "./phase6-persist";
import { buildStudioHandoffV1, evaluateStudioHandoffReadiness, handoffBlockedError } from "./studio-handoff";
import { inspectTrackC } from "./reconstruction";
import { applyTargetedRefinement, emptyRefinementLedger, RefinementError } from "./refinement";
import { createIdentityStore, IdentityStoreError } from "./store";
import { buildAdminInspectionView, buildCustomerWorkspaceView } from "./identity-view";
import type { AdminExceptionKind, CustomerApprovalKind, IdentityState, TargetedRefinementScope } from "./types";

export const IDENTITY_API_PREFIX = "identity";

function disabled(): Response {
  return json({ error: "Not found." }, 404);
}

function envOf(env?: Record<string, string | undefined>) {
  return env ?? process.env;
}

// The session credential establishes ownership only. Read the current grant,
// not a cached identity flag, and hold the same session → Ava lock order used
// for withdrawal through the last state read or write. No provider calls here.
async function withIdentityConsent(
  access: {token:string}|{id:string},
  work: (sessionId:string)=>Promise<Response>,
):Promise<Response>{
  return transaction(async()=>{
    const client="token" in access;
    const [owner]=await sql<{id:string;semantic_consent:boolean;semantic_consent_revision:number}>(
      "select id,semantic_consent,semantic_consent_revision from sessions where "+
        (client?"resume_token_hash=$1":"id=$1")+" for update",
      [client?sha256(access.token):access.id]);
    if(!owner)return disabled();
    if(owner.semantic_consent!==true||!Number.isSafeInteger(owner.semantic_consent_revision))
      return json({error:"consent_required"},403);
    const [grant]=await sql<{revision:unknown}>(
      "select payload->'consent_revision' as revision from discovery_assessment_groups where session_id=$1 and "+
      stateKey+" for update",[owner.id]);
    if(grant?.revision!==owner.semantic_consent_revision)return json({error:"consent_required"},403);
    return work(owner.id);
  });
}

// The browser projection intentionally omits private evidence and the pointer
// to the shared brief. Re-read those server-side under the authenticated owner
// lock when a test proof replaces the operator's registration step.
async function saveSelection(sessionId:string,project:LogoProject,body:Record<string,unknown>,env:Record<string,string|undefined>){
  const source=clientTesting()?await loadReviewLogoProject(sessionId):project;
  if(source.sessionId!==sessionId||source.sourceRevision!==project.sourceRevision)
    throw new IdentityStoreError("brief_changed");
  return submitSelection({sql,transaction},source,body,env);
}

function storeFor(sessionId: string) {
  const store=createIdentityStore(sessionId, { sql, transaction });
  // A read-only preview or handoff must never surface a superseded approval.
  return {...store,async readState(lock=false){
    const state=await store.readState(lock);
    await checkIdentityBrief(sql,sessionId,state);
    return state;
  }};
}

async function readState(sessionId: string): Promise<IdentityState> {
  return storeFor(sessionId).readState();
}

// A link preview or a second tab must not create snapshots or change the
// identity revision bound to Studio. Rebuild from current approvals on every
// read. Reuse the recorded issue date or the final customer approval date.
function currentHandoff(state: IdentityState) {
  const issued = state.production_handoff?.generated_at ??
    state.approvals?.customer.find(item => item.kind === "identity_system")?.at;
  return buildStudioHandoffV1(state, issued);
}

function requireRevision(body: Record<string, unknown> | null, state: IdentityState): void {
  if (!body || !Number.isSafeInteger(body.revision) || body.revision !== state.revision) {
    throw new IdentityStoreError("stale_revision", 409);
  }
}

function asKind(value: unknown): CustomerApprovalKind | null {
  return value === "logo_direction" || value === "identity_system" ? value : null;
}

function asExceptionKind(value: unknown): AdminExceptionKind | null {
  return value === "raster_only_keep_logo" || value === "track_c_human_inspection" || value === "commercial_font_licence"
    ? value
    : null;
}

function refinementScope(body: Record<string, unknown>): TargetedRefinementScope {
  const must = Array.isArray(body.must_stay_intact) ? body.must_stay_intact.filter((item): item is string => typeof item === "string" && item.trim().length > 0) : [];
  return {
    engine: typeof body.engine === "string" ? body.engine.trim() : "",
    element: typeof body.element === "string" ? body.element.trim() : "",
    must_change: typeof body.must_change === "string" ? body.must_change.trim() : "",
    must_stay_intact: must,
  };
}

async function requireAdmin(request: Request): Promise<Response | null> {
  const admin = openAdminSession(readCookie(request, "imprint_admin")) ?? "";
  if (!(await adminSessionValid(admin))) return json({ error: "Sign in required." }, 401);
  return null;
}

export async function handleIdentityApi(
  request: Request,
  path: string[],
  env: Record<string, string | undefined> = process.env,
): Promise<Response> {
  if (!identitySystemEnabled(envOf(env))) return disabled();
  try {
    requireIdentitySystem(envOf(env));
    if (request.method !== "GET" && request.method !== "HEAD") {
      const csrf = assertSameOrigin(request);
      if (csrf) return csrf;
    }
    const live = liveSketchGenerationAuthorised(envOf(env));
    const key = path.join("/");
    const confirming = key === "confirm-name" && request.method === "POST";
    if (confirming || (key === "submission" && (request.method === "GET" || request.method === "POST"))) {
      const token = clientToken(request);
      if (!token) return json({error:"sign_in_required"},401);
      let body: Record<string,unknown> | undefined;
      if(request.method === "POST"){
        if(!isSameOriginRequest(request) ||
          request.headers.get("content-type")?.split(";")[0].trim() !== "application/json")
          return json({error:"same_origin_required"},403);
        const bytes = await bounded(request,confirming?8192:maxSubmissionBytes);
        try {body = object(JSON.parse(bytes.toString("utf8")));}
        catch {return json({error:"invalid_submission"},400);}
      }
      return await withIdentityConsent({token},async sessionId=>{
        // Same owner, consent, name and artwork protection checks as the study.
        if(confirming&&body){
          const name=await saveExistingName(token,body);
          // Rejecting the resolved brief must also roll back the name.
          const project=await loadClientLogoProject(token).catch(error=>{
            if(error instanceof LogoError&&error.code==="logo_kept")return loadKeptProject(token);
            throw error;
          });
          if(project.nameSource!=="kept"||project.brief.name!==name)throw new IdentityStoreError("name_unavailable");
          return json({confirmed:true});
        }
        const db={sql,transaction};
        if(!body){
          const registered=(await readState(sessionId)).registration;
          if(registered){
            const current=await reviewStatus(db,sessionId,registered.sourceRevision);
            if(current.revision!==registered.reviewRevision || current.proof!==registered.proof)
              throw new IdentityStoreError("review_changed");
            if(registered.testProof){
              if(!clientTesting()||current.status!=="test_proof")throw new IdentityStoreError("invalid_test_proof");
              return json({...current,testing:true});
            }
            return json({...current,status:"approved"});
          }
        }
        const project=await loadClientLogoProject(token).catch(error=>{
          if(error instanceof LogoError && error.code==="logo_kept" && (!body || body.action==="follow_up"))
            return loadKeptProject(token);
          throw error;
        });
        if(body?.action==="follow_up")return json(await followUpReview(db,project,body));
        const result=body?await saveSelection(sessionId,project,body,env):await reviewStatus(db,sessionId,project.sourceRevision);
        return json(clientTesting()?{...result,testing:true}:result);
      });
    }
    if (key === "logo/client") return await handleClientLogo(request,env);
    if (key === "logo/test") return await handlePaidLogo(request,env);
    if (key === "logo") return await handleLogoRequest(request);

    if (key === "generate" || key.startsWith("generate/") || key === "sketches" || key.startsWith("sketches/")) {
      if (!live) return disabled();
      return json({ error: "live_generation_not_authorised_in_phase6" }, 403);
    }

    if (key === "handoff" && request.method === "GET") {
      const token = clientToken(request);
      if (!token) return json({ error: "This interview link isn't open on this device yet." }, 401);
      return await withIdentityConsent({token},async sessionId=>{
        const store = storeFor(sessionId);
        const state = await store.readState();
        const readiness = evaluateStudioHandoffReadiness(state);
        if (!readiness.ok) return json({ error: "studio_handoff_blocked", blockers: readiness.blockers }, 409);
        try {
          return json({ ...currentHandoff(state), revision: state.revision });
        } catch (error) {
          const blockers = handoffBlockedError(error);
          if (blockers) return json({ error: "studio_handoff_blocked", blockers }, 409);
          throw error;
        }
      });
    }

    if (key==="kept"&&request.method==="POST"){
      const token=clientToken(request);
      if(!token)return json({error:"sign_in_required"},401);
      const body=await readJson(request);
      if(!body)return json({error:"invalid_choices"},400);
      return await withIdentityConsent({token},async sessionId=>{
        const project=await loadKeptProject(token);
        const draft=retainedDraft(project,body);
        if(!draft)throw new IdentityStoreError("choices_changed");
        return json(await saveSelection(sessionId,project,draft,env));
      });
    }
    if(key==="kept/original"&&request.method==="GET"){
      const token=clientToken(request);
      if(!token)return json({error:"sign_in_required"},401);
      return await withIdentityConsent({token},async id=>{
        const state=await readState(id);
        if(!state.registration?.originalDigest||!buildCustomerWorkspaceView(state,live).approvals.identity_system)
          return json({error:"approval_required"},409);
        const bytes=await originalFile(id,state.registration.originalDigest);
        return new Response(new Uint8Array(bytes),{headers:{"Content-Type":"application/pdf","Content-Disposition":'attachment; filename="Original-logo.pdf"',
          "Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"sandbox"}});
      });
    }
    if (key === "workspace" && request.method === "GET") {
      const token = clientToken(request);
      if (!token) return json({ error: "This interview link isn't open on this device yet." }, 401);
      return await withIdentityConsent({token},async sessionId=>{
        const state = await readState(sessionId);
        const view=buildCustomerWorkspaceView(state,live);
        if(!state.registration&&!state.typography&&!state.colour&&!state.approvals?.customer.length){
          try{
            const project=await loadKeptProject(token);
            const choices=retainedChoices(project);
            if(choices&&choices.types.length&&choices.colours.length&&project.keptMaster){
              view.kept={...choices,...(clientTesting()?{testing:true as const}:{}),revision:(await reviewStatus({sql,transaction},sessionId)).revision};
              view.brand.approved_name=project.brief.name;
              view.logo={...view.logo,present:true,svg:project.keptMaster.svg,svg_renderable:true,paper:choices.colours[0].paper};
            }else view.originalReview=true;
          }catch(error){
            if(!(error instanceof LogoError))throw error;
            if(error.code==="original_review_required")view.originalReview=true;
            if(error.code==="name_required")view.confirmName=true;
          }
        }
        return json(view);
      });
    }

    if (key === "approve" && request.method === "POST") {
      const token = clientToken(request);
      if (!token) return json({ error: "This interview link isn't open on this device yet." }, 401);
      const body = await readJson(request);
      return await withIdentityConsent({token},async sessionId=>{
        const kind = asKind(body?.kind);
        if (!kind) return json({ error: "invalid_approval_kind" }, 400);
        const store = storeFor(sessionId);
        const state = await store.readState();
        requireRevision(body, state);
        const next=applyCustomerDecision(state,kind,env);
        if(kind==="identity_system")await requireIdentityFontCoverage(state);
        const stored = await persistPhase6Records({
          store,
          expectedRevision: state.revision,
          state: next,
          approvals: next.approvals,
          registry: next.asset_registry,
        });
        return json(buildCustomerWorkspaceView(stored, live));
      });
    }

    if (key === "refine" && request.method === "POST") {
      const token = clientToken(request);
      if (!token) return json({ error: "This interview link isn't open on this device yet." }, 401);
      const body = await readJson(request);
      return await withIdentityConsent({token},async sessionId=>{
        if (!body) return json({ error: "invalid_refinement_scope" }, 400);
        const store = storeFor(sessionId);
        const state = await store.readState();
        requireRevision(body, state);
        const registry = state.asset_registry ?? { schema: "asset-registry/v1" as const, session_id: sessionId, assets: [] };
        const target = typeof body.target_asset_id === "string" && body.target_asset_id.trim()
          ? [body.target_asset_id.trim()]
          : registry.assets.filter((asset) => asset.kind === "logo_variant").map((asset) => asset.asset_id);
        const result = applyTargetedRefinement({
          ledger: state.refinement_ledger ?? emptyRefinementLedger(),
          cost_ledger: state.cost_ledger,
          request: refinementScope(body),
          registry,
          target_asset_ids: target.length ? target : ["logo-primary"],
          customer_refinement_requested: true,
          env,
        });
        if (result.status !== "applied") return json({ error: result.status, refinement: result.ledger }, 409);
        const stored = await persistPhase6Records({
          store,
          expectedRevision: state.revision,
          state: { ...state, cost_ledger: result.cost_ledger, refinement_ledger: result.ledger, asset_registry: result.registry },
          refinement: result.ledger,
          registry: result.registry,
        });
        return json(buildCustomerWorkspaceView({ ...stored, cost_ledger: result.cost_ledger }, live));
      });
    }

    const adminMatch = key.match(/^admin\/([^/]+)(?:\/(exception|track-c|handoff|submission|allowance|delivery))?$/);
    if (adminMatch) {
      const denied = await requireAdmin(request);
      if (denied) return denied;
      const id = decodeURIComponent(adminMatch[1]);
      const action = adminMatch[2];
      const body = request.method==="POST"?await readJson(request):null;
      return await withIdentityConsent({id},async sessionId=>{
        if(action==="delivery"&&(request.method==="GET"||request.method==="POST")){
          const runtime=env as NodeJS.ProcessEnv;
          if(env.IMPRINT_STUDIO_ENABLED!=="1"||env.IMPRINT_REQUIRE_DATABASE!=="1"||
             !(approvedQaRuntime(runtime)||approvedClientRuntime(runtime)))return disabled();
          if(request.method==="POST"&&(!isSameOriginRequest(request)||request.headers.get("content-type")?.split(";")[0]!=="application/json"))
            return json({error:"same_origin_required"},403);
          const {reviewDelivery}=await import("../studio-live/delivery-review");
          return reviewDelivery(sessionId,request,body,sha256("studio-admin:"+openAdminSession(readCookie(request,"imprint_admin"))));
        }
        if (action === "allowance" && (request.method==="GET"||request.method==="POST")) {
          const runtime=env as NodeJS.ProcessEnv;
          if(env.IMPRINT_STUDIO_ENABLED!=="1"||env.IMPRINT_REQUIRE_DATABASE!=="1"||
            !(approvedQaRuntime(runtime)||approvedClientRuntime(runtime)))return disabled();
          const posting=request.method==="POST";
          if(posting&&(!isSameOriginRequest(request)||request.headers.get("content-type")?.split(";")[0]!=="application/json"))
            return json({error:"same_origin_required"},403);
          const state=await createIdentityStore(sessionId,{sql,transaction}).readState(true);
          const brief=await checkIdentityBrief(sql,sessionId,state);
          let version:string;
          try{version=approvedProject(state,sessionId,brief).lock.identityDigest;}
          catch{return json({error:"approved_identity_required"},409);}
          const actor=sha256("studio-admin:"+openAdminSession(readCookie(request,"imprint_admin")));
          return json(await studioAllowance(sql,sessionId,version,posting?{actor,body}:undefined));
        }
        if (action === "submission" && request.method === "POST") {
          if(!body)return json({error:"invalid_decision"},400);
          return await transaction(async()=>{
            const state=await readState(sessionId);
            if(state.registration && body.action==="register" && body.reviewRevision===state.registration.reviewRevision &&
               body.proof===state.registration.proof)return json(buildAdminInspectionView(sessionId,state,live));
            const project=await loadReviewLogoProject(sessionId);
            if(body.action==="changes"){
              requireRevision(body,state);
              await reviewDecision({sql,transaction},project,body,false);
              return json(buildAdminInspectionView(sessionId,state,live));
            }
            const stored=await registerSubmission({sql,transaction},project,body,env);
            return json(buildAdminInspectionView(sessionId,stored,live));
          });
        }
        if (action === "submission" && request.method === "GET") {
          return await transaction(async()=>{
            const state=await readState(sessionId);
            if(state.registration)return json({registered:true,revision:state.registration.reviewRevision});
            const data=await readReview({sql,transaction},sessionId);
            if(data.draft){
              // Hide a superseded brief and respect any consent withdrawal.
              const current=await loadReviewLogoProject(sessionId);
              if(current.sourceRevision!==data.draft.sourceRevision)return json({error:"brief_changed"},409);
              const recovery=previewRegistration(current,data);
              const receipt=await reviewStatus({sql,transaction},sessionId,current.sourceRevision);
              return json({...data,receipt,...(recovery.status!=="unchanged"?{recovery}:{})});
            }
            return json(data);
          });
        }
        const store = storeFor(sessionId);
        const state = await store.readState();

        if (!action && request.method === "GET") {
          return json(buildAdminInspectionView(sessionId, state, live));
        }

        if (action === "handoff" && request.method === "GET") {
          const readiness = evaluateStudioHandoffReadiness(state);
          if (!readiness.ok) return json({ error: "studio_handoff_blocked", blockers: readiness.blockers, inspection: buildAdminInspectionView(sessionId, state, live) }, 409);
          try {
            const handoff = currentHandoff(state);
            return json({ handoff, inspection: buildAdminInspectionView(sessionId, state, live) });
          } catch (error) {
            const blockers = handoffBlockedError(error);
            if (blockers) return json({ error: "studio_handoff_blocked", blockers }, 409);
            throw error;
          }
        }

        if (action === "exception" && request.method === "POST") {
          requireRevision(body, state);
          const kind = asExceptionKind(body?.kind);
          const actor = typeof body?.actor === "string" ? body.actor : "";
          const reason = typeof body?.reason === "string" ? body.reason : "";
          if (!kind) return json({ error: "invalid_exception_kind" }, 400);
          const approvals = recordAdminException(state.approvals ?? emptyApprovalLedger(), {
            kind,
            actor,
            reason,
            asset_id: typeof body?.asset_id === "string" ? body.asset_id : undefined,
            family: typeof body?.family === "string" ? body.family : undefined,
            approved: body?.approved !== false,
            env,
          });
          const stored = await persistPhase6Records({
            store,
            expectedRevision: state.revision,
            state: { ...state, approvals, production_handoff: undefined },
            approvals,
          });
          return json(buildAdminInspectionView(sessionId, stored, live));
        }

        if (action === "track-c" && request.method === "POST") {
          requireRevision(body, state);
          if (state.registration?.testProof || !state.reconstruction || state.reconstruction.track !== "C") {
            return json({ error: "track_c_inspection_not_required" }, 409);
          }
          const actor = typeof body?.actor === "string" ? body.actor.trim() : "";
          const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
          const notes = typeof body?.notes === "string" ? body.notes.trim() : reason;
          if (!actor || !reason) return json({ error: "approval_actor_required" }, 400);
          const reconstruction = inspectTrackC(state.reconstruction, {
            by: actor,
            at: new Date().toISOString(),
            approved: body?.approved !== false,
            notes,
          });
          const approvals = recordAdminException(state.approvals ?? emptyApprovalLedger(), {
            kind: "track_c_human_inspection",
            actor,
            reason,
            asset_id: typeof body?.asset_id === "string" ? body.asset_id : "logo-primary",
            approved: body?.approved !== false,
            env,
          });
          const stored = await persistPhase6Records({
            store,
            expectedRevision: state.revision,
            state: { ...state, reconstruction, approvals },
            approvals,
            reconstruction,
          });
          return json(buildAdminInspectionView(sessionId, stored, live));
        }
        return disabled();
      });
    }

    return disabled();
  } catch (error) {
    if (error instanceof BriefChanged)return json({error:"brief_changed"},409);
    if (error instanceof LogoError || error instanceof Problem || error instanceof NamingProblem) return json({error:error.code},error.status);
    if (error instanceof IdentityDisabledError) return disabled();
    if (error instanceof IdentityStoreError) return json({ error: error.code }, error.status);
    if (error instanceof RefinementError) return json({ error: error.code }, 409);
    if (error instanceof Error && /approval_|cannot_approve|logo_direction|inspection_|track_c/.test(error.message)) {
      return json({ error: error.message }, 409);
    }
    throw error;
  }
}

export function identityApiStaysDisabled(env: Record<string, string | undefined>): boolean {
  return !identitySystemEnabled(env);
}
