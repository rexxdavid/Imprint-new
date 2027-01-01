// Read-only, admin-only projection. The caller authenticates the admin. Both
// the report and each thumbnail independently check current founder consent.
// Archived studies contain untrusted browser data and never confer approval.
import sharp from "sharp";
import {sql,transaction} from "../db";
import {reportText,reportUrl} from "../report-safe";
import {assertStudioMaster} from "../studio-live/master";
import {digestOf,sha256Hex} from "./digest";
import {markSvg} from "./mark-art";
import type {CaseRecord} from "./logo-case";
import {reviewStatus} from "./review-submission";
import {createIdentityStore,IdentityStoreError} from "./store";
import type {CreativeResearchDossier,IdentityState} from "./types";

type ImageRef={id:string;label:string};
type Source={title:string;url:string;observation?:string};
type Direction={
  title:string;idea:string;construction:string;rationale:string;selected:boolean;images:ImageRef[];
  process:string[];source?:number;
};
type Study={
  id:string;revision:number;updated:string;name:string;selected:string;
  queries:string[];findings:string[];sources:Source[];directions:Direction[];
  events:{at:string;action:string;detail:string}[];
};
type RecordRef={study_id:string;revision:number;digest:string;saved_at:Date};
const db={sql,transaction};
const list=<T>(items:T[]|undefined):T[]=>Array.isArray(items)?items:[];
const timestamp=(value:unknown)=>typeof value==="string"&&Number.isFinite(Date.parse(value))?new Date(value).toISOString():"";
function text(value:unknown,max=650){
  if(typeof value!=="string"||value.length>5000||/<\/?[a-z]|[a-z0-9_+\/-]{64,}/i.test(value))return "";
  const safe=reportText(value,max);
  return /\[(?:redacted|inline data omitted|encoded data omitted)\]/.test(safe)?"":safe.replace(/[\p{Cc}\p{Cf}\s]+/gu," ").trim();
}
function source(value:{title:string;url:string},observation?:string):Source[] {
  const url=reportUrl(value?.url);
  if(!url)return [];
  return [{url,title:text(value.title,180)||new URL(url).hostname,...(observation?{observation}:{})}];
}
async function consentEpoch(sessionId:string){
  const [owner]=await sql<{epoch:number}>(`select s.semantic_consent_revision as epoch from sessions s
    join discovery_assessment_groups a on a.session_id=s.id and a.evidence_key='ava:v1:state' and a.group_no=1
    where s.id=$1 and s.semantic_consent and a.payload->'consent_revision'=to_jsonb(s.semantic_consent_revision)
    for share of s,a`,[sessionId]);
  if(!owner)throw new IdentityStoreError("consent_required",403);
  return owner.epoch;
}
function current(state:IdentityState,sessionId:string,epoch:number){
  return (!state.context||state.context.session_id===sessionId)&&
    (!state.registration?.brief||state.registration.brief.epoch===epoch);
}
async function readStudy(sessionId:string,epoch:number,digest:string){
  const [row]=await sql<{payload:CaseRecord}>(`select payload from imprint_logo_studies
    where session_id=$1 and consent_revision=$2 and digest=$3`,[sessionId,epoch,digest]);
  if(row&&digestOf(row.payload)===digest)return row.payload;
}
const raster=/^data:image\/(?:png|jpe?g|webp);base64,/i;
function projectStudy(record:CaseRecord,ref:RecordRef):Study {
  const {choice,study}=record;
  const directions=list(study?.directions).map((d,i):Direction=>{
    const images:ImageRef[]=[],process:string[]=[];
    const note=(value:unknown)=>{const detail=text(value);if(detail)process.push(detail);};
    const add=(key:string,value:unknown,label:string)=>{
      if(typeof value==="string"&&raster.test(value))images.push({id:ref.digest+"-"+i+"-"+key,label});
    };
    note(d?.process?.source);note(d?.process?.extraction);note(d?.process?.application);
    note(d?.strategy?.why);note(d?.strategy?.feature);
    list(record.roughHistory).forEach((draft,v)=>{
      if(draft?.index===i)add("draft-"+v,draft.rough,"Initial sketches "+(v+1));
    });
    add("pending-0",record.drafts?.[i]?.rough,"Current sketches");
    const versions=list(record.book?.[i]);
    versions.forEach((sketch,v)=>{
      const review=sketch?.development,label="Version "+(v+1);
      add("rough-"+v,review?.rough,label+" · Roughs");
      add("master-"+v,review?.master,label+" · Ink drawing");
      add("image-"+v,sketch?.image,label+(choice?.index===i&&choice.version===v?" · Selected":""));
      note(review?.observation);note(review?.critique);note(sketch?.feedback);
    });
    list(record.marks?.[i]).forEach((mark,v)=>{
      if(!mark)return;
      const label="Standalone mark "+(v+1)+(record.core?.index===i&&record.core.mark===v?" · Selected":"");
      if(mark.component)add("component-"+v,mark.component.png,label);
      else{
        try{
          markSvg(mark.art,mark.ink);
          images.push({id:ref.digest+"-"+i+"-mark-"+v,label});
        }catch{/* A malformed browser drawing does not authorize arbitrary SVG. */}
      }
      note(mark.story);note(mark.construction);note(mark.reason);
    });
    const selected=choice?.index===i&&Number.isSafeInteger(choice.version)&&!!versions[choice.version];
    if(selected){
      note(record.typography?.rationale);
      note(record.palette?.rationale);
    }
    return {title:text(d?.title,140)||"Direction "+(i+1),idea:text(d?.idea),construction:text(d?.construction),
      rationale:text(d?.rationale),selected,images,process,
      ...(Number.isSafeInteger(d?.source)?{source:d.source}:{})};
  });
  const winner=directions.find(d=>d.selected);
  const events=list(record.events).map(e=>({at:timestamp(e?.at),action:text(e?.action,120),detail:text(e?.detail)})).filter(e=>e.action);
  const references=list(study?.references);
  const sources=list(study?.sources).flatMap((s,i)=>source(s,text(references.find(r=>r?.source===i+1)?.observation)));
  for(const symbols of list(record.symbolStudies))sources.push(...list(symbols?.sources).flatMap(s=>source(s)));
  return {id:sha256Hex(ref.study_id).slice(0,20),revision:ref.revision,updated:ref.saved_at.toISOString(),name:text(record.brief?.name,140),
    selected:winner&&choice?winner.title+" · Version "+(choice.version+1):"",
    queries:list(study?.queries).map(q=>text(q,250)).filter(Boolean),
    findings:[...list(study?.findings),...list(record.symbolStudies).flatMap(s=>list(s?.findings))].map(f=>text(f)).filter(Boolean),
    sources,directions,events};
}
const registeredArt=(state:IdentityState)=>[
  {kind:"primary",label:"Registered logo",svg:state.reconstruction?.svg},
  {kind:"icon",label:"Standalone mark",svg:state.approved_icon?.svg}
].flatMap(({kind,label,svg})=>{
  if(!svg)return [];
  try{assertStudioMaster(svg);}catch{return [];}
  return [{id:kind+"-"+sha256Hex(svg),label,svg}];
});

export async function identityReport(sessionId:string){
  return transaction(async()=>{
    const epoch=await consentEpoch(sessionId);
    const store=createIdentityStore(sessionId,db);
    const state=await store.readState();
    if(!current(state,sessionId,epoch))throw new IdentityStoreError("brief_changed");
    const keys=await store.listIdentityKeys();
    const versions=keys.flatMap(key=>{
      const match=/^identity:v1:snapshot:(approvals|colour|concepts|discovery|exceptions|explog|gate[1-4]|handoff|logo_approval|logo_master|logo_studies|prodval|proofs|recon|reconstruction|refinements|registration|registry|research|supervisor|typography):v(\d+)$/.exec(key);
      return match?[{kind:match[1],version:Number(match[2])}]:[];
    });
    const records=await sql<RecordRef>(`select study_id,revision,digest,saved_at from imprint_logo_studies
      where session_id=$1 and consent_revision=$2 order by saved_at desc,revision desc`,[sessionId,epoch]);
    const studies:Study[]=[],seen=new Set<string>();
    // One full row per study, read serially. Each latest row already carries
    // its versioned drawings and action history. Earlier revisions stay indexed.
    for(const ref of records){
      versions.push({kind:"logo_study_"+sha256Hex(ref.study_id).slice(0,8),version:ref.revision});
      if(seen.has(ref.study_id))continue;
      seen.add(ref.study_id);
      const row=await readStudy(sessionId,epoch,ref.digest);
      if(row)studies.push(projectStudy(row,ref));
    }
    const review=await reviewStatus(db,sessionId);
    const decisions=list(state.context?.approved_decisions).map(d=>({stage:text(d.stage),decision:text(d.decision),at:""}));
    for(const a of list(state.approvals?.customer))decisions.push({stage:text(a.kind),decision:"Founder approved",at:timestamp(a.at)});
    const typography=list(state.typography?.roles).map(r=>({
      role:text(r.role),family:text(r.face.family),weight:r.face.weights_used[0]}));
    const colours=list(state.colour?.roles).filter(c=>/^#[0-9a-f]{6}$/i.test(c.hex))
      .map(c=>({role:text(c.role),name:text(c.name),hex:c.hex}));
    const version=state.context?.research?.version;
    const research=state.research??(version?await store.getSnapshot<CreativeResearchDossier>("research",version):undefined);
    const sources=list(research?.research_truthfulness?.sources).flatMap(s=>source(s));
    const images:ImageRef[]=registeredArt(state).map(({id,label})=>({id,label}));
    const stale=state.stale_decisions?.length||state.context?.stale_decisions?.length;
    const status=stale?"needs_review":state.registration?.testProof?"test_proof":
      state.production_handoff?"handoff":text(review.status??state.reconstruction?.status,40)||(studies.length?"studies":"not_started");
    return {revision:state.revision,name:text(state.context?.approved_name?.value,140)||studies[0]?.name||"",
      status,versions,decisions,typography,colours,sources,studies,images};
  });
}
export type IdentityReport=Awaited<ReturnType<typeof identityReport>>;

export async function identityReportImage(sessionId:string,id:string):Promise<Uint8Array|undefined>{
  if(!/^(?:primary-|icon-)?[a-f0-9]{64}(?:-\d{1,5}-(?:rough|master|image|pending|draft|component|mark)-\d{1,5})?$/.test(id))return;
  return transaction(async()=>{
    const epoch=await consentEpoch(sessionId);
    let bytes:Buffer|undefined;
    if(id.startsWith("primary-")||id.startsWith("icon-")){
      const state=await createIdentityStore(sessionId,db).readState();
      if(!current(state,sessionId,epoch))return;
      const art=registeredArt(state).find(a=>a.id===id);
      if(art)bytes=Buffer.from(art.svg);
    }else{
      const [digest,direction,key,version]=id.split("-");
      const i=Number(direction),v=Number(version);
      const record=await readStudy(sessionId,epoch,digest);
      if(!record||!list(record.study?.directions)[i])return;
      const sketch=list(record.book?.[i])[v];
      const draft=list(record.roughHistory)[v];
      const mark=list(record.marks?.[i])[v];
      if(key==="mark"&&mark&&!mark.component){
        try{bytes=Buffer.from(markSvg(mark.art,mark.ink));}catch{return;}
      }else{
        const data=key==="component"?mark?.component?.png:key==="rough"?sketch?.development?.rough:key==="master"?sketch?.development?.master:
          key==="image"?sketch?.image:key==="draft"&&draft?.index===i?draft.rough:
          key==="pending"&&v===0?record.drafts?.[i]?.rough:undefined;
        if(typeof data!=="string"||!raster.test(data))return;
        bytes=Buffer.from(data.slice(data.indexOf(",")+1),"base64");
        if(!(bytes.subarray(0,8).equals(Buffer.from("89504e470d0a1a0a","hex"))||
          bytes.subarray(0,3).equals(Buffer.from("ffd8ff","hex"))||
          bytes.toString("ascii",0,4)==="RIFF"&&bytes.toString("ascii",8,12)==="WEBP"))return;
      }
    }
    if(!bytes)return;
    // Re-encode thumbnails from local bytes. Never serve a browser's original
    // image, raw SVG, metadata, or arbitrary paths and URLs from an archive.
    try{return new Uint8Array(await sharp(bytes,{limitInputPixels:32_000_000})
      .resize({width:1000,height:900,fit:"inside",withoutEnlargement:true}).png().toBuffer());}
    catch{return;}
  });
}
