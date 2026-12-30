// A client's selected proof is a request for human review. It is never read as
// an approved identity, a production handoff or an authorisation to spend.
import {matchesType,matchesColours} from "./protected-style";
import type {LogoProject} from "./logo-contract";
import {proofSvg} from "./production-formats";
import {lookupCatalogueFont} from "./font-catalogue";
import {sha256Hex} from "./digest";
import {customerProofCheck,reviewProduction,type ProofCheck} from "./production-recovery";
import {IDENTITY_LEDGER_GROUP,IdentityStoreError,type IdentityDb} from "./store";

const key="identity:v1:client-review";
const block=36000;
const maxBlocks=32;
export const maxSubmissionBytes=1_140_000;
const hex=/^#[0-9a-fA-F]{6}$/;
const digest=/^[0-9a-f]{64}$/;
function requireInput(ok:unknown):asserts ok{
  if(!ok)throw new IdentityStoreError("invalid_submission",400);
}

// Rebuild using the same numeric path compiler as the browser. Reject any
// attribute, element or formatting that the proof exporter cannot reproduce.
function vector(value:unknown){
  requireInput(typeof value==="string"&&value.length<=1_070_000);
  const size=value.match(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="([\d.]{1,16})" height="([\d.]{1,16})"/);
  requireInput(size);
  const paths:string[]=[];
  let ink="";
  for(const item of value.matchAll(/<path fill="(#[a-fA-F0-9]{6})" fill-rule="evenodd" d="([MLQCZ0-9. ]+)"\/>/g)){
    ink=item[1];
    paths.push(item[2]);
    requireInput(paths.length<=512);
  }
  let svg:string;
  try{svg=proofSvg({width:Number(size[1]),height:Number(size[2]),paths},ink);}
  catch{throw new IdentityStoreError("invalid_artwork",400);}
  requireInput(value===svg);
  return svg;
}
function font(family:unknown){
  requireInput(typeof family==="string"&&family.length<=80&&lookupCatalogueFont(family)?.family===family);
  return family;
}
function weight(n:unknown){
  requireInput(typeof n==="number"&&Number.isInteger(n)&&n>=100&&n<=1000);
  return n;
}
function colour(input:unknown,index:number){
  requireInput(input&&typeof input==="object");
  const {role,name,hex:code,proportion}=input as Record<string,unknown>;
  requireInput(typeof role==="string"&&role===["canvas","ink","accent","support"][index]&&
    typeof name==="string"&&/^[\p{L} -]{1,48}$/u.test(name)&&typeof code==="string"&&hex.test(code)&&
    typeof proportion==="number"&&Number.isInteger(proportion)&&proportion>=0&&proportion<=100);
  return {role,name,hex:code,proportion};
}
type Project=Pick<LogoProject,"sourceRevision"|"sessionId"|"brief"|"styleEvidence"|"scope"|"keptMaster">;
export function reviewSelection(project:Project,body:Record<string,unknown>){
  const {proof,sourceRevision,paper}=body;
  if(project.scope?.keepMark&&!body.mark)throw new IdentityStoreError("original_mark_required");
  if(project.keptMaster&&(body.logo!==project.keptMaster.svg||body.mark!==undefined))
    throw new IdentityStoreError("original_master_changed");
  if(sourceRevision!==project.sourceRevision||
    !matchesType(project.styleEvidence,{display:body.display,body:body.body,weight:body.weight,bodyWeight:body.bodyWeight})||
    (project.styleEvidence?.colourLock&&project.styleEvidence.colourLock!=="open"&&!project.styleEvidence.preservedColours))
    throw new IdentityStoreError("brief_changed");
  requireInput(Object.keys(body).every(k=>["revision","sourceRevision","proof","logo","mark","display","body","weight","bodyWeight","paper","colours"].includes(k)));
  requireInput(typeof proof==="string"&&digest.test(proof)&&typeof paper==="string"&&hex.test(paper));
  requireInput(Array.isArray(body.colours)&&body.colours.length>=2&&body.colours.length<=4);
  const colours=body.colours.map(colour);
  if(!matchesColours(project.styleEvidence,colours))throw new IdentityStoreError("brief_changed");
  requireInput(colours.reduce((sum,c)=>sum+c.proportion,0)===100);
  return {name:project.brief.name,sourceRevision:project.sourceRevision,proof,paper,colours,
    display:font(body.display),weight:weight(body.weight),body:font(body.body),bodyWeight:weight(body.bodyWeight??400),
    logo:vector(body.logo),...(body.mark!==undefined?{mark:vector(body.mark)}:{})};
}
export type ReviewSelection=ReturnType<typeof reviewSelection>;
type Summary={revision:number;proof?:string;hash?:string;parts?:number;proofCheck?:ProofCheck};
async function summary(db:IdentityDb,sessionId:string):Promise<Summary>{
  const [row]=await db.sql<{payload:Summary}>("select payload from discovery_assessment_groups where session_id=$1 and evidence_key=$2 and group_no=$3",
    [sessionId,key,IDENTITY_LEDGER_GROUP]);
  return row?.payload??{revision:0};
}
export async function reviewStatus(db:IdentityDb,sessionId:string){
  const {revision,proof,proofCheck}=await summary(db,sessionId);
  return {revision,proof,...(proofCheck?{proofCheck}:{})};
}
// Caller holds the session row lock throughout the transaction, including the
// source revision lookup. Only one draft exists, and replacing it is explicit.
export async function writeReview(db:IdentityDb,project:Project,body:Record<string,unknown>){
  const {sessionId}=project;
  const current=await summary(db,sessionId);
  if(current.revision!==body.revision)throw new IdentityStoreError("review_changed");
  const selection=reviewSelection(project,body);
  if(project.scope?.keepMark&&current.revision){
    const original=(await readReview(db,sessionId)).draft;
    if(original?.mark&&original.mark!==selection.mark)throw new IdentityStoreError("original_mark_changed");
  }
  const json=JSON.stringify(selection),bytes=Buffer.from(json);
  const parts=Math.ceil(bytes.length/block);
  if(parts>maxBlocks)throw new IdentityStoreError("submission_too_large",413);
  const proofCheck=customerProofCheck(reviewProduction(project,selection,current.revision+1));
  const next={revision:current.revision+1,proof:selection.proof,hash:sha256Hex(json),parts,...(proofCheck?{proofCheck}:{})};
  await db.sql("delete from discovery_assessment_groups where session_id=$1 and evidence_key like $2 and group_no=$3",
    [sessionId,key+":part:%",IDENTITY_LEDGER_GROUP]);
  const rows=Array.from({length:parts},(_,i)=>({k:key+":part:"+i,
    v:{data:bytes.subarray(i*block,(i+1)*block).toString("base64")}}));
  await db.sql(`insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload)
    select $1,k,$2,v from jsonb_to_recordset($3::jsonb) as input(k text,v jsonb)
    on conflict(session_id,evidence_key,group_no) do update set payload=excluded.payload`,
    [sessionId,IDENTITY_LEDGER_GROUP,JSON.stringify([...rows,{k:key,v:next}])]);
  return {revision:next.revision,proof:next.proof,...(proofCheck?{proofCheck}:{})};
}
export async function readReview(db:IdentityDb,sessionId:string){
  const {revision,hash,proof,parts}=await summary(db,sessionId);
  if(!revision)return {revision};
  if(!parts||!Number.isInteger(parts)||parts<1||parts>maxBlocks)throw new IdentityStoreError("review_incomplete");
  const rows=await db.sql<{evidence_key:string;payload:{data:string}}>(
    "select evidence_key,payload from discovery_assessment_groups where session_id=$1 and evidence_key like $2 and group_no=$3 limit 33",
    [sessionId,key+":part:%",IDENTITY_LEDGER_GROUP]);
  const data=new Map(rows.map(r=>[r.evidence_key,r.payload.data]));
  const json=Buffer.concat(Array.from({length:parts},(_,i)=>Buffer.from(data.get(key+":part:"+i)??"","base64"))).toString("utf8");
  if(hash!==sha256Hex(json))throw new IdentityStoreError("review_changed");
  const draft:ReviewSelection=JSON.parse(json);
  if(draft.proof!==proof)throw new IdentityStoreError("review_changed");
  return {revision,draft};
}
