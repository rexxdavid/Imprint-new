import type {StudioClientEvent, StudioState} from "./studio-flow";
export type Stage = StudioState["stage"] | "ready" | "research" | "paused";
export type Picture = {id:string; title:string; copy:string; image:string};
export type Screen = {
  version:string; revision:number; stage:Stage; name:string; core:string; logo?:string; proof?:string;
  colours:{name:string;role:string;hex:string}[]; fonts:{family:string;role:string}[];
  boards:Picture[]; selected?:string; applications:Picture[];
  buildPhase?:"research"|"assembly";
  delivery?:{pages:string[]; guide:string; kit:string; pdf:string; story:string};
};
export type Choice = StudioClientEvent | {type:"start"} | {type:"retry"};
export function readChoice(body:unknown): {revision:number;version:string;event:Choice}|null {
  if(!body || typeof body!=="object" || Array.isArray(body))return null;
  const {revision,version,event}=body as Record<string,unknown>;
  if(typeof revision!=="number"||!Number.isSafeInteger(revision)||revision<0||
     typeof version!=="string"||!/^[a-f0-9]{64}$/.test(version)||
     !event||typeof event!=="object"||Array.isArray(event))return null;
  const {type,boardId,applicationId,note}=event as Record<string,unknown>;
  if(type==="start"||type==="approve"||type==="retry")return {revision,version,event:{type}};
  if(type==="select"&&typeof boardId==="string"&&boardId.length<=128)return {revision,version,event:{type,boardId}};
  if(type==="request_change"&&typeof applicationId==="string"&&applicationId.length<=128&&
     typeof note==="string"&&note.trim()&&note.length<=2000){
    return {revision,version,event:{type,applicationId,note:note.trim()}};
  }
  return null;
}
export const processing=(stage:Stage)=>["research","planning","applications","changes","building","verifying"].includes(stage);
