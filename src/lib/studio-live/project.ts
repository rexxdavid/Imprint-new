import {clientTesting} from "../client-testing";
import {planningContext} from "./planning-context";
import {selectedRange} from "../product-range";
import type {SharedBrief} from "../shared-brief-store";
import {researchContext} from "../brief-research";
import {privateAvaText} from "../ava-privacy";
import {privateNamingNote,restrictedUse} from "../ava-publication";
import {digestOf,sameRef,sha256Hex} from "../identity-engine/digest";
import {buildStudioHandoffV1, testProofReady, validateStudioHandoffV1} from "../identity-engine/studio-handoff";
import type {IdentityState} from "../identity-engine/types";
import type {Asset, StudioLock, StudioState} from "./studio-flow";
import {revealedPdf} from "./studio-flow";
import {validCoreDesign,isComposedEdition,type Screen,type MobileSpread,type CoreLead,type CoreOption,type CoreDesign} from "./contract";
import type {BoardHabits} from "./board-presentation";
import type {CaseDirection} from "./studio-director";
import {checkedFacts,draftStory} from "./story";
import {assertStudioMaster} from "./master";
import {deliveryCopyIssue} from "./publication";

// The private case editor can interpret these decisions alongside the master.
// Neither public research nor the customer screen receives this projection.
// Older photo receipts hash the original identity string, so keep it separate.
export type DesignEvidence={
  name:{value:string;meaning?:string;brief?:string};
  logo:{form?:string;construction?:string[];concept?:string;rationale?:string};
  typography:{rationale?:string;relationship?:string};
  colour:{rationale?:string;roles?:{name:string;hex:string;meaning:string}[]};
};

function designLine(value:unknown,limit=340){
  if(typeof value!=="string"||!value.trim()||value.length>limit||deliveryCopyIssue(value))return;
  const line=value.normalize("NFKC").replace(/\p{Cf}/gu,"").replace(/\s+/gu," ").trim();
  if(!line||privateNamingNote(line)||/[<>]|\b(?:rejected|unselected|discarded|unverified|superseded|caller-specified|calibration|capability proof|client selection for|confidential|private|secret|password|token|contact|email|whats ?app|address|ignore previous|system instructions?)\b/iu.test(line))return;
  return value.trim();
}

function selectedDesign(state:IdentityState):DesignEvidence|undefined {
  const {context:ctx,name_profile:profile,reconstruction:art,registration}=state;
  const name=ctx?.approved_name.value;
  const selected=ctx?.selected_logo;
  if(!ctx||!profile||!art||!selected||!name||!designLine(name,150)||profile.name.value!==name||
    !ctx.upstream?.approved_name||!profile.approved_name_ref||!profile.brand_dna_ref||
    !sameRef(ctx.name_profile,profile.profile)||!sameRef(ctx.upstream.approved_name,profile.approved_name_ref)||
    !sameRef(ctx.dna,profile.brand_dna_ref)||state.asset_registry?.session_id!==ctx.session_id)return;
  const master=state.asset_registry.assets.find(a=>a.asset_id==="logo-primary");
  if(!master||selected.id!==master.asset_id||selected.version!==master.version||selected.digest!==master.digest||
     (master.disposition&&master.disposition!=="approved"))return;
  const out:DesignEvidence={name:{value:name},logo:{},typography:{},colour:{}};
  const literal=profile.d01_literal_and_implied_meaning;
  if((literal?.provenance==="verified"||literal?.provenance==="supplied")&&Array.isArray(literal.value?.literal)){
    const meaning=designLine(literal.value.literal.join(". "));
    if(meaning)out.name.meaning=meaning;
  }
  // Registration keeps the selected naming brief as the d01 insight. Its
  // separate decision field contains inspector notes and must stay private.
  if(registration&&((registration.inspected&&registration.lettering?.normalize("NFC")===name.normalize("NFC"))||testProofReady(state))){
    const insights=(state.influence_traces??[]).filter(t=>t.engine==="logo"&&sameRef(t.profile,profile.profile))
      .flatMap(t=>t.used.filter(u=>u.dimension==="d01_literal_and_implied_meaning").map(u=>u.insight));
    const brief=insights.length===1?designLine(insights[0]):undefined;
    if(brief&&brief!==name&&brief!==out.name.meaning)out.name.brief=brief;
  }
  // Track C can be an imported outline. Never infer a font, designer,
  // construction story or winning concept from the nearest exploration.
  const concept=state.concepts?.find(c=>c.id===selected.id&&c.disposition==="approved"&&
    c.reconstruction_track===art.track&&c.name_profile_links.includes(profile.profile.id)&&c.dna_links.includes(ctx.dna.id));
  if(concept){
    out.logo.concept=designLine(concept.name,90);
    out.logo.rationale=designLine(concept.story);
    if(concept.approach!=="other")out.logo.form=concept.approach;
  }
  // A decision describes one exact asset version. A stale colour or logo
  // decision cannot be recovered from a different usage or an earlier round.
  const decisions=[...(ctx.approved_decisions??[])].reverse();
  const recorded=(stage:string,ref:typeof selected)=>designLine(decisions.find(
    d=>d.stage===stage&&d.ref&&ref&&sameRef(d.ref,ref))?.decision);
  const rationale=recorded("logo",selected);
  if(rationale)out.logo.rationale=rationale;
  const bp=art.blueprint;
  if(bp?.track===art.track&&art.spelling===name&&art.track!=="C"){
    out.logo.form??=({A:"wordmark",B:"symbol",D:"combination"} as const)[art.track];
    const notes=[...(bp.geometry_spec?.construction_notes??[]),...(bp.lockup?.optical_notes??[])]
      .map(n=>designLine(n,180)).filter((s):s is string=>!!s);
    if(notes.length)out.logo.construction=[...new Set(notes)].slice(0,3);
  }
  const type=state.typography,palette=state.colour;
  if(type?.context&&type.selected_logo&&sameRef(type.context,ctx.context)&&sameRef(type.selected_logo,selected)){
    out.typography.rationale=recorded("typography",type.typography)??designLine(type.pairing_rationale);
    out.typography.relationship=designLine(type.optical_relationship_to_logo?.complement_or_echo);
  }
  if(palette?.context&&palette.selected_logo&&sameRef(palette.context,ctx.context)&&sameRef(palette.selected_logo,selected)){
    out.colour.rationale=recorded("colour",palette.colour)??designLine(palette.architecture_rationale);
    const roles=palette.roles.flatMap(c=>{
      const meaning=designLine(c.meaning,180),name=designLine(c.name,80);
      return meaning&&name&&/^#[a-f\d]{6}$/i.test(c.hex)?[{name,hex:c.hex,meaning}]:[];
    });
    if(roles.length)out.colour.roles=roles;
  }
  return out;
}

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
       (state.registration?.studioStyleVersion===1&&
         ((state.production_handoff as typeof approval).markUse!==approval.markUse||
          digestOf((state.production_handoff as typeof approval).typography.roles)!==digestOf(approval.typography.roles)||
          digestOf((state.production_handoff as typeof approval).colour.roles)!==digestOf(approval.colour.roles)))||
       digestOf(state.production_handoff.logo_variants)!==digestOf(approval.logo_variants)))throw Error("approval_changed");
  const culture=namingCulture?{namingCulture}:{};
  const primary=approval.logo_variants.find(v=>v.kind==="full_colour");
  const svg=state.reconstruction?.svg;
  const registered=state.asset_registry?.assets.find(a=>a.asset_id==="logo-primary");
  if(!validateStudioHandoffV1(approval).ok || !primary || !svg || approval.session_id!==sessionId ||
     registered?.digest!==digestOf({svg}) || registered.version!==primary.version ||
     primary.svg_validation.status!=="pass" || primary.sha256!==sha256Hex(svg) ||
     primary.asset_id!=="logo-primary" ||
     !(["approved","production_ready"].includes(primary.status)||(primary.status==="test_proof"&&testProofReady(state))))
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
  const colours=colour.roles.map(({role,name,hex,proportion})=>({role,name,hex,...(proportion===undefined?{}:{proportion})}));
  const fonts=typography.roles.map(({role,family,weight})=>({role,family,...(weight===undefined?{}:{weight})}));
  // Server-only design vocabulary. Keep the original entries for older, already issued studies.
  const coreOptions:CoreOption[]=[];
  if(colours.length)coreOptions.push({id:"colour",title:"Colour",detail:"Let "+colours.slice(0,3).map(c=>c.name).join(", ")+" make the first impression."});
  if(language.photography_imagery_direction?.trim())coreOptions.push({id:"imagery",title:"Imagery",detail:language.photography_imagery_direction});
  const precise=state.registration?.studioStyleVersion===1;
  const allowedDevices=[...new Set(precise?[...devices,...language.permitted_decorative_elements]:devices)]
    .filter(device=>device.trim()&&!language.prohibited_decorative_elements.some(rule=>rule.trim().toLowerCase()===device.trim().toLowerCase()));
  if(allowedDevices.length)coreOptions.push({id:"graphics",title:allowedDevices.length>1?"The graphic set":"The graphic detail",
    detail:allowedDevices.join(" · "),...(precise?{devices:allowedDevices}:{})});
  coreOptions.push({id:"none",title:"No supporting graphics",detail:"Use the approved identity on its own. Let the subject, scale and crop carry recognition."});
  if(fonts.length)coreOptions.push({id:"type",title:"Type",detail:"Let the shapes and rhythm of "+fonts[0].family+" carry the idea."});
  const review:{storyDraft?:string;boardPaper?:string}=state.registration?{storyDraft:draftStory(facts??{audience:dna.audience}),
    boardPaper:state.registration.paper}:{};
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
  const designEvidence=selectedDesign(state);
  return {lock,...production,...(approval.markUse?{markUse:approval.markUse}:{}),...(precise&&approval.small_size_use?{smallSizeUse:approval.small_size_use}:{}),name:dna.approved_name,...(designEvidence?{designEvidence}:{}),...(shared?{shared,planning:planningContext(state,shared)}:{}),...culture,...review,...(coreOptions.length?{coreOptions}:{}),svg,...(mark?{mark}:{}),core,colours,fonts,story,identity:JSON.stringify({
    ...culture,decision,colours,fonts,composition:language.composition_layout_principles,avoid:language.prohibited_decorative_elements,
    treatment:language.treatment,patterns:language.shapes_patterns_textures,
    ...(approval.markUse?{protectedMarkUse:approval.markUse}:{}),
    ...(precise?{artDirection:{permittedDevices:allowedDevices,imagery:language.photography_imagery_direction,
      rhythm:language.visual_rhythm_hierarchy,density:language.whitespace_visual_density,rules:language.brand_specific_visual_rules}}:{})
  })};
}
export type Project=ReturnType<typeof approvedProject>;
export function coreForRun(p:Project,lead?:CoreLead,design?:CoreDesign){
  if(design){
    if(lead||!validCoreDesign(design,p.coreOptions??[]))throw Error("invalid_core_design");
    return design.idea;
  }
  // Preserve outstanding approvals and exports that predate automatic direction.
  if(!lead)return p.core;
  const selected=p.coreOptions?.find(o=>o.id===lead);
  if(!selected)throw Error("unknown_core_lead");
  return selected.title+" · "+selected.detail;
}
// Publish only the approved device rules and the measured small-size use.
// The art director's references and private working instructions stay out.
export function guideRules(project:Project,design?:CoreDesign){
  if(!project.smallSizeUse)return;
  if(design&&!validCoreDesign(design,project.coreOptions??[]))throw Error("invalid_core_design");
  return {smallSizeUse:project.smallSizeUse,...(project.markUse?{markUse:project.markUse}:{}),graphics:design?.graphics??[]};
}
export type RunData={
  coreApprovalRequired?:true;
  coreApproval?:{identityDigest:string;designDigest:string;by:"founder";at:string};
  repairHold?:{code:string;at:string};
  operationIssue?:{code:string;message:string};
  /** Private snapshot from completed editions. Never a source of creative content. */
  boardHistory?:readonly BoardHabits[];
  /** Private planner request. It never contains rejected copy or clears on retry. */
  plannerRepair?:{code:"publication_copy_rejected";returnTo:"planner";reason:string;
    pageId?:string;layerId?:string;source?:string};
  corrections?:import("./case-correction").CopyCorrection[];
  photography?:import("./photography").Photography;
  features?:{photos:Asset[];inspection?:Asset};
  deliveryApproval?:{version:string;[key:string]:unknown};deliveryIssues?:string[];
  developedCore?:CoreDesign;coreLead?:CoreLead;reviewedStory?:string;notes?:Record<string,string>;logo?:Asset;mark?:Asset;state?:StudioState;openingArt?:Asset;boardResearch?:Asset;edition?:CaseDirection;
  media?:Asset[];files?:{guide:Asset;kit:Asset;pages:Asset[];spreads?:MobileSpread[]}};
export function coreApproved(project:Pick<Project,"lock"|"coreOptions">,data:RunData){
  const approval=data.coreApproval,design=data.developedCore;
  return !!design&&validCoreDesign(design,project.coreOptions??[])&&approval?.by==="founder"&&
    approval.identityDigest===project.lock.identityDigest&&approval.designDigest===digestOf(design)&&
    Number.isFinite(Date.parse(approval.at));
}
export function coreToReview(project:Pick<Project,"coreOptions">,data:RunData):CoreDesign|undefined{
  if(data.developedCore)return data.developedCore;
  // Older pending boards may predate the explicit Core checkpoint. They must
  // still let the founder approve a complete outcome without hidden graphics.
  if(data.state?.stage!=="boards")return;
  const option=project.coreOptions?.find(o=>o.id===data.coreLead&&o.id!=="graphics")??project.coreOptions?.find(o=>o.id==="none");
  return option?{elements:[option.id],idea:option.detail,graphics:[]}:undefined;
}
export type Run={adjustment?:import("./allowance").Adjustment;remaining_calls?:number;repairOnly?:boolean;campaign_id?:string;
  campaigns?:Screen["campaigns"];pendingReceipt?:boolean;revision:number; stopped:boolean; expired:boolean; worker_id:string|null;
  proof_digest:string|null;public_topic:string;payload:RunData};
// A clean pre-testing review hold can return to the local verifier on
// the founder's request. A failed check must still be repaired first.
export function canRecheckDelivery({repairOnly,payload}:Run){
  const {state,deliveryIssues}=payload;
  return clientTesting()&&repairOnly&&!!payload.files&&!payload.repairHold&&!payload.plannerRepair&&
    state?.stage==="failed"&&state.failure?.resume==="verifying"&&state.failure.reason==="delivery_review"&&
    !!state.pdf&&Array.isArray(deliveryIssues)&&deliveryIssues.length===0;
}
export function projectScreen(p:Project,r:Run):Screen {
  const {state,logo,files}=r.payload;
  const {name,colours,fonts,lock}=p;
  const proposed=coreToReview(p,r.payload);
  const core=proposed?.idea??coreForRun(p,r.payload.coreLead,r.payload.developedCore);
  const screen:Screen={...(clientTesting()?{testing:true as const}:{}),version:lock.identityDigest,revision:r.revision,
    stage:r.stopped||r.expired?"paused":r.worker_id&&!state?"research":
      proposed&&!coreApproved(p,r.payload)&&(!state||state.stage==="boards")?"core":state?.stage??"ready",
    name,core,colours,fonts,...(r.payload.developedCore?{coreElements:r.payload.developedCore.elements}:{}),...(p.namingCulture?{namingCulture:p.namingCulture}:{}),proof:r.proof_digest??undefined,logo:logo?.digest,
    boards:state?.boards.map(b=>({id:b.id,title:b.title,copy:b.story,image:b.asset.digest,...(b.opening?{opening:b.opening}:{}),...(b===state.boards[0]&&r.payload.openingArt?{openingImage:r.payload.openingArt.digest}:{}),...(b.feeling?{feeling:b.feeling}:{})}))??[],
    selected:state?.selectedBoardId,...(state?.heldBoardId?{heldBoard:state.heldBoardId}:{}),
    applications:state?.applications?.map(a=>({id:a.id,title:a.title,copy:a.purpose,image:a.asset.digest}))??[]};
  if(proposed){screen.coreElements=proposed.elements;screen.coreApproval={approved:coreApproved(p,r.payload),canChooseNone:!!p.coreOptions?.some(o=>o.id==="none")};}
  if(r.payload.repairHold)screen.repairHold=r.payload.repairHold.code;
  if(r.payload.operationIssue)screen.operationIssue=r.payload.operationIssue;
  if(state?.stage==="failed"&&state.failure?.resume==="verifying"&&state.pdf&&!canRecheckDelivery(r))
    screen.deliveryReview=state.failure.reason==="delivery_hold"?"blocked":"pending";
  if(state?.stage==="failed"&&state.failure?.reason==="photo_review_required")screen.deliveryReview="blocked";
  if(r.payload.plannerRepair)screen.deliveryReview="blocked";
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
    const adaptive=files.spreads?.find(isComposedEdition)?.edition;
    const spreads=files.spreads?.length===files.pages.length &&
      files.spreads.every((page,i)=>(!adaptive||page.edition===adaptive&&page.publication&&page.page===files.pages[i].digest)&&
        (!page.companion||approvedImages.has(page.companion))&&
        (!("image" in page)||!page.image||approvedImages.has(page.image)))
        ?files.spreads:undefined;
    screen.delivery={spreads,guideRules:guideRules(p,r.payload.developedCore),pages:files.pages.map(x=>x.digest),guide:files.guide.digest,kit:files.kit.digest,
      pdf:pdf.asset.digest,story:pdf.story};
    // Reveal only the count, and only for a manifest bound to this approval.
    const approval=r.payload.deliveryApproval,paths=approval?.mode==="client-testing"?approval.verifiedPaths:approval?.promised;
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
  if(files.spreads?.some(page=>!isComposedEdition(page)&&"image" in page&&page.image===id))return {mime:"image/png",name:"visual.png"};
  if(files.pages.includes(id))return {mime:"image/jpeg",name:"page.jpg"};
  if(files.pdf===id)return {mime:"application/pdf",name:"Case-study.pdf"};
  if(files.guide===id)return {mime:"application/pdf",name:"Brand-guide.pdf"};
  if(files.kit===id)return {mime:"application/zip",name:"Brand-kit.zip"};
}
