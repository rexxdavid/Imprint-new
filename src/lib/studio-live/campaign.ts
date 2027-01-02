import {digestOf} from "../identity-engine/digest";
import type {Project} from "./project";

export const validCampaignId=(value:unknown):value is string=>
  typeof value==="string"&&/^[a-z0-9][a-z0-9-]{0,47}$/.test(value);

// Dedicated edition namespace under the current approved identity. The session,
// unchanged approved master and separate operator grant are verified on every read.
export function editionDigest(identityDigest:string,id?:string){
  return id===undefined?identityDigest:digestOf({schema:"studio-campaign-v1",identityDigest,id});
}

// Photo receipts bind the private campaign copy as well as the edition lock.
// Generation and signed review must reconstruct the identical identity string.
export function campaignProject(project:Project,digest:string,run:{campaign_title:string;campaign_brief:string}):Project{
  return {...project,lock:{...project.lock,identityDigest:digest},identity:JSON.stringify({
    ...JSON.parse(project.identity),campaign:{title:run.campaign_title,brief:run.campaign_brief}
  })};
}
