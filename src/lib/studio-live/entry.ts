import type {Screen,Choice} from "./contract";

/** Selects the click action only; reading a paused screen never dispatches work. */
export function operationRecovery(screen:Pick<Screen,"stage"|"operationIssue"|"pendingReceipt"|"exhausted"|"repairOnly">):{label:string;event?:Choice}{
  return screen.stage==="paused"&&screen.operationIssue&&!screen.pendingReceipt&&!screen.exhausted&&!screen.repairOnly?
    {label:"Retry this step",event:{type:"retry"}}:{label:"Check saved version"};
}

// A browser proof identifies an entire local study, including its timestamps.
// Compare the actual primary artwork and choices separately. A match is only
// for navigation. Only the server can issue a run for a verified identity.
type Surface = {
  display:string; body:string; master?:string;
  colours:ReadonlyArray<{role:string;hex:string}>;
};
export function surfaceKey({display,body,master,colours}:Surface):string {
  if(!master||!/^[a-f0-9]{64}$/.test(master)||!display||!body||!colours.length||
    !colours.every(c=>c.role&&/^#[a-f\d]{6}$/i.test(c.hex)))return "";
  return JSON.stringify([master,display,body,colours.map(c=>[c.role,c.hex.toUpperCase()]).sort()]);
}
export type Entry = {name:string;proof?:string;surface?:string;identityRevision?:number};
export type ApprovedScreen = Screen & {masterDigest?:string;identityRevision?:number};
export function matchesEntry(current:ApprovedScreen,expected:Entry){
  if(!expected.name||current.name!==expected.name||
    (expected.identityRevision!==undefined&&current.identityRevision!==expected.identityRevision))return false;
  if(current.proof!==undefined&&expected.proof!==undefined)return current.proof===expected.proof;
  if(expected.proof===undefined)return true;
  if(!expected.surface)return false;
  return expected.surface===surfaceKey({master:current.masterDigest,colours:current.colours,
    display:current.fonts.find(f=>f.role==="display")?.family??"",
    body:current.fonts.find(f=>f.role==="body")?.family??""});
}
