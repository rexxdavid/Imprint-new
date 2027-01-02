import {keys,referenceLink,type IntakeDraft,type Key,type Material} from "./client-intake";
import {privateAvaText} from "../src/lib/ava-privacy";

const storageKey="imprint:public-intake:v1";
export {storageKey as intakeDraftKey};
const maxBytes=1_000_000;
const maxFiles=3;
const maxEncoded=4*Math.ceil(maxBytes/3);
const fileTypes=["image/jpeg","image/png","image/webp","application/pdf"];
const lengths={name:48,logo:145,colours:119,typography:90,other:145};
type Entry<T>=Omit<Material,"uploads">&{uploads:T[]};
type Draft<T>={
  items:Partial<Record<Key,Entry<T>>>;
  ready:boolean;
  reviewing?:boolean;
  pending?:{kind:Key;material:Entry<T>};
  sessionId?:string;
};
export type PublicIntakeDraft={items:IntakeDraft;ready:boolean;reviewing?:boolean;pending?:{kind:Key;material:Material};sessionId?:string};
type StoredFile={name:string;type:string;lastModified:number;data:string};

function check(ok:unknown):asserts ok {
  if(!ok)throw Error("Invalid intake draft");
}
function record(value:unknown):asserts value is Record<string,unknown> {
  check(value && typeof value==="object" && !Array.isArray(value));
}
function text(value:unknown,max:number):asserts value is string {
  check(typeof value==="string" && value.length<=max && !/[\p{Cc}]/u.test(value) && !privateAvaText(value));
}
function kind(value:unknown):asserts value is Key {
  check(typeof value==="string" && keys.includes(value as Key));
}

// Project the same narrow shape in both directions. Never spread arbitrary
// fields from an interview, browser storage or form into the other side.
function project<T>(raw:unknown,file:(source:unknown)=>T):Draft<T> {
  record(raw);
  record(raw.items);
  check(typeof raw.ready==="boolean");
  const result:Draft<T>={items:{},ready:raw.ready};
  function material(key:Key,source:unknown,pending=false):Entry<T> {
    record(source);
    const {value,disposition,preserve,uploads,inspiration}=source;
    let {reference}=source;
    // Editing a link briefly makes it invalid. Keep the saved folder and
    // the other sheet fields, but never cache a partial or private URL.
    if(pending && key==="other" && typeof reference==="string" &&
        (!referenceLink(reference.trim()) || privateAvaText(reference)))reference="";
    text(value,lengths[key]);text(preserve,140);text(reference,300);
    check(disposition==="keep" || disposition==="refine" || disposition==="replace" || disposition==="undecided");
    check(typeof inspiration==="boolean" && (!inspiration || key==="other"));
    check(!reference || (key==="other" && referenceLink(reference.trim())));
    check(key!=="colours" || !value || /^#[\da-f]{6}( #[\da-f]{6}){0,14}$/i.test(value));
    check(Array.isArray(uploads) && uploads.length<=maxFiles && (!uploads.length || key==="logo" || key==="other"));
    return {value,disposition,preserve,uploads:uploads.map(file),reference,inspiration};
  }
  for (const [key,source] of Object.entries(raw.items)) {
    kind(key);
    result.items[key]=material(key,source);
  }
  const saved=keys.reduce((count,key)=>count+(result.items[key]?.uploads.length??0),0);
  if(raw.reviewing===true && !raw.ready && keys.some(key=>result.items[key]))result.reviewing=true;
  check(saved<=maxFiles);
  if(raw.pending!==undefined) {
    record(raw.pending);
    kind(raw.pending.kind);
    result.pending={kind:raw.pending.kind,material:material(raw.pending.kind,raw.pending.material,true)};
    check(saved-(result.items[raw.pending.kind]?.uploads.length??0)+result.pending.material.uploads.length<=maxFiles);
  }
  if(raw.sessionId!==undefined) {
    check(typeof raw.sessionId==="string" && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(raw.sessionId));
    result.sessionId=raw.sessionId;
  }
  return result;
}

function metadata(source:unknown) {
  record(source);
  const {name,type,lastModified}=source;
  text(name,255);
  check(name.trim() && !/[\\/]/.test(name) && typeof type==="string" && fileTypes.includes(type));
  check(typeof lastModified==="number" && Number.isSafeInteger(lastModified));
  return {name,type,lastModified};
}

// A pending edit can refer to the same File already in the folder. Store
// its bytes once and avoid reading it again on every subsequent keystroke.
let encoded=new WeakMap<File,StoredFile>();
async function encode(file:File):Promise<StoredFile> {
  // Phone cameras often use long timestamps that look like phone numbers.
  // Keep the attachment without retaining a potentially private filename.
  const info=metadata(privateAvaText(file.name)
    ?{name:"Brand material."+file.type.split("/")[1],type:file.type,lastModified:file.lastModified}:file);
  check(file.size>0 && file.size<=maxBytes);
  const bytes=new Uint8Array(await file.arrayBuffer());
  check(bytes.length===file.size);
  let binary="";
  for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
  return {...info,data:btoa(binary)};
}
function decode(value:unknown) {
  record(value);
  const info=metadata(value);
  const data=value.data;
  check(typeof data==="string" && data.length>0 && data.length<=maxEncoded);
  const binary=atob(data);
  check(binary.length>0 && binary.length<=maxBytes && btoa(binary)===data);
  const bytes=Uint8Array.from(binary,character=>character.charCodeAt(0));
  const file=new File([bytes],info.name,{type:info.type,lastModified:info.lastModified});
  encoded.set(file,{...info,data});
  return file;
}

let revision=0;
let blocked=false;
export function discardDraft():void {
  revision++;
  encoded=new WeakMap();
  blocked=true;
  try {sessionStorage.removeItem(storageKey);blocked=false;}catch{/* Storage is optional. */}
}

export async function saveDraft(draft:PublicIntakeDraft):Promise<boolean> {
  const ticket=++revision;
  try {
    const files:File[]=[];
    const value=project(draft,file=>{
      check(file instanceof File);
      let index=files.indexOf(file);
      if(index<0)index=files.push(file)-1;
      check(index<maxFiles);
      return index;
    });
    // Remove the previous version before an async file read. Refreshing,
    // deleting or losing storage space must never bring back a removed item.
    sessionStorage.removeItem(storageKey);
    const records=files.map(file=>encoded.get(file));
    if(records.some(item=>!item)) {
      const loaded=await Promise.all(files.map((file,i)=>records[i]??encode(file)));
      if(ticket!==revision)return false;
      loaded.forEach((item,i)=>{encoded.set(files[i],item);records[i]=item;});
    }
    sessionStorage.setItem(storageKey,JSON.stringify({...value,files:records}));
    blocked=false;
    return true;
  } catch {
    if(ticket===revision)discardDraft();
    return false;
  }
}

export function readDraft():PublicIntakeDraft|undefined {
  if(blocked)return;
  try {
    const raw=sessionStorage.getItem(storageKey);
    if(raw===null)return;
    check(raw.length<=maxFiles*maxEncoded+32_768);
    const parsed:unknown=JSON.parse(raw);
    record(parsed);
    check(Array.isArray(parsed.files) && parsed.files.length<=maxFiles);
    const files=parsed.files.map(decode);
    return project(parsed,index=>{
      check(typeof index==="number" && Number.isInteger(index) && index>=0 && index<files.length);
      return files[index];
    });
  } catch {
    discardDraft();
    return;
  }
}
