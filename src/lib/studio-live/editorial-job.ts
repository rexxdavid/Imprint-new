import {digestOf} from "../identity-engine/digest";
import {selectedRange} from "../product-range";
import {coreForRun,type Project,type RunData} from "./project";
import {assess,editorialVersion,validateEditorial} from "./editorial";
import {checkFrames,photoBinding,sourceOf} from "./photography";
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
    ...(data.coreLead||data.developedCore?{approvedContext:p.core}:{}),
    photoEvidence:evidence,references:p.mark&&data.mark?[data.mark]:[]};
  requireValue(photoBinding(brief,s,e)===e.binding,"stale_photography");
  const record=JSON.parse(Buffer.from(await verified(e.research)).toString("utf8"));
  const {editorial,applicationOrder,mediaOrder,story}=e;
  requireValue(record.version===editorialVersion&&record.scope==="case"&&record.binding===e.binding&&
    record.approvalRevision===s.approvalRevision&&digestOf(record.lock)===digestOf(p.lock)&&
    digestOf(record.result)===digestOf({editorial,applicationOrder,mediaOrder,story})&&
    Array.isArray(record.research?.sources)&&record.research.sources.length>=2);
  const count=record.research.sources.length+(record.research.adjacent?.length??0);
  requireValue(digestOf(validateEditorial(editorial,s,applicationOrder,evidence,count))===digestOf(editorial));
  checkFrames(s,e,photos,media);
  return {s,e,photos,media,editorial,evidence};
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

// The original case layout interleaves photographs with the three signed
// application plates. It requires a genuine opener, a supporting image and
// a closing photograph. Never promote a macro to the cover or omit a hero.
function selectedViews(plan:Plan,issues:{index:number}[]){
  const {editorial:{shots},evidence:{range}}=plan;
  const clean=shots.map((_,i)=>i).filter(i=>!issues.some(f=>f.index===i));
  if(!issues.length||clean.length<3||!range.heroes.every(h=>clean.some(i=>shots[i].shown.includes(h))))return;
  const opener=clean.includes(0)?0:clean.filter(i=>i>=2).sort((a,b)=>
    shots[b].shown.length-shots[a].shown.length||b-a)[0];
  if(opener===undefined)return;
  return [opener,...clean.filter(i=>i!==opener)];
}

export async function selectReviewedViews(p:Project,data:RunData,verified:Verified):Promise<RunData>{
  const plan=await readPlan(p,data,verified);
  const {s,photos}=plan;
  requireValue(s.stage==="failed"&&s.failure?.reason==="photo_review_required"&&s.failure.resume==="building"&&
    !s.pdf&&!data.files&&!data.deliveryApproval&&!photos.selection,"selection_unavailable");
  const selection=selectedViews(plan,await readAssessment(plan,verified,true));
  if(!selection)return data;
  return {...data,photography:{...photos,selection},state:advanceStudio(s,p.lock,s.revision,{type:"retry"})};
}

// Operator action only. Keep the negative decision attached to the exact
// approved project. Never sign off a frame, accept replacement bytes or
// clear a review by resubmitting the same set.
export async function requestRetouch(p:Project,data:RunData,verified:Verified):Promise<RunData>{
  const plan=await readPlan(p,data,verified);
  const {s,photos,media}=plan;
  requireValue(s.stage==="failed"&&s.failure?.reason==="photo_review_required"&&s.failure.resume==="building"&&
    !s.pdf&&!data.files&&!data.deliveryApproval&&photos.inspection&&!photos.retouch,"retouch_unavailable");
  const fixes=await readAssessment(plan,verified);
  requireValue(fixes.length&&fixes.some(f=>photos.frames[f.index].attempts===2),"missing_retouch");
  for(const ref of media)await verified(ref);
  return {...data,state:advanceStudio(s,p.lock,s.revision,{type:"retry"}),
    photography:{...photos,retouch:photos.inspection}};
}

export async function verifyEditorialReceipt(p:Project,data:RunData,verified:Verified){
  const plan=await readPlan(p,data,verified);
  const fixes=await readAssessment(plan,verified,true);
  const selected=plan.photos.selection;
  if(!selected)requireValue(!fixes.length,"photo_review_required");
  else{
    const expected=selectedViews(plan,fixes);
    requireValue(expected&&digestOf(expected)===digestOf(selected),"unsafe_photo_selection");
  }
}

// A worker transition saves one frame or one assessment. A crash resumes
// against the same operation receipts. Re-check all five after any repair.
export async function editorialStep(p:Project,data:RunData,brief:StudioBrief,verified:Verified,
  director:ReturnType<typeof createStudioDirector>):Promise<RunData|undefined>{
  if(data.photography?.selection){
    await verifyEditorialReceipt(p,data,verified);
    return;
  }
  const plan=await readPlan(p,data,verified);
  const {s,e,photos,media}=plan;
  const fixes=photos.inspection?await readAssessment(plan,verified):[];
  requireValue(photos.inspection||!photos.corrections?.length);
  if(photos.inspection&&!fixes.length)return;
  const retouch=photos.retouch;
  requireValue(!retouch||photos.inspection,"missing_photo_assessment");
  let correction=fixes.find(f=>photos.frames[f.index].attempts===1);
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
    const reviewed=await director.inspectShoot(brief,s,e,media,!!retouch);
    if(reviewed.corrections.some(f=>retouch||photos.frames[f.index].attempts===2)){
      // Persist the negative receipt. Retrying the same reviewed image would
      // just recall the same decision and never reach a new result.
      return selectReviewedViews(p,{...data,photography:{...photos,...reviewed},
        state:advanceStudio(s,p.lock,s.revision,{type:"fail",reason:"photo_review_required"})},verified);
    }
    return {...data,photography:{...photos,...reviewed}};
  }
  const index=correction?.index??media.length;
  const source=sourceOf(s,e,index);
  requireValue(source,"missing_approved_shot");
  const asset=await director.photograph(brief,s,e,index,media,correction?.note,!!retouch);
  await verified(asset);
  requireValue(!media.some(a=>a.digest===asset.digest)&&!s.applications?.some(a=>a.asset.digest===asset.digest)&&
    !s.boards.some(b=>b.asset.digest===asset.digest),"duplicate_photo");
  const refs=media.slice(),frames=photos.frames.slice();
  refs[index]=asset;
  frames[index]={index,source:source.digest,output:asset.digest,method:"reconstructed",attempts:correction?frames[index].attempts+1:1};
  return {...data,media:refs,photography:{...photos,frames}};
}
