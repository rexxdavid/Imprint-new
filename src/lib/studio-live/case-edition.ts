// Server worker for a private photographic edition. Never changes an approval
// or allows the work-in-progress art to become a delivery.
import {createStudioDirector,type DirectorConfig,type StudioBrief,type DirectorIO} from "./studio-director";
import {validProductRange} from "../product-range";
import {mentionsOffer} from "./delivery-policy";
import type {Asset,Moodboard} from "./studio-flow";
import {balanceFields,inspectRead,pageRoles,type Role,type Sequence,type VisualRead} from "./case-commission";
import {deliveryCopyIssue,privateStudioCopy} from "./publication";
import {digestOf} from "../identity-engine/digest";

export type Commission={
  board:Moodboard;brief:StudioBrief;roles:Role[];world:{name:string;heroes:string[];core:string;colours:unknown;fonts:unknown;direction:string;meaning:string;mark:string[];avoid:string};
  editorial:{evidence:unknown;research:string;applications:string[];sources:string[]};
  applications:Asset[];photos:Asset[];revision:string
};
export function editionBinding(c:Commission,models:Pick<DirectorConfig,"textModel"|"imageModel"|"quality">){
  const {board,brief}=c;
  const range=brief.photoEvidence?.range;
  if(!board||!board.id||!board.title?.trim()||!board.story?.trim()||
    !/^[a-f0-9]{64}$/.test(board.asset?.digest)||digestOf(board.lock)!==digestOf(brief.lock)||
    [brief.logo,...c.applications,...c.photos].some(a=>a.digest===board.asset.digest)||
    privateStudioCopy([board.title,board.story,board.opening,board.feeling,board.direction])||
    !validProductRange(range)||range.proposals.some(({name})=>
      [...c.editorial.applications,...c.editorial.sources].some(s=>mentionsOffer(s,name)))||
    !c.revision||c.world.name!==c.brief.name||!c.world.heroes.length||c.applications.length!==3||
    c.photos.length!==c.editorial.sources.length||new Set(c.photos.map(p=>p.digest)).size!==c.photos.length||
    privateStudioCopy([c.world,c.editorial.applications,c.editorial.evidence,c.editorial.sources])||
    deliveryCopyIssue(c.world)||
    digestOf(c.world.heroes)!==digestOf(c.brief.photoEvidence?.range.heroes))throw Error("invalid_page_sources");
  const {textModel,imageModel,quality}=models;
  return digestOf({version:2,c,textModel,imageModel,quality,roles:pageRoles(c.roles)});
}
export async function commissionPages(c:Commission,config:DirectorConfig,io:DirectorIO,count:number,
  observe?:(stage:string,value:unknown)=>Promise<void>,combined=false){
  const {brief:b,roles,world,applications,photos}=c;
  const binding=editionBinding(c,config);
  if(!Number.isInteger(count)||count<0||count>=roles.length)throw Error("invalid_page_count");
  const director=createStudioDirector(config,io);
  // Exclude proposals from artwork references. Keep the full range in the
  // signed evidence so proposed concepts can never pass as confirmed heroes.
  const raw=await director.planCollection(b,roles,{...world,...c.editorial},applications,photos,c.board);
  const plan=balanceFields(raw,roles);
  await observe?.("plan",plan);
  const plates:Asset[]=[];
  for(let i=0;i<count;i++){
    const asset=await director.exposePage(b,roles,plan,i,world,applications,photos,plates,c.board);
    if([...plates,...photos,...applications,b.logo,c.board.asset].some(a=>a.digest===asset.digest))throw Error("reused_page");
    plates.push(asset);
    await observe?.("plate-"+String(i+1).padStart(2,"0"),await io.read(asset));
  }
  const proof=!combined&&plates.length===roles.length-1?await director.inspectCollection(b,roles,plan,applications,plates,"proof",c.board):undefined;
  if(proof)await observe?.("proof",proof);
  return {binding,plan,plates,proof};
}

// A private review can only describe the composed edition it actually saw.
// Raw plate checks, an old PDF and a different page order cannot stand in.
export function reviewedCollection(binding:string,plan:Sequence,pages:Asset[],pdf:string,review:VisualRead){
  const outputs=pages.map(p=>p.digest);
  if(outputs.length!==plan.pages.length+1||new Set(outputs).size!==outputs.length||
     ![binding,pdf,...outputs].every(v=>/^[a-f0-9]{64}$/.test(v)))throw Error("invalid_collection_review");
  const result=inspectRead(review,outputs.length,false);
  if(result.pages.some(p=>p.field))throw Error("invalid_collection_review");
  const edition=digestOf({binding,plan,outputs,pdf});
  return {edition,outputs,pdf,review:result,release:false as const};
}
