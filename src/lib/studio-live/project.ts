import {planningContext} from "./planning-context";
import {selectedRange} from "../product-range";
import type {SharedBrief} from "../shared-brief-store";
import {researchContext} from "../brief-research";
import {privateAvaText} from "../ava-privacy";
import {restrictedUse} from "../ava-publication";
import {digestOf,sha256Hex} from "../identity-engine/digest";
import {buildStudioHandoffV1, validateStudioHandoffV1} from "../identity-engine/studio-handoff";
import type {IdentityState} from "../identity-engine/types";
import type {Asset, StudioLock, StudioState} from "./studio-flow";
import {revealedPdf} from "./studio-flow";
import type {Screen,MobileSpread,CoreLead,CoreOption,CoreDesign} from "./contract";
import type {CaseDirection} from "./studio-director";
import {checkedFacts,draftStory} from "./story";
import {assertStudioMaster} from "./master";

export function approvedProject(state:IdentityState, sessionId:string, shared?:SharedBrief) {
  if (state.stale_decisions.length||state.context?.stale_decisions.length) throw Error("approval_changed");
  const approval=buildStudioHandoffV1(state,"");
  const namingCulture=approval.namingCulture;
  if(namingCulture!==state.registration?.namingCulture ||
      (state.production_handoff && namingCulture!==state.production_handoff.namingCulture))throw Error("approval_changed");
  // Persisted references are compact. A full imported handoff must also
  // pass its own proof checks, independently of the freshly built one.
  if(state.production_handoff && "brand_dna" in state.production_handoff &&
      (!validateStudioHandoffV1(state.production_handoff as typeof approval).ok ||
       digestOf(state.production_handoff.logo_variants)!==digestOf(approval.logo_variants)))throw Error("approval_changed");
  const culture=namingCulture?{namingCulture}:{};
  const primary=approval.logo_variants.find(v=>v.kind==="full_colour");
  const svg=state.reconstruction?.svg;
  const registered=state.asset_registry?.assets.find(a=>a.asset_id==="logo-primary");
  if(!validateStudioHandoffV1(approval).ok || !primary || !svg || approval.session_id!==sessionId ||
     registered?.digest!==digestOf({svg}) || registered.version!==primary.version ||
     primary.svg_validation.status!=="pass" || primary.sha256!==sha256Hex(svg) ||
     primary.asset_id!=="logo-primary" || !["approved","production_ready"].includes(primary.status))
    throw Error("approved_master_required");
  assertStudioMaster(svg);
  const icon=approval.logo_variants.find(v=>v.kind==="icon_mark");
  const recordedIcon=state.production_handoff?.logo_variants?.find(v=>v.kind==="icon_mark");
  if(state.production_handoff && (recordedIcon?.sha256!==icon?.sha256 ||
      recordedIcon?.asset_id!==icon?.asset_id || recordedIcon?.version!==icon?.version))throw Error("approval_changed");
  const mark=state.approved_icon?.svg;
  if(mark){
    if(!icon || icon.sha256!==sha256Hex(mark))throw Error("approval_changed");
    assertStudioMaster(mark);
  }
  const recorded=state.production_handoff?.logo_variants?.find(v=>v.kind==="full_colour");
  if (state.production_handoff && (!recorded || recorded.sha256!==primary.sha256 ||
      recorded.asset_id!==primary.asset_id || recorded.version!==primary.version ||
      state.production_handoff.identity_system.digest!==approval.identity_system.digest ||
      state.production_handoff.session_id!==sessionId)) throw Error("approval_changed");
  const {brand_dna:dna,typography,colour,visual_language:language}=approval;
  const context=state.context!;
  // Keep interpreted positioning distinct from a founder's own words. No transcript
  // or personal contact fields are used as search terms or as narrative material.
  const fromFounder=(v:typeof context.founder_story)=>{
    if(!v || v.provenance==="interpreted" || restrictedUse(v.value) || privateAvaText(v.value) || /@|https?:|www\.|(?:\d[ ().+-]*){7}|\b(?:private|confidential|api key|password|secret|token)\b/i.test(v.value))return;
    return v.value.trim().slice(0,1000);
  };
  // Use stable, independently selected fields instead of a joined positioning
  // string. Retain the original lock input for already delivered legacy grants.
  const facts=state.registration?.storyFacts;
  const story=facts?JSON.stringify({...checkedFacts(facts),character:dna.personality}):
    JSON.stringify({positioning:dna.positioning,audience:dna.audience,character:dna.personality,
    offer:fromFounder(context.business_model),founder:fromFounder(context.founder_story),
    narrative:fromFounder(context.narrative)});
  // Legacy approved records may predate the interview privacy filter.
  // Do not silently rewrite a signed-off story or pass it to a provider.
  if([approval.brand_dna.approved_name,...Object.values(JSON.parse(story)).flat()].some(
    text=>typeof text==="string"&&(privateAvaText(text)||restrictedUse(text))))throw Error("approval_changed");
  const production=state.registration?.productionCount===undefined?{}:{productionCount:state.registration.productionCount};
  const lock:StudioLock={sessionId,projectId:approval.identity_system.id,
    identityDigest:digestOf({approval,story,...production}),coreDigest:digestOf(language)};
  const {devices,rationale}=language.supporting_graphic_devices;
  const core=[...devices,rationale,language.photography_imagery_direction,...language.brand_specific_visual_rules]
    .filter(Boolean).join(" · ") || language.treatment;
  const colours=colour.roles.map(({role,name,hex})=>({role,name,hex}));
  const fonts=typography.roles.map(({role,family})=>({role,family}));
  // Server-only design vocabulary. Keep the original entries for older, already issued studies.
  const coreOptions:CoreOption[]=[];
  if(colours.length)coreOptions.push({id:"colour",title:"Colour",detail:"Let "+colours.slice(0,3).map(c=>c.name).join(", ")+" make the first impression."});
  if(language.photography_imagery_direction?.trim())coreOptions.push({id:"imagery",title:"Imagery",detail:language.photography_imagery_direction});
  if(devices.length)coreOptions.push({id:"graphics",title:devices.length>1?"The graphic set":"The graphic detail",detail:devices.join(" · ")});
  if(fonts.length)coreOptions.push({id:"type",title:"Type",detail:"Let the shapes and rhythm of "+fonts[0].family+" carry the idea."});
  const review=state.registration?{storyDraft:draftStory(facts??{audience:dna.audience})}:{};
  // Keep raw research and source URLs on the server. The scene engine
  // gets only the current, selected facts and public findings.
  const selected=shared?.naming?.selection??[];
  const factsForScenes=shared?.provenance?.flatMap((entry,i)=>
    selected.includes(i) && ["offer","launch","reach","audience","difference","price","channels"].includes(entry.field)
    && (entry.field!=="price"||shared.naming?.search?.price!==null) ?
      [{field:entry.field==="reach"?"futureReach":entry.field,value:entry.value,status:entry.status}]:[]);
  const range=selectedRange(shared);
  const decision=shared?{facts:factsForScenes,heroes:range?.heroes,
    conceptsOnly:range?.proposals,
    unverifiedResearch:researchContext(shared.research),
    nameDirection:state.name_profile?.d06_visual_metaphors.value.slice(0,3)}:undefined;
  return {lock,...production,name:dna.approved_name,...(shared?{shared,planning:planningContext(state,shared)}:{}),...culture,...review,...(coreOptions.length?{coreOptions}:{}),svg,...(mark?{mark}:{}),core,colours,fonts,story,identity:JSON.stringify({
    ...culture,decision,colours,fonts,composition:language.composition_layout_principles,avoid:language.prohibited_decorative_elements,
    treatment:language.treatment,patterns:language.shapes_patterns_textures
  })};
}
export type Project=ReturnType<typeof approvedProject>;
export function coreForRun(p:Project,lead?:CoreLead,design?:CoreDesign){
  if(design){
    if(lead||!design.idea?.trim()||design.idea.length>240||!Array.isArray(design.elements)||
       !design.elements.length||design.elements.length>3||new Set(design.elements).size!==design.elements.length||
       design.elements.some(id=>!p.coreOptions?.some(o=>o.id===id)))throw Error("invalid_core_design");
    return design.idea;
  }
  // Preserve outstanding approvals and exports that predate automatic direction.
  if(!lead)return p.core;
  const selected=p.coreOptions?.find(o=>o.id===lead);
  if(!selected)throw Error("unknown_core_lead");
  return selected.title+" · "+selected.detail;
}
export type RunData={
  photography?:import("./photography").Photography;
  features?:{photos:Asset[];inspection?:Asset};
  deliveryApproval?:{version:string;[key:string]:unknown};deliveryIssues?:string[];
  developedCore?:CoreDesign;coreLead?:CoreLead;reviewedStory?:string;notes?:Record<string,string>;logo?:Asset;mark?:Asset;state?:StudioState;openingArt?:Asset;boardResearch?:Asset;edition?:CaseDirection;
  media?:Asset[];files?:{guide:Asset;kit:Asset;pages:Asset[];spreads?:MobileSpread[]}};
export type Run={adjustment?:import("./allowance").Adjustment;remaining_calls?:number;repairOnly?:boolean;campaign_id?:string;
  campaigns?:Screen["campaigns"];pendingReceipt?:boolean;revision:number; stopped:boolean; expired:boolean; worker_id:string|null;
  proof_digest:string|null;public_topic:string;payload:RunData};
export function projectScreen(p:Project,r:Run):Screen {
  const {state,logo,files}=r.payload;
  const {name,colours,fonts,lock}=p;
  const core=coreForRun(p,r.payload.coreLead,r.payload.developedCore);
  const screen:Screen={version:lock.identityDigest,revision:r.revision,
    stage:r.stopped||r.expired?"paused":state?.stage??(r.worker_id?"research":"ready"),
    name,core,colours,fonts,...(r.payload.developedCore?{coreElements:r.payload.developedCore.elements}:{}),...(p.namingCulture?{namingCulture:p.namingCulture}:{}),proof:r.proof_digest??undefined,logo:logo?.digest,
    boards:state?.boards.map(b=>({id:b.id,title:b.title,copy:b.story,image:b.asset.digest,...(b.opening?{opening:b.opening}:{}),...(b===state.boards[0]&&r.payload.openingArt?{openingImage:r.payload.openingArt.digest}:{}),...(b.feeling?{feeling:b.feeling}:{})}))??[],
    selected:state?.selectedBoardId,
    applications:state?.applications?.map(a=>({id:a.id,title:a.title,copy:a.purpose,image:a.asset.digest}))??[]};
  if(state?.stage==="failed"&&state.failure?.resume==="verifying"&&state.pdf)
    screen.deliveryReview=state.failure.reason==="delivery_hold"?"blocked":"pending";
  if(state?.stage==="failed"&&state.failure?.reason==="photo_review_required")screen.deliveryReview="blocked";
  if(r.campaign_id)screen.campaign=r.campaign_id;
  if(r.campaigns?.length)screen.campaigns=r.campaigns;
  if(r.repairOnly)screen.repairOnly=true;
  if(r.remaining_calls!==undefined)screen.remainingCalls=r.remaining_calls;
  const adjustment=r.adjustment;
  if(adjustment?.kind==="topup"&&adjustment.revision===r.revision)screen.topUp=adjustment.amount;
  if(adjustment&&adjustment.kind!=="topup"&&screen.stage==="paused"&&!r.pendingReceipt&&
    adjustment.revision===(r.expired?r.revision:r.revision-1))screen.restored=true;
  if(!r.repairOnly&&r.remaining_calls===0&&!r.pendingReceipt)screen.exhausted=true;
  if(screen.stage==="review"){
    if(p.storyDraft!==undefined)screen.storyDraft=p.storyDraft;
    if(r.payload.notes)screen.notes=r.payload.notes;
    const proofs=state?.applications??[];
    const checks=proofs.flatMap(a=>a.reviewCheck?[a.reviewCheck]:[]);
    const conflicts=proofs.flatMap(a=>a.reviewConflict?[a.reviewConflict]:[]);
    if(checks.length)screen.reviewChecks=[...new Set(checks)];
    if(conflicts.length)screen.reviewConflicts=conflicts;
  }
  if(screen.stage==="paused"&&r.pendingReceipt)screen.pendingReceipt=true;
  if(screen.stage==="building")screen.buildPhase=r.payload.edition?"assembly":"research";
  if(screen.stage==="revealed" && state && files){
    const pdf=revealedPdf(state,lock);
    // Expose only images already used in this verified delivery.
    const choice=r.payload.photography?.selection;
    const allowed=(r.payload.media??[]).filter((_,i)=>!choice||choice.includes(i));
    const approvedImages=new Set([...screen.applications.map(a=>a.image),...allowed.map(m=>m.digest),
      ...(r.payload.features?.inspection?r.payload.features.photos.map(a=>a.digest):[])]);
    const adaptive=files.spreads?.some(page=>page.edition===2);
    const spreads=files.spreads?.length===files.pages.length &&
      files.spreads.every((page,i)=>(!adaptive||page.edition===2&&page.publication&&page.page===files.pages[i].digest)&&
        (!page.companion||approvedImages.has(page.companion))&&
        (!("image" in page)||!page.image||approvedImages.has(page.image)))
        ?files.spreads:undefined;
    screen.delivery={spreads,pages:files.pages.map(x=>x.digest),guide:files.guide.digest,kit:files.kit.digest,
      pdf:pdf.asset.digest,story:pdf.story};
    // Reveal only the count, and only for a manifest bound to this approval.
    const approval=r.payload.deliveryApproval,paths=approval?.promised;
    if(Array.isArray(paths)&&paths.length&&approval?.manifestDigest===digestOf(paths))
      screen.delivery.kitFileCount=paths.length;
  }
  return screen;
}
// A blob in the research archive is never, by itself, a customer-facing file.
export function visibleAsset(screen:Screen,id:string) {
  if(!/^[0-9a-f]{64}$/.test(id))return;
  if(id===screen.logo || screen.boards.some(b=>b.openingImage===id) || [...screen.boards,...screen.applications].some(x=>x.image===id))
    return {mime:"image/png",name:"artwork.png"};
  const files=screen.delivery;
  if(screen.stage!=="revealed"||!files)return;
  // V2 zoom and reading both use the approved composite. Its source hashes
  // are inspection evidence, not new standalone image download permissions.
  if(files.spreads?.some(page=>page.edition!==2&&"image" in page&&page.image===id))return {mime:"image/png",name:"visual.png"};
  if(files.pages.includes(id))return {mime:"image/jpeg",name:"page.jpg"};
  if(files.pdf===id)return {mime:"application/pdf",name:"Case-study.pdf"};
  if(files.guide===id)return {mime:"application/pdf",name:"Brand-guide.pdf"};
  if(files.kit===id)return {mime:"application/zip",name:"Brand-kit.zip"};
}
