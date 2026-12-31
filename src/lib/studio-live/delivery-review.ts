import {json} from "../http";
import {sql,transaction} from "../db";
import {createIdentityStore} from "../identity-engine/store";
import {advanceStudio as recordStep,studioBrief} from "../shared-brief-store";
import {approvedProject,type RunData} from "./project";
import type {Asset} from "./studio-flow";
import {deliveryPreview,inspectDelivery} from "./inspect-delivery";
import {finalizeDelivery,deliveryVersion} from "./delivery-policy";
import {campaignProject,editionDigest,validCampaignId} from "./campaign";

// Admin authentication, same-origin checks and a consented, locked founder
// session are required by the enclosing Identity endpoint.
export async function reviewDelivery(id:string,request:Request,body:Record<string,unknown>|null,actor:string){
  const query=new URL(request.url).searchParams;
  const campaign=query.get("campaign")??undefined;
  if(campaign!==undefined&&!validCampaignId(campaign))return json({error:"invalid_campaign"},400);
  const store=createIdentityStore(id,{sql,transaction});
  const state=await store.readState(true);
  if(state.registration?.brief&&!state.research&&state.context?.research?.version)
    state.research=await store.getSnapshot<import("../identity-engine/types").CreativeResearchDossier>("research",state.context.research.version)??undefined;
  const shared=await studioBrief(sql,id,state);
  if(!shared)return json({status:"empty"});
  const p=approvedProject(state,id,shared);
  const digest=editionDigest(p.lock.identityDigest,campaign);
  const [run]=await sql<{payload:RunData;revision:number;campaign_id:string|null;parent_digest:string|null;
    campaign_title:string;campaign_brief:string}>(`
    select payload,revision,campaign_id,parent_digest,campaign_title,campaign_brief from imprint_studio_runs where session_id=$1
    and identity_digest=$2 and worker_id is null for update`,[id,digest]);
  if(run?.payload.state?.failure?.reason==="photo_review_required"&&run.payload.state.stage==="failed"&&
    (run.campaign_id??undefined)===campaign&&(!campaign||run.parent_digest===p.lock.identityDigest))
    return json({status:"blocked",assets:[],issues:["The private photography review needs a correction before this case study can be assembled."]},409);
  if(!run||!run.payload.files||!run.payload.state?.pdf||!run.payload.state.approvalRevision||
      (run.campaign_id??undefined)!==campaign||campaign&&run.parent_digest!==p.lock.identityDigest)return json({status:"empty"});
  const data=run.payload,s=data.state!;
  if(s.stage!=="revealed" && !(s.stage==="failed"&&s.failure?.resume==="verifying"))return json({status:"empty"});
  const project=campaign?campaignProject(p,digest,run):p;
  const version=deliveryVersion(project,data);
  const approved=data.deliveryApproval?.version===version&&s.stage==="revealed";
  const blocked=(issues:string[])=>json({status:"blocked",version,assets:[],paths:[],facts:[],fonts:[],
    range:shared.range??{heroes:[],proposals:[]},issues},409);
  if(request.method==="POST"&&body?.version!==version)return blocked(["The delivery has changed. Refresh before reviewing."]);
  if(request.method==="POST"&&approved)return json({status:"approved"});
  const asset=query.get("asset");
  if(asset&&query.get("version")!==version)return blocked(["Refresh this proof."]);
  const read=async(ref:Asset)=>{
    const [file]=await sql<{body:Uint8Array}>("select body from imprint_studio_blobs where session_id=$1 and identity_digest=$2 and digest=$3",[id,digest,ref.digest]);
    if(!file)throw Error("missing file");
    return file.body;
  };
  if(asset&&request.method==="GET"){
    const preview=await deliveryPreview(project,data,read,asset).catch(()=>undefined);
    if(!preview)return json({error:"not_found"},404);
    const {mime,bytes}=preview;
    return new Response(new Uint8Array(bytes),{headers:{"content-type":mime,"cache-control":"private, no-store",
      "x-content-type-options":"nosniff","content-disposition":mime==="application/zip"?"attachment":"inline"}});
  }
  const inspection=await inspectDelivery(project,data,read,request.method==="GET"?async()=>"":undefined).catch(()=>undefined);
  if(!inspection)return blocked(["A file failed verification. Rebuild from the approved assets."]);
  const {proof}=inspection;
  if(request.method==="GET")return json({...proof,status:approved?"approved":proof.issues.length?"blocked":"pending"});
  if(request.method!=="POST"||!body)return json({error:"invalid_decision"},400);
  const result=finalizeDelivery(project,data,proof,body,actor);
  if(!result.data)return blocked(result.problems);
  const written=await sql(`update imprint_studio_runs set payload=$3::jsonb,revision=revision+1,stopped=false
    where session_id=$1 and identity_digest=$2 and revision=$4 and worker_id is null returning revision`,
    [id,digest,JSON.stringify(result.data),run.revision]);
  if(written.length!==1)throw Error("delivery_changed");
  await recordStep(sql,id,state.registration!.brief!,state.revision,{edition:digest,stage:result.data.state.stage,revision:run.revision+1});
  return json({status:"approved"});
}
