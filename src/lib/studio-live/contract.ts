import type {StudioClientEvent, StudioState} from "./studio-flow";
export type Stage = StudioState["stage"] | "ready" | "research" | "paused";
export type CoreLead = "colour"|"imagery"|"graphics"|"type";
export type CoreOption={id:CoreLead;title:string;detail:string};
export type CoreDesign={elements:CoreLead[];idea:string};
export type Picture = {opening?:string;openingImage?:string;feeling?:string;id:string; title:string; copy:string; image:string};
// A reading view for the same verified page. Older deliveries without this
// metadata continue to show the full PDF artwork.
export type MobileSpread =
  | {kind:"cover"|"application"|"media"; image:string; title:string; copy:string}
  | {kind:"story"; copy:string}
  | {kind:"core"; copy:string; image?:string; caption?:string}
  | {kind:"colour"|"type"; start:number}
  | {kind:"board"|"logo"};
export type Screen = {
  namingCulture?:string;
  coreElements?:CoreLead[];
  version:string; revision:number; stage:Stage; name:string; core:string; logo?:string; proof?:string;
  colours:{name:string;role:string;hex:string}[]; fonts:{family:string;role:string}[];
  boards:Picture[]; selected?:string; applications:Picture[];
  notes?:Record<string,string>; pendingReceipt?:boolean;deliveryReview?:"blocked"|"pending";
  storyDraft?:string;
  reviewChecks?:string[]; reviewConflicts?:string[];
  exhausted?:boolean; repairOnly?:boolean;
  remainingCalls?:number; restored?:boolean; topUp?:number;
  campaign?:string; campaigns?:{id:string;title:string}[];
  buildPhase?:"research"|"assembly";
  delivery?:{pages:string[]; spreads?:MobileSpread[]; guide:string; kit:string; kitFileCount?:number; pdf:string; story:string};
};
export type NoteEvent={type:"keep_note";applicationId:string;image:string;note:string};
export type Choice = (StudioClientEvent & {story?:string}) | NoteEvent | {type:"start"} | {type:"retry"};
export function readChoice(body:unknown): {revision:number;version:string;event:Choice}|null {
  if(!body || typeof body!=="object" || Array.isArray(body))return null;
  const {revision,version,event}=body as Record<string,unknown>;
  if(typeof revision!=="number"||!Number.isSafeInteger(revision)||revision<0||
     typeof version!=="string"||!/^[a-f0-9]{64}$/.test(version)||
     !event||typeof event!=="object"||Array.isArray(event))return null;
  const {type,boardId,applicationId,note}=event as Record<string,unknown>;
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
