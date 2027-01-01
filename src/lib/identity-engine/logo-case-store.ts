import type { CaseRecord } from "./logo-case";

// Store only an opaque study ID, the optimistic revision, random IVs and
// ciphertext. Even the list of brand names requires fresh authentication.
// Keeping the list separate prevents reading every PNG to open the archive.
export type ClientArchive = Readonly<{token:string;archiveScope:string}>;
type Archive = {database:string;key:CryptoKey};
type Summary = {id:string; name:string; updated:string};
type Row = {id:string; revision:number; iv:Uint8Array; encrypted:ArrayBuffer};
type Store = "index" | "records";
const adminDatabase = "imprint-logo-cases-v1";
const encoder = new TextEncoder();
const invalid = "Check the study ID, name, date and version before saving.";
const conflict = "A newer version of this study is saved. Download your work before reopening the latest version.";
const unavailable = "The browser archive is unavailable. Allow site storage and download your work before leaving.";
const locked = "This study could not be unlocked. Check the original admin installation and keep any local downloads.";
const sensitive = "Private credentials cannot be archived. Remove them before saving.";
const unlockFailure = "Could not unlock the archive. Check your connection and sign in to IMPRINT admin.";
const clientFailure = "Could not unlock your saved logos. Reopen the original interview and try again.";
const validId = (id:string)=>typeof id==="string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
const validHex = (value:unknown):value is string=>typeof value==="string" && /^[0-9a-f]{64}$/.test(value);

async function unlock(client?:ClientArchive):Promise<Archive> {
  if (globalThis.isSecureContext===false || !globalThis.crypto?.subtle) throw new Error(unavailable);
  const customer=client!==undefined;
  const scope=client?.archiveScope, token=client?.token;
  if (customer && (!validHex(scope) || typeof token!=="string")) throw new Error(clientFailure);
  try {
    // Never retain a key in storage, in state or across separate operations.
    // The server determines the project. A cookie change in another tab
    // must never open a different project's archive in this one.
    const url=customer ? "/api/identity/logo/client?archive=unlock" : "/api/identity/logo/test?archive=unlock";
    const reply=await fetch(url,{
      method:"GET",mode:"same-origin",credentials:"same-origin",cache:"no-store",
      ...(customer && token ? {headers:{Authorization:"Bearer "+token}} : {}),
      redirect:"error",signal:AbortSignal.timeout(10000),
    });
    if (!reply.ok || reply.redirected) throw new Error();
    const {key:value,archiveScope}=await reply.json();
    // Only the opaque scope forms part of an IndexedDB name, never a key
    // or a bearer credential, even if a malformed response reuses either.
    if (!validHex(value) || archiveScope!==scope || (customer && (scope===value || scope===token))) throw new Error();
    const database=customer ? "imprint-logo-client-v1-"+scope : adminDatabase;
    const bytes=new Uint8Array(32);
    for(let i=0;i<bytes.length;i++) bytes[i]=parseInt(value.slice(2*i,2*i+2),16);
    try {
      const key=await crypto.subtle.importKey("raw",bytes,"AES-GCM",false,["encrypt","decrypt"]);
      return {database,key};
    } finally { bytes.fill(0); }
  } catch { throw new Error(customer ? clientFailure : unlockFailure); }
}

export function encodeCase(record:CaseRecord) {
  return JSON.stringify(record,(key,value:unknown)=>{
    const field=key.replace(/[^a-z0-9]/gi,"").toLowerCase();
    if(value!==undefined && (field==="key" || field==="auth" || field==="archivescope" ||
      /(?:ticket|authorization|credentials?|cookie|apikey|privatekey|secret|password|token|sessionid|session|requestid)$/.test(field)))
      throw new Error(sensitive);
    if(typeof value==="string" && !value.startsWith("data:image/") &&
      /\b(?:bearer\s+\S+|sk-(?:or-v1-|proj-)?[\w-]{20,}|imprint_(?:admin|resume)=|(?:access[_-]?token|api[_-]?key|password)\s*[:=]|eyJ[\w-]{40,}\.[\w-]{43}\b)/i.test(value))
      throw new Error(sensitive);
    return value;
  });
}

function aad(database:string,store:Store,id:string,revision:number) {
  return encoder.encode([database,store,id,revision].join("/"));
}
async function seal({database,key}:Archive,store:Store,id:string,revision:number,text:string):Promise<Row> {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const encrypted=await crypto.subtle.encrypt(
    {name:"AES-GCM",iv,additionalData:aad(database,store,id,revision)},key,encoder.encode(text));
  return {id,revision,iv,encrypted};
}
async function unseal<T extends {id:string}>({database,key}:Archive,store:Store,row:Row):Promise<T> {
  try {
    const clear=await crypto.subtle.decrypt({
      name:"AES-GCM",iv:new Uint8Array(row.iv),additionalData:aad(database,store,row.id,row.revision),
    },key,row.encrypted);
    const result=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(clear));
    if(result.id!==row.id || result.revision!==row.revision) throw new Error();
    return result as T;
  } catch { throw new Error(database===adminDatabase ? locked : clientFailure); }
}

function storageError(error:unknown) {
  const name=error instanceof Error ? error.name : "";
  if(name==="QuotaExceededError")return new Error("Browser storage is full. Download this study now and free space before saving again.");
  if(name==="ConstraintError")return new Error(conflict);
  return new Error(unavailable);
}
async function openArchive(database:string):Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    let blocked=false;
    try {
      const request=indexedDB.open(database,1);
      request.onupgradeneeded=()=>{
        request.result.createObjectStore("index",{keyPath:"id"});
        request.result.createObjectStore("records",{keyPath:"id"});
      };
      request.onerror=()=>reject(storageError(request.error));
      request.onblocked=()=>{blocked=true;reject(new Error("Close other IMPRINT tabs after saving your work, then reopen the archive."));};
      request.onsuccess=()=>{
        const db=request.result;
        db.onversionchange=()=>db.close();
        if(blocked) db.close();
        else resolve(db);
      };
    } catch(error) { reject(storageError(error)); }
  });
}
function read<T>(db:IDBDatabase,store:Store,query:(table:IDBObjectStore)=>IDBRequest<T>):Promise<T> {
  return new Promise((resolve,reject)=>{
    try {
      const tx=db.transaction(store,"readonly");
      const request=query(tx.objectStore(store));
      tx.oncomplete=()=>resolve(request.result);
      tx.onabort=()=>reject(storageError(tx.error));
    } catch(error) { reject(storageError(error)); }
  });
}

export async function listCases(client?:ClientArchive):Promise<Summary[]> {
  const archive=await unlock(client);
  const db=await openArchive(archive.database);
  try {
    const rows=await read<Row[]>(db,"index",s=>s.getAll());
    const list=await Promise.all(rows.map(async row=>{
      try {
        const {id,name,updated}=await unseal<Summary>(archive,"index",row);
        return {id,name,updated};
      } catch {
        // A previous installation key or one damaged record must not hide
        // the rest. Opening this item explains why it cannot be read.
        return {id:row.id,name:"Locked study",updated:""};
      }
    }));
    return list.sort((a,b)=>b.updated.localeCompare(a.updated));
  } finally { db.close(); }
}

export async function loadCase(id:string,client?:ClientArchive):Promise<CaseRecord> {
  if(!validId(id))throw new Error(invalid);
  const archive=await unlock(client);
  const db=await openArchive(archive.database);
  try {
    const row=await read<Row|undefined>(db,"records",s=>s.get(id));
    if(!row)throw new Error("This study is missing. Check the original browser and device.");
    return await unseal<CaseRecord>(archive,"records",row);
  } finally { db.close(); }
}

export async function saveCase(record:CaseRecord,client?:ClientArchive):Promise<void> {
  // Snapshot before any awaits so concurrent edits cannot alter this version.
  const {id,revision,updated}=record;
  const name=record.brief?.name;
  if(!validId(id) || !Number.isSafeInteger(revision) || revision<1 || typeof name!=="string" ||
    typeof updated!=="string" || !Number.isFinite(Date.parse(updated)))throw new Error(invalid);
  const json=encodeCase(record);
  const archive=await unlock(client);
  const db=await openArchive(archive.database);
  try {
    if(revision>1){
      const last=await read<Row|undefined>(db,"index",s=>s.get(id));
      if(last?.revision!==revision-1)throw new Error(conflict);
      await unseal(archive,"index",last); // prevent silent re-keying of an unreadable study
    }
    const [preview,full]=await Promise.all([
      seal(archive,"index",id,revision,JSON.stringify({id,name,updated,revision})),
      seal(archive,"records",id,revision,json),
    ]);
    // All async encryption must finish BEFORE the IDB transaction opens.
    // Serialize the final comparison and both writes in a single transaction.
    await new Promise<void>((resolve,reject)=>{
      let stale=false;
      try {
        const tx=db.transaction(["index","records"],"readwrite");
        const index=tx.objectStore("index"), records=tx.objectStore("records");
        tx.onabort=()=>reject(stale ? new Error(conflict) : storageError(tx.error));
        tx.oncomplete=()=>resolve();
        const request=index.get(id);
        request.onsuccess=()=>{
          const current:Row|undefined=request.result;
          if((current ? current.revision : 0)!==revision-1){stale=true;tx.abort();return;}
          try {
            if(!current){index.add(preview);records.add(full);}
            else {index.put(preview);records.put(full);}
          } catch(error) { tx.abort(); reject(storageError(error)); }
        };
      } catch(error) { reject(storageError(error)); }
    });
  } finally { db.close(); }
}

export { caseZip } from "./logo-case-zip";
