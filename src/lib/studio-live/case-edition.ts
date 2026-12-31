// Server worker for a private photographic edition. Never changes an approval
// or allows the work-in-progress art to become a delivery.
import {createStudioDirector,type DirectorConfig,type StudioBrief,type DirectorIO} from "./studio-director";
import type {Asset} from "./studio-flow";
import {balanceFields,pageRoles,type Role} from "./case-commission";
import {deliveryCopyIssue,privateStudioCopy} from "./publication";
import {digestOf} from "../identity-engine/digest";

export type Commission={
  brief:StudioBrief;roles:Role[];world:{name:string;heroes:string[];core:string;colours:unknown;fonts:unknown;direction:string;meaning:string;mark:string[];avoid:string};
  editorial:{evidence:unknown;research:string;applications:string[];sources:string[]};
  applications:Asset[];photos:Asset[];revision:string
};
export function editionBinding(c:Commission,models:Pick<DirectorConfig,"textModel"|"imageModel"|"quality">){
  if(!c.revision||c.world.name!==c.brief.name||!c.world.heroes.length||c.applications.length!==3||
    c.photos.length!==c.editorial.sources.length||new Set(c.photos.map(p=>p.digest)).size!==c.photos.length||
    privateStudioCopy([c.world,c.editorial.applications,c.editorial.evidence,c.editorial.sources])||
    deliveryCopyIssue(c.world)||c.brief.photoEvidence?.range.proposals.length||
    digestOf(c.world.heroes)!==digestOf(c.brief.photoEvidence?.range.heroes))throw Error("invalid_page_sources");
  const {textModel,imageModel,quality}=models;
  return digestOf({version:1,c,textModel,imageModel,quality,roles:pageRoles(c.roles)});
}
export async function commissionPages(c:Commission,config:DirectorConfig,io:DirectorIO,count:number,
  observe?:(stage:string,value:unknown)=>Promise<void>,combined=false){
  const {brief:b,roles,world,applications,photos}=c;
  const binding=editionBinding(c,config);
  if(!Number.isInteger(count)||count<0||count>=roles.length)throw Error("invalid_page_count");
  const director=createStudioDirector(config,io);
  const raw=await director.planCollection(b,roles,{...world,...c.editorial},applications,photos);
  const plan=balanceFields(raw,roles);
  await observe?.("plan",plan);
  const plates:Asset[]=[];
  for(let i=0;i<count;i++){
    const asset=await director.exposePage(b,roles,plan,i,world,applications,photos,plates);
    if([...plates,...photos,...applications,b.logo].some(a=>a.digest===asset.digest))throw Error("reused_page");
    plates.push(asset);
    await observe?.("plate-"+String(i+1).padStart(2,"0"),await io.read(asset));
  }
  const proof=!combined&&plates.length===roles.length-1?await director.inspectCollection(b,roles,plan,applications,plates,"proof"):undefined;
  if(proof)await observe?.("proof",proof);
  return {binding,plan,plates,proof};
}
