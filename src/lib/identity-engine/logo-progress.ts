import type {CaseRecord} from "./logo-case";
import {isLogoTrio} from "./logo-trio";

// These two-hour permissions stay separate from the project database, study
// exports and URLs. Only the authenticated project can obtain its archive key.
export type LogoGrant={ticket?:string;completionTicket?:string};
const lifetime=2*60*60*1000;
type Unlock=()=>Promise<CryptoKey>;
type Kind="logo-work"|"pending-redraw";
const legacy=(kind:Kind,id:string)=>"imprint:"+kind+":v1:"+id;
const prefix=(kind:Kind,scope:string)=>"imprint:"+kind+":v2:"+scope+":";
const stores=["localStorage","sessionStorage"] as const;
type Envelope={iv:number[];bytes:number[]|string;until:number;closed?:boolean};
function remove(store:typeof stores[number],key:string){
  try{globalThis[store]?.removeItem(key);}catch{/* Storage can be disabled. */}
}
export function clearLogoGrant(id:string,scope="",kind:Kind="logo-work"){
  for(const store of stores)remove(store,prefix(kind,scope)+id);
  remove("sessionStorage",legacy(kind,id));
}
function lookup(kind:Kind,id:string,scope:string){
  const key=prefix(kind,scope)+id;
  for(const [store,name] of [["localStorage",key],["sessionStorage",key],["sessionStorage",legacy(kind,id)]] as const){
    try{
      const raw=globalThis[store]?.getItem(name);
      if(!raw)continue;
      const data:Envelope=JSON.parse(raw);
      if(!Number.isFinite(data.until)||data.until<=Date.now()){remove(store,name);continue;}
      return {data,store,name,old:name!==key};
    }catch{/* A damaged or blocked store must not hide a usable project. */}
  }
}

// Use the server's authenticated list, never a browser-supplied project ID.
// Only the most recent study can automatically reopen. Older studies remain
// reachable through the archive. Explicitly closing a study returns to the brief.
export function activeLogoStudy(scope:string,list:readonly {id:string}[]){
  const ids=new Set(list.map(r=>r.id));
  for(const store of stores){
    try{
      const db=globalThis[store];
      for(let i=db.length-1;i>=0;i--){
        const key=db.key(i);
        if(!key)continue;
        for(const kind of ["logo-work","pending-redraw"] as const){
          const start=prefix(kind,scope);
          if(key.startsWith(start)&&(!ids.has(key.slice(start.length))||JSON.parse(db.getItem(key)??"{}").until<=Date.now()))
            remove(store,key);
        }
      }
    }catch{/* Listing the archive must also work with no browser storage. */}
  }
  const id=list[0]?.id;
  if(!id)return;
  const saved=lookup("logo-work",id,scope)??lookup("pending-redraw",id,scope);
  if(saved&&!saved.data.closed)return id;
}
export function setLogoStudyOpen(id:string,scope:string,open:boolean){
  for(const kind of ["logo-work","pending-redraw"] as const){
    const found=lookup(kind,id,scope);
    if(!found)continue;
    try{globalThis[found.store].setItem(found.name,JSON.stringify({...found.data,closed:!open}));}
    catch{/* An unavailable browser store cannot prevent closing a study. */}
  }
}

function binding(record:CaseRecord,provider:string|undefined,scope:string,kind:Kind,until:number,old:boolean) {
  const study=record.study!;
  const encoder=new TextEncoder();
  if(old){
    const id=legacy(kind,record.id);
    // Support the original per-tab grants for the remainder of their lifetime.
    return encoder.encode(JSON.stringify(kind==="pending-redraw"?[id,record.source?.sourceRevision,record.created]:
      [id,record.created,record.source?.sourceRevision,provider,until,study.costUSD,study.references?.map(r=>r.digest),
        study.directions.map(d=>[d.title,d.idea,d.construction,d.strategy?.feature])]));
  }
  // PostgreSQL JSONB can reorder object keys. Bind the whole study and brief,
  // while allowing the drawings, journal and saved revision to advance.
  return encoder.encode(JSON.stringify([prefix(kind,scope)+record.id,record.created,record.source?.sourceRevision,
    provider,until,record.brief,study],(_,value)=>value&&typeof value==="object"&&!Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]])):value));
}
export async function saveLogoWork(kind:Kind,record:CaseRecord,provider:string|undefined,scope:string,
  value:object,unlock:Unlock,until=Date.now()+lifetime){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const bytes=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:binding(record,provider,scope,kind,until,false)},
    await unlock(),new TextEncoder().encode(JSON.stringify(value)));
  // Keep long sealed grants compact on storage-constrained mobile browsers.
  let binary="";
  const encrypted=new Uint8Array(bytes);
  for(let i=0;i<encrypted.length;i+=8192)binary+=String.fromCharCode(...encrypted.subarray(i,i+8192));
  const raw=JSON.stringify({iv:[...iv],bytes:btoa(binary),until});
  const name=prefix(kind,scope)+record.id;
  if(!scope)sessionStorage.setItem(name,raw);
  else {
    try{
      localStorage.setItem(name,raw);
      remove("sessionStorage",name);
    }catch{
      remove("localStorage",name);
      sessionStorage.setItem(name,raw);
    }
  }
  remove("sessionStorage",legacy(kind,record.id));
}
export async function readLogoWork<T extends object>(kind:Kind,record:CaseRecord,provider:string|undefined,scope:string,unlock:Unlock){
  const row=lookup(kind,record.id,scope);
  if(!row)return;
  const {iv,bytes,until}=row.data;
  const key=await unlock();
  const ciphertext=typeof bytes==="string"?Uint8Array.from(atob(bytes),c=>c.charCodeAt(0)):new Uint8Array(bytes);
  const text=await crypto.subtle.decrypt({name:"AES-GCM",iv:new Uint8Array(iv),
    additionalData:binding(record,provider,scope,kind,until,row.old)},key,ciphertext);
  if(until<=Date.now())return;
  const raw=new TextDecoder().decode(text);
  const value=(row.old&&kind==="logo-work"?
    (isLogoTrio(record.study!.directions)?{ticket:raw}:{completionTicket:raw}):JSON.parse(raw)) as T;
  if(row.old){
    try{await saveLogoWork(kind,record,provider,scope,value,async()=>key,until);}
    catch{/* The original tab still has its encrypted grant. */}
  }
  return value;
}
export async function saveLogoGrant(record:CaseRecord,provider:string|undefined,grant:LogoGrant,unlock:Unlock,scope=""){
  if(!record.study||!record.clientStudy||!record.source)return;
  const {ticket,completionTicket}=grant;
  if(!ticket&&!completionTicket){clearLogoGrant(record.id,scope);return;}
  await saveLogoWork("logo-work",record,provider,scope,{ticket,completionTicket},unlock);
}
export async function readLogoGrant(record:CaseRecord,revision:string,provider:string|undefined,unlock:Unlock,scope=""):Promise<LogoGrant>{
  if(!record.clientStudy || !record.study || !record.source || record.source.sourceRevision!==revision)return {};
  return await readLogoWork<LogoGrant>("logo-work",record,provider,scope,unlock)??{};
}
