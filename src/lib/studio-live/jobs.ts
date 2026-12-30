import sharp from "sharp";
import {unsafeStudioEdition} from "./publication";
import {storyIssue} from "./story";
import {advanceStudio, openStudio, type Asset} from "./studio-flow";
import {createHash} from "node:crypto";
import {approvedStory, createStudioDirector, type DirectorIO, type DirectorConfig} from "./studio-director";
import {buildStudioExport, checkStudioExport,checkStudioKit} from "./studio-export";
import {coreForRun} from "./project";
import type {Project, RunData} from "./project";

export type JobIO=Omit<DirectorIO,"save">&{
  save(kind:"logo"|"research"|"board"|"application"|"pdf"|"page"|"guide"|"kit",bytes:Uint8Array,requestDigest?:string):Promise<Asset>;
};
// A job only computes one transition. Its output is installed with a compare-and-swap.
// Validate against the same master again at reservation, commit and download.
export async function produce(project:Project,data:RunData,publicTopic:string,config:DirectorConfig,io:JobIO):Promise<RunData>{
  if(unsafeStudioEdition(project,data))throw Error("unsafe_studio_copy");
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
  const brief={lock,logo,name,story,core,identity,...(data.coreLead||data.developedCore?{approvedContext:project.core}:{}),
    ...(!state&&!data.coreLead&&project.coreOptions?.length?{availableElements:project.coreOptions}:{}),
    ...(data.developedCore?{developedCore:data.developedCore}:{}),publicTopic,references:mark?[mark]:[]};
  if(!state){
    const {boards,research,developedCore}=await director.boards(brief);
    // The board artist reserves its top-left photograph for the opening.
    // Slice the exact pixels locally, without another model request.
    let openingArt:Asset|undefined;
    if(boards[0]?.opening){
      const first=sharp(await io.read(boards[0].asset),{limitInputPixels:16777216});
      const {width,height}=await first.metadata();
      if(width&&height){
        const side=Math.min(Math.floor(width/2),height);
        openingArt=await io.save("board",await first.extract({left:0,top:0,width:side,height:side}).png().toBuffer());
      }
    }
    return {...data,logo,mark,openingArt,...(developedCore?{developedCore}:{}),boardResearch:research,state:openStudio(lock,boards)};
  }
  const step=(event:Parameters<typeof advanceStudio>[3])=>advanceStudio(state,lock,state.revision,event);
  switch(state.stage){
    case "planning":return {...data,edition:undefined,media:[],files:undefined,state:step({type:"plan",plan:await director.plan(brief,state)})};
    case "applications":return {...data,state:step({type:"applications",applications:await director.applications(brief,state)})};
    case "changes":return {...data,state:step({type:"revise",application:await director.revise(brief,state,state.changes[0].applicationId)})};
    case "building":{
      const board=state.boards.find(b=>b.id===state.selectedBoardId);
      if(!state.plan||!state.approvalRevision||!state.applications||!board)throw Error("missing_approval");
      // Persist the case-study decision before rendering. This lets the customer
      // see progress and avoids repeating private editing after a failed export.
      if(!data.edition)return {...data,edition:await director.caseStudy(brief,state)};
      const edition=data.edition;
      if(edition.boardDigest!==board.asset.digest || edition.approvalRevision!==state.approvalRevision)
        throw Error("stale_case_direction");
      const refs:Asset[]=[],media:{image:Uint8Array;purpose:string}[]=[];
      for(const [position,i] of edition.mediaOrder.entries()){
        const entry=state.plan.media[i];
        const ref=data.media?.[position]??entry.existing??await director.media(brief,state,i);
        refs.push(ref);
        media.push({image:await io.read(ref),purpose:entry.purpose});
      }
      // Customer wording is local export material. Never include it in a model
      // prompt or let an editor replace it during assembly, retries or repairs.
      if(data.reviewedStory!==undefined&&storyIssue(data.reviewedStory))throw Error("invalid_reviewed_story");
      const storyText=data.reviewedStory??approvedStory(story,edition.story);
      const applications=[];
      for(const index of edition.applicationOrder){
        const a=state.applications[index];
        applications.push({title:a.title,purpose:a.purpose,layout:index,image:await io.read(a.asset)});
      }
      const out=await buildStudioExport({name,story:storyText,core,namingCulture:project.namingCulture,logo:await io.read(logo),svg,mark:project.mark,colours,fonts,
        board:{title:board.title,story:board.story,image:await io.read(board.asset)},applications,media});
      const pages:Asset[]=[];
      const save=async(kind:"guide"|"kit"|"pdf"|"page",bytes:Uint8Array)=>{
        const digest=createHash("sha256").update(bytes).digest("hex");
        const ref=await io.save(kind,bytes);
        if(ref.digest!==digest)throw Error("studio_save_mismatch");
        return ref;
      };
      for(const image of out.pages)pages.push(await save("page",image));
      const files={pages,spreads:out.spreads,guide:await save("guide",out.guide),kit:await save("kit",out.kit)};
      return {...data,media:refs,files,state:step({type:"pdf_created",pdf:{
        lock,boardId:board.id,boardDigest:board.asset.digest,approvalRevision:state.approvalRevision,
        asset:await save("pdf",out.pdf),pages:pages.length,story:storyText}})};
    }
    case "verifying":{
      if(!data.files||!state.pdf)throw Error("missing_export");
      const pages:Uint8Array[]=[];
      const read=async(ref:Asset)=>{
        const bytes=await io.read(ref);
        if(!bytes?.length||createHash("sha256").update(bytes).digest("hex")!==ref.digest)
          throw Error("studio_delivery_mismatch");
        return bytes;
      };
      let verified=false;
      try{
        for(const ref of data.files.pages)pages.push(await read(ref));
        const pdf=await read(state.pdf.asset);
        if(await checkStudioExport(pdf,pages)){
          const guide=await read(data.files.guide);
          const kit=await read(data.files.kit);
          verified=checkStudioKit(kit,pdf,guide,svg,project.mark);
        }
      }catch{
        // A lost or damaged handoff must be rebuilt before announcing completion.
      }
      return {...data,state:step({type:"pdf_checked",pages:pages.length,digest:state.pdf.asset.digest,verified})};
    }
    default:throw Error("stage_has_no_job");
  }
}
