// Private admin export of persisted Studio decisions. This never invokes the
// director, reconstructs a prompt, rechecks an edition or launches a new job.
import {createHash} from "node:crypto";
import {sql,transaction} from "../db";
import {reportText,reportUrl as publicUrl} from "../report-safe";
import {dispatchStageSql} from "./allowance";
import {boardIssues} from "./board-review";
import {isTestingDelivery} from "./delivery-policy";
import type {RunData} from "./project";
import type {Asset} from "./studio-flow";

type StudioRow={version:string;revision:number;parent_digest:string|null;campaign_id:string|null;
  campaign_title:string|null;campaign_brief:string|null;public_topic:string;payload:RunData;stopped:boolean;working:boolean};
type FileMeta={version:string;digest:string;kind:string;size:number;header:string};
type ResearchRow={version:string;digest:string;body:Uint8Array|null};
type Activity={version:string;revision:number;stage:string;output:string|null;started:Date;received:Date|null;
  costUsd:string|null;closed:boolean};
type ImageMime="image/png"|"image/jpeg";
export type StudioImage={digest:string;kind:string;size:number;label:string;mime:ImageMime;current:boolean};
const checksum=(bytes:Uint8Array)=>createHash("sha256").update(bytes).digest("hex");
const valid=(hash:unknown):hash is string=>typeof hash==="string"&&/^[a-f0-9]{64}$/.test(hash);
const imageKind="kind in ('board','application','logo','page')";
// A grant is not evidence of consent. Only include editions with a persisted
// Studio step in the currently consented interview. Re-consenting starts a
// fresh epoch and cannot make archived work from the earlier one visible.
const currentEdition=`identity_digest in (
  select b.payload#>>'{studio,edition}' from sessions s
  join discovery_assessment_groups a on a.session_id=s.id and a.evidence_key='ava:v1:state' and a.group_no=1
  join imprint_brief_versions b on b.session_id=s.id and b.project_key='imprint:v1:brief' and b.epoch=s.semantic_consent_revision
  where s.id=$1 and s.semantic_consent and a.payload->'consent_revision'=to_jsonb(s.semantic_consent_revision)
  for share of s,a)`;
function mimeOf(header:string):ImageMime|undefined{
  if(header.startsWith("89504e470d0a1a0a"))return "image/png";
  if(header.startsWith("ffd8ff"))return "image/jpeg";
}

// The endpoint authenticates the admin. Never look up an arbitrary blob by
// hash alone, or allow a research JSON record, PDF or archive as an image.
export async function studioReportImage(sessionId:string,version:string,digest:string):
  Promise<{bytes:Uint8Array;mime:ImageMime}|undefined>{
  if(!sessionId||!valid(version)||!valid(digest))return;
  const [file]=await sql<{body:Uint8Array}>(`select body from imprint_studio_blobs
    where session_id=$1 and identity_digest=$2 and digest=$3 and ${imageKind} and ${currentEdition}`,[sessionId,version,digest]);
  if(!file||checksum(file.body)!==digest)return;
  const mime=mimeOf(Buffer.from(file.body.subarray(0,8)).toString("hex"));
  if(mime)return {bytes:file.body,mime};
}

type Obj=Record<string,unknown>;
const object=(v:unknown):Obj=>v&&typeof v==="object"&&!Array.isArray(v)?v as Obj:{};
const list=(v:unknown):unknown[]=>Array.isArray(v)?v:[];
const text=(value:unknown)=>typeof value==="string"?reportText(value):undefined;
const strings=(value:unknown)=>list(value).flatMap(item=>typeof item==="string"?[text(item)!]:[]);
const numbers=(value:unknown)=>list(value).filter(Number.isInteger);
function pick(value:unknown,fields:string){
  const row=object(value),out:Record<string,string|number|boolean>={};
  for(const field of fields.split(" ")){
    const item=row[field];
    if(typeof item==="string")out[field]=text(item)!;
    else if(typeof item==="boolean"||typeof item==="number")out[field]=item;
  }
  return out;
}
const rows=(value:unknown,fields:string)=>list(value).map(item=>pick(item,fields));
const presentation="finding premise medium reason photography colour material application placement arrangement gesture typography social coherence specificity comparison observation relevance decision";
function concept(value:unknown){
  const c=object(value),art=object(c.art);
  return {...pick(c,"title purpose feeling scene"),presentation:pick(c.presentation,presentation),
    art:{...pick(art,"evidence signature composition light headline support channel"),
      moments:rows(art.moments,"view job subject cue"),posts:rows(art.posts,"job line visual")}};
}
function boardReview(value:unknown){
  const report=object(value);
  return {checks:Object.fromEntries("coherence specificity mark offer typography colour material integration".split(" ")
    .filter(k=>report[k]).map(k=>[k,pick(report[k],"pass seen")])),posts:rows(report.posts,"pass seen")};
}
function research(row:ResearchRow,sessionId:string,activity:Activity[],images:StudioImage[],data:RunData){
  if(!row.body||checksum(row.body)!==row.digest)return;
  let r:Obj;
  try{r=object(JSON.parse(Buffer.from(row.body).toString("utf8")));}catch{return;}
  const lock=object(r.lock);
  if(r.lock&&(lock.sessionId!==sessionId||lock.identityDigest!==row.version))return;
  const operation=activity.find(a=>a.output===row.digest)?.stage;
  // Only an image journal bound to an output in this edition may supply a prompt.
  const output=object(r.output).digest;
  if(r.lock&&typeof r.prompt==="string"&&typeof r.operation==="string"&&images.some(i=>i.digest===output))
    return {kind:"generation",digest:row.digest,output:output as string,...pick(r,"operation imageModel quality prompt")};
  const report=object(r.report);
  if(Array.isArray(report.frames))return {kind:"inspection",digest:row.digest,operation:text(operation),
    outputs:strings(r.outputs).filter(valid),...pick(report,"distinct"),
    frames:report.frames.map(f=>({...pick(f,"index lead correction identity packaging lettering colour camera realism composition claims photographic fitsOccasion natural unbranded noLettering noMerchandise"),shown:strings(object(f).shown)}))};
  const evidence=object(r.research??r),plan=object(r.plan??r);
  if(!Array.isArray(evidence.sources)&&!Array.isArray(plan.concepts)&&!r.scope)return;
  const scope=text(r.scope)??text(operation)?.split(":")[0];
  const current=[data.boardResearch,data.state?.plan?.research,data.edition?.research].some(a=>a?.digest===row.digest);
  return {kind:"research",scope,digest:row.digest,current,...pick(r,"textModel method"),
    text:text(evidence.text),sources:list(evidence.sources).map(v=>({title:text(object(v).title),url:text(publicUrl(object(v).url))})),
    findings:list(evidence.findings).map(f=>({...pick(f,"text basis"),sources:numbers(object(f).sources)})),
    opening:text(plan.opening),concepts:list(plan.concepts).map(concept),review:boardReview(plan.boardReview)};
}

function edition(row:StudioRow,files:FileMeta[],evidence:ResearchRow[],activity:Activity[],sessionId:string){
  const d=row.payload,s=d.state,book=d.edition,story=book?.storyboard,design=story?.design;
  const receipt=d.deliveryApproval,paths=receipt?.promised??receipt?.verifiedPaths;
  const roles=new Map<string,string>();
  function label(asset:Asset|undefined,name:string){
    if(asset&&valid(asset.digest))roles.set(asset.digest,name);
    return asset?.digest;
  }
  const choices={
    core:{idea:text(d.developedCore?.idea),elements:strings(d.developedCore?.elements),
      graphics:rows(d.developedCore?.graphics,"device role variation limit"),approval:pick(d.coreApproval,"by at")},
    selectedBoard:text(s?.selectedBoardId),heldBoard:text(s?.heldBoardId),approvedRevision:s?.approvalRevision,
    story:text(d.reviewedStory),changes:rows(s?.changes,"applicationId note"),
    corrections:rows(d.corrections,"key before after page at"),
    notes:Object.entries(d.notes??{}).filter(([image])=>valid(image)).map(([image,note])=>({image,note:text(note)}))
  };
  const shoot=book?.editorial??book?.shoot;
  const outputs={
    logo:label(d.logo,"Logo"),mark:label(d.mark,"Mark"),opening:label(d.openingArt,"Opening artwork"),
    boards:s?.boards.map((b,i)=>({...pick(b,"id title story opening feeling"),selected:b.id===s.selectedBoardId,
      image:label(b.asset,"Moodboard "+(i+1)),presentation:pick(b.boardCampaign?.habits,presentation),
      ...(Array.isArray(s.boardFeedback)?{priorReviewIssues:boardIssues(s.boardFeedback.find(f=>f?.boardId===b.id)?.issues)}:{}),
      sharedChoices:strings(b.boardCampaign?.overlaps)})),
    applications:s?.applications?.map((a,i)=>({...pick(a,"id title purpose reviewCheck reviewConflict"),image:label(a.asset,"Application "+(i+1))})),
    media:d.media?.map((a,i)=>label(a,"Visual "+(i+1))),features:d.features?.photos.map((a,i)=>label(a,"Story photograph "+(i+1))),
    mediaPlan:rows(s?.plan?.media,"medium purpose"),story:text(book?.story),applicationOrder:numbers(book?.applicationOrder),
    mediaOrder:numbers(book?.mediaOrder),
    storyboard:story&&{...pick(story,"premise recognition alternative ending socialDecision experience phase pace intimacy"),
      beats:rows(story.beats,"asset index source job change transition core anchor focusX focusY weight contrast")},
    manuscript:design&&{...pick(design,"version headline close"),subject:text(design.art?.subject),specimens:strings(design.art?.specimen),
      essays:design.essays.map(e=>({...pick(e,"kind index title body"),details:strings(e.details)}))},
    photography:shoot&&{...pick(shoot,"lighting palette setting lens"),benchmarks:rows(book?.editorial?.benchmarks,"source lesson avoid"),
      shots:shoot.shots.map(v=>({...pick(v,"index role application lead purpose composition benchmark"),shown:strings(object(v).shown),
        lettering:strings(object(v).lettering)})),frames:rows(d.photography?.frames,"index method attempts output"),
      corrections:rows(d.photography?.corrections,"index note")},
    pages:d.files?.pages.map((page,i)=>({number:i+1,image:label(page,"Case study page "+(i+1)),
      ...pick(d.files?.spreads?.[i],"kind title copy caption edition")}))
  };
  const images:StudioImage[]=files.flatMap(({kind,size,digest,header})=>{
    const mime=mimeOf(header);
    if(!mime||!["logo","application","board","page"].includes(kind))return [];
    const op=activity.find(a=>a.output===digest);
    return [{digest,kind,size,mime,current:roles.has(digest),label:roles.get(digest)??text(op?.stage)??"Stored "+kind}];
  });
  const delivery={
    status:receipt&&s?.stage==="revealed"?(isTestingDelivery(d)?"client-testing":"reviewed"):text(s?.failure?.reason)??"unreleased",
    ...pick(receipt,"version checkedAt manifestDigest"),manifest:strings(paths),issues:strings(d.deliveryIssues),
    copyHold:pick(d.plannerRepair,"reason pageId layerId source"),repair:pick(d.repairHold,"code at"),
    operationIssue:pick(d.operationIssue,"code"),story:text(s?.pdf?.story),
    checks:pick(receipt,"facts clean master typography concepts"),
    editorial:pick(receipt?.creative,"recognition colour craft pacing verdict"),
    scenes:list(receipt?.scenes).map(v=>({...pick(v,"id lead"),shown:strings(object(v).shown)})),
    files:files.filter(f=>["pdf","kit","guide"].includes(f.kind)).map(({digest,kind,size})=>({digest,kind,size,
      current:[s?.pdf?.asset,d.files?.kit,d.files?.guide].some(a=>a?.digest===digest)}))
  };
  const records=evidence.map(r=>research(r,sessionId,activity,images,d)).filter(r=>!!r);
  return {version:row.version,revision:row.revision,stage:s?.stage??(row.working?"research":d.developedCore?"core":"ready"),
    working:row.working,stopped:row.stopped,topic:text(row.public_topic),campaign:row.campaign_id?
      {id:row.campaign_id,parent:row.parent_digest,title:text(row.campaign_title),brief:text(row.campaign_brief)}:undefined,
    choices,outputs,delivery,images,research:records,
    activity:activity.map(a=>({stage:text(a.stage),revision:a.revision,started:a.started,received:a.received,
      closed:a.closed,costUsd:a.costUsd,output:a.output}))};
}
export type StudioEditionReport=ReturnType<typeof edition>;
export type StudioReport={editions:StudioEditionReport[]};

export async function studioReport(sessionId:string):Promise<StudioReport>{
  return transaction(()=>readReport(sessionId));
}

async function readReport(sessionId:string):Promise<StudioReport>{
  const runs=await sql<StudioRow>(`select identity_digest as version,revision,parent_digest,campaign_id,campaign_title,
    campaign_brief,public_topic,payload,stopped,worker_id is not null as working
    from imprint_studio_runs where session_id=$1 and ${currentEdition} order by coalesce(parent_digest,identity_digest),campaign_id nulls first`,[sessionId]);
  if(!runs.length)return {editions:[]};
  const args=[sessionId,runs.map(r=>r.version)];
  // Read only the image signatures. The separate authenticated image endpoint
  // validates bytes against the requested edition and digest on demand.
  const files=await sql<FileMeta>(`select identity_digest as version,digest,kind,octet_length(body) as size,
    encode(substring(body from 1 for 8),'hex') as header from imprint_studio_blobs
    where session_id=$1 and identity_digest=any($2::text[]) and (${imageKind} or kind in ('pdf','kit','guide')) order by kind,digest`,args);
  const evidence=await sql<ResearchRow>(`select identity_digest as version,digest,case when octet_length(body)<=1048576 then body end as body
    from imprint_studio_blobs where session_id=$1 and identity_digest=any($2::text[]) and kind='research' order by digest`,args);
  const activity=await sql<Activity>(`select identity_digest as version,revision,${dispatchStageSql} as stage,output_digest as output,
    reserved_at as started,received_at as received,provider_cost_usd::text as "costUsd",operation like 'closed-%' as closed
    from imprint_studio_dispatch where session_id=$1 and identity_digest=any($2::text[]) order by reserved_at,revision,operation`,args);
  return {editions:runs.map(row=>edition(row,files.filter(f=>f.version===row.version),evidence.filter(r=>r.version===row.version),
    activity.filter(a=>a.version===row.version),sessionId))};
}
