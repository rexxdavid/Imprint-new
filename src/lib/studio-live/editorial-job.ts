import {digestOf} from "../identity-engine/digest";
import {selectedRange} from "../product-range";
import {coreForRun,type Project,type RunData} from "./project";
import {assess,editorialVersion,validateEditorial} from "./editorial";
import {readStoryboard} from "./case-storyboard";
import {checkFrames,photoBinding,sourceOf,type PriorPhotoReview} from "./photography";
import type {createStudioDirector,StudioBrief} from "./studio-director";
import {advanceStudio,type Asset} from "./studio-flow";

type Verified=(ref:Asset)=>Promise<Uint8Array>;
function requireValue(condition:unknown,message="invalid_editorial_receipt"):asserts condition{
  if(!condition)throw Error(message);
}
export function photoEvidence(p:Project){
  const shared=p.shared,range=selectedRange(shared);
  const facts=shared?.provenance?.flatMap((f,i)=>shared.naming?.selection.includes(i)&&
    (f.field!=="price"||shared.naming.search?.price!==null)?[(f.field==="reach"?"Future reach":f.field)+" · "+f.value]:[])??[];
  return range?{range,facts}:undefined;
}
async function readPlan(p:Project,data:RunData,verified:Verified){
  const {state:s,edition:e,photography:photos,logo,media}=data;
  const evidence=photoEvidence(p);
  requireValue(s&&e?.editorial&&e.binding&&photos&&evidence&&logo&&media&&(!p.mark||data.mark));
  const brief={...p,core:coreForRun(p,data.coreLead,data.developedCore),logo,publicTopic:"",
    ...(data.coreLead||data.developedCore?{approvedContext:p.core}:{}),developedCore:data.developedCore,
    photoEvidence:evidence,references:p.mark&&data.mark?[data.mark]:[]};
  requireValue(photoBinding(brief,s,e)===e.binding,"stale_photography");
  const record=JSON.parse(Buffer.from(await verified(e.research)).toString("utf8"));
  const {editorial,applicationOrder,mediaOrder,story,storyboard}=e;
  requireValue(record.version===editorialVersion&&record.scope==="case"&&record.binding===e.binding&&
    record.approvalRevision===s.approvalRevision&&digestOf(record.lock)===digestOf(p.lock)&&
    digestOf(record.result)===digestOf({editorial,applicationOrder,mediaOrder,story,...(storyboard?{storyboard}:{})})&&
    Array.isArray(record.research?.sources)&&record.research.sources.length>=2);
  const count=record.research.sources.length+(record.research.adjacent?.length??0);
  if(storyboard)requireValue(digestOf(readStoryboard(storyboard,applicationOrder,
    mediaOrder.filter(i=>editorial.shots[i].role!=="application"),count,{brandName:p.name,brief:p.story}))===digestOf(storyboard));
  requireValue(digestOf(validateEditorial(editorial,s,applicationOrder,evidence,count))===digestOf(editorial));
  checkFrames(s,e,photos,media);
  return {s,e,photos,media,editorial,evidence,brief};
}
type Plan=Awaited<ReturnType<typeof readPlan>>;
async function readAssessment(plan:Plan,verified:Verified,exact=false){
  const {photos,media,editorial,e,evidence}=plan;
  requireValue(photos.inspection&&media.length===5,"missing_photo_assessment");
  const result=JSON.parse(Buffer.from(await verified(photos.inspection)).toString("utf8"));
  requireValue(result.binding===e.binding&&Array.isArray(result.outputs)&&result.outputs.length===media.length);
  const fixes=assess(result.report,editorial,evidence);
  requireValue(digestOf(fixes)===digestOf(photos.corrections??[]),"stale_photo_feedback");
  for(const [i,frame] of photos.frames.entries()){
    const repaired=!exact&&fixes.some(f=>f.index===i)&&
      (photos.retouch?photos.retouch.digest===photos.inspection.digest&&frame.output!==result.outputs[i]:
        plan.s.stage==="building"&&frame.attempts===2);
    requireValue(repaired?frame.output!==result.outputs[i]:frame.output===result.outputs[i],"stale_photo_assessment");
  }
  return fixes;
}

// Read-only support for already assembled editions from the old renderer.
// A partial photographic set can never start a new export.
function selectedViews(plan:Plan,issues:{index:number}[]){
  const {editorial:{shots},evidence:{range}}=plan;
  const clean=shots.map((_,i)=>i).filter(i=>!issues.some(f=>f.index===i));
  if(!issues.length||clean.length<3||!range.heroes.every(h=>clean.some(i=>shots[i].shown.includes(h))))return;
  const opener=clean.includes(0)?0:clean.filter(i=>i>=2).sort((a,b)=>
    shots[b].shown.length-shots[a].shown.length||b-a)[0];
  if(opener===undefined)return;
  return [opener,...clean.filter(i=>i!==opener)];
}

// An operator can start one new version from a private held review. Previous
// editions, assessments and orders stay bound to their original assets.
export async function requestReshoot(p:Project,data:RunData,verified:Verified):Promise<RunData>{
  const plan=await readPlan(p,data,verified);
  const {s,photos,media}=plan;
  const legacy=photos.selection&&s.pdf&&data.files&&s.failure?.resume==="verifying"&&
    (s.failure.reason==="delivery_hold"||s.failure.reason==="delivery_review");
  const held=!photos.selection&&!s.pdf&&!data.files&&s.failure?.resume==="building"&&s.failure.reason==="photo_review_required";
  requireValue(s.stage==="failed"&&(legacy||held)&&!data.deliveryApproval&&photos.inspection&&!photos.reshoot,"reshoot_unavailable");
  const fixes=await readAssessment(plan,verified,true);
  requireValue(fixes.length&&fixes.length<=2,"reshoot_limit");
  if(legacy){
    requireValue(digestOf(selectedViews(plan,fixes))===digestOf(photos.selection),"unsafe_photo_selection");
    await verified(s.pdf!.asset);
  }
  for(const ref of media)await verified(ref);
  const reshoot={version:2 as const,parent:digestOf(data),inspection:photos.inspection,attempts:photos.frames.map(f=>f.attempts)};
  return {...data,state:{...s,stage:"building",revision:s.revision+1,pdf:undefined,failure:undefined},
    files:undefined,deliveryIssues:undefined,photography:{binding:photos.binding,frames:photos.frames,reshoot}};
}

// Compare against the actual assessment on every transition. A passed view
// must be byte-identical. Each outstanding view may change only once.
async function remainingReshoots(plan:Plan,verified:Verified){
  const {photos,e,media,editorial,evidence}=plan,revision=photos.reshoot;
  requireValue(revision?.version===2&&/^[a-f0-9]{64}$/.test(revision.parent)&&!photos.selection&&!photos.retouch&&
    media.length===5&&revision.attempts.length===5,"invalid_reshoot");
  const prior=JSON.parse(Buffer.from(await verified(revision.inspection)).toString("utf8"));
  requireValue(prior.binding===e.binding&&Array.isArray(prior.outputs)&&prior.outputs.length===5&&
    new Set(prior.outputs).size===5,"stale_reshoot");
  const requested=assess(prior.report,editorial,evidence);
  requireValue(requested.length&&requested.length<=2,"reshoot_limit");
  for(const [i,frame] of photos.frames.entries()){
    const before=revision.attempts[i],changed=frame.output!==prior.outputs[i];
    requireValue([1,2,3].includes(before)&&frame.attempts===before+Number(changed)&&
      (!changed||requested.some(f=>f.index===i)&&!prior.outputs.includes(frame.output)),"stale_reshoot");
  }
  return requested.filter(f=>media[f.index].digest===prior.outputs[f.index]);
}

// A second opinion is available only for a failed-format response or a
// composition dispute. Product identity, lettering, claims and the other
// visual checks are never eligible for an override. No image is changed.
async function checkPriorReview(plan:Plan,prior:PriorPhotoReview,verified:Verified){
  const {media,e,editorial,evidence}=plan;
  requireValue(/^[a-f0-9]{64}$/.test(prior.request),"invalid_review_source");
  if(prior.status==="invalid"){
    requireValue(!prior.prior,"invalid_review_source");
    return;
  }
  requireValue(prior.status==="saved"&&prior.prior,"invalid_review_source");
  const original=JSON.parse(Buffer.from(await verified(prior.prior)).toString("utf8"));
  requireValue(original.binding===e.binding&&digestOf(original.outputs)===digestOf(media.map(a=>a.digest)),"stale_review_source");
  const issues=assess(original.report,editorial,evidence);
  requireValue(issues.length,"no_review_dispute");
  for(const item of issues){
    const frame=original.report.frames[item.index],shot=editorial.shots[item.index];
    requireValue(frame.composition===false&&frame.identity&&frame.packaging&&frame.lettering&&frame.colour&&
      frame.camera&&frame.realism&&frame.claims&&frame.lead===shot.lead&&
      digestOf([...frame.shown].sort())===digestOf([...shot.shown].sort()),"not_composition_only");
  }
}

export async function independentPrintReview(p:Project,data:RunData,publicTopic:string,prior:PriorPhotoReview,
  verified:Verified,director:ReturnType<typeof createStudioDirector>):Promise<RunData>{
  const plan=await readPlan(p,data,verified);
  const {s,e,photos,media,brief}=plan;
  requireValue(photos.reshoot&&!photos.printReview&&!data.deliveryApproval&&!s.pdf&&!data.files&&
    !(await remainingReshoots(plan,verified)).length,"print_review_unavailable");
  if(prior.status==="invalid"){
    requireValue(s.stage==="building"&&!photos.inspection&&!photos.corrections,"invalid_review_source");
  }else{
    requireValue(s.stage==="failed"&&s.failure?.reason==="photo_review_required"&&s.failure.resume==="building"&&
      photos.inspection&&photos.inspection.digest===prior.prior?.digest,"invalid_review_source");
    await readAssessment(plan,verified,true);
  }
  await checkPriorReview(plan,prior,verified);
  for(const ref of media)await verified(ref);
  const building=s.stage==="failed"?advanceStudio(s,p.lock,s.revision,{type:"retry"}):s;
  const decision=await director.inspectShoot({...brief,publicTopic},building,e,media,false,false,true);
  const photography={...photos,...decision,printReview:prior};
  const issues=await readAssessment({...plan,photos:photography},verified,true);
  return {...data,photography,state:issues.length?
    advanceStudio(building,p.lock,building.revision,{type:"fail",reason:"photo_review_required"}):building};
}

// Operator action only. Keep the negative decision attached to the exact
// approved project. Never sign off a frame, accept replacement bytes or
// clear a review by resubmitting the same set.
export async function requestRetouch(p:Project,data:RunData,verified:Verified):Promise<RunData>{
  const plan=await readPlan(p,data,verified);
  const {s,photos,media}=plan;
  requireValue(s.stage==="failed"&&s.failure?.reason==="photo_review_required"&&s.failure.resume==="building"&&
    !s.pdf&&!data.files&&!data.deliveryApproval&&photos.inspection&&!photos.retouch&&!photos.reshoot,"retouch_unavailable");
  const fixes=await readAssessment(plan,verified);
  requireValue(fixes.length&&fixes.some(f=>photos.frames[f.index].attempts===2),"missing_retouch");
  for(const ref of media)await verified(ref);
  return {...data,state:advanceStudio(s,p.lock,s.revision,{type:"retry"}),
    photography:{...photos,retouch:photos.inspection}};
}

export async function verifyEditorialReceipt(p:Project,data:RunData,verified:Verified){
  const plan=await readPlan(p,data,verified);
  if(plan.photos.reshoot)requireValue(!(await remainingReshoots(plan,verified)).length,"incomplete_reshoot");
  if(plan.photos.printReview)await checkPriorReview(plan,plan.photos.printReview,verified);
  const fixes=await readAssessment(plan,verified,true);
  const selected=plan.photos.selection;
  if(!selected)requireValue(!fixes.length,"photo_review_required");
  else{
    const expected=selectedViews(plan,fixes);
    requireValue(plan.s.pdf&&data.files&&expected&&digestOf(expected)===digestOf(selected),"unsafe_photo_selection");
  }
}

// A worker transition saves one frame or one assessment. A crash resumes
// against the same operation receipts. Re-check all five after any repair.
export async function editorialStep(p:Project,data:RunData,brief:StudioBrief,verified:Verified,
  director:ReturnType<typeof createStudioDirector>):Promise<RunData|undefined>{
  requireValue(!data.photography?.selection,"full_photography_required");
  const plan=await readPlan(p,data,verified);
  const {s,e,photos,media}=plan;
  const remaining=photos.reshoot?await remainingReshoots(plan,verified):undefined;
  if(remaining&&photos.inspection){
    if(photos.printReview)await checkPriorReview(plan,photos.printReview,verified);
    requireValue(!remaining.length&&!(await readAssessment(plan,verified,true)).length,"photo_review_required");
    return;
  }
  const fixes=photos.inspection?await readAssessment(plan,verified):[];
  requireValue(photos.inspection||!photos.corrections?.length);
  if(photos.inspection&&!fixes.length)return;
  const retouch=photos.retouch;
  requireValue(!retouch||photos.inspection,"missing_photo_assessment");
  let correction=remaining?remaining[0]:fixes.find(f=>photos.frames[f.index].attempts===1);
  if(retouch){
    const held=JSON.parse(Buffer.from(await verified(retouch)).toString("utf8"));
    requireValue(held.binding===e.binding&&held.outputs?.length===5,"stale_retouch");
    const requested=assess(held.report,plan.editorial,plan.evidence);
    requireValue(requested.length&&photos.frames.every((frame,i)=>requested.some(f=>f.index===i)
      ?frame.output===held.outputs[i]||frame.attempts>=2:frame.output===held.outputs[i]),"stale_retouch");
    correction=requested.find(f=>photos.frames[f.index].output===held.outputs[f.index]);
    requireValue(photos.inspection?.digest===retouch.digest||!correction&&!fixes.length,"stale_retouch");
  }
  if(media.length===5&&!correction){
    const reviewed=await director.inspectShoot(brief,s,e,media,!!retouch,!!photos.reshoot);
    if(reviewed.corrections.some(f=>photos.reshoot||retouch||photos.frames[f.index].attempts===2)){
      // Persist the negative receipt. Retrying the same reviewed image would
      // just recall the same decision and never reach a new result.
      return {...data,photography:{...photos,...reviewed},
        state:advanceStudio(s,p.lock,s.revision,{type:"fail",reason:"photo_review_required"})};
    }
    return {...data,photography:{...photos,...reviewed}};
  }
  const index=correction?.index??media.length;
  const source=sourceOf(s,e,index);
  requireValue(source,"missing_approved_shot");
  const asset=await director.photograph(brief,s,e,index,media,correction?.note,!!retouch,!!photos.reshoot);
  await verified(asset);
  requireValue(!media.some(a=>a.digest===asset.digest)&&!s.applications?.some(a=>a.asset.digest===asset.digest)&&
    !s.boards.some(b=>b.asset.digest===asset.digest),"duplicate_photo");
  const refs=media.slice(),frames=photos.frames.slice();
  refs[index]=asset;
  frames[index]={index,source:source.digest,output:asset.digest,method:"reconstructed",attempts:correction?frames[index].attempts+1:1};
  return {...data,media:refs,photography:{...photos,frames}};
}
