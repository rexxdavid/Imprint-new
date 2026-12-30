import sharp from "sharp";
import {advanceStudio, openStudio, type Asset} from "./studio-flow";
import {createStudioDirector, type DirectorIO, type DirectorConfig} from "./studio-director";
import {buildStudioExport, checkStudioExport} from "./studio-export";
import type {Project, RunData} from "./project";

export type JobIO=Omit<DirectorIO,"save">&{
  save(kind:"logo"|"research"|"board"|"application"|"pdf"|"page"|"guide"|"kit",bytes:Uint8Array):Promise<Asset>;
};
// A job only computes one transition. Its output is installed with a compare-and-swap.
// Validate against the same master again at reservation, commit and download.
export async function produce(project:Project,data:RunData,publicTopic:string,config:DirectorConfig,io:JobIO):Promise<RunData>{
  const {lock,name,identity,core,story,svg,fonts,colours}=project;
  const {state}=data;
  const logo=data.logo??await io.save("logo",await sharp(Buffer.from(svg),{limitInputPixels:16777216})
    .resize(1400,900,{fit:"contain",background:"#ffffff00"}).png().toBuffer());
  const director=createStudioDirector(config,io);
  const brief={lock,logo,name,story,core,identity,publicTopic};
  if(!state){
    const {boards,research}=await director.boards(brief);
    return {logo,boardResearch:research,state:openStudio(lock,boards)};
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
      const storyText=edition.story;
      const applications=[];
      for(const index of edition.applicationOrder){
        const a=state.applications[index];
        applications.push({title:a.title,purpose:a.purpose,image:await io.read(a.asset)});
      }
      const out=await buildStudioExport({name,story:storyText,core,logo:await io.read(logo),svg,colours,fonts,
        board:{title:board.title,story:board.story,image:await io.read(board.asset)},applications,media});
      const pages:Asset[]=[];
      for(const image of out.pages)pages.push(await io.save("page",image));
      const files={pages,spreads:out.spreads,guide:await io.save("guide",out.guide),kit:await io.save("kit",out.kit)};
      return {...data,media:refs,files,state:step({type:"pdf_created",pdf:{
        lock,boardId:board.id,boardDigest:board.asset.digest,approvalRevision:state.approvalRevision,
        asset:await io.save("pdf",out.pdf),pages:pages.length,story:storyText}})};
    }
    case "verifying":{
      if(!data.files||!state.pdf)throw Error("missing_export");
      const pages=[];
      for(const ref of data.files.pages)pages.push(await io.read(ref));
      const verified=await checkStudioExport(await io.read(state.pdf.asset),pages);
      return {...data,state:step({type:"pdf_checked",pages:pages.length,digest:state.pdf.asset.digest,verified})};
    }
    default:throw Error("stage_has_no_job");
  }
}
