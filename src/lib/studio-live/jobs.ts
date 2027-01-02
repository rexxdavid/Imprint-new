import sharp from "sharp";
import {boardContext} from "./board-strategy";
import {BoardReviewRequired} from "./board-review";
import {assertPublicCopy,PublicationCopyRejected,unsafeStudioEdition} from "./publication";
import {storyIssue} from "./story";
import {advanceStudio, openStudio, type Asset} from "./studio-flow";
import {createHash} from "node:crypto";
import {approvedStory, createStudioDirector, type DirectorIO, type DirectorConfig} from "./studio-director";
import {inspectDelivery} from "./inspect-delivery";
import {finalizeTestingDelivery} from "./delivery-policy";
import {buildStudioExport} from "./studio-export";
import {bookDirection} from "./case-direction";
import {readStoryboard} from "./case-storyboard";
import {readManuscript} from "./case-notes";
import {coreForRun,coreApproved,guideRules} from "./project";
import {checkFrames,checkedShoot,photoBinding,RejectedPhoto,sourceOf,type Photography} from "./photography";
import {verifyPhoto} from "./photo-plate";
import {digestOf} from "../identity-engine/digest";
import {editorialStep,photoEvidence,verifyEditorialReceipt} from "./editorial-job";
import {verifyStoryShoot} from "./story-shoot";
import type {Project, RunData} from "./project";
import {ArtworkRepairHold} from "../artwork-guards";
import {withUsageContext,withUsageSink,recordUsageStep,recordUsageHold,recordUsageWarning} from "../ai-usage";
import {takeRepairs} from "../repair-log";

export type JobIO=Omit<DirectorIO,"save">&{
  save(kind:"logo"|"research"|"board"|"application"|"pdf"|"page"|"guide"|"kit",bytes:Uint8Array,requestDigest?:string):Promise<Asset>;
};

// A rejected caption belongs back with the planner. Keep only structural
// coordinates and a static reason, never the offending text or provider reply.
export function publicationRepairHold(project:Project,data:RunData,error:PublicationCopyRejected):RunData{
  const state=data.state;
  const resume=state?.stage==="failed"?state.failure?.resume:state?.stage;
  if(!state||!resume||!["planning","applications","building","verifying"].includes(resume))throw error;
  // An existing photographic review hold may be undergoing a private reshoot
  // check. Preserve its underlying stage without dispatching that retry.
  const active=state.stage==="failed"?advanceStudio(state,project.lock,state.revision,{type:"retry"}):state;
  const reasons=new Set(["camera or lighting directions","model instructions","schema or field names",
    "generation length instruction","internal production wording","private copy","production instructions",
    "device frame","missing type specimen","unfinished placeholder","AI response preamble","instruction override","case study price"]);
  const id=(value:unknown)=>typeof value==="string"&&/^[a-z][a-z0-9-]{0,79}$/i.test(value)?value:undefined;
  const pageId=id(error.location.pageId),layerId=id(error.location.layerId);
  const source=typeof error.location.source==="string"&&
    /^(?:headline|close|story|subject|specimen-\d{1,2}|essay-\d{1,2}-(?:title|body|detail-\d{1,2}))$/.test(error.location.source)
    ?error.location.source:undefined;
  return {...data,plannerRepair:{code:"publication_copy_rejected",returnTo:"planner",
    reason:reasons.has(error.reason)?error.reason:"public copy requires planning",
    ...(pageId?{pageId}:{}),...(layerId?{layerId}:{}),...(source?{source}:{})},
    state:advanceStudio(active,project.lock,active.revision,{type:"fail",reason:"publication_copy_rejected"})};
}

// A job only computes one transition. Its output is installed with a compare-and-swap.
// Validate against the same master again at reservation, commit and download.
export async function produce(project:Project,data:RunData,publicTopic:string,config:DirectorConfig,io:JobIO):Promise<RunData>{
  const run=()=>withUsageContext({sessionId:project.lock.sessionId,runId:project.lock.identityDigest,brandName:project.name,
    engine:!data.state&&!data.coreApproval?"core":"studio"},()=>produceCurrent(project,data,publicTopic,config,io));
  return io.usageSink?withUsageSink(io.usageSink,run):run();
}
async function produceCurrent(project:Project,data:RunData,publicTopic:string,config:DirectorConfig,io:JobIO):Promise<RunData>{
  if(data.plannerRepair){
    if(data.state?.stage==="failed"&&data.state.failure?.reason==="publication_copy_rejected")return data;
    throw Error("planner_repair_required");
  }
  try{
    const result=await produceStep(project,data,publicTopic,config,io);
    for(const repair of takeRepairs())await recordUsageWarning({step:repair.step,provider:"local",model:"studio-repair",errorCode:"repaired_output"});
    return result;
  }
  catch(error){
    if(error instanceof PublicationCopyRejected){
      const held=publicationRepairHold(project,data,error);
      await recordUsageHold({engine:"studio",step:"publication_copy_rejected",provider:"local",model:"publication"});
      return held;
    }
    throw error;
  }
}

async function produceStep(project:Project,data:RunData,publicTopic:string,config:DirectorConfig,io:JobIO):Promise<RunData>{
  // This is approved project context, never a generated essay or art caption.
  // It stays runtime-only and does not enter the publication document.
  const copyContext={brandName:project.name,brief:project.story,purpose:"case-study" as const};
  // Read saved manuscript copy before logo rasterization, reads or a possible
  // photograph dispatch. Generic retry must never repeat a known bad edition.
  if(data.edition){
    assertPublicCopy(data.edition.story,{source:"story"},copyContext);
    if(data.edition.storyboard?.design)readManuscript(data.edition.storyboard.design,data.edition.applicationOrder,copyContext);
  }
  if(data.reviewedStory!==undefined)assertPublicCopy(data.reviewedStory,{source:"story"},copyContext);
  if(unsafeStudioEdition(project,data))throw Error("unsafe_studio_copy");
  if(data.coreApprovalRequired&&data.state&&!coreApproved(project,data))throw Error("core_approval_required");
  const {lock,name,story,svg,fonts,colours}=project;
  const core=coreForRun(project,data.coreLead,data.developedCore);
  const {identity}=project;
  const {state}=data;
  const artwork=async(source:string)=>io.save("logo",await sharp(Buffer.from(source),{limitInputPixels:16777216})
    .resize(1400,900,{fit:"contain",background:"#ffffff00"}).png().toBuffer());
  const logo=data.logo??await artwork(svg);
  // Production marks come exclusively from the gate-checked project. Reuse the
  // persisted bytes on retries, never an image from an unselected draft.
  const mark=project.mark?(data.mark??await artwork(project.mark)):undefined;
  const director=createStudioDirector(config,io);
  const brief={lock,logo,name,story,core,identity,designEvidence:project.designEvidence,planning:project.planning,photoEvidence:photoEvidence(project),
    ...(!state&&data.boardHistory?.length?{boardHistory:data.boardHistory}:{}),
    ...(!state&&project.boardPaper?{boardPaper:project.boardPaper}:{}),
    ...((!state||state.stage==="planning")&&project.shared?{boardContext:boardContext(project.shared)}:{}),
    ...(project.shared?.naming?.excludedWords?.length?{excludedWords:project.shared.naming.excludedWords}:{}),
    ...(data.coreLead||data.developedCore?{approvedContext:project.core}:{}),
    ...(!state&&project.coreOptions?.length?{availableElements:project.coreOptions}:{}),
    ...(data.developedCore?{developedCore:data.developedCore}:{}),...(mark?{approvedMarkAsset:mark}:{}),publicTopic,references:mark?[mark]:[]};
  if(!state){
    if(project.coreOptions?.length&&!data.developedCore){
      const {research,developedCore}=await director.prepareCore(brief);
      return {...data,logo,mark,coreLead:undefined,developedCore,coreApprovalRequired:true,boardResearch:research};
    }
    if(project.coreOptions?.length&&!coreApproved(project,data))throw Error("core_approval_required");
    const {boards,research,developedCore}=await director.boards(brief,data.boardResearch);
    // New directions can use the entire canvas. A saved, independent opening
    // still works for earlier projects, but never carry it into a new set.
    return {...data,logo,mark,openingArt:undefined,...(developedCore?{developedCore}:{}),boardResearch:research,state:openStudio(lock,boards)};
  }
  const step=(event:Parameters<typeof advanceStudio>[3])=>advanceStudio(state,lock,state.revision,event);
  const held=state.stage==="failed"&&state.failure?.reason==="photo_review_required"&&state.failure.resume==="building";
  if(config.storyPhotos&&!data.features?.inspection&&data.edition?.editorial&&data.photography?.inspection&&
      (held&&data.photography.reshoot||state.stage==="building"&&!data.photography.corrections?.length)){
    const {edition,media}=data,photos=data.features?.photos??[];
    if(media?.length!==5||data.photography.selection||state.pdf||data.files||!edition.binding||
      photoBinding(brief,state,edition)!==edition.binding||photos.length>2)throw Error("invalid_story_shoot");
    if(!held)await verifyEditorialReceipt(project,data,io.read);
    if(photos.length<2){
      const shot=await director.storyPhotograph(brief,state,edition,photos.length===0?0:1,[...media,...photos]);
      return {...data,features:{photos:[...photos,shot]}};
    }
    const inspection=await director.inspectStory(brief,state,edition,photos);
    return {...data,features:{photos,inspection}};
  }
  switch(state.stage){
    case "planning":{
      try{
        return {...data,edition:undefined,photography:undefined,features:undefined,media:[],files:undefined,
          state:step({type:"plan",plan:await director.plan(brief,state)})};
      }catch(error){
        // Never regenerate or retry automatically. Keep all three artworks
        // available so the founder can choose a different direction.
        if(!(error instanceof Error)||error.message!=="board_review_required")throw error;
        return {...data,state:step({type:"review_board",
          ...(brief.planning?.brandMemory?.length&&error instanceof BoardReviewRequired?{issues:error.issues}:{})})};
      }
    }
    case "applications":return {...data,state:step({type:"applications",applications:await director.applications(brief,state)})};
    case "changes":return {...data,state:step({type:"revise",application:await director.revise(brief,state,state.changes[0].applicationId)})};
    case "building":{
      const board=state.boards.find(b=>b.id===state.selectedBoardId);
      if(!state.plan||!state.approvalRevision||!state.applications||!board)throw Error("missing_approval");
      // Persist the case-study decision before rendering. This lets the customer
      // see progress and avoids repeating private editing after a failed export.
      const prior=data.edition;
      if(prior&&(prior.boardDigest!==board.asset.digest||prior.approvalRevision!==state.approvalRevision))
        throw Error("stale_case_direction");
      if(prior?.storyboard&&!prior.binding)throw Error("stale_case_direction");
      // Before the photography pass, the case editor and renderer could be
      // interrupted between jobs. Reuse complete local sets, and only plan
      // missing work again when generation is enabled and authorized.
      const legacy=prior&&!prior.binding&&!prior.shoot&&!prior.editorial&&!data.photography;
      const restored=legacy?prior.mediaOrder.map((index,i)=>data.media?.[i]??state.plan!.media[index]?.existing):undefined;
      if(!prior||restored?.some(ref=>!ref)){
        if(prior&&!config.enabled)throw Error("incomplete_photo_receipt");
        const edition=await director.caseStudy(brief,state);
        return {...data,edition,media:[],files:undefined,features:edition.editorial&&config.storyPhotos?{photos:[]}:undefined,photography:edition.mediaOrder.length?
          {binding:edition.binding!,frames:[]}:undefined};
      }
      const edition=prior;
      const verified=async(ref:Asset)=>{
        const bytes=await io.read(ref);
        if(!bytes?.length||createHash("sha256").update(bytes).digest("hex")!==ref.digest)throw Error("studio_asset_changed");
        return bytes;
      };
      const refs=restored?.filter((ref):ref is Asset=>!!ref)??data.media??[],media:{image:Uint8Array;purpose:string}[]=[];
      if(edition.editorial){
        const progress=await editorialStep(project,data,brief,verified,director);
        if(progress)return progress;
      }else if(edition.binding){
        if(photoBinding(brief,state,edition)!==edition.binding)throw Error("stale_photography");
        const receipt=JSON.parse(Buffer.from(await verified(edition.research)).toString("utf8"));
        if(receipt.binding!==edition.binding)throw Error("stale_photo_receipt");
        if(edition.storyboard){
          const count=receipt.research?.sources?.length+(receipt.research?.adjacent?.length??0);
          const chosen=readStoryboard(receipt.result?.storyboard,edition.applicationOrder,edition.mediaOrder,count,copyContext);
          if(digestOf(chosen)!==digestOf(edition.storyboard))throw Error("stale_case_direction");
        }
        const shoot=checkedShoot(edition.shoot,edition.mediaOrder,state.plan.media,brief.photoEvidence);
        if(shoot&&(!brief.photoEvidence||digestOf(shoot)!==digestOf(edition.shoot)))throw Error("unapproved_shoot");
      }
      if(!edition.editorial&&edition.mediaOrder.length&&edition.binding){
        const photos=data.photography;
        if(!photos)throw Error("missing_photo_receipt");
        checkFrames(state,edition,photos,refs);
        // One frame per persisted worker transition. Failed writes resume from
        // the existing dispatch receipt, never by rendering earlier frames again.
        if(refs.length<edition.mediaOrder.length){
          const index=edition.mediaOrder[refs.length],entry=state.plan.media[index];
          const source=sourceOf(state,edition,index),repair=photos.retry===index;
          let ref:Asset,method:Photography["frames"][number]["method"];
          if(entry.existing){
            if(source&&source.digest!==entry.existing.digest)throw Error("unapproved_existing_photo");
            ref=entry.existing;
            method=source?"approved":"existing";
          }else{
            try{
              ref=await director.media(brief,state,index,edition,repair);
              method=source?"protected":"artwork";
            }catch(error){
              // Only a known, invalid visual can trigger one correction.
              // Unknown outcomes, missing inputs and budget errors stay blocked.
              if(!(error instanceof RejectedPhoto)||!source)throw error;
              if(!repair)return {...data,photography:{...photos,retry:index}};
              // Never send the failed generation to export. Retain the signed
              // view for the existing private reviewer and record the fallback.
              ref=source;
              method="approved";
            }
          }
          await verified(ref);
          const frame={index,method,output:ref.digest,source:source?.digest,attempts:entry.existing?0:repair?2:1};
          return {...data,media:[...refs,ref],photography:{binding:photos.binding,frames:[...photos.frames,frame]}};
        }
      }else if(!edition.editorial&&(data.photography||edition.shoot)){
        throw Error("incomplete_photo_receipt");
      }
      if(refs.length!==edition.mediaOrder.length)throw Error("incomplete_photo_set");
      const selection=data.photography?.selection;
      if(selection)throw Error("studio_photographs_required");
      for(const [position,i] of edition.mediaOrder.entries()){
        const entry=edition.editorial?.shots[i]??state.plan.media[i];
        const image=await verified(refs[position]);
        const source=sourceOf(state,edition,i);
        if(source&&data.photography?.frames[position].method==="protected")await verifyPhoto(await verified(source),image);
        media.push({image,purpose:entry.purpose});
      }
      if(data.features){
        const {photos,inspection}=data.features;
        if(!edition.editorial||!edition.binding||!inspection)throw Error("unverified_story_shoot");
        const receipt=JSON.parse(Buffer.from(await verified(inspection)).toString("utf8"));
        verifyStoryShoot(receipt,edition.binding,photos.map(a=>a.digest));
        for(const [i,photo] of photos.entries()){
          media.push({image:await verified(photo),purpose:i===0?board.title:board.story});
        }
      }
      // Customer wording is local export material. Never include it in a model
      // prompt or let an editor replace it during assembly, retries or repairs.
      if(data.reviewedStory!==undefined&&storyIssue(data.reviewedStory))throw Error("invalid_reviewed_story");
      const storyText=data.reviewedStory??approvedStory(story,edition.story);
      const applications:{title:string;purpose:string;layout:number;image:Uint8Array}[]=[];
      for(const index of edition.applicationOrder){
        const a=state.applications[index];
        applications.push({title:a.title,purpose:a.purpose,layout:index,image:await verified(a.asset)});
      }
      if(mark)await verified(mark);
      const master=await verified(logo);
      const approvedBoard=await verified(board.asset);
      const out=await recordUsageStep({engine:"studio",step:"publication_render",provider:"local",model:"publication"},()=>buildStudioExport({name,story:storyText,core,guideRules:guideRules(project,data.developedCore),namingCulture:project.namingCulture,logo:master,svg,mark:project.mark,productionCount:project.productionCount,colours,fonts,
        board:{title:board.title,story:board.story,image:approvedBoard},applications,media,
        publication:edition.storyboard?.design?.version===2?3:2,design:edition.storyboard?.design,
        direction:bookDirection(project,data),...(edition.editorial?{casePhotos:true as const}:{})}));
      const pages:Asset[]=[];
      const save=async(kind:"guide"|"kit"|"pdf"|"page",bytes:Uint8Array)=>{
        const digest=createHash("sha256").update(bytes).digest("hex");
        const ref=await io.save(kind,bytes);
        if(ref.digest!==digest)throw Error("studio_save_mismatch");
        return ref;
      };
      for(const image of out.pages)pages.push(await save("page",image));
      const files={pages,spreads:out.spreads,guide:await save("guide",out.guide),kit:await save("kit",out.kit)};
      return {...data,deliveryApproval:undefined,deliveryIssues:undefined,media:refs,files,state:step({type:"pdf_created",pdf:{
        lock,boardId:board.id,boardDigest:board.asset.digest,approvalRevision:state.approvalRevision,
        asset:await save("pdf",out.pdf),pages:pages.length,story:storyText}})};
    }
    case "verifying":{
      if(!data.files||!state.pdf)throw Error("missing_export");
      try{
        const {proof}=await recordUsageStep({engine:"studio",step:"publication_checks",provider:"local",model:"publication"},
          ()=>inspectDelivery(project,data,ref=>io.read(ref),io.readText));
        const released=finalizeTestingDelivery(project,data,proof);
        if(released)return released;
        // Standard delivery still requires independent visual review.
        return {...data,deliveryIssues:proof.issues,state:step({type:"fail",
          reason:proof.issues.length?"delivery_hold":"delivery_review"})};
      }catch(error){
        if(error instanceof ArtworkRepairHold||error instanceof PublicationCopyRejected)throw error;
        // A damaged export can be assembled again from the approved inputs.
        return {...data,deliveryIssues:["Rebuild the damaged files."],state:step({type:"pdf_checked",
          pages:0,digest:state.pdf.asset.digest,verified:false})};
      }
    }
    default:throw Error("stage_has_no_job");
  }
}
