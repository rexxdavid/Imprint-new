import type {StudioClientEvent, StudioState} from "./studio-flow";
export type Stage = StudioState["stage"] | "ready" | "core" | "research" | "paused";
export type CoreLead = "colour"|"imagery"|"graphics"|"type"|"none";
export type CoreOption={id:CoreLead;title:string;detail:string;devices?:readonly string[]};
export type GraphicUse={device:string;role:string;variation:string;limit:string};
export type GuideRules={smallSizeUse:import("../identity-engine/render-proofs").SmallSizeUse;markUse?:string;graphics:GraphicUse[]};
export type CoreDesign={elements:CoreLead[];idea:string;graphics?:GraphicUse[]};

// The server selects a direction from the inspected identity. Recheck the
// complete selection after reload, including the individual graphic rules.
export function validCoreDesign(design:CoreDesign,options:readonly CoreOption[]){
  const {elements,graphics}=design;
  let idea=design.idea;
  if(typeof idea==="string"&&idea.length>240)idea=idea.slice(0,240).trim();
  if(typeof idea!=="string"||!idea.trim()||idea.length>240||!Array.isArray(elements)||
    elements.length<1||elements.length>3||new Set(elements).size!==elements.length||
    elements.some(id=>!options.some(o=>o.id===id))||(elements.includes("none")&&elements.length!==1))return false;
  if(!elements.includes("graphics"))return graphics===undefined||Array.isArray(graphics)&&!graphics.length;
  const approved=options.find(o=>o.id==="graphics")?.devices;
  // Prior receipts only recorded the category. They cannot add new artwork.
  if(!approved)return graphics===undefined;
  if(!Array.isArray(graphics)||!graphics.length||graphics.length>approved.length)return false;
  return graphics.every(g=>g&&typeof g==="object"&&Object.keys(g).length===4&&approved.includes(g.device)&&
    [g.role,g.variation,g.limit].every(s=>typeof s==="string"&&!!s.trim()&&s.length<=130))&&
    new Set(graphics.map(g=>g.device)).size===graphics.length;
}
export type Picture = {opening?:string;openingImage?:string;feeling?:string;id:string; title:string; copy:string; image:string};
// A reading view for the same verified page. Older deliveries without this
// metadata continue to show the full PDF artwork.
// An adaptive reading is bound to its reviewed page preview. V3 derives the
// native PDF and this preview from the same canonical document. `image`
// identifies source art for review, never a substitute for the composition.
// `full` distinguishes the main placement from incidental crops.
export type MobileSpread = {
  publication?:true; edition?:2|3; page?:string; full?:boolean;
  /** Digest of an unbranded action shown alongside its approved application. */
  companion?:string;
  title?:string; copy?:string; ground?:string;
} & (
  | {kind:"cover"|"application"|"media"|"feature"; image:string; title:string; copy:string}
  | {kind:"story"; copy:string; image?:string}
  | {kind:"core"; copy:string; image?:string; caption?:string}
  | {kind:"colour"|"type"; start:number; image?:string}
  | {kind:"logo"; image?:string}
  | {kind:"board"}
);
export type Screen = {
  testing?:true;
  namingCulture?:string;
  coreElements?:CoreLead[];
  coreApproval?:{approved:boolean;canChooseNone:boolean};
  repairHold?:string;
  operationIssue?:{code:string;message:string};
  version:string; revision:number; stage:Stage; name:string; core:string; logo?:string; proof?:string;
  colours:{name:string;role:string;hex:string;proportion?:number}[]; fonts:{family:string;role:string;weight?:number}[];
  boards:Picture[]; selected?:string; heldBoard?:string; applications:Picture[];
  notes?:Record<string,string>; pendingReceipt?:boolean;deliveryReview?:"blocked"|"pending";
  storyDraft?:string;
  reviewChecks?:string[]; reviewConflicts?:string[];
  exhausted?:boolean; repairOnly?:boolean;
  remainingCalls?:number; restored?:boolean; topUp?:number;
  campaign?:string; campaigns?:{id:string;title:string}[];
  buildPhase?:"research"|"assembly";
  delivery?:{guideRules?:GuideRules;pages:string[]; spreads?:MobileSpread[]; guide:string; kit:string; kitFileCount?:number; pdf:string; story:string};
};
export const isComposedEdition=(spread:Pick<MobileSpread,"edition">|undefined):spread is Pick<MobileSpread,"edition">&{edition:2|3}=>
  spread?.edition===2||spread?.edition===3;
// Optional reading assets never replace the actual PDF page with a board,
// an application proof or a photograph from another spread.
export function publicationReading(spread:MobileSpread,screen:Pick<Screen,"boards"|"applications"|"logo">,
  unavailable:ReadonlySet<string>,page?:string){
  if(spread.kind==="board")return;
  if(isComposedEdition(spread)){
    if(!spread.publication||!page||!/^[a-f0-9]{64}$/.test(page)||page!==spread.page||unavailable.has(page))return;
    return spread;
  }
  const photo=spread.image;
  if(photo&&(unavailable.has(photo)||screen.applications.some(a=>a.image===photo)||
      screen.boards.some(b=>b.image===photo)||photo===screen.logo))return;
  if(!photo&&["cover","application","feature","media"].includes(spread.kind))return;
  if((spread.kind==="logo"||spread.kind==="cover")&&(!screen.logo||unavailable.has(screen.logo)))return;
  return spread;
}

// Only words belonging to this page may accompany it. Do not substitute
// source descriptions, project-wide type samples or internal photo notes.
export function pageTranscript(spread:MobileSpread){
  if(!isComposedEdition(spread))return;
  const title=spread.title?.trim();
  const body=spread.copy?.trim();
  const caption=spread.kind==="core"?spread.caption?.trim():undefined;
  if(!title&&!body&&!caption)return;
  return {title,body,caption:caption!==title&&caption!==body?caption:undefined};
}
export type NoteEvent={type:"keep_note";applicationId:string;image:string;note:string};
export type Choice = (StudioClientEvent & {story?:string}) | NoteEvent | {type:"start"} | {type:"retry"} |
  {type:"approve_core";choice:"proposed"|"none"};
export function readChoice(body:unknown): {revision:number;version:string;event:Choice}|null {
  if(!body || typeof body!=="object" || Array.isArray(body))return null;
  const {revision,version,event}=body as Record<string,unknown>;
  if(typeof revision!=="number"||!Number.isSafeInteger(revision)||revision<0||
     typeof version!=="string"||!/^[a-f0-9]{64}$/.test(version)||
     !event||typeof event!=="object"||Array.isArray(event))return null;
  const {type,boardId,applicationId,note}=event as Record<string,unknown>;
  if(type==="approve_core"){
    const choice=(event as Record<string,unknown>).choice;
    return Object.keys(event).length===2&&(choice==="proposed"||choice==="none")?
      {revision,version,event:{type,choice}}:null;
  }
  if(type==="keep_note"&&typeof applicationId==="string"&&applicationId.length<=128&&typeof note==="string"&&note.length<=2000){
    const image=(event as Record<string,unknown>).image;
    if(typeof image==="string"&&/^[a-f0-9]{64}$/.test(image))return {revision,version,event:{type,applicationId,image,note:note.trim()}};
  }
  if(type==="approve"){
    const {inspected,story}=event as Record<string,unknown>;
    if(story!==undefined&&typeof story!=="string")return null;
    return {revision,version,event:{type,...(inspected===true?{inspected:true as const}:{}),
      ...(story!==undefined?{story}:{})}};
  }
  if(type==="start"){
    // An old picker or a forged request must never override the director.
    return Object.keys(event).length===1?{revision,version,event:{type}}:null;
  }
  if(type==="retry")return {revision,version,event:{type}};
  if(type==="select"&&typeof boardId==="string"&&boardId.length<=128)return {revision,version,event:{type,boardId}};
  if(type==="request_change"&&typeof applicationId==="string"&&applicationId.length<=128&&
     typeof note==="string"&&note.trim()&&note.length<=2000){
    return {revision,version,event:{type,applicationId,note:note.trim()}};
  }
  return null;
}
export const processing=(stage:Stage)=>["research","planning","applications","changes","building","verifying"].includes(stage);
