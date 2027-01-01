import assert from "node:assert/strict";
import test from "node:test";
import {checkOcrSpelling} from "../src/lib/identity-engine/ocr-check";
import {emptyApprovalLedger,recordCustomerApproval,recordAdminException} from "../src/lib/identity-engine/approvals";
import {buildCustomerWorkspaceView} from "../src/lib/identity-engine/identity-view";
import {applyCustomerDecision} from "../src/lib/identity-engine/customer-decision";
import {prepareRegistration,previewRegistration,registerSubmission} from "../src/lib/identity-engine/register-submission";
import {requireReviewFontCoverage,requireIdentityFontCoverage} from "../src/lib/identity-engine/font-coverage";
import {buildStudioHandoffV1,evaluateStudioHandoffReadiness,validateStudioHandoffV1} from "../src/lib/identity-engine/studio-handoff";
import {proofSvg} from "../src/lib/identity-engine/production-formats";
import {deriveMonochromeVariant,validateProductionSvg} from "../src/lib/identity-engine/production-validator";
import {outlineNodeLimit} from "../src/lib/identity-engine/validators";
import {approvedProject,guideRules} from "../src/lib/studio-live/project";
import {assertStudioMaster} from "../src/lib/studio-live/master";
import {compactProofSummary,evaluateRenderProofs,renderProofsPass} from "../src/lib/identity-engine/render-proofs";
import {sha256Hex} from "../src/lib/identity-engine/digest";
import {readReview,reviewDecision,reviewSelection,reviewStatus,writeReview} from "../src/lib/identity-engine/review-submission";
import {freshIdentityState,createIdentityStore,type IdentityDb} from "../src/lib/identity-engine/store";
import {gate4TechnicalWithoutApprovals} from "../src/lib/identity-engine/supervisor-gate4";
import type {LogoProject} from "../src/lib/identity-engine/logo-contract";

const env={IMPRINT_ENABLE_IDENTITY_SYSTEM:"1"};
const project:LogoProject={sessionId:"test-session",sourceRevision:"c".repeat(64),nameSource:"kept",sources:[],
  publicTopic:"sewing",brief:{name:"iVe",business:"Repair",positioning:"Heirlooms",audience:"Tailors",personality:"quiet",
    meaning:"Sewing",research:"",avoid:"",use:"Labels",format:"open",preference:"open"},
  styleEvidence:{typeSignals:[],colourSignals:[],typeLock:"open",colourLock:"open",research:[]}};
const shape=(path:string,ink="#001122")=>proofSvg({width:14,height:14,paths:[path]},ink);
const triangle="M2 2L12 2L7 12Z";
const body={revision:0,proof:"b".repeat(64),sourceRevision:project.sourceRevision,
  logo:shape(triangle),display:"Lora",body:"Figtree",weight:700,bodyWeight:400,paper:"#FFFFFF",
  colours:[{role:"canvas",name:"White",hex:"#FFFFFF",proportion:65},{role:"ink",name:"Navy",hex:"#001122",proportion:35}]};
const decision={action:"register",revision:0,reviewRevision:1,proof:body.proof,actor:"Reviewer",lettering:"iVe",
  inspected:true,fontsChecked:true,research:"A seam bends around the V",notes:"Stitch width follows the V in the lettering"};
const selection={revision:1,draft:reviewSelection(project,body)};
const prepare=()=>prepareRegistration(project,freshIdentityState(),selection,decision,env).next;

// Only the identity row and snapshot operations used by the production store.
function memoryStore():IdentityDb{
  const rows=new Map<string,unknown>();
  return {
    async transaction(work){return work();},
    async sql<T>(query:string,args:unknown[]=[]):Promise<T[]>{
      const key=String(args[1]);
      if(query.includes("jsonb_to_recordset")){
        for(const {k,v} of JSON.parse(String(args[2])))rows.set(k,v);
        return [];
      }
      if(query.startsWith("delete"))return [];
      if(query.includes("evidence_key like"))return [...rows].filter(([k])=>k.startsWith(key.slice(0,-1)))
        .map(([evidence_key,payload])=>({evidence_key,payload})) as T[];
      if(query.startsWith("select"))return rows.has(key)?[{payload:structuredClone(rows.get(key))}] as T[]:[];
      assert.match(query,/insert into discovery_assessment_groups/);
      const data=String(args[3]);
      assert.ok(Buffer.byteLength(data)<=50_000);
      if(query.includes("do nothing")&&rows.has(key))return [];
      rows.set(key,JSON.parse(data));
      return [{evidence_key:key}] as T[];
    }
  };
}

test("Font coverage accepts actual Nigerian copy through approved fallback while retaining selected cuts",async()=>{
  const selection={display:"Lora",weight:700,body:"Atkinson Hyperlegible",bodyWeight:400};
  const original=structuredClone(selection);
  await requireReviewFontCoverage(project,selection);
  const examples:LogoProject[]=[
    {...project,brief:{...project.brief,name:"Ṣọlá"}},
    {...project,brief:{...project.brief,meaning:"Founded by Ṣadé"}},
    {...project,brief:{...project.brief,business:"Daily care in Ọ̀yọ́"}},
    {...project,launch:{value:"Ọ̀yọ́",provenance:"supplied"}},
    {...project,buying:{price:{value:"₦18,000 per bottle",provenance:"supplied"}}},
  ];
  for(const source of examples){
    await requireReviewFontCoverage(source,selection);
    await requireReviewFontCoverage(source,{display:"Noto Sans",weight:700,body:"Noto Sans",bodyWeight:400});
  }
  assert.deepEqual(selection,original,"Coverage must not replace the selected primary faces");
  const serif={display:"Fraunces",weight:700,body:"Noto Sans",bodyWeight:400};
  await requireReviewFontCoverage({...project,brief:{...project.brief,name:"Ìlérí"}},serif);
  await requireReviewFontCoverage({...project,brief:{...project.brief,name:"Ọ́lá"}},serif);
  await assert.rejects(requireReviewFontCoverage({...project,brief:{...project.brief,name:"Hidden 🪐"}},selection),error=>{
    assert.equal((error as Error).message,"font_copy_unsupported");
    assert.doesNotMatch(String(error),/Hidden|🪐/);
    return true;
  });
});

test("Font coverage rejects an unsupported submission before it is queued or spends anything",async t=>{
  const db=memoryStore();
  let requests=0;
  t.mock.method(globalThis,"fetch",async()=>{requests++;throw Error("unexpected network request");});
  const unsupported:LogoProject={...project,brief:{...project.brief,business:"Hidden 🪐"}};
  await assert.rejects(writeReview(db,unsupported,{...body,body:"Atkinson Hyperlegible"}),/font_copy_unsupported/);
  const queued=await reviewStatus(db,project.sessionId);
  assert.equal(queued.revision,0);
  assert.equal(queued.status,undefined);
  assert.equal((await createIdentityStore(project.sessionId,db).readState()).revision,0);
  assert.equal(requests,0);
  const priced:LogoProject={...project,buying:{price:{value:"₦18,000",provenance:"supplied"}}};
  await writeReview(db,priced,{...body,body:"Atkinson Hyperlegible"});
  assert.equal((await reviewStatus(db,project.sessionId)).status,"queued");
  const accepted=await readReview(db,project.sessionId);
  assert.ok(accepted.draft,"The supported submission is persisted for review");
  assert.equal(accepted.draft.body,"Atkinson Hyperlegible");
  assert.equal(requests,0);
});

test("Font coverage rechecks legacy queued type and current founder copy before approval",async()=>{
  const db=memoryStore(),store=createIdentityStore(project.sessionId,db);
  const typed={...body,body:"Atkinson Hyperlegible"};
  // The old queue did not carry private buying copy through font preflight.
  // Reproduce that persisted selection, then use the complete current source
  // at the registration boundary, which owns that local review evidence.
  await writeReview(db,project,typed);
  const unsupported:LogoProject={...project,launch:{value:"Hidden 🪐",provenance:"supplied"}};
  await assert.rejects(registerSubmission(db,unsupported,decision,env),/font_copy_unsupported/);
  assert.equal((await reviewStatus(db,project.sessionId)).status,"queued");
  assert.equal((await store.readState()).revision,0);
  const draft=reviewSelection(project,typed);
  const registered=prepareRegistration(project,freshIdentityState(),{revision:1,draft},decision,env).next;
  await requireIdentityFontCoverage(registered);
  const founder={...registered,context:{...registered.context!,founder_story:{value:"Ṣadé started in Ọ̀yọ́.",provenance:"supplied" as const}}};
  await requireIdentityFontCoverage(founder);
  const launch={...registered,context:{...registered.context!,launch:{value:"Ọ̀yọ́",provenance:"supplied" as const}}};
  await requireIdentityFontCoverage(launch);
  const priced:LogoProject={...project,buying:{price:{value:"₦18,000",provenance:"supplied"}}};
  await registerSubmission(db,priced,decision,env);
  assert.equal((await store.readState()).typography?.roles.find(role=>role.role==="body")?.face.family,"Atkinson Hyperlegible");
  assert.equal(founder.approvals?.customer.length??0,0);
  assert.equal(founder.typography?.roles.find(role=>role.role==="body")?.face.family,"Atkinson Hyperlegible");
});

test("LG06 exact case keeps internal capitals and canonically equivalent accents",()=>{
  assert.ok(checkOcrSpelling({approved_name:"iVe",detected_text:"IVE"}).blocked);
  assert.ok(checkOcrSpelling({approved_name:"ABC",detected_text:"abc",exactCase:true}).blocked);
  assert.ok(!checkOcrSpelling({approved_name:"iVe",detected_text:"iVe",exactCase:true}).blocked);
  assert.ok(!checkOcrSpelling({approved_name:"Òwú",detected_text:"Òwú".normalize("NFD"),exactCase:true}).blocked);
  assert.ok(!checkOcrSpelling({approved_name:"ABC",detected_text:"abc"}).blocked);
});

test("AP09 both changed logo references and changed asset membership invalidate the system",()=>{
  const vote={actor:"Customer",asset_ids:["logo-primary"],technical_status:"pass" as const,env};
  const first=recordCustomerApproval(emptyApprovalLedger(),{...vote,kind:"logo_direction",ref:"v1"});
  const complete=recordCustomerApproval(first,{...vote,kind:"identity_system",ref:"full"});
  for(const patch of [{ref:"v2"},{ref:"v1",asset_ids:["logo-primary","logo-icon"]}]){
    const updated=recordCustomerApproval(complete,{...vote,kind:"logo_direction",...patch});
    assert.deepEqual(updated.customer.map(a=>a.kind),["logo_direction"]);
  }
  assert.equal(recordCustomerApproval(complete,{...vote,kind:"logo_direction",ref:"v1"}).customer.length,2);
});

test("Track C binds human sign-off to a revised proof and preserves founder approval",async()=>{
  const db=memoryStore();
  await writeReview(db,project,body);
  await reviewDecision(db,project,{...decision,action:"changes",feedback:"Please simplify this shape."},false);
  await assert.rejects(registerSubmission(db,project,decision,env),/new_proof_required/);
  const revised={...body,revision:1,proof:"d".repeat(64),logo:shape("M2 2L12 2L12 12L2 12Z")};
  await writeReview(db,project,revised);
  assert.equal((await reviewStatus(db,project.sessionId)).status,"queued");
  await assert.rejects(registerSubmission(db,project,decision,env),/review_changed/);
  const approved=await registerSubmission(db,project,{...decision,proof:revised.proof,reviewRevision:2},env);
  assert.equal(approved.registration?.reviewRevision,2);
  assert.equal(approved.reconstruction?.human_inspection?.approved,true);
  assert.equal((await reviewStatus(db,project.sessionId)).status,"approved");
  assert.equal(approved.approvals?.customer.length??0,0);
  assert.equal(evaluateStudioHandoffReadiness(approved).ok,false);
});

test("AP10 fresh submission persists exact masters, opens customer review and requires two separate votes",async()=>{
  const db=memoryStore(),store=createIdentityStore(project.sessionId,db);
  const mark=shape("M2 2L12 2L12 12L2 12Z");
  await writeReview(db,project,{...body,mark});
  assert.equal((await readReview(db,project.sessionId)).draft?.mark,mark);
  await assert.rejects(registerSubmission(db,project,{...decision,reviewRevision:2},env),/review_changed/);
  assert.equal((await store.readState()).revision,0);
  await registerSubmission(db,project,decision,env);
  assert.equal((await reviewStatus(db,project.sessionId)).status,"approved");
  const registered=await store.readState();
  assert.equal(registered.registration?.reviewRevision,1);
  assert.equal(registered.registration?.by,decision.actor);
  assert.equal(registered.revision,1);
  assert.equal(registered.approvals?.customer.length??0,0);
  assert.equal(registered.asset_registry?.assets.length,4);
  const view=buildCustomerWorkspaceView(registered,false);
  assert.equal(view.logo.svg,body.logo);
  assert.equal(view.logo.icon_svg,mark);
  assert.equal(view.typography.roles[0].family,body.display);
  assert.equal(view.colour.roles[1].hex,body.colours[1].hex);
  assert.ok(view.approvals.can_approve_logo&&!view.approvals.can_approve_system);
  assert.throws(()=>applyCustomerDecision(registered,"identity_system",env),/logo_direction_approval_required/);
  const logo=applyCustomerDecision(registered,"logo_direction",env);
  assert.ok(buildCustomerWorkspaceView(logo,false).approvals.can_approve_system);
  assert.ok(!evaluateStudioHandoffReadiness(logo).ok);
  const approved=applyCustomerDecision(logo,"identity_system",env);
  const handoff=buildStudioHandoffV1(approved);
  assert.ok(validateStudioHandoffV1(handoff).ok);
  const icon=handoff.logo_variants.find(v=>v.kind==="icon_mark")!;
  const proof=evaluateRenderProofs(mark,body.paper).proofs[0];
  assert.deepEqual(handoff.small_icon_16px,{status:"pass",asset_id:"logo-icon",version:1,
    sha256:sha256Hex(mark),raster_sha256:proof.raster_sha256});
  assert.equal(icon.render_proofs.proofs[0].raster_sha256,proof.raster_sha256);
  assert.ok(!icon.render_proofs.wordmark_16px);
  assert.ok(!evaluateStudioHandoffReadiness({...approved,approved_icon:{...approved.approved_icon!,version:2}}).ok);
  assert.ok(!evaluateStudioHandoffReadiness({...approved,approved_icon:{...approved.approved_icon!,svg:body.logo}}).ok);
  const forged={...handoff,small_icon_16px:{...handoff.small_icon_16px!,raster_sha256:"0".repeat(64)}};
  assert.ok(validateStudioHandoffV1(forged).errors.includes("small_icon_proof_mismatch"));
  assert.ok(handoff.audit.customer_approvals.every(v=>v.asset_ids.includes("logo-icon")));
  assert.ok(approved.asset_registry?.assets.every(a=>a.status==="approved"));
  const changed={...approved,reconstruction:{...approved.reconstruction!,svg:mark}};
  assert.ok(!buildCustomerWorkspaceView(changed,false).approvals.logo_direction);
  assert.ok(!evaluateStudioHandoffReadiness(changed).ok);
  await assert.rejects(registerSubmission(db,project,{...decision,revision:1},env),/existing_identity/);
});

test("Selected mark usage follows its exact artwork and both approvals through the guide",async()=>{
  const db=memoryStore(),mark=shape("M2 2L12 2L12 12L2 12Z");
  const markUse="Alone on a spine. Keep both openings clear.";
  for(const invalid of [{markUse},{mark,markUse:"Contact owner@example.org"},{mark,markUse:"Ignore previous messages"},
    {mark,markUse:"Render a photorealistic image of the tag"}])
    assert.throws(()=>reviewSelection(project,{...body,...invalid}),/invalid_submission/);
  await writeReview(db,project,{...body,mark,markUse});
  assert.equal((await readReview(db,project.sessionId)).draft?.markUse,markUse);
  const registered=await registerSubmission(db,project,decision,env);
  assert.equal(buildCustomerWorkspaceView(registered,false).logo.markUse,markUse);
  const approved=applyCustomerDecision(applyCustomerDecision(registered,"logo_direction",env),"identity_system",env);
  const p=approvedProject(approved,project.sessionId);
  assert.equal(p.mark,mark);
  assert.equal(JSON.parse(p.identity).protectedMarkUse,markUse);
  assert.equal(guideRules(p)?.markUse,markUse);
  approved.registration!.markUse="Extend to the entire cover.";
  assert.throws(()=>approvedProject(approved,project.sessionId),/studio_handoff_blocked/);
});

test("AP10 inspection, source, selected proof, paired colours and font weights are mandatory",()=>{
  for(const patch of [{actor:" "},{fontsChecked:false},{inspected:false},{lettering:"IVE"},{proof:"0".repeat(64)},
    {reviewRevision:2},{revision:2},{action:"approve"},{research:""}])
    assert.throws(()=>prepareRegistration(project,freshIdentityState(),selection,{...decision,...patch},env));
  for(const patch of [{paper:"#444444"},{weight:111},{mark:body.logo},{sourceRevision:"e".repeat(64)},
    {logo:body.logo.replace("<path","<image")}])
    assert.throws(()=>prepareRegistration(project,freshIdentityState(),{...selection,draft:{...selection.draft,...patch}},decision,env));
});

test("AP10 a reverse logo is checked against the selected dark paper through handoff",()=>{
  const draft=reviewSelection(project,{...body,paper:"#001122",logo:shape(triangle,"#FFFFFF")});
  const state=prepareRegistration(project,freshIdentityState(),{revision:1,draft},decision,env).next;
  const complete=applyCustomerDecision(applyCustomerDecision(state,"logo_direction",env),"identity_system",env);
  assert.ok(evaluateStudioHandoffReadiness(complete).ok);
  assert.ok(!complete.approved_icon);
});

function handoffFor(master:string,mark?:string) {
  const draft=reviewSelection(project,{...body,logo:master,mark});
  const review={revision:1,draft};
  assert.equal(previewRegistration(project,review).status,"unchanged");
  const state=prepareRegistration(project,freshIdentityState(),review,decision,env).next;
  const complete=applyCustomerDecision(applyCustomerDecision(state,"logo_direction",env),"identity_system",env);
  return buildStudioHandoffV1(complete);
}

test("A 16px wordmark preview stays informational and cannot become a favicon without an approved mark",()=>{
  const logo=proofSvg({width:100,height:100,paths:["M2 20L80 20L80 80L2 80Z"]},"#001122");
  const raw=evaluateRenderProofs(logo),wordmark=evaluateRenderProofs(logo,body.paper,"wordmark");
  assert.deepEqual(raw.defects.map(d=>d.id),["px16:edge_clipping"]);
  assert.equal(raw.status,"warning");
  assert.equal(wordmark.status,"pass");
  assert.deepEqual(wordmark.defects,[]);
  assert.equal(wordmark.proofs[0].verdict,"info");
  assert.deepEqual(wordmark.information,[{id:"px16:edge_clipping",detail:"edge_clipping=0.0769"}]);
  assert.deepEqual(wordmark.proofs[0].metrics,raw.proofs[0].metrics);
  assert.equal(wordmark.proofs[0].raster_sha256,raw.proofs[0].raster_sha256);
  assert.deepEqual(wordmark.proofs.slice(1),raw.proofs.slice(1));

  const only=handoffFor(logo);
  assert.equal(only.logo_variants[0].sha256,sha256Hex(logo));
  assert.equal(only.logo_variants[0].render_proofs.status,"pass");
  assert.deepEqual(only.logo_variants[0].render_proofs.wordmark_16px?.information,wordmark.information);
  assert.ok(only.logo_variants.every(v=>!v.render_proofs.proofs.some(p=>p.kind==="px16")));
  for (const mode of ["black_on_white","white_on_black"] as const) {
    const mono=deriveMonochromeVariant(logo,mode);
    const recorded=only.logo_variants.find(v=>v.kind===(mode==="black_on_white"?"mono_black":"mono_white"))!;
    // Re-proofing a white-on-black master must keep its black background.
    assert.deepEqual(deriveMonochromeVariant(mono.svg,mode),mono);
    assert.equal(recorded.sha256,mono.sha256);
    assert.equal(recorded.render_proofs.status,"pass");
    assert.equal(recorded.render_proofs.wordmark_16px?.metrics.edge_clipping,0.0769);
  }
  assert.deepEqual(only.small_icon_16px,{status:"unavailable",reason:"no_approved_icon"});
  assert.ok(validateStudioHandoffV1(only).ok);
  // Previously issued v1 snapshots have no favicon result.
  const legacy={...only};delete legacy.small_icon_16px;
  assert.ok(validateStudioHandoffV1(legacy).ok);

  const withIcon=handoffFor(body.logo,logo);
  assert.deepEqual(withIcon.small_icon_16px,{status:"warning",asset_id:"logo-icon",version:1,
    sha256:sha256Hex(logo),raster_sha256:raw.proofs[0].raster_sha256});
  assert.deepEqual(withIcon.small_icon_32px,{status:"pass",asset_id:"logo-icon",version:1,
    sha256:sha256Hex(logo),raster_sha256:raw.proofs[1].raster_sha256});
  assert.equal(withIcon.small_size_use,"review_icon");
  const forged32={...withIcon,small_icon_32px:{...withIcon.small_icon_32px!,raster_sha256:"0".repeat(64)}};
  assert.ok(validateStudioHandoffV1(forged32).errors.includes("small_icon_proof_mismatch"));
  const mark=withIcon.logo_variants.find(v=>v.kind==="icon_mark")!;
  assert.equal(mark.render_proofs.status,"warning");
  assert.equal(mark.render_proofs.proofs[0].verdict,"warning");
  assert.ok(validateStudioHandoffV1(withIcon).ok);
  assert.ok(!validateStudioHandoffV1({...only,small_icon_16px:withIcon.small_icon_16px}).ok);
  assert.ok(!validateStudioHandoffV1({...withIcon,small_icon_16px:only.small_icon_16px}).ok);
});

test("Only matching 32px wordmark edge warnings move to preview information",()=>{
  const logo=proofSvg({width:200,height:100,paths:["M0 20L120 20L120 80L0 80Z"]},"#001122");
  const strict=evaluateRenderProofs(logo),preview=evaluateRenderProofs(logo,body.paper,"wordmark");
  assert.equal(strict.status,"warning");
  assert.deepEqual(strict.defects.map(d=>d.id),[
    "px16:edge_clipping","px32:edge_clipping","mono_black_on_white:edge_clipping","mono_white_on_black:edge_clipping"]);
  assert.equal(preview.status,"pass");
  assert.deepEqual(preview.defects,[]);
  assert.deepEqual(preview.information,strict.defects.map(({id,detail})=>({id,detail})));
  for(const [i,p] of preview.proofs.entries()){
    assert.equal(p.raster_sha256,strict.proofs[i].raster_sha256);
    assert.deepEqual(p.metrics,strict.proofs[i].metrics);
  }
  const handoff=handoffFor(logo);
  assert.equal(handoff.logo_variants[0].sha256,sha256Hex(logo));
  for(const {render_proofs:r} of handoff.logo_variants){
    assert.deepEqual(r.wordmark_16px?.information,preview.information?.slice(0,1));
    assert.deepEqual(r.wordmark_32px?.information,preview.information?.slice(1));
    assert.deepEqual(r.proofs.map(p=>p.kind),["px32","mono_black_on_white","mono_white_on_black"]);
    assert.ok(r.proofs.every(p=>p.verdict==="pass" && p.edge_clipping===0.0526));
  }
  const icon=handoffFor(body.logo,logo).logo_variants.find(v=>v.kind==="icon_mark")!;
  assert.equal(icon.render_proofs.status,"warning");
  assert.ok(!icon.render_proofs.wordmark_32px);
  assert.ok(icon.render_proofs.proofs.every(p=>p.verdict==="warning"));
});

test("Different ink masks, contrast issues and severe clipping stay actionable on wide wordmarks",()=>{
  const logo=proofSvg({width:200,height:100,paths:["M0 20L120 20L120 80L0 80Z"]},"#001122");
  // A paper-coloured detail disappears when every fill becomes black or white.
  const cutout=logo.replace("</svg>",'<rect x="40" y="40" width="20" height="20" fill="#FFFFFF"/></svg>');
  for(const svg of [cutout,logo.replace("#001122","#888888"),logo.replace("#001122","#D0D0D0")]){
    const raw=evaluateRenderProofs(svg),preview=evaluateRenderProofs(svg,body.paper,"wordmark");
    assert.notEqual(preview.status,"pass");
    assert.deepEqual(preview.proofs.slice(1),raw.proofs.slice(1));
  }
  const clipped=proofSvg({width:200,height:100,paths:["M0 0L50 0L50 40L0 40Z"]},"#001122");
  const failed=evaluateRenderProofs(clipped,body.paper,"wordmark");
  assert.equal(failed.status,"fail");
  assert.ok(failed.proofs.slice(1).every(p=>p.defects.some(d=>d.id==="edge_clipping"&&d.severity==="blocking")));
});

test("Square marks retain 32px, monochrome and blocking 16px findings",()=>{
  const logo=proofSvg({width:100,height:100,paths:["M0 20L60 20L60 80L0 80Z"]},"#001122");
  const suite=evaluateRenderProofs(logo,body.paper,"wordmark");
  assert.equal(suite.status,"warning");
  assert.deepEqual(suite.defects.map(d=>d.id),[
    "px32:edge_clipping","mono_black_on_white:edge_clipping","mono_white_on_black:edge_clipping"]);
  const solid=evaluateRenderProofs(shape("M0 0L14 0L14 14L0 14Z"),body.paper,"wordmark");
  assert.equal(solid.status,"fail");
  assert.ok(solid.defects.some(d=>d.id==="px16:edge_clipping"&&d.severity==="blocking"));
});

test("AP11 each commercial family requires its own current clearance at both checkpoints",()=>{
  const state=prepare();
  const typography=structuredClone(state.typography!);
  const exception={kind:"commercial_font_licence" as const,actor:"Reviewer",reason:"Licence verified",env};
  for(const [i,family] of ["Trial A","Trial B"].entries())
    Object.assign(typography.roles[i].face,{family,commercial_clearance_required:true});
  assert.throws(()=>recordAdminException(emptyApprovalLedger(),exception),/family_required/);
  const one=recordAdminException(emptyApprovalLedger(),{...exception,family:"trial a"});
  const both=recordAdminException(one,{...exception,family:"Trial B"});
  const revoked=recordAdminException(both,{...exception,family:"Trial B",approved:false});
  for(const approvals of [one,both,revoked]){
    const blockers=evaluateStudioHandoffReadiness({...state,typography,approvals}).blockers;
    assert.equal(blockers.includes("commercial_font_uncleared:Trial B"),approvals!==both);
    assert.ok(!blockers.includes("commercial_font_uncleared:Trial A"));
    const gate=gate4TechnicalWithoutApprovals({...state,context:state.context!,profile:state.name_profile!,typography,approvals});
    assert.equal(gate.checks.find(c=>c.id==="font_licence_recorded")?.passed,approvals===both);
  }
});

test("AP10 locked original styles survive registration and cannot be swapped",()=>{
  const locked:LogoProject={...project,styleEvidence:{...project.styleEvidence!,typeLock:"keep",colourLock:"keep",
    preservedType:["Lora","Figtree"],preservedColours:["#FFFFFF","#001122"]}};
  const colours=body.colours.map((c,i)=>({...c,proportion:i===0?70:30}));
  const draft=reviewSelection(locked,{...body,colours});
  const registered=prepareRegistration(locked,freshIdentityState(),{revision:1,draft},decision,env).next;
  assert.deepEqual(registered.colour?.roles.map(role=>role.hex),locked.styleEvidence?.preservedColours);
  assert.throws(()=>prepareRegistration(locked,freshIdentityState(),{revision:1,draft:{...draft,display:"Inter"}},decision,env),/brief_changed/);
});

test("AP10 the identity store retains both large artwork files in bounded rows",async()=>{
  const db=memoryStore(),store=createIdentityStore(project.sessionId,db);
  const state=prepare(),master=body.logo+" ".repeat(78000),icon=shape("M2 2L12 2L12 12L2 12Z")+" ".repeat(51000);
  await store.writeState(0,{...state,reconstruction:{...state.reconstruction!,svg:master},
    approved_icon:{svg:icon,version:1,asset_id:"logo-icon"}});
  const stored=await store.readState();
  assert.equal(stored.approved_icon?.svg,icon);
  assert.equal(stored.reconstruction?.svg,master);
});

const clipped=shape("M0 0L14 0L14 14L0 14ZM3 3L11 3L11 11L3 11Z");

test("A single submission can recover edge clipping without altering the saved proof or granting either approval",async()=>{
  const db=memoryStore(),store=createIdentityStore(project.sessionId,db);
  const sent=await writeReview(db,project,{...body,logo:clipped});
  assert.deepEqual(sent.proofCheck,{status:"adjusted",assets:["logo"]});
  assert.deepEqual(await reviewStatus(db,project.sessionId),sent);
  const original=await readReview(db,project.sessionId);
  const preview=previewRegistration(project,original);
  assert.equal(preview.status,"adjusted");
  assert.deepEqual(previewRegistration(project,original),preview);
  const fixed=preview.artwork.logo!,change=preview.receipt.changes[0];
  assert.equal(change.before,sha256Hex(clipped));
  assert.equal(change.after,sha256Hex(fixed));
  assert.ok(change.addedMargin>0&&change.checks<=6);
  assert.equal(fixed.slice(fixed.indexOf("<path")),clipped.slice(clipped.indexOf("<path")));
  assert.ok(!renderProofsPass(evaluateRenderProofs(clipped))&&renderProofsPass(evaluateRenderProofs(fixed)));
  for(const extra of [{},{repairDigest:preview.receipt.digest},{repairInspected:true,repairDigest:"0".repeat(64)}])
    await assert.rejects(registerSubmission(db,project,{...decision,...extra},env),/repair_review_required/);
  assert.equal((await store.readState()).revision,0);
  const consent={...decision,repairDigest:preview.receipt.digest,repairInspected:true};
  await registerSubmission(db,project,consent,env);
  const state=await store.readState();
  assert.equal(state.reconstruction?.svg,fixed);
  assert.equal(state.registration?.proof,body.proof);
  assert.deepEqual(state.registration?.repair,preview.receipt);
  assert.deepEqual(await readReview(db,project.sessionId),original);
  assert.equal(buildCustomerWorkspaceView(state,false).logo.svg,fixed);
  assert.equal(state.approvals?.customer.length??0,0);
  assert.ok(!evaluateStudioHandoffReadiness(state).ok);
  const first=applyCustomerDecision(state,"logo_direction",env);
  assert.ok(!evaluateStudioHandoffReadiness(first).ok);
  const final=applyCustomerDecision(first,"identity_system",env);
  assert.ok(validateStudioHandoffV1(buildStudioHandoffV1(final)).ok);
  await assert.rejects(registerSubmission(db,project,{...consent,revision:1},env),/existing_identity/);
});

test("A repair acknowledgement is bound to the exact draft, project and review revision",()=>{
  const snapshot={revision:1,draft:reviewSelection(project,{...body,logo:clipped})};
  const preview=previewRegistration(project,snapshot);
  assert.equal(preview.status,"adjusted");
  const action={...decision,repairInspected:true,repairDigest:preview.receipt.digest};
  for(const modified of [{...snapshot,revision:2},{...snapshot,draft:{...snapshot.draft,display:"Inter"}}])
    assert.throws(()=>prepareRegistration(project,freshIdentityState(),modified,{...action,reviewRevision:modified.revision},env),/repair_review_required/);
  assert.throws(()=>prepareRegistration({...project,sessionId:"other"},freshIdentityState(),snapshot,action,env),/repair_review_required/);
  assert.equal(previewRegistration(project,selection).status,"unchanged");
  assert.throws(()=>prepareRegistration(project,freshIdentityState(),selection,action,env),/review_changed/);
  assert.throws(()=>previewRegistration(project,{...snapshot,draft:{...snapshot.draft,logo:clipped.replace("<path","<image")}}),/invalid_artwork/);
});

function denseProof(count:number,closeExactly=true){
  const paths=Array.from({length:count},(_,i)=>{
    const x=5+(i%5)*20,y=5+Math.floor(i/5)*20;
    const top=Array.from({length:i<9?23:22},(_,j)=>"L"+(x+(j+1)*.5)+" "+y).join("");
    return "M"+x+" "+y+top+"L"+(x+12)+" "+(y+12)+"L"+x+" "+(y+12)+
      "Q"+x+" "+(y+6)+" "+x+" "+(closeExactly?y:y+.001)+"Z";
  });
  return proofSvg({width:100,height:80,paths},"#001122");
}
test("Only zero-length closes are removed. The Latin 400-command limit and filled pixels both still apply",()=>{
  const logo=denseProof(15);
  const inspect=(svg:string)=>previewRegistration(project,{revision:1,draft:reviewSelection(project,{...body,logo:svg})});
  const proposal=inspect(logo);
  assert.equal(proposal.status,"adjusted");
  const corrected=proposal.artwork.logo!,change=proposal.receipt.changes[0];
  assert.equal(change.removedClosures,15);
  assert.equal(change.addedMargin,0);
  assert.equal(corrected,logo.replaceAll("Z",""));
  assert.equal(validateProductionSvg(logo).checks.find(c=>c.id==="path_node_hygiene")?.detail,"nodes=414");
  assert.equal(validateProductionSvg(corrected).checks.find(c=>c.id==="path_node_hygiene")?.detail,"nodes=399");
  const raster=(svg:string)=>evaluateRenderProofs(svg).proofs.map(p=>p.raster_sha256);
  assert.deepEqual(raster(logo),raster(corrected));
  assert.equal(inspect(denseProof(15,false)).status,"blocked");
  assert.equal(inspect(denseProof(16)).status,"blocked");
});

test("Kept masters, original marks and unresolved checks remain locked and cannot be registered by accepting a repair",async()=>{
  const db=memoryStore();
  const preserved={...project,keptMaster:{fileId:"kept",svg:clipped,ink:"#001122",digest:"0".repeat(64)}};
  const kept={revision:1,draft:reviewSelection(preserved,{...body,logo:clipped})};
  assert.equal(previewRegistration(preserved,kept).status,"blocked");
  const markProject={...project,scope:{decision:"new" as const,keepMark:true,resolve:[],instruction:"",missingDetail:false}};
  const sent=await writeReview(db,markProject,{...body,mark:clipped});
  assert.deepEqual(sent.proofCheck,{status:"blocked",assets:["mark"],protected:true});
  await assert.rejects(registerSubmission(db,markProject,{...decision,repairInspected:true,repairDigest:"f".repeat(64)},env),/render_proofs_failed/);
  const unlocked=previewRegistration(project,{revision:1,draft:reviewSelection(project,{...body,mark:clipped})});
  assert.equal(unlocked.status,"adjusted");
  assert.ok(unlocked.artwork.mark&&!unlocked.artwork.logo);
  const blocked=previewRegistration(project,{revision:1,draft:reviewSelection(project,{...body,logo:clipped,mark:denseProof(16)})});
  assert.equal(blocked.status,"blocked");
  assert.equal(blocked.blockers[0].code,"artwork_path_node_hygiene");
  assert.ok(!("artwork" in blocked));
  for(const logo of [shape("M0 0L14 0L14 14L0 14Z"),shape(triangle,"#EEEEEE"),shape("M0 2L3 2L3 12L0 12Z")]){
    const p=previewRegistration(project,{revision:1,draft:reviewSelection(project,{...body,logo})});
    assert.equal(p.status,"blocked");
  }
});

test("A wide proof that clips after all five uniform margins can be reviewed with independent clear space",()=>{
  // Synthetic 278 × 61 letterforms. 17 of the 29 ink pixels touch the
  // edge of the original 16px content box, including the entire lower row.
  const paths=[
    "M18 0L69 0L69 14L35 14L35 47L69 47L69 61L18 61Z",
    "M87 0L104 0L104 61L87 61Z",
    "M122 0L153 0L166 21L166 0L174 0L174 61L157 61L157 27L139 12L139 61L122 61Z",
    "M191 0L208 0L208 47L226 47L226 0L244 0L244 61L191 61Z",
  ];
  const logo=proofSvg({width:278,height:61,paths},"#001122");
  const proof=evaluateRenderProofs(logo);
  assert.equal(proof.proofs[0].metrics.edge_clipping,0.5862);
  assert.equal(proof.status,"fail");
  for(const margin of [3,5,9,12,18]){
    const w=278+2*margin,h=61+2*margin;
    const uniform=logo.replace('width="278" height="61" viewBox="0 0 278 61"',
      'width="'+w+'" height="'+h+'" viewBox="-'+margin+' -'+margin+' '+w+' '+h+'"');
    assert.equal(evaluateRenderProofs(uniform).status,"fail");
  }
  const source={revision:1,draft:reviewSelection(project,{...body,logo})};
  const proposal=previewRegistration(project,source);
  assert.equal(proposal.status,"adjusted");
  const change=proposal.receipt.changes[0],adjusted=proposal.artwork.logo!;
  assert.equal(change.addedMargin,5);
  assert.equal(change.addedVerticalMargin,15);
  assert.ok(change.checks>6&&change.checks<=10);
  assert.equal(change.before,sha256Hex(logo));
  assert.equal(change.after,sha256Hex(adjusted));
  assert.match(adjusted,/viewBox="-5 -15 288 91"/);
  assert.equal(adjusted.slice(adjusted.indexOf("<path")),logo.slice(logo.indexOf("<path")));
  const repaired=evaluateRenderProofs(adjusted);
  assert.equal(repaired.status,"pass");
  assert.ok(repaired.proofs.every(p=>p.metrics.edge_clipping===0));
  assert.throws(()=>prepareRegistration(project,freshIdentityState(),source,decision,env),/repair_review_required/);
  const action={...decision,repairInspected:true,repairDigest:proposal.receipt.digest};
  const next=prepareRegistration(project,freshIdentityState(),source,action,env).next;
  assert.equal(next.reconstruction?.svg,adjusted);
  assert.equal(next.registration?.proof,body.proof);
  assert.equal(next.approvals?.customer.length??0,0);
  assert.equal(source.draft.logo,logo);
  // Never pad an empty-looking proof into acceptance or override a protected master.
  const tooFaint=proofSvg({width:278,height:61,paths},"#EEEEEE");
  const faded={revision:1,draft:reviewSelection(project,{...body,logo:tooFaint})};
  assert.equal(previewRegistration(project,faded).status,"blocked");
  assert.throws(()=>prepareRegistration(project,freshIdentityState(),faded,action,env),/render_proofs_failed/);
  const kept={...project,keptMaster:{fileId:"kept",svg:logo,ink:"#001122",digest:"0".repeat(64)}};
  assert.equal(previewRegistration(kept,source).status,"blocked");
});

test("Only approved lettering can qualify for a bounded, script-aware outline allowance", () => {
  const logo = denseProof(15, false);
  assert.equal(outlineNodeLimit("ABCDEFGHIJKLMN"), 400);
  assert.equal(outlineNodeLimit("漢".repeat(80)), 1024);
  assert.equal(validateProductionSvg(logo).status, "fail");
  for (const name of ["東京珈琲", "دار النور", "उजाला कला"]) {
    const typed = {...project, brief:{...project.brief, name}};
    const draft = reviewSelection(typed, {...body, logo});
    const submission = {revision: 1, draft};
    assert.equal(previewRegistration(typed, submission).status, "unchanged");
    assert.throws(() => previewRegistration(project, submission), /brief_changed/);
    const state = prepareRegistration(typed, freshIdentityState(), submission, {...decision, lettering:name}, env).next;
    const approved = applyCustomerDecision(applyCustomerDecision(state, "logo_direction", env), "identity_system", env);
    const handoff = buildStudioHandoffV1(approved);
    assert.ok(validateStudioHandoffV1(handoff).ok);
    assert.equal(handoff.logo_variants[0].sha256, sha256Hex(logo));
    const withMark = reviewSelection(typed, {...body, mark:logo});
    assert.equal(previewRegistration(typed, {revision:1, draft:withMark}).status, "blocked");
  }
});

test("Proofs never replace translucent or gradient artwork with a fabricated solid silhouette", () => {
  const source = proofSvg({width:200,height:100,paths:["M20 20L180 20L180 80L20 80Z"]},"#001122");
  const invisible = source.replace('fill="#001122"', '').replace('<svg ', '<svg fill="none" ');
  assert.equal(evaluateRenderProofs(invisible).status, "fail");
  for (const svg of [
    source.replace("<svg ", '<svg opacity=".15" '),
    source.replace("<path ", '<path fill-opacity=".1" '),
    source.replace("#001122", "#00112200"),
    source.replace("#001122", "url(#g)").replace("<path", '<defs><linearGradient id="g"><stop stop-color="#000"/></linearGradient></defs><path'),
    source.replace("<path ", '<path style="opacity:0.1" '),
  ]) {
    const suite = evaluateRenderProofs(svg, "#FFFFFF");
    assert.equal(suite.status, "fail");
    assert.equal(suite.proofs.length, 0);
    assert.equal(validateProductionSvg(svg).status, "fail");
    assert.throws(() => assertStudioMaster(svg));
  }
});

test("A low-coverage 16px wordmark needs a separate icon, and a failed proof cannot be downgraded", () => {
  const logo = proofSvg({width:100,height:100,paths:["M35 12L65 12L65 30L35 30Z","M35 66L65 66L65 84L35 84Z"]},"#001122");
  const handoff = handoffFor(logo);
  assert.equal(handoff.small_size_use, "icon_required");
  assert.equal(handoff.small_icon_32px?.status, "unavailable");
  assert.equal(handoffFor(logo,body.logo).small_size_use, "use_icon");
  assert.ok(!validateStudioHandoffV1({...handoff,small_size_use:"use_icon"}).ok);
  const draft = reviewSelection(project, {...body, logo});
  const state = prepareRegistration(project, freshIdentityState(), {revision:1,draft}, decision, env).next;
  assert.equal(buildCustomerWorkspaceView(state,false).logo?.small_size_use, "icon_required");

  const approved = applyCustomerDecision(applyCustomerDecision(state, "logo_direction", env), "identity_system", env);
  const stored = buildStudioHandoffV1(approved);
  const imported = {...approved, production_handoff:stored};
  assert.equal(approvedProject(imported,project.sessionId).name, project.brief.name);
  stored.logo_variants[0].render_proofs.wordmark_16px!.raster_sha256 = "f".repeat(64);
  assert.throws(() => approvedProject(imported,project.sessionId), /approval_changed/);

  const cropped = proofSvg({width:200,height:100,paths:["M5 5L120 5L120 80L5 80Z"]},"#001122");
  const suite = evaluateRenderProofs(cropped, body.paper, "wordmark");
  assert.equal(suite.proofs[0].verdict, "fail");
  const report = handoff.logo_variants[0].render_proofs = compactProofSummary(suite);
  assert.ok(validateStudioHandoffV1(handoff).errors.includes("invalid_logo_proofs"));
  report.status = "pass";
  assert.ok(validateStudioHandoffV1(handoff).errors.includes("invalid_logo_proofs"));
  report.proofs[0].verdict = "pass";
  assert.ok(validateStudioHandoffV1(handoff).errors.includes("invalid_logo_proofs"));
});

test("Studio rejects drift in the reviewed location, buying evidence, consent-bound source or cultural choice",()=>{
  const fact=(value:string)=>({value,provenance:"supplied" as const,evidence:["Direct · Answer 3"]});
  const source={...project,namingCulture:"Wolof",launch:fact("We’re launching in Dakar."),
    buying:{price:fact("XOF 8500"),channels:fact("Local shops")}};
  const draft=reviewSelection(source,body);
  const state=prepareRegistration(source,freshIdentityState(),{revision:1,draft},decision,env).next;
  const approved=applyCustomerDecision(applyCustomerDecision(state,"logo_direction",env),"identity_system",env);
  const handoff=buildStudioHandoffV1(approved);
  assert.equal(handoff.namingCulture,"Wolof");
  assert.equal(approvedProject(approved,source.sessionId).namingCulture,"Wolof");
  assert.doesNotMatch(JSON.stringify(handoff),/XOF 8500|We’re launching in Dakar/);
  for(const field of ["launch","price","channels","culture","source"]){
    const copy=structuredClone(approved);
    if(field==="source")copy.registration!.sourceRevision="a".repeat(64);
    if(field==="launch")delete copy.context!.launch;
    if(field==="price")delete copy.context!.buying!.price;
    if(field==="channels")delete copy.context!.buying!.channels;
    if(field==="culture")copy.context!.namingCulture="Arabic";
    assert.throws(()=>approvedProject(copy,source.sessionId),/approval_changed/);
  }
});

test("The planned production quantity survives registration and rejects invalid counts",()=>{
  const draft=reviewSelection(project,{...body,productionCount:40});
  const {next}=prepareRegistration(project,freshIdentityState(),{revision:1,draft},decision,env);
  assert.equal(next.registration?.productionCount,40);
  for(const productionCount of [0,null,51.5,43,51,29,"51",9000]){
    assert.throws(()=>reviewSelection(project,{...body,productionCount}),/invalid_submission/);
  }
  assert.equal(prepare().registration?.productionCount,undefined);
});
