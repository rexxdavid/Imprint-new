// Build the selected identity under the session lock. A test proof stays a
// draft. Only the explicit review route can issue a production master.
// The client supplies neither approval records nor the technical gate results.
import {clientTesting} from "../client-testing";
import {reviewedBriefDigest} from "./reviewed-brief";
import type {LogoProject} from "./logo-contract";
import {readReview,reviewSelection,reviewDecision,reviewStatus,writeReview,testProofReceipt} from "./review-submission";
import {reviewProduction} from "./production-recovery";
import {createIdentityStore,IdentityStoreError,type IdentityDb} from "./store";
import {digestOf,versionRef} from "./digest";
import {buildSharedIdentityContext} from "./context";
import {logoColourOptions} from "./logo-colour";
import {lookupCatalogueFont} from "./font-catalogue";
import {requireReviewFontCoverage} from "./font-coverage";
import {validateSvg} from "./validators";
import {validateProductionSvg} from "./production-validator";
import {compactProofSummary,evaluateRenderProofs,renderProofsPass,smallSizeGuidance} from "./render-proofs";
import {checkOcrSpelling} from "./ocr-check";
import {inspectTrackC} from "./reconstruction";
import {emptyExperimentationLog,recordExploration} from "./experimentation-log";
import {emptyInfluenceTrace} from "./influence";
import {runSupervisorGate2} from "./supervisor-gate2";
import {runSupervisorGate3} from "./supervisor-gate3";
import {runSupervisorGate4} from "./supervisor-gate4";
import {developTypographySystem} from "./typography-engine";
import {developColourArchitecture} from "./colour-engine";
import {advanceRegistryStatus,emptyAssetRegistry,registerVersionedAsset,registryToIdentityAssets} from "./asset-registry";
import {RECONSTRUCTION_VERSION,type IdentityState,type ReconstructionResult,type LogoConcept,type NameInfluenceTrace} from "./types";

type Env=Record<string,string|undefined>;
type Decision=Record<string,unknown>;
type Selection=Awaited<ReturnType<typeof readReview>>;
function requireReview(value:unknown,code:string):asserts value{
  if(!value)throw new IdentityStoreError(code);
}
function checkedText(value:unknown,limit:number){
  requireReview(typeof value==="string"&&value.trim()&&value.length<=limit,"review_details_required");
  return value.trim();
}
function requirePass(gate:NonNullable<IdentityState["gate2"|"gate3"|"gate4"]>){
  const problem=gate.technical.checks.find(c=>!c.passed)?.id??gate.creative.defects.find(d=>d.severity==="blocking")?.id;
  requireReview(!problem&&gate.technical.status==="pass"&&gate.supervisor.decision==="pass",
    "gate_"+gate.gate+"_"+(problem??"review_required"));
}

// Both the admin preview and the write re-validate the original submission.
// A decision can only attest the proposed changes it actually displayed.
export function previewRegistration(project:LogoProject,selection:Selection){
  requireReview(selection.draft,"review_changed");
  const {name,...input}=selection.draft;
  const draft=reviewSelection(project,input);
  requireReview(name===draft.name&&digestOf(draft)===digestOf(selection.draft),"brief_changed");
  return reviewProduction(project,draft,selection.revision);
}

export function prepareRegistration(project:LogoProject,state:IdentityState,selection:Selection,
  decision:Decision,env:Env,at=new Date().toISOString()){
  return prepare(project,state,selection,decision,env,at,false);
}

function prepare(project:LogoProject,state:IdentityState,selection:Selection,decision:Decision,env:Env,at:string,testProof:boolean){
  const {brief,sessionId}=project;
  if(testProof)requireReview(clientTesting(),"testing_unavailable");
  requireReview(state.revision===decision.revision,"stale_revision");
  const original=project.keptMaster;
  const same=original&&state.reconstruction?.svg===original.svg&&state.reconstruction.status==="production_ready"&&
    !state.registration&&!state.typography&&!state.colour;
  requireReview((same||(!state.reconstruction&&!state.context?.selected_logo))&&!state.approved_icon&&!state.production_handoff&&
    !state.approvals?.customer.length&&!state.stale_decisions.length&&!state.context?.stale_decisions.length&&
    (!state.context?.asset_locks.some(lock=>lock.asset==="logo"&&lock.disposition==="keep")||!!original)&&
    (!state.gate1||state.gate1.supervisor.decision==="pass"),"existing_identity_or_review_needed");
  requireReview(selection.draft&&selection.revision===decision.reviewRevision&&selection.draft.proof===decision.proof,"review_changed");
  const draft=selection.draft;
  const {name}=draft;
  if(!testProof)requireReview(decision.inspected===true&&decision.fontsChecked===true&&decision.action==="register","inspection_required");
  const by=testProof?"":checkedText(decision.actor,100);
  const notes=testProof?"Selected artwork for client testing. No manual inspection.":checkedText(decision.notes,500);
  const research=testProof?(brief.research||brief.positioning||brief.business||name):checkedText(decision.research,400);
  // The normal lettering field is a human transcription. No transcription
  // can be inferred from vector paths or from the requested name alone.
  const ocr=testProof?undefined:checkOcrSpelling({approved_name:name,detected_text:checkedText(decision.lettering,200),exactCase:true});
  requireReview(!ocr?.blocked,"check_logo_spelling");
  const recovery=previewRegistration(project,selection);
  if(recovery.status==="blocked")throw new IdentityStoreError(recovery.blockers[0].code);
  const repair=recovery.status==="adjusted"?recovery:undefined;
  if(repair&&!testProof)requireReview(decision.repairInspected===true&&decision.repairDigest===repair.receipt.digest,
    "repair_review_required");
  else requireReview(!decision.repairDigest&&!decision.repairInspected,"review_changed");
  const {display,body,weight,bodyWeight,paper,colours}=draft;
  const logo=repair?.artwork.logo??draft.logo,mark=repair?.artwork.mark??draft.mark;
  requireReview(lookupCatalogueFont(display)?.weights.includes(weight)&&lookupCatalogueFont(body)?.weights.includes(bodyWeight),
    "unsupported_font_weight");
  const options=logoColourOptions({roles:colours,title:"",id:"",rationale:"",contrast:0});
  requireReview(!mark||mark!==logo,"separate_mark_required");
  const masters=mark?[logo,mark]:[logo];
  const proofSuites=masters.map(svg=>{
    const ink=svg.match(/<path fill="(#[\da-f]{6})"/i)?.[1];
    requireReview(options.some(o=>o.ink===ink&&o.paper===paper),"logo_palette_mismatch");
    const approvedName=svg===logo?name:undefined;
    const failed=validateProductionSvg(svg,approvedName).checks.find(check=>!check.passed);
    if(failed)throw new IdentityStoreError("artwork_"+failed.id);
    const suite=evaluateRenderProofs(svg,paper,"strict",approvedName);
    requireReview(renderProofsPass(suite),"render_proofs_failed");
    return suite;
  });
  const smallSizeProofs=smallSizeGuidance(compactProofSummary(proofSuites[0]),proofSuites[1]?.status);
  const inspection=testProof?undefined:{by,at,approved:true,notes};
  const artwork:ReconstructionResult={
    schema:RECONSTRUCTION_VERSION,track:"C",blueprint:{track:"C",risks:[]},
    svg:logo,status:"reconstructed_draft",spelling:name,live_text:false,
    hygiene:validateSvg(logo,"production",name),fidelity_notes:testProof?notes:repair?.artwork.logo?"Reviewer compared the submitted vector with its production adjustment.":"Client vector checked against the submitted proof."
  };
  const reconstruction=inspection?inspectTrackC(artwork,inspection):artwork;
  const selected_logo=versionRef("logo-primary",1,{svg:logo});
  const initial=buildSharedIdentityContext({session_id:sessionId,buying:project.buying,
    ...(project.sharedSource&&project.nameSource==="naming"?{registeredFinalist:name}:{supplied_name:name}),
    launch:project.launch,character_notes:project.character_notes,
    dna:{audience:brief.audience,positioning:brief.positioning,personality:[brief.personality].filter(Boolean),
      industry:brief.business,applications:[brief.use].filter(Boolean)},
    visual_language:{brand_specific_visual_rules:["Use the "+name+" logo on "+paper+"."],
      prohibited_decorative_elements:[brief.avoid].filter(Boolean),visual_rhythm_hierarchy:[display,body]}});
  const base=state.context??initial.context,profile=state.name_profile??initial.name_profile;
  requireReview(base.session_id===sessionId&&base.approved_name.value===name&&profile.name.value===name&&
    base.name_profile.digest===profile.profile.digest,"brief_changed");
  const culture=project.namingCulture?{namingCulture:project.namingCulture}:{};
  const privateFields=project.buying?project:base;
  const briefLock=reviewedBriefDigest({...privateFields,namingCulture:project.namingCulture},draft.sourceRevision);
  const receipt={at,by,notes,research,...(draft.productionCount===undefined?{}:{productionCount:draft.productionCount}),...(project.sharedSource?{brief:project.sharedSource}:{}),reviewedBriefDigest:briefLock,...culture,...(repair?{repair:repair.receipt}:{}),...(project.storyFacts?{storyFacts:project.storyFacts}:{}),...(original?{originalDigest:original.digest}:{}),proof:draft.proof,paper,sourceRevision:draft.sourceRevision,
    reviewRevision:selection.revision,selectionDigest:digestOf(draft),lettering:ocr?.detected_text??"",
    ...(testProof?{testProof:true as const}:{}),fontsChecked:!!inspection,inspected:!!inspection,smallSizeProofs,studioStyleVersion:1 as const,...(draft.markUse?{markUse:draft.markUse}:{})};
  // A previously prepared context may predate the latest closing review.
  // Replace its private snapshot as a unit, including fields since deselected.
  const refreshed=state.context&&project.buying?{
    buying:project.buying,launch:project.launch,character_notes:project.character_notes,
    missing_information:[...base.missing_information.filter(x=>x.reason!=="not_answered"||!["price","channels","launch"].includes(x.field)),
      ...initial.context.missing_information.filter(x=>x.reason==="not_answered")],
  }:undefined;
  const context={...base,...refreshed,namingCulture:project.namingCulture,selected_logo,...(original?{asset_locks:[...base.asset_locks.filter(a=>a.asset!=="logo"),
    {asset:"logo" as const,disposition:"keep" as const,original_ref:{file_id:original.fileId,source_format:"pdf_vector" as const,integrity:"vector_source" as const},
      keep_invariants:["exact geometry","no redraw"]}]}:{}),
    context:versionRef(base.context.id,base.context.version+1,{base:base.context,briefLock,...culture,selected_logo,selection:receipt.selectionDigest,...(refreshed?{refreshed}:{})})};
  function trace(engine:"logo"|"research",decision:string):NameInfluenceTrace{
    return {...emptyInfluenceTrace(engine,profile),used:[
      {dimension:"d01_literal_and_implied_meaning",insight:brief.meaning||name,decision},
      {dimension:"d05_letterform_opportunities",insight:ocr?.detected_text??name,decision},
      {dimension:"d10_literal_traps_to_avoid",insight:brief.avoid,decision},
      {dimension:"d11_influence",insight:brief.personality,decision},
    ]};
  }
  const influence=trace("logo",notes),influence_traces=[trace("research",research),influence];
  const concept:LogoConcept={id:selected_logo.id,name,story:notes,territory_id:draft.proof,territory:"conceptual",
    approach:"other",name_profile_links:[profile.profile.id],dna_links:[context.dna.id],reconstruction_track:"C",disposition:"exploring"};
  const log=recordExploration(emptyExperimentationLog(profile,influence),{id:draft.proof,concept});
  const gate2=runSupervisorGate2({context,profile,concepts:[concept],sketches:[],log,ocr:ocr?[ocr]:[],critiques:[],influence,
    ...(testProof?{testProofName:name}:{}),reconstructed_svg:logo,asset_status:reconstruction.status,env});
  requirePass(gate2);
  const common={context,profile,selected_logo,env};
  const typography=developTypographySystem({...common,proposed_families:{display,body},
    kept_families:[display,body],logo:{weight:"as drawn",geometry:"outlined",width:"as supplied",character:brief.personality,contrast:"medium"}});
  // Preserve the exact two inspected weights, including non-default weights.
  for(const role of typography.roles)role.face.weights_used=[["display","heading"].includes(role.role)?weight:bodyWeight];
  typography.typography=versionRef(typography.typography.id,1,{selected_logo,roles:typography.roles});
  const colour=developColourArchitecture({...common,
    kept_hex:project.styleEvidence?.colourLock==="keep"?colours.map(c=>c.hex):undefined,proposed_roles:colours.map(c=>({...c,
    meaning:"Client selection for "+c.role,usage_proportion_pct:c.proportion}))});
  requireReview(colour.roles.length===colours.length&&colour.roles.every((role,i)=>role.hex===colours[i].hex&&
    role.role===colours[i].role&&role.usage_proportion_pct===colours[i].proportion),"colour_changed");
  const gate3=runSupervisorGate3({...common,typography,colour});
  requirePass(gate3);
  const gate4=runSupervisorGate4({...common,testProof,paper,typography,colour,reconstruction,influence_traces,
    visual_language:context.visual_language,approvals:state.approvals,require_customer_approval:false,
    production_logos:masters.map(svg=>({...reconstruction,svg}))});
  requirePass(gate4);
  const records=[
    {asset_id:"logo-primary",kind:"logo_variant",payload:{svg:logo}},
    ...(mark?[{asset_id:"logo-icon",kind:"logo_variant",payload:{svg:mark}}]:[]),
    {asset_id:"typography",kind:"typography",payload:typography.roles},
    {asset_id:"colour",kind:"colour",payload:colour.roles},
  ];
  let registry=state.asset_registry??emptyAssetRegistry(sessionId);
  for(const item of records){
    requireReview(!registry.assets.some(asset=>asset.asset_id===item.asset_id),"existing_identity");
    registry=registerVersionedAsset(registry,{...item,status:"reconstructed_draft",at,env,
      track:item.kind==="logo_variant"?"C":undefined,payload_ref:"identity:v1:client-review:"+selection.revision});
    if(inspection)for(const to of ["reviewed","production_ready"] as const)
      registry=advanceRegistryStatus(registry,{asset_id:item.asset_id,to,human_inspection_passed:inspection.approved,at,env});
  }
  const next:IdentityState={...state,context,name_profile:profile,visual_language:context.visual_language,
    gate2,gate3,gate4,typography,colour,reconstruction,influence_traces,
    approved_icon:mark?{asset_id:"logo-icon",version:1,svg:mark}:undefined,
    assets:registryToIdentityAssets(registry),asset_registry:registry,registration:receipt};
  return {next,receipt};
}

// Called only within withIdentityConsent. The same automated gates run for
// either path. Only the tester can subsequently approve the actual artwork.
export async function submitSelection(db:IdentityDb,project:LogoProject,body:Decision,env:Env){
  const result=await writeReview(db,project,body);
  if(!clientTesting()||result.status!=="queued")return result;
  if(result.proofCheck?.status!=="blocked"){
    const store=createIdentityStore(project.sessionId,db);
    const state=await store.readState(true);
    const selection=await readReview(db,project.sessionId);
    const reference={revision:state.revision,reviewRevision:result.revision,proof:result.proof};
    const {next,receipt}=prepare(project,state,selection,reference,env,new Date().toISOString(),true);
    await requireReviewFontCoverage(project,selection.draft!,next.context);
    requireReview((await store.putSnapshot("registration",selection.revision,receipt)).inserted,"already_registered");
    await store.writeState(state.revision,next);
  }
  return testProofReceipt(db,project,result);
}

// The caller already holds the authenticated session lock. Keep the review
// read, append-only receipt and optimistic state write in that transaction.
export async function registerSubmission(db:IdentityDb,project:LogoProject,decision:Decision,env:Env){
  const store=createIdentityStore(project.sessionId,db);
  const state=await store.readState(true);
  const selection=await readReview(db,project.sessionId);
  if((await reviewStatus(db,project.sessionId)).status==="changes_requested")
    throw new IdentityStoreError("new_proof_required");
  const {next,receipt}=prepareRegistration(project,state,selection,decision,env);
  // Recheck legacy queued submissions too; a human specimen attestation is
  // not proof that the exact files cover all reviewed copy.
  await requireReviewFontCoverage(project,selection.draft!,next.context);
  requireReview((await store.putSnapshot("registration",selection.revision,receipt)).inserted,"already_registered");
  const stored=await store.writeState(state.revision,next);
  await reviewDecision(db,project,decision,true);
  return stored;
}
