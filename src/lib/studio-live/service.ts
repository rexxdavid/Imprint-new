import {journal} from "../journey-log";
import {selectedRange} from "../product-range";
import {clientTesting} from "../client-testing";
import {dispatchStageSql,restoreDispatch} from "./allowance";
import {ensureStudioAccess} from "./access";
import {createHash,randomUUID} from "node:crypto";
import {sql, transaction} from "../db";
import {assertSameOrigin,clientToken,json,sha256} from "../http";
import {approvedClientRuntime,approvedQaRuntime} from "../ava-runtime";
import {identitySystemEnabled} from "../identity-engine/flag";
import {createIdentityStore} from "../identity-engine/store";
import {advanceStudio as recordStudioStep,studioBrief,type BriefPointer} from "../shared-brief-store";
import {approvedProject,canRecheckDelivery,projectScreen,visibleAsset,coreApproved,coreToReview,type Project,type Run,type RunData} from "./project";
import {digestOf} from "../identity-engine/digest";
import {ArtworkRepairHold} from "../artwork-guards";
import {hasConfirmedStudioPayment} from "../studio-payment";
import {AIProviderError,providerFailureMessage} from "../ai-provider";
import {runtimeDirectorConfig} from "./runtime-config";
import {withUsageContext,recordUsageHold} from "../ai-usage";
import {campaignProject,editionDigest,validCampaignId} from "./campaign";
import {processing,readChoice,type Choice} from "./contract";
import {advanceStudio,type Asset} from "./studio-flow";
import {deliveryVersion,isTestingDelivery} from "./delivery-policy";
import {privateStudioText,PublicationCopyRejected,unsafeStudioEdition} from "./publication";
import {storyIssue,storyText} from "./story";
import {safeStudioKit} from "./studio-export";
import {produce,publicationRepairHold,type JobIO} from "./jobs";
import type {DirectorConfig} from "./studio-director";

type Schedule=(work:()=>Promise<void>)=>void;
type Context={project:Project;run:Run;identityRevision:number;brief?:BriefPointer};
function clientScreen({project,run,identityRevision}:Context){
  return {...projectScreen(project,run),identityRevision,masterDigest:sha256(project.svg)};
}
const hash=(b:Uint8Array)=>createHash("sha256").update(b).digest("hex");
const pair=(p:Project)=>[p.lock.sessionId,p.lock.identityDigest];
const where="session_id=$1 and identity_digest=$2";
const lease="now()+interval '8 minutes'";
export function studioReadsEnabled(env=process.env){
  return identitySystemEnabled(env)&&env.IMPRINT_STUDIO_ENABLED==="1"&&(approvedClientRuntime(env)||approvedQaRuntime(env));
}
// A generation grant expires independently of ownership of a delivered edition.
// Retain the existing session, consent, master, runtime and file visibility checks.
export function deliveryReadable(run:Pick<Run,"payload"|"stopped"|"worker_id">){
  return run.payload.state?.stage==="revealed"&&!!run.payload.files&&!run.stopped&&!run.worker_id;
}
async function config():Promise<DirectorConfig|null> {
  const env=process.env;
  if(!identitySystemEnabled()||env.IMPRINT_STUDIO_ENABLED!=="1"||
     !(approvedClientRuntime()||approvedQaRuntime()))return null;
  return runtimeDirectorConfig(env);
}
class Denied extends Error{constructor(readonly status:number,readonly code="unavailable"){super(code);}}
// An approved edition can be assembled again solely from its recorded inputs.
// A missing plan, unapproved revision, or missing media must never reopen generation.
export function localAssembly(data:RunData){
  if(data.plannerRepair)return false;
  const {state,edition,media}=data;
  if(data.features&&(!data.features.inspection||data.features.photos.length!==2))return false;
  if(edition?.editorial&&(!data.photography?.inspection||data.photography.corrections?.length||data.photography.selection||media?.length!==5))return false;
  if(!state?.approvalRevision||!state.plan||state.applications?.length!==3||state.changes.length||
     !data.logo||!edition||state.approvalRevision!==edition.approvalRevision||
     state.boards.find(b=>b.id===state.selectedBoardId)?.asset.digest!==edition.boardDigest)return false;
  const stage=state.stage==="failed"?state.failure?.resume:state.stage;
  return (stage==="building"||stage==="verifying")&&
    edition.mediaOrder.every((index,i)=>!!(media?.[i]??state.plan?.media[index]?.existing));
}

async function resolve(tokenHash:string,reading=false,campaign?:string,setupRevision?:number):Promise<Context>{
  const [owner]=await sql<{id:string}>("select id from sessions where resume_token_hash=$1 and semantic_consent is true for update",[tokenHash]);
  if(!owner)throw new Denied(401);
  const testing=clientTesting();
  if(!testing&&!await hasConfirmedStudioPayment(owner.id,sql))throw new Denied(402,"payment_required");
  const store=createIdentityStore(owner.id,{sql,transaction});
  const state=await store.readState(true);
  if(state.registration?.brief&&!state.research&&state.context?.research?.version)
    state.research=await store.getSnapshot<import("../identity-engine/types").CreativeResearchDossier>("research",state.context.research.version)??undefined;
  let project:Project;
  try{const shared=await studioBrief(sql,owner.id,state);project=approvedProject(state,owner.id,shared);}catch{throw new Denied(409);}
  if(setupRevision!==undefined){
    if(campaign || state.revision!==setupRevision)throw new Denied(409);
    if(await config())await ensureStudioAccess(sql,project,state);
  }
  const parent=project.lock.identityDigest;
  const edition=editionDigest(parent,campaign);
  type Listed={id:string;title:string;expiredRun?:Pick<Run,"payload"|"stopped"|"worker_id">};
  const [run]=await sql<Run&{active:boolean;parent_digest:string|null;campaign_title:string;campaign_brief:string;editions?:Listed[]}>(
    "select payload,revision,proof_digest,worker_id,stopped,public_topic,remaining_calls,($3::boolean or expires_at>now()) as active,"+
    " parent_digest,campaign_id,campaign_title,campaign_brief,"+
    " (select jsonb_build_object('kind',kind,'amount',amount,'balance',balance,'revision',a.revision)"+
    " from imprint_studio_adjustments a where a.session_id=u.session_id and a.identity_digest=u.identity_digest"+
    " order by a.created_at desc limit 1) as adjustment,"+
    " (select jsonb_agg(jsonb_build_object('id',c.campaign_id,'title',c.campaign_title,"+
    " 'expiredRun',case when not $3 and c.expires_at<=now() then jsonb_build_object('payload',c.payload,"+
    " 'stopped',c.stopped,'worker_id',c.worker_id) end) order by c.campaign_id)"+
    " from imprint_studio_runs c where c.session_id=u.session_id and c.parent_digest=coalesce(u.parent_digest,u.identity_digest)"+
    " and ($3 or c.payload#>>'{deliveryApproval,mode}' is distinct from 'client-testing')"+
    " and ($3 or c.expires_at>now() or c.payload#>>'{state,stage}' in ('revealed','failed','building','verifying'))) as editions,"+
    " (worker_id is not null and lease_until<now()) as expired from imprint_studio_runs u where "+where+
    " for update of u",[owner.id,edition,testing]);
  if(!run&&!campaign&&reading)throw new Denied(425);
  if(!run||(run.campaign_id??undefined)!==campaign||(campaign&&run.parent_digest!==parent))throw new Denied(404);
  if(!testing&&isTestingDelivery(run.payload))throw new Denied(409);
  // No quota messages or action blocks during testing. Existing paid balances
  // stay intact, and worker leases and pending receipts remain authoritative.
  if(testing){delete run.remaining_calls;delete run.adjustment;}
  // Apply the same read and recovery conditions as opening the edition.
  // Never include stored payloads or worker details in the client response.
  if(run.editions){
    run.campaigns=run.editions.filter(({title,expiredRun:r})=>!privateStudioText(title)&&(!r||deliveryReadable(r)||localAssembly(r.payload)))
      .map(({id,title})=>({id,title}));
    delete run.editions;
  }
  if(campaign){
    // Scope every blob, receipt, reservation and revision to this edition.
    // The approved SVG stays unchanged. Campaign copy never reaches public search.
    project=campaignProject(project,edition,run);
  }
  // Screen JSON and every asset route resolve the same stored edition first.
  if(unsafeStudioEdition(project,run.payload))throw new Denied(409);
  if(run.payload.state?.stage==="revealed"&&run.payload.deliveryApproval?.version!==deliveryVersion(project,run.payload))
    throw new Denied(409);
  if(localAssembly(run.payload))run.repairOnly=true;
  if(!run.active&&!run.repairOnly&&!(reading&&deliveryReadable(run)))throw new Denied(404);
  if(run.expired||run.stopped){
    // A lost response is never an instruction to spend again. Keep the
    // reservation pending until the corresponding receipt is reconciled.
    const entries=await sql("select 1 from imprint_studio_dispatch d where d.session_id=$1 and d.identity_digest=$2 "+
      "and d.operation like 'pending:%' and not exists (select 1 from imprint_studio_receipts r "+
      "where r.session_id=d.session_id and r.identity_digest=d.identity_digest and r.request_digest=split_part(d.operation,':',2)) limit 1",pair(project));
    run.pendingReceipt=!!entries.length;
  }
  return {project,run,identityRevision:state.revision,brief:state.registration?.brief};
}
async function readBytes(p:Project,digest:string){
  const [row]=await sql<{body:Uint8Array}>("select body from imprint_studio_blobs where "+where+" and digest=$3",[...pair(p),digest]);
  if(!row||hash(row.body)!==digest)throw new Denied(409);
  return row.body;
}
async function assertJob(old:Context,current:Context){
  if((old.run.repairOnly?!current.run.repairOnly:!await config())||old.project.lock.identityDigest!==current.project.lock.identityDigest||
     old.project.lock.sessionId!==current.project.lock.sessionId||
     old.run.public_topic!==current.run.public_topic||current.run.expired||!old.run.worker_id||
     old.run.worker_id!==current.run.worker_id||old.run.revision!==current.run.revision)
    throw new Denied(409);
}
function jobStore(ctx:Context,tokenHash:string):JobIO{
  const {project:p,run:r}=ctx;
  return {
    read:(asset:Asset)=>readBytes(p,asset.digest),
    async attempt(operation){
      const [row]=await sql<{count:number}>("select count(*)::int as count from imprint_studio_dispatch where "+where+
        " and "+dispatchStageSql+"=$3",[...pair(p),operation]);
      return Math.max(1,row?.count??1);
    },
    receipts:{
      async recall(requestDigest){
        return transaction(async()=>{
          await assertJob(ctx,await resolve(tokenHash,false,r.campaign_id??undefined));
          const [row]=await sql<{digest:string}>("select digest from imprint_studio_receipts where "+where+
            " and request_digest=$3",[...pair(p),requestDigest]);
          return row?{id:row.digest,digest:row.digest}:undefined;
        });
      },
      async remember(requestDigest,asset){
        await transaction(async()=>{
          await assertJob(ctx,await resolve(tokenHash,false,r.campaign_id??undefined));
          await sql("insert into imprint_studio_receipts(session_id,identity_digest,request_digest,digest) values($1,$2,$3,$4)",
            [...pair(p),requestDigest,asset.digest]);
        });
      }
    },
    async save(kind,bytes,requestDigest){
      const digest=hash(bytes);
      await transaction(async()=>{
        await assertJob(ctx,await resolve(tokenHash,false,r.campaign_id??undefined));
        await sql("insert into imprint_studio_blobs(session_id,identity_digest,digest,kind,body) values($1,$2,$3,$4,$5) on conflict do nothing",
          [...pair(p),digest,kind,Buffer.from(bytes)]);
        if(requestDigest){
          // The director supplies this only for validated provider responses.
          // Attach the result before the separate receipt write can be interrupted.
          const bound=await sql("update imprint_studio_dispatch set output_digest=$5 where "+where+
            " and revision=$3 and operation like 'pending:%' and split_part(operation,':',2)=$4 "+
            "and output_digest is null returning revision",[...pair(p),r.revision,requestDigest,digest]);
          if(bound.length!==1)throw new Denied(409);
        }
      });
      return {id:digest,digest};
    },
    async received(requestDigest,outcome,usage,costUsd){
      await transaction(async()=>{
        await assertJob(ctx,await resolve(tokenHash,false,r.campaign_id??undefined));
        const result=await sql("update imprint_studio_dispatch set received_at=clock_timestamp(),"+
          "provider_usage=$5::jsonb,provider_cost_usd=$6 where "+where+
          " and revision=$3 and operation like 'pending:%' and split_part(operation,':',2)=$4 "+
          "and received_at is null and output_digest is null returning revision",
          [...pair(p),r.revision,requestDigest,JSON.stringify(usage),costUsd??null]);
        if(result.length!==1)throw new Denied(409);
        // Metering, invalid closure and credit commit or roll back together.
        if(outcome==="invalid"&&!await restoreDispatch(sql,pair(p),r.revision,requestDigest,"invalid"))
          throw new Denied(409);
      });
    },
    async reserve(operation,requestDigest?:string){
      if(r.repairOnly||p.shared&&!selectedRange(p.shared))return false;
      return transaction(async()=>{
        await assertJob(ctx,await resolve(tokenHash,false,r.campaign_id??undefined));
        const testing=clientTesting();
        const rows=await sql("update imprint_studio_runs set remaining_calls=remaining_calls-case when $3::boolean then 0 else 1 end,lease_until="+lease+
          " where "+where+" and ($3 or remaining_calls>0) and not stopped returning revision",[...pair(p),testing]);
        if(!rows.length)return false;
        // A test request still needs the same dispatch, cost and receipt trail.
        const stage=testing?"client-testing:"+operation:operation;
        await sql("insert into imprint_studio_dispatch(session_id,identity_digest,revision,operation) values($1,$2,$3,$4)",
          [...pair(p),r.revision,requestDigest?"pending:"+requestDigest+":"+stage:stage]);
        return true;
      });
    }
  };
}
async function persist(ctx:Context,data:RunData,worker:string|null):Promise<Context>{
  const {project,run}=ctx;
  const result=await sql("update imprint_studio_runs set payload=$3::jsonb,worker_id=$4,revision=revision+1,stopped=false,"+
    "lease_until=case when $4::text is null then null else "+lease+" end where "+where+" and revision=$5 returning revision",
    [...pair(project),JSON.stringify(data),worker,run.revision]);
  if(!result.length)throw new Denied(409);
  if(ctx.brief)await recordStudioStep(sql,project.lock.sessionId,ctx.brief,ctx.identityRevision,{
    edition:project.lock.identityDigest,stage:data.state?.stage??"ready",revision:run.revision+1});
  return {...ctx,run:{...run,payload:data,worker_id:worker,revision:run.revision+1,expired:false,stopped:false}};
}
async function perform(initial:Context,tokenHash:string,cfg:DirectorConfig){
  let ctx=initial;
  try{
    while(ctx.run.worker_id){
      const result=await produce(ctx.project,ctx.run.payload,ctx.run.public_topic,cfg,jobStore(ctx,tokenHash));
      ctx=await transaction(async()=>{
        await assertJob(ctx,await resolve(tokenHash,false,ctx.run.campaign_id??undefined));
        return persist(ctx,result,result.state&&processing(result.state.stage)?ctx.run.worker_id:null);
      });
    }
  }catch(error){
    if(error instanceof AIProviderError||error instanceof Error&&/^(?:firecrawl_key_missing|studio_firecrawl_unavailable)$/.test(error.message)){
      const issue=error instanceof AIProviderError?{code:error.code,message:providerFailureMessage(error)}:
        {code:error.message,message:error.message==="firecrawl_key_missing"?"Firecrawl is required for research, but its server key is missing. No alternative search provider was used.":
          "Firecrawl could not complete the research. Your approved work is saved. No alternative search provider was used."};
      await sql("update imprint_studio_runs set payload=jsonb_set(payload,'{operationIssue}',$5::jsonb),stopped=true,worker_id=null,lease_until=null,revision=revision+1 "+
        "where "+where+" and worker_id=$3 and revision=$4",[...pair(ctx.project),ctx.run.worker_id,ctx.run.revision,JSON.stringify(issue)]);
      return;
    }
    if(error instanceof ArtworkRepairHold){
      await withUsageContext({sessionId:ctx.project.lock.sessionId,runId:ctx.project.lock.identityDigest,brandName:ctx.project.name,engine:"studio"},
        ()=>recordUsageHold({step:error.code,provider:"local",model:"artwork-review"}));
      await sql("update imprint_studio_runs set payload=jsonb_set(payload,'{repairHold}',$5::jsonb),stopped=true,worker_id=null,lease_until=null,revision=revision+1 "+
        "where "+where+" and worker_id=$3 and revision=$4",[...pair(ctx.project),ctx.run.worker_id,ctx.run.revision,
          JSON.stringify({code:error.code,at:new Date().toISOString()})]);
      return;
    }
    if(error instanceof PublicationCopyRejected){
      // Retain a named repair request even if it is raised outside produce's
      // normal transition. The same lock/revision guards still own the write.
      try{
        await transaction(async()=>{
          await assertJob(ctx,await resolve(tokenHash,false,ctx.run.campaign_id??undefined));
          const held=publicationRepairHold(ctx.project,ctx.run.payload,error);
          await withUsageContext({sessionId:ctx.project.lock.sessionId,runId:ctx.project.lock.identityDigest,brandName:ctx.project.name,engine:"studio"},
            ()=>recordUsageHold({step:"publication_copy_rejected",provider:"local",model:"publication"}));
          await persist(ctx,held,null);
        });
        return;
      }catch{/* A superseded worker may not overwrite the current run. */}
    }
    await sql("update imprint_studio_runs set stopped=true,worker_id=null,lease_until=null,revision=revision+1 "+
      "where "+where+" and worker_id=$3 and revision=$4",[...pair(ctx.project),ctx.run.worker_id,ctx.run.revision]);
  }
}
export function apply(ctx:Context,event:Choice):RunData{
  const {run,project}=ctx,data=run.payload;
  if(data.plannerRepair||data.state?.failure?.reason==="publication_copy_rejected")throw new Denied(409);
  if(data.state?.stage==="failed"&&data.state.failure?.reason==="photo_review_required")throw new Denied(409);
  if(data.state?.stage==="failed"&&data.state.failure?.resume==="verifying"&&data.state.pdf&&
    (event.type!=="retry"||!canRecheckDelivery(run)||!localAssembly(data)))throw new Denied(409);
  if(!run.repairOnly&&project.shared&&!selectedRange(project.shared))throw new Denied(409);
  if(run.pendingReceipt||run.repairOnly&&event.type!=="retry")throw new Denied(409);
  if(!run.repairOnly&&run.remaining_calls===0&&event.type!=="keep_note")throw new Denied(409);
  if(event.type==="retry"&&(run.expired||run.stopped)&&data.state?.stage!=="failed")return data.repairHold||data.operationIssue?
    {...data,repairHold:undefined,operationIssue:undefined}:data;
  if(run.worker_id||run.stopped)throw new Denied(409);
  if(!data.state && event.type==="start"){
    if(Object.keys(event).length!==1||data.developedCore)throw new Denied(409);
    return data;
  }
  if(event.type==="approve_core"){
    const proposed=coreToReview(project,data);
    if(!proposed||data.state&&data.state.stage!=="boards")throw new Denied(409,"core_review_required");
    const none=project.coreOptions?.find(option=>option.id==="none");
    if(event.choice==="none"&&!none)throw new Denied(409,"invalid_core_design");
    const design=event.choice==="none"?{elements:["none" as const],idea:none!.detail,graphics:[]}:proposed;
    const changed=digestOf(design)!==digestOf(data.developedCore??null);
    return {...data,developedCore:design,coreApprovalRequired:true,coreApproval:{by:"founder",at:new Date().toISOString(),
      identityDigest:project.lock.identityDigest,designDigest:digestOf(design)},
      ...(changed?{state:undefined,boardResearch:undefined,openingArt:undefined,coreLead:undefined}:{}),repairHold:undefined};
  }
  if(event.type==="select"&&project.coreOptions?.length&&!coreApproved(project,data))throw new Denied(409,"core_approval_required");
  if(!data.state||event.type==="start")throw new Denied(409);
  if((event.type==="keep_note"||event.type==="request_change")&&privateStudioText(event.note))throw new Denied(409);
  const notes={...data.notes};
  if(event.type==="keep_note"){
    if(data.state.stage!=="review"||!data.state.applications?.some(a=>a.id===event.applicationId&&a.asset.digest===event.image))
      throw new Denied(409);
    if(event.note)notes[event.image]=event.note;
    else delete notes[event.image];
    return {...data,notes};
  }
  if((event.type==="approve"||event.type==="select")&&Object.keys(notes).length)throw new Denied(409);
  if(event.type==="request_change"){
    const item=data.state.applications?.find(a=>a.id===event.applicationId);
    if(item)delete notes[item.asset.digest];
  }
  if(event.type==="approve"&&project.storyDraft!==undefined){
    if(typeof event.story!=="string"||storyIssue(event.story)||storyIssue(storyText(event.story)))throw new Denied(409);
    try{
      const state=advanceStudio(data.state,project.lock,data.state.revision,event);
      // The same revision check commits this text and the three approved images.
      return {...data,notes,state,reviewedStory:storyText(event.story)};
    }catch{throw new Denied(409);}
  }
  try{return {...data,notes,state:advanceStudio(data.state,project.lock,data.state.revision,event)};}
  catch{throw new Denied(409);}
}
export async function handleStudio(request:Request,schedule:Schedule){
  if(!studioReadsEnabled())return json({error:"not_available"},404);
  try{
    const token=clientToken(request);
    if(!token)return json({error:"sign_in_required"},401);
    const owner=sha256(token);
    const ids=new URL(request.url).searchParams.getAll("campaign");
    if(ids.length>1||ids.length===1&&!validCampaignId(ids[0]))throw new Denied(400);
    const campaign=ids[0];
    if(request.method==="GET"){
      return await transaction(async()=>{
        const ctx=await resolve(owner,true,campaign);
        const {project}=ctx;
        const view=clientScreen(ctx);
        const id=new URL(request.url).searchParams.get("asset");
        if(id===null)return json(view);
        const info=visibleAsset(view,id);
        if(!info)throw new Denied(404);
        const bytes=await readBytes(project,id);
        if(info.mime==="application/zip"&&!safeStudioKit(bytes,project.svg,project.mark,project.productionCount))throw new Denied(409);
        if(clientTesting()&&!info.mime.startsWith("image/"))await journal(project.lock.sessionId,{kind:"studio",
          edition:project.lock.identityDigest,revision:ctx.run.revision,action:"File served",subject:info.name},undefined,ctx.brief?.epoch);
        return new Response(new Uint8Array(bytes),{headers:{"content-type":info.mime,
          "cache-control":"private, no-store","x-content-type-options":"nosniff",
          "content-disposition":(info.mime.startsWith("image/")?"inline":"attachment")+'; filename="'+info.name+'"'}});
      });
    }
    let cfg:DirectorConfig|null=null;

    const error=assertSameOrigin(request);
    if(error)return error;
    if(request.method!=="POST"||!request.headers.get("content-type")?.startsWith("application/json")||
       !(Number(request.headers.get("content-length"))>0&&Number(request.headers.get("content-length"))<=16384))
      throw new Denied(400);
    const body=await request.json().catch(()=>null);
    if(body?.action==="setup"&&Number.isSafeInteger(body.identityRevision)&&Object.keys(body).length===2&&!campaign){
      return await transaction(async()=>json(clientScreen(await resolve(owner,true,undefined,body.identityRevision))));
    }
    const input=readChoice(body);
    if(!input)throw new Denied(400);
    const ctx=await transaction(async()=>{
      const current=await resolve(owner,false,campaign);
      if(current.run.revision!==input.revision||current.project.lock.identityDigest!==input.version)
        throw new Denied(409);
      const next=apply(current,input.event);
      if(!current.run.repairOnly){cfg=await config();if(!cfg)throw new Denied(404);}
      if(input.event.type==="select"){
        next.edition=undefined;
        next.photography=undefined;
        next.features=undefined;
        next.media=undefined;
        next.files=undefined;
      }
      const local=input.event.type==="keep_note"||input.event.type==="approve_core"&&!!next.state;
      const saved=await persist(current,next,local?null:randomUUID());
      if(clientTesting()){
        const event=input.event;
        const subject=event.type==="approve_core"?event.choice:event.type==="select"?
          current.run.payload.state?.boards.find(b=>b.id===event.boardId)?.title??event.boardId:
          "applicationId" in event?current.run.payload.state?.applications?.find(a=>a.id===event.applicationId)?.title??event.applicationId:undefined;
        await journal(current.project.lock.sessionId,{kind:"studio",edition:input.version,revision:saved.run.revision,
          action:event.type,subject,note:"note" in event?event.note:event.type==="approve"?next.reviewedStory:undefined,
          outputs:event.type==="approve"?next.state?.applications?.map(a=>a.title+" · "+a.asset.digest):undefined},undefined,current.brief?.epoch);
      }
      return saved;
    });
    if(ctx.run.worker_id){
      const offline:DirectorConfig={enabled:false,apiKey:"",textModel:"",imageModel:"",quality:"high"};
      schedule(()=>perform(ctx,owner,ctx.run.repairOnly?offline:cfg!));
    }
    return json(clientScreen(ctx),202);
  }catch(error){
    if(error instanceof Denied&&error.status===425)return json({error:"studio_setup_pending"},409);
    if(error instanceof AIProviderError)return json({error:error.code,message:providerFailureMessage(error)},503);
    return json({error:error instanceof Denied&&error.code!=="unavailable"?error.code:"studio_unavailable"},error instanceof Denied?error.status:503);
  }
}
