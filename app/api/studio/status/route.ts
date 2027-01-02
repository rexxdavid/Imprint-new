import {clientToken,json,sha256} from "../../../../src/lib/http";
import {sql,transaction} from "../../../../src/lib/db";
import {createIdentityStore} from "../../../../src/lib/identity-engine/store";
import {hasConfirmedStudioPayment} from "../../../../src/lib/studio-payment";
import {studioOperatorSteps} from "../../../../src/lib/studio-operator-status";
import {approvedProject,type RunData} from "../../../../src/lib/studio-live/project";
import {clientTesting} from "../../../../src/lib/client-testing";
import {deliveryVersion,isTestingDelivery} from "../../../../src/lib/studio-live/delivery-policy";
import {studioBrief} from "../../../../src/lib/shared-brief-store";
import {deliveryReadable} from "../../../../src/lib/studio-live/service";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(request:Request){
 const token=clientToken(request);if(!token)return json({error:"sign_in_required"},401);
 try{
  const [owner]=await sql<{id:string}>("select id from sessions where resume_token_hash=$1 and semantic_consent is true",[sha256(token)]);
  if(!owner)return json({error:"sign_in_required"},401);
  const testing=clientTesting();
  const store=createIdentityStore(owner.id,{sql,transaction}),state=await store.readState();
  const paid=!testing&&await hasConfirmedStudioPayment(owner.id);
  if(state.registration?.brief&&!state.research&&state.context?.research?.version)
   state.research=await store.getSnapshot<import("../../../../src/lib/identity-engine/types").CreativeResearchDossier>("research",state.context.research.version)??undefined;
  let run=null;
  try{
   const shared=await studioBrief(sql,owner.id,state),project=approvedProject(state,owner.id,shared);
   const [row]=await sql<{payload:RunData;active:boolean;stopped:boolean;worker_id:string|null}>("select payload,stopped,worker_id,expires_at>now() as active from imprint_studio_runs where session_id=$1 and identity_digest=$2",[owner.id,project.lock.identityDigest]);
   if(row&&(testing||!isTestingDelivery(row.payload))){
    const released=deliveryReadable(row)&&row.payload.deliveryApproval?.version===deliveryVersion(project,row.payload);
    run={stage:row.payload.state?.stage,files:!!row.payload.files,active:testing||row.active,stopped:row.stopped,
      approved:released&&!isTestingDelivery(row.payload),tested:released&&isTestingDelivery(row.payload),
      held:!!row.payload.repairHold||!!row.payload.operationIssue||!!row.payload.plannerRepair,readable:released};
   }
  }catch{/* An unregistered identity still receives its genuine pending statuses. */}
  return json({steps:studioOperatorSteps(state,paid,run)});
 }catch{return json({error:"status_unavailable",message:"Your review status could not be loaded. Please try again."},503);}
}
