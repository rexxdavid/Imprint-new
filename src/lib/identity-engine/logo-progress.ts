import type {CaseRecord} from "./logo-case";
import {isLogoTrio} from "./logo-trio";

// Work tickets do not belong in an export, the project database or a URL.
// Reopening a tab requires a fresh archive unlock and the same saved study.
export type LogoGrant={ticket?:string;completionTicket?:string};
const keyFor=(id:string)=>"imprint:logo-work:v1:"+id;
const lifetime=2*60*60*1000;
type Unlock=()=>Promise<CryptoKey>;
function binding(record:CaseRecord,provider:string|undefined,until:number){
  const study=record.study!;
  return new TextEncoder().encode(JSON.stringify([keyFor(record.id),record.created,
    record.source?.sourceRevision,provider,until,study.costUSD,study.references?.map(r=>r.digest),
    study.directions.map(d=>[d.title,d.idea,d.construction,d.strategy?.feature])]));
}
export function clearLogoGrant(id:string){
  try{sessionStorage.removeItem(keyFor(id));}catch{/* Tab storage unavailable. */}
}
export async function saveLogoGrant(record:CaseRecord,provider:string|undefined,grant:LogoGrant,unlock:Unlock){
  clearLogoGrant(record.id);
  if(!record.study || !record.clientStudy || !record.source)return;
  const complete=isLogoTrio(record.study.directions);
  const value=complete?grant.ticket:grant.completionTicket;
  if(!value)return;
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const until=Date.now()+lifetime;
  const bytes=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:binding(record,provider,until)},
    await unlock(),new TextEncoder().encode(value));
  sessionStorage.setItem(keyFor(record.id),JSON.stringify({iv:[...iv],bytes:[...new Uint8Array(bytes)],until}));
}
export async function readLogoGrant(record:CaseRecord,revision:string,provider:string|undefined,unlock:Unlock):Promise<LogoGrant>{
  if(!record.clientStudy || !record.study || !record.source || record.source.sourceRevision!==revision)return {};
  const raw=sessionStorage.getItem(keyFor(record.id));
  if(!raw)return {};
  const {iv,bytes,until}=JSON.parse(raw);
  if(!Number.isFinite(until)||until<=Date.now()){clearLogoGrant(record.id);return {};}
  const text=await crypto.subtle.decrypt({name:"AES-GCM",iv:new Uint8Array(iv),additionalData:binding(record,provider,until)},
    await unlock(),new Uint8Array(bytes));
  const value=new TextDecoder().decode(text);
  return isLogoTrio(record.study.directions)?{ticket:value}:{completionTicket:value};
}
