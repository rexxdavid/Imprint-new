import {clientTesting} from "../client-testing";
import {validMarkUse} from "../studio-live/publication";
import {productionPaths} from "../studio-live/production-artwork";
import {privateAvaText} from "../ava-privacy";
import {restrictedUse} from "../ava-publication";
// A client's selected proof is a request for human review. It is never read as
// an approved identity, a production handoff or an authorisation to spend.
import {matchesType,matchesColours} from "./protected-style";
import type {LogoProject} from "./logo-contract";
import {proofSvg} from "./production-formats";
import {lookupCatalogueFont} from "./font-catalogue";
import {requireReviewFontCoverage} from "./font-coverage";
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
type Project=Pick<LogoProject,"sourceRevision"|"sessionId"|"brief"|"styleEvidence"|"scope"|"keptMaster"|"buying"|"launch"|"storyFacts"|"namingCulture">;
export function reviewSelection(project:Project,body:Record<string,unknown>){
  const {proof,sourceRevision,paper}=body;
  if(project.scope?.keepMark&&!body.mark)throw new IdentityStoreError("original_mark_required");
  if(project.keptMaster&&(body.logo!==project.keptMaster.svg||body.mark!==undefined))
    throw new IdentityStoreError("original_master_changed");
  if(sourceRevision!==project.sourceRevision||
    !matchesType(project.styleEvidence,{display:body.display,body:body.body,weight:body.weight,bodyWeight:body.bodyWeight})||
    (project.styleEvidence?.colourLock&&project.styleEvidence.colourLock!=="open"&&!project.styleEvidence.preservedColours))
    throw new IdentityStoreError("brief_changed");
  requireInput(Object.keys(body).every(k=>["revision","sourceRevision","proof","productionCount","logo","mark","markUse","display","body","weight","bodyWeight","paper","colours"].includes(k)));
  requireInput(typeof proof==="string"&&digest.test(proof)&&typeof paper==="string"&&hex.test(paper));
  requireInput(Array.isArray(body.colours)&&body.colours.length>=2&&body.colours.length<=4);
  const colours=body.colours.map(colour);
  if(!matchesColours(project.styleEvidence,colours))throw new IdentityStoreError("brief_changed");
  requireInput(colours.reduce((sum,c)=>sum+c.proportion,0)===100);
  // The preview quantity is an additional constraint, never authority to add
  // or omit a variant. Studio recomputes the file plan from the signed designs.
  const {productionCount}=body;
  requireInput(productionCount===undefined||typeof productionCount==="number"&&Number.isSafeInteger(productionCount)&&
    productionCount>7&&productionCount<=7+11*6*4&&(productionCount-7)%11===0);
  const logo=vector(body.logo),mark=body.mark===undefined?undefined:vector(body.mark);
  const {markUse}=body;
  requireInput(markUse===undefined||mark&&!project.scope?.keepMark&&validMarkUse(markUse));
  if(productionCount!==undefined){
    try{productionPaths({svg:logo,mark,colours,productionCount});}
    catch{throw new IdentityStoreError("invalid_submission",400);}
  }
  return {name:project.brief.name,sourceRevision:project.sourceRevision,proof,paper,colours,
    ...(productionCount===undefined?{}:{productionCount}),
    display:font(body.display),weight:weight(body.weight),body:font(body.body),bodyWeight:weight(body.bodyWeight??400),
    logo,...(mark!==undefined?{mark}:{}),...(markUse===undefined?{}:{markUse:markUse.trim()})};
}
export type ReviewSelection=ReturnType<typeof reviewSelection>;
export type ReviewReceipt={
  revision:number;proof?:string;proofCheck?:ProofCheck;
  status?:"queued"|"changes_requested"|"approved"|"test_proof"|"test_blocked";
  testing?:true;
  submittedAt?:string;nextUpdateAt?:string;feedback?:string;followUpAt?:string;superseded?:boolean;
};
type Summary=ReviewReceipt & {hash?:string;parts?:number;sourceRevision?:string;versioned?:boolean};
function receipt({revision,proof,proofCheck,status,submittedAt,nextUpdateAt,feedback,followUpAt}:Summary):ReviewReceipt{
  return {revision,proof,...(proofCheck?{proofCheck}:{}),...(status?{status}:{}),...(submittedAt?{submittedAt}:{}),
    ...(nextUpdateAt?{nextUpdateAt}:{}),...(feedback?{feedback}:{}),...(followUpAt?{followUpAt}:{})};
}
const versionKey=(revision:number)=>key+":registered:"+revision;
async function record(db:IdentityDb,sessionId:string,next:Summary,entries:{k:string;v:unknown}[]){
  // All routes already hold the matching session and Ava locks. Persist
  // versioned payload and status in one statement, including on a retry.
  await db.sql(`insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload)
    select $1,k,$2,v from jsonb_to_recordset($3::jsonb) as input(k text,v jsonb)
    on conflict(session_id,evidence_key,group_no) do update set payload=excluded.payload`,
    [sessionId,IDENTITY_LEDGER_GROUP,JSON.stringify([...entries,{k:key,v:next}])]);
  return receipt(next);
}
async function summary(db:IdentityDb,sessionId:string):Promise<Summary>{
  const [row]=await db.sql<{payload:Summary}>("select payload from discovery_assessment_groups where session_id=$1 and evidence_key=$2 and group_no=$3",
    [sessionId,key,IDENTITY_LEDGER_GROUP]);
  return row?.payload??{revision:0};
}
export async function reviewStatus(db:IdentityDb,sessionId:string,sourceRevision?:string):Promise<ReviewReceipt>{
  const current=await summary(db,sessionId);
  if(sourceRevision&&current.sourceRevision&&sourceRevision!==current.sourceRevision)return {revision:current.revision,superseded:true};
  return receipt(current);
}

// The session is locked before resolving the source. Identical retries
// return the original receipt and never allocate a new registration.
export async function writeReview(db:IdentityDb,project:Project,body:Record<string,unknown>){
  const {sessionId}=project;
  const current=await summary(db,sessionId);
  const selection=reviewSelection(project,body);
  const json=JSON.stringify(selection),hash=sha256Hex(json);
  if(current.hash===hash && (current.revision===body.revision || current.revision-1===body.revision)){
    if(current.status==="changes_requested" && current.revision===body.revision)
      throw new IdentityStoreError("new_proof_required");
    return receipt(current);
  }
  if(current.revision!==body.revision || current.status==="approved" || current.status==="test_proof")throw new IdentityStoreError("review_changed");
  // A caller cannot clear requested changes by relabelling identical artwork
  // with a different client-supplied digest.
  if(current.status==="changes_requested"&&current.hash===sha256Hex(JSON.stringify({...selection,proof:current.proof})))
    throw new IdentityStoreError("new_proof_required");
  if(project.scope?.keepMark&&current.revision){
    const original=(await readReview(db,sessionId)).draft;
    if(original?.mark&&original.mark!==selection.mark)throw new IdentityStoreError("original_mark_changed");
  }
  await requireReviewFontCoverage(project,selection);
  const bytes=Buffer.from(json);
  const parts=Math.ceil(bytes.length/block);
  if(parts>maxBlocks)throw new IdentityStoreError("submission_too_large",413);
  const proofCheck=customerProofCheck(reviewProduction(project,selection,current.revision+1));
  const now=Date.now(),revision=current.revision+1;
  // This schedules a real automatic status check in the open customer
  // view. It is not a prediction of how long a human inspection takes.
  const next:Summary={revision,proof:selection.proof,sourceRevision:selection.sourceRevision,hash,parts,versioned:true,
    status:"queued",submittedAt:new Date(now).toISOString(),nextUpdateAt:new Date(now+60_000).toISOString(),
    ...(proofCheck?{proofCheck}:{})};
  const rows=Array.from({length:parts},(_,i)=>({k:key+":part:"+revision+":"+i,
    v:{data:bytes.subarray(i*block,(i+1)*block).toString("base64")}}));
  return record(db,sessionId,next,[...rows,{k:versionKey(revision),v:next}]);
}

// Record an automated test outcome separately from any human decision.
export async function testProofReceipt(db:IdentityDb,project:Project,submission:ReviewReceipt){
  const current=await summary(db,project.sessionId);
  if(!clientTesting()||current.status!=="queued"||current.revision!==submission.revision||
    current.proof!==submission.proof||current.sourceRevision!==project.sourceRevision)
    throw new IdentityStoreError("review_changed");
  return record(db,project.sessionId,{...current,nextUpdateAt:undefined,
    status:current.proofCheck?.status==="blocked"?"test_blocked":"test_proof"},[]);
}

// Track C is a human decision on the exact selection. The public receipt
// excludes private review notes, reviewer identity, hashes and artwork.
export async function reviewDecision(db:IdentityDb,project:Project,body:Record<string,unknown>,approved:boolean){
  const current=await summary(db,project.sessionId);
  if(!current.revision || current.revision!==body.reviewRevision || current.proof!==body.proof ||
     current.status && current.status!=="queued" || current.sourceRevision && current.sourceRevision!==project.sourceRevision)
    throw new IdentityStoreError("review_changed");
  if(!current.sourceRevision && (await readReview(db,project.sessionId)).draft?.sourceRevision!==project.sourceRevision)
    throw new IdentityStoreError("brief_changed");
  const feedback=typeof body.feedback==="string"?body.feedback.trim():"";
  if(!approved && (body.action!=="changes" || !feedback || feedback.length>400 || privateAvaText(feedback) ||
      restrictedUse(feedback) || /[<>@]|https?:|www\.|[\p{Cc}\p{Cf}]/iu.test(feedback) ||
      typeof body.actor!=="string" || !body.actor.trim() || body.actor.length>100))
    throw new IdentityStoreError("invalid_feedback",400);
  const next:Summary={...current,status:approved?"approved":"changes_requested",nextUpdateAt:undefined,
    feedback:approved?undefined:feedback};
  return record(db,project.sessionId,next,[{k:key+":decision:"+current.revision,
    v:{...next,actor:body.actor,decidedAt:new Date().toISOString()}}]);
}

export async function followUpReview(db:IdentityDb,project:Project,body:Record<string,unknown>){
  const current=await summary(db,project.sessionId);
  if(current.status!=="queued" || current.revision!==body.revision || current.proof!==body.proof ||
     current.sourceRevision!==project.sourceRevision || !current.nextUpdateAt || Date.parse(current.nextUpdateAt)>Date.now())
    throw new IdentityStoreError("review_changed");
  if(current.followUpAt)return receipt(current);
  return record(db,project.sessionId,{...current,followUpAt:new Date().toISOString()},[]);
}
export async function readReview(db:IdentityDb,sessionId:string){
  const {revision,hash,proof,parts,versioned}=await summary(db,sessionId);
  const prefix=key+":part:"+(versioned?revision+":":"");
  if(!revision)return {revision};
  if(!parts||!Number.isInteger(parts)||parts<1||parts>maxBlocks)throw new IdentityStoreError("review_incomplete");
  const rows=await db.sql<{evidence_key:string;payload:{data:string}}>(
    "select evidence_key,payload from discovery_assessment_groups where session_id=$1 and evidence_key like $2 and group_no=$3 limit 33",
    [sessionId,prefix+"%",IDENTITY_LEDGER_GROUP]);
  const data=new Map(rows.map(r=>[r.evidence_key,r.payload.data]));
  const json=Buffer.concat(Array.from({length:parts},(_,i)=>Buffer.from(data.get(prefix+i)??"","base64"))).toString("utf8");
  if(hash!==sha256Hex(json))throw new IdentityStoreError("review_changed");
  const draft:ReviewSelection=JSON.parse(json);
  if(draft.proof!==proof)throw new IdentityStoreError("review_changed");
  return {revision,draft};
}
