import {digestOf} from "../identity-engine/digest";

export const validCampaignId=(value:unknown):value is string=>
  typeof value==="string"&&/^[a-z0-9][a-z0-9-]{0,47}$/.test(value);

// Dedicated edition namespace under the current approved identity. The session,
// unchanged approved master and separate operator grant are verified on every read.
export function editionDigest(identityDigest:string,id?:string){
  return id===undefined?identityDigest:digestOf({schema:"studio-campaign-v1",identityDigest,id});
}
