import type {CaseRecord} from "./logo-case";
import {encodeCase,listCases,loadCase,type ClientArchive} from "./logo-case-store";

const path="/api/identity/logo/studies";
const unavailable="Couldn’t reach your saved studies. Check your connection and try again.";
const session="Reopen your original interview and check consent before saving.";
const conflict="A newer version or brief is saved. Download your changes and reopen the latest study.";
const importWarning="Some older studies could not be imported. Keep this browser’s data and reopen your interview to retry.";
type Receipt={id:string;name:string;updated:string;revision:number};
function valid(value:Receipt){
  return value && typeof value.id==="string" && typeof value.name==="string" && Number.isFinite(Date.parse(value.updated)) &&
    Number.isSafeInteger(value.revision) && value.revision>0;
}
async function request(client:ClientArchive,query="",body?:string) {
  const {archiveScope,token}=client;
  if(!/^[0-9a-f]{64}$/.test(archiveScope)||archiveScope===token)throw Error(session);
  const reply=await fetch(path+query,{
    method:body?"POST":"GET",mode:"same-origin",credentials:"same-origin",cache:"no-store",redirect:"error",
    headers:{"x-imprint-archive":archiveScope,...(token?{authorization:"Bearer "+token}:{}),
      ...(body?{"content-type":"application/json"}:{})},
    body,signal:AbortSignal.timeout(30000),
  }).catch(()=>{throw Error(unavailable);});
  const data=await reply.json().catch(()=>{throw Error(unavailable);});
  if([401,403].includes(reply.status)||data?.error==="archive_changed")throw Error(session);
  if(reply.status===409)throw Error(conflict);
  if(reply.status===413)throw Error("This study is too large to save. Keep a ZIP copy.");
  if(!reply.ok||reply.redirected||data?.archiveScope!==archiveScope)throw Error(unavailable);
  return data;
}
export async function saveFounderStudy(record:CaseRecord,client:ClientArchive,importing=false):Promise<Receipt>{
  if(!record.clientStudy||!record.source)throw Error(session);
  const expected=importing?0:record.revision-1;
  const {saved}=await request(client,"",`{"record":${encodeCase(record)},"expected":${expected},"importing":${importing}}`);
  if(!valid(saved)||saved.id!==record.id||saved.revision!==record.revision)throw Error(unavailable);
  return saved;
}
export async function loadFounderStudy(id:string,client:ClientArchive):Promise<{record:CaseRecord;saved:Receipt}>{
  const {record,saved}=await request(client,"?id="+encodeURIComponent(id));
  if(!valid(saved)||saved.id!==id||!record?.clientStudy||record.id!==id||record.revision!==saved.revision)throw Error(unavailable);
  return {record,saved};
}
export async function listFounderStudies(client:ClientArchive){
  const {list}=await request(client) as {list:Receipt[]};
  if(!Array.isArray(list)||!list.every(valid))throw Error(unavailable);
  let warning="";
  // The old, encrypted IndexedDB remains untouched, including on failure.
  // A fresh device needs neither a local archive nor a decryption key.
  try{
    const db=globalThis.indexedDB;
    if(!db || (db.databases && !(await db.databases()).some(x=>x.name==="imprint-logo-client-v1-"+client.archiveScope)))
      return {list,warning};
    for(const item of await listCases(client)){
      if(list.some(remote=>remote.id===item.id))continue;
      try{
        const record=await loadCase(item.id,client);
        if(record.id!==item.id)throw Error(importWarning);
        list.push(await saveFounderStudy(record,client,true));
      }catch{warning=importWarning;}
    }
  }catch{warning=importWarning;}
  return {list:list.sort((a,b)=>b.updated.localeCompare(a.updated)),warning};
}
