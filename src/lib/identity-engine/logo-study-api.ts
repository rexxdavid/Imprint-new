import {bounded,consented,Problem,snapshot} from "../ava-api";
import {sql,transaction} from "../db";
import {clientToken,isSameOriginRequest,json,sha256} from "../http";
import {digestOf} from "./digest";
import {identitySystemEnabled} from "./flag";
import {completeLogoSet} from "./client-logo-set";
import type {CaseRecord} from "./logo-case";
import {encodeCase} from "./logo-case-store";
import {loadClientLogoProject} from "./logo-project";
import {LogoError} from "./logo-engine";

const idPattern=/^[A-Za-z0-9_-]{1,128}$/;
const validRevision=(x:unknown):x is number=>typeof x==="number" && Number.isSafeInteger(x) && x>0 && x<2147483647;
const object=(x:unknown):x is Record<string,unknown>=>!!x && typeof x==="object" && !Array.isArray(x);
const bad=()=>new Problem("invalid_study",400);
const conflict=()=>new Problem("study_changed",409);
type Stamp={revision:number;saved_at:Date};
type Stored=Stamp & {digest:string;source_revision:string;consent_revision:number};
type Summary=Stamp & {id:string;name:string};
const summary=({id,revision,name,saved_at}:Summary)=>({id,revision,name,updated:saved_at.toISOString()});

// Archives are personal drafts only. Never consult them for approval,
// generation credentials, Track C authorization or a Studio allowance.
function checkedRecord(value:unknown):CaseRecord{
  if(!object(value)||value.schema!=="imprint-logo-study/1"||value.clientStudy!==true||
     typeof value.id!=="string"||!idPattern.test(value.id)||!validRevision(value.revision)||
     !object(value.source)||typeof value.source.sourceRevision!=="string"||!/^[a-f0-9]{64}$/.test(value.source.sourceRevision)||
     !object(value.brief)||typeof value.brief.name!=="string"||!value.brief.name.trim()||value.brief.name.length>140||
     !object(value.source.brief)||value.source.brief.name!==value.brief.name||
     !object(value.book)||!object(value.marks)||!Array.isArray(value.events)||!Array.isArray(value.evidence)||
     (value.study!==undefined && (!object(value.study)||!Array.isArray(value.study.directions)))||
     [value.created,value.updated].some(v=>typeof v!=="string"||!Number.isFinite(Date.parse(v))))throw bad();
  const record=value as CaseRecord;
  try {
    // Apply the same secret filter as the original encrypted archive even
    // when the browser client is bypassed. A reopened image must be local.
    encodeCase(record);
    JSON.stringify(value,(key,v)=>{
      if(["__proto__","constructor","prototype"].includes(key))throw bad();
      if(key==="file"&&typeof v==="string"&&/^data:application\/octet-stream;base64,[a-z0-9+/]+=*$/i.test(v))return v;
      if(typeof v==="string" && (/^data:/i.test(v) || ["image","rough","master","png"].includes(key)) &&
          !/^data:image\/(?:png|jpe?g|webp);base64,[a-z0-9+/]+=*$/i.test(v))throw bad();
      return v;
    });
  }catch{throw bad();}
  return record;
}

async function parse(request:Request){
  if(request.headers.get("content-type")?.split(";")[0].trim()!=="application/json")throw bad();
  const bytes=await bounded(request,48*1024*1024);
  let data:unknown;
  try{data=JSON.parse(bytes.toString("utf8"));}catch{throw bad();}
  if(!object(data)||Object.keys(data).some(k=>!["record","expected","importing"].includes(k))||
     typeof data.importing!=="boolean"||!(data.expected===0||validRevision(data.expected)))throw bad();
  const record=checkedRecord(data.record);
  // Keep unfinished drafts and historic imports readable, but never save
  // a founder selection against an incomplete set of new artwork.
  if(!data.importing && record.choice!=null){
    try{
      if(!completeLogoSet(record.study,record.book,record.choice))throw bad();
    }catch{throw bad();}
  }
  if(data.importing ? data.expected!==0 : data.expected!==record.revision-1)throw conflict();
  return {record,expected:data.expected,importing:data.importing,digest:digestOf(record)};
}

export async function handleLogoStudies(request:Request){
  if(!identitySystemEnabled())return json({error:"unavailable"},404);
  if(!isSameOriginRequest(request))return json({error:"same_origin_required"},403);
  const token=clientToken(request);
  if(!token)return json({error:"sign_in_required"},401);
  const scope=request.headers.get("x-imprint-archive");
  if(!scope||!/^[a-f0-9]{64}$/.test(scope))return json({error:"archive_changed"},409);
  try{
    const query=new URL(request.url).searchParams;
    const reading=request.method==="GET";
    if(!reading && (request.method!=="POST"||query.size))throw bad();
    const study=query.get("id"),revision=query.get("revision");
    if(query.size!==Number(study!==null)+Number(revision!==null) ||
       (study!==null&&!idPattern.test(study)) || (revision!==null&&(!study||!validRevision(Number(revision)))))throw bad();
    const incoming=reading?undefined:await parse(request);
    const view=await transaction(async()=>{
      const state=await snapshot(token,true);
      if(!consented(state))throw new Problem("consent_required",403);
      const session=state.owner.id,epoch=state.owner.semantic_consent_revision;
      if(sha256("imprint/client-logo/archive-scope/v1\0"+session)!==scope)throw new Problem("archive_changed",409);
      if(!incoming){
        if(!study){
          const list=await sql<Summary>(`select distinct on (study_id) study_id as id,revision,saved_at,
            payload#>>'{brief,name}' as name from imprint_logo_studies where session_id=$1
            order by study_id,revision desc`,[session]);
          return {list:list.map(summary).sort((a,b)=>b.updated.localeCompare(a.updated))};
        }
        const [row]=await sql<Stored & {payload:CaseRecord}>(`select payload,digest,revision,saved_at
          from imprint_logo_studies where session_id=$1 and study_id=$2 and ($3::int is null or revision=$3)
          order by revision desc limit 1`,[session,study,revision]);
        if(!row)throw new Problem("study_missing",404);
        if(digestOf(row.payload)!==row.digest)throw new Problem("study_unavailable",409);
        return {record:row.payload,saved:summary({...row,id:study,name:row.payload.brief.name})};
      }
      const {record,expected,importing,digest}=incoming;
      const source=record.source!.sourceRevision;
      const [prior]=await sql<Stored>(`select revision,digest,saved_at,source_revision,consent_revision
        from imprint_logo_studies where session_id=$1 and study_id=$2 order by revision desc limit 1`,[session,record.id]);
      const receipt=(row:Stamp)=>({saved:summary({...row,id:record.id,name:record.brief.name})});
      if(prior && prior.revision===record.revision && prior.digest===digest)return receipt(prior);
      if((prior?.revision??0)!==expected || (prior && (prior.source_revision!==source||prior.consent_revision!==epoch)))throw conflict();
      // Browser-only history may predate a corrected brief. Import such a
      // snapshot once, but it cannot be edited against the new brief.
      if(!importing){
        const project=await loadClientLogoProject(token);
        if(project.sourceRevision!==source||project.brief.name!==record.brief.name)throw new Problem("brief_changed",409);
      }
      const [created]=await sql<Stamp>(`insert into imprint_logo_studies
        (session_id,study_id,revision,source_revision,consent_revision,digest,payload)
        values($1,$2,$3,$4,$5,$6,$7::jsonb) on conflict do nothing returning revision,saved_at`,
        [session,record.id,record.revision,source,epoch,digest,JSON.stringify(record)]);
      if(!created)throw conflict();
      return receipt(created);
    });
    return json({...view,archiveScope:scope});
  }catch(error){
    if(error instanceof Problem||error instanceof LogoError)return json({error:error.code},error.status);
    return json({error:"archive_unavailable"},503);
  }
}
