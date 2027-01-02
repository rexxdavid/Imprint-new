// Server-only. The case editor can select a reviewed view, never a file, URL,
// mask or replacement label. All indices are in approval order, not PDF order.
import {digestOf} from "../identity-engine/digest";
import type {ProductRange} from "../product-range";
import {copyConflicts} from "./delivery-policy";
import {privateStudioCopy} from "./publication";
import type {StudioState,Asset} from "./studio-flow";
import type {StudioBrief,CaseDirection} from "./studio-director";

export type Shot={index:number;application:number;lead:string;composition:string};
export type Shoot={lighting:string;palette:string;setting:string;lens:string;shots:Shot[]};
export type PhotoEvidence={range:ProductRange;facts:string[]};
export type PriorPhotoReview={request:string;status:"invalid"|"saved";prior?:Asset};
export type Photography={
  binding:string;
  frames:{index:number;source?:string;output:string;method:"protected"|"approved"|"existing"|"artwork"|"reconstructed";attempts:number}[];
  inspection?:Asset;
  /** The exact held assessment an operator requested be retouched once. */
  retouch?:Asset;
  /** A new internal edition references the prior assessment and never resets its attempt counts. */
  reshoot?:{version:2;parent:string;inspection:Asset;attempts:number[]};
  printReview?:PriorPhotoReview;
  /** Historical editions only. Never issue new mixed photographic and illustrated studies. */
  selection?:number[];
  corrections?:{index:number;note:string}[];
  retry?:number;
};
export class RejectedPhoto extends Error {}
export const shootSchema={
  type:"object",additionalProperties:false,required:["lighting","palette","setting","lens","shots"],
  properties:{
    lighting:{type:"string"},palette:{type:"string"},setting:{type:"string"},lens:{type:"string"},
    shots:{type:"array",items:{type:"object",additionalProperties:false,
      required:["index","application","lead","composition"],
      properties:{index:{type:"integer"},application:{type:"integer",enum:[0,1,2]},lead:{type:"string"},composition:{type:"string"}}}}
  }
};
type Visual={medium:string;purpose:string};
export function needsPlate(m:Visual){
  // Treat ambiguous media, including a generic "hero image", as photography.
  return /\b(?:photo\w*|camera|packshot|still life|shoot|photoreal\w*)\b/iu.test(m.medium+" "+m.purpose)||
    !/\b(?:illustration|diagram|drawing|sketch|pattern|typographic|graphic|texture swatch)\b/iu.test(m.medium);
}
function check(ok:unknown,reason="invalid_shoot"):asserts ok{
  if(!ok)throw Error(reason);
}
function record(v:unknown):v is Record<string,unknown>{
  return !!v&&typeof v==="object"&&!Array.isArray(v);
}
function direction(v:unknown,max=240){
  check(typeof v==="string"&&v.trim().length&&v.length<=max&&!/[\p{Cc}\p{Cf}<>]/u.test(v)&&!privateStudioCopy(v));
  return v.trim();
}
export function checkedShoot(value:unknown,order:number[],media:readonly Visual[],evidence?:PhotoEvidence):Shoot|undefined{
  const selected=order.filter(i=>needsPlate(media[i]));
  if(!selected.length){
    check(value==null||record(value)&&Array.isArray(value.shots)&&value.shots.length===0);
    return;
  }
  check(evidence&&record(value)&&Array.isArray(value.shots)&&value.shots.length===selected.length);
  const {lighting,palette,setting,lens}=value;
  const setup={lighting:direction(lighting),palette:direction(palette),setting:direction(setting),lens:direction(lens)};
  const shots=value.shots.map((item,i)=>{
    check(record(item)&&item.index===selected[i]&&typeof item.application==="number"&&[0,1,2].includes(item.application));
    const lead=direction(item.lead,160),composition=direction(item.composition,400);
    check(evidence.range.heroes.includes(lead),"unapproved_photo_lead");
    for(const text of [...Object.values(setup),composition,media[selected[i]].medium,media[selected[i]].purpose]){
      check(!copyConflicts(text,evidence),"conflicting_photo_brief");
    }
    return {index:selected[i],application:item.application,lead,composition};
  });
  check(new Set(shots.map(s=>s.composition.normalize("NFKC").toLowerCase())).size===shots.length,"duplicate_shot");
  const leads=new Map<number,string>();
  for(const shot of shots){
    check(!leads.has(shot.application)||leads.get(shot.application)===shot.lead,"conflicting_photo_lead");
    leads.set(shot.application,shot.lead);
  }
  return {...setup,shots};
}

// Bind all downstream work to the approved revision including a changed
// application, even when an editor happens to choose the same lead again.
export function photoBinding(b:StudioBrief,s:StudioState,edit:Pick<CaseDirection,"mediaOrder"|"applicationOrder"|"shoot"|"editorial"|"storyboard">){
  const board=s.boards.find(x=>x.id===s.selectedBoardId);
  const same=(x:{lock:StudioState["lock"];boardId:string;boardDigest:string})=>
    digestOf(b.lock)===digestOf(x.lock)&&x.boardId===board?.id&&x.boardDigest===board?.asset.digest;
  check(board&&digestOf(board.lock)===digestOf(b.lock)&&digestOf(s.lock)===digestOf(b.lock)&&
    s.plan&&same(s.plan)&&s.approvalRevision&&!s.changes.length&&s.applications?.length===3&&
    s.applications.every(a=>same(a)&&!a.reviewConflict)&&new Set(s.applications.map(a=>a.asset.digest)).size===3,
    "stale_photo_approval");
  check(edit.applicationOrder.length===3&&new Set(edit.applicationOrder).size===3&&
    edit.applicationOrder.every(i=>[0,1,2].includes(i))&&new Set(edit.mediaOrder).size===edit.mediaOrder.length&&
    (edit.editorial?!edit.shoot&&edit.mediaOrder.length===5&&edit.mediaOrder.every((i,k)=>i===k):
      edit.mediaOrder.every(i=>Number.isInteger(i)&&s.plan!.media[i])),"invalid_case_sequence");
  for(const shot of edit.shoot?.shots??[]){
    const existing=s.plan.media[shot.index]?.existing;
    check(!existing||existing.digest===s.applications[shot.application]?.asset.digest,"unapproved_existing_photo");
  }
  return digestOf({version:1,lock:b.lock,approved:s.approvalRevision,board:board.asset,...(board.direction?{boardDirection:board.direction}:{}),logo:b.logo,
    references:b.references??[],applications:s.applications,core:b.core,context:b.approvedContext,identity:b.identity,
    // Older receipts only bound the customer-facing sentence. New rules may
    // change a use or forbid a motif without changing that sentence.
    ...(b.developedCore?.graphics!==undefined||b.developedCore?.elements.includes("none")?{coreRules:b.developedCore}:{}),
    evidence:b.photoEvidence,plan:s.plan,applicationOrder:edit.applicationOrder,mediaOrder:edit.mediaOrder,shoot:edit.shoot,
    ...(!edit.editorial&&b.planning?.brandMemory?.length?{brandMemory:b.planning.brandMemory}:{}),
    ...(edit.storyboard?{storyboard:edit.storyboard}:{}),
    ...(edit.storyboard?.design&&b.designEvidence?{designEvidence:b.designEvidence}:{}),
    ...(edit.editorial?{editorial:edit.editorial,planning:b.planning}:{})});
}
export function sourceOf(s:StudioState,edition:CaseDirection,index:number):Asset|undefined{
  const shot=edition.editorial?.shots[index]??edition.shoot?.shots.find(x=>x.index===index);
  return shot&&s.applications?.[shot.application]?.asset;
}
export function checkFrames(s:StudioState,edition:CaseDirection,photos:Photography,media:Asset[]){
  if(photos.printReview)check(edition.editorial&&photos.reshoot&&photos.inspection&&!photos.selection&&
    /^[a-f0-9]{64}$/.test(photos.printReview.request),"invalid_print_review");
  check(photos.binding===edition.binding&&photos.frames.length===media.length&&
    media.length<=edition.mediaOrder.length,"stale_photography");
  for(const [i,f] of photos.frames.entries()){
    const index=edition.mediaOrder[i],source=sourceOf(s,edition,index);
    check(f.index===index&&f.output===media[i].digest&&f.source===source?.digest,"stale_photo_frame");
    if(edition.editorial){
      check(source&&f.method==="reconstructed"&&(f.attempts===1||f.attempts===2||
        !!photos.retouch&&f.attempts===3||!!photos.reshoot&&(f.attempts===3||f.attempts===4))&&
        !s.applications?.some(a=>a.asset.digest===f.output),"invalid_editorial_frame");
    }else if(source){
      check(f.method==="protected"||f.method==="approved"&&source.digest===f.output,"unprotected_photo");
    }else check(f.method==="artwork"||f.method==="existing","invalid_photo_frame");
  }
  check(photos.retry===undefined||photos.retry===edition.mediaOrder[media.length],"invalid_photo_retry");
  if(edition.editorial)check(photos.retry===undefined&&new Set(media.map(m=>m.digest)).size===media.length,"duplicate_photo");
  else check(!photos.inspection&&!photos.corrections&&!photos.retouch&&!photos.selection&&!photos.reshoot,"unexpected_editorial_review");
}
