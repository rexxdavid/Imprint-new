"use client";

import {distinct,isLogoTrio} from "../../src/lib/identity-engine/logo-trio";
import {completeLogoSet} from "../../src/lib/identity-engine/client-logo-set";
import {saveLogoGrant,readLogoGrant,clearLogoGrant,setLogoStudyOpen,readLogoWork,saveLogoWork,type LogoGrant} from "../../src/lib/identity-engine/logo-progress";
import {offerTopic,marketQueries} from "../../src/lib/identity-engine/logo-market";
import {logoColourPng} from "./LogoColourArt";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {revealLogoValidation} from "../../src/lib/logo-form-validation";
import { ImprintMark } from "../ImprintMark";
import { ImprintResearchStage } from "../naming/ImprintResearchMotion";
import type { LogoBrief, LogoProject, SketchConcept as Concept } from "../../src/lib/identity-engine/logo-contract";
import { logoInitials } from "../../src/lib/identity-engine/logo-contract";
import { clientSheetCopy, composeDevelopmentSheet } from "../../src/lib/identity-engine/logo-development-sheet";
import type { Development, Draft } from "../../src/lib/identity-engine/logo-case";
import { bytes, downloadFile, casePackage, filePart, markVersions, type Study, type Choice, type CaseRecord, type Change, type SketchBook, type Sketch } from "../../src/lib/identity-engine/logo-case";
import { useLogoCases } from "./useLogoCases";
import { LogoMark, CoreMark } from "./LogoMark";
import { ProofControls, useSketchProof } from "./SketchProof";
import { reduceInk, sampleSize, similarWideTrio } from "../../src/lib/identity-engine/logo-visual-review";
import { detectCrop, readWordmark } from "../../src/lib/identity-engine/logo-proof";
import type {LogoCrop} from "../../src/lib/identity-engine/logo-crop";
import { CaseJournal } from "./CaseJournal";
import s from "./paid-logo.module.css";
import clientStyle from "./client-logo.module.css";
import {ClientLogoBrief,type ClientAccess} from "./ClientLogoBrief";
import {logoResearchRequest} from "../../src/lib/identity-engine/client-logo-access";
import {StudioIdentityHeader as LogoHeader} from "../motion/StudioInk";
import LogoSelected from "./LogoSelected";
import LogoTypeTransition from "./LogoTypeTransition";
import StudyJourney from "./StudyJourney";
import ClientMark from "./ClientMark";
import WordmarkComparison from "./WordmarkComparison";

const sunburstModel="gpt-image-2.6-sunburst";
type Access = {
  authorized:boolean; ready:boolean; message:string; model:string;providerLabel?:string;providerScope?:string;
  heldCents?:number; remainingCents:number; studyCents:number; sketchCents:number;
};
type Research = LogoGrant & { message?:string; study:Study; remainingCents?:number };
type Stage = { index:number; message:string } | { index:-1; phase:"research" };
type Field = Exclude<keyof LogoBrief,"preference"|"format"|"secondary"|"initials">;
type Cost = {remainingCents?:number; heldCents?:number};
type SketchReply=Omit<Sketch,"at"> & Cost & Partial<Draft> & {continuation?:string};
type Recovery={research:Research;index:number;feedback?:string;id:string;rough?:SketchReply;ready?:boolean;caseId:string;
  retry?:boolean;retryOf?:string};

// Recovery stores only the encrypted lookup and grant. The images stay in
// the authenticated study. Reloading never issues a drawing or retry.
function forgetRedraw(id:string,client?:ClientAccess){
  clearLogoGrant(id,client?.archiveScope,"pending-redraw");
}
async function recoveryKey(client?:ClientAccess){
  const reply=await fetch((client?"/api/identity/logo/client":endpoint)+"?archive=unlock",{
    cache:"no-store",credentials:"same-origin",mode:"same-origin",redirect:"error",signal:AbortSignal.timeout(10000),
    headers:client?.token?{Authorization:"Bearer "+client.token}:undefined
  });
  if(!reply.ok||reply.redirected)throw Error("Couldn’t unlock your study.");
  const {key,archiveScope}=await reply.json();
  if(typeof key!=="string"||!/^[a-f0-9]{64}$/.test(key)||archiveScope!==client?.archiveScope||
      key===archiveScope||key===client?.token)throw Error("This study has changed.");
  const raw=Uint8Array.from(key.match(/../g)!,s=>parseInt(s,16));
  try{return await crypto.subtle.importKey("raw",raw,"AES-GCM",false,["encrypt","decrypt"]);}
  finally{raw.fill(0);}
}
type PendingDrawing=Pick<Recovery,"id"|"index"|"feedback"|"ready"|"retry"|"retryOf">&{
  signed?:string;draftAt?:string;versions:number;
};
async function saveRedraw(record:CaseRecord,pending:Recovery,client?:ClientAccess){
  const {id,index,feedback,rough,ready,retry,retryOf}=pending;
  const signed=rough?.continuation??pending.research.ticket;
  const data:PendingDrawing={id,index,feedback,signed,ready,retry,retryOf,
    draftAt:rough?record.drafts?.[index]?.at:undefined,versions:record.book[index]?.length??0};
  await saveLogoWork("pending-redraw",record,client?.providerScope,client?.archiveScope??"",data,()=>recoveryKey(client));
}
async function readRedraw(record:CaseRecord,client?:ClientAccess):Promise<Recovery|undefined>{
  if(!record.study||client&&client.project.sourceRevision!==record.source?.sourceRevision)return;
  const pending=await readLogoWork<PendingDrawing>("pending-redraw",record,client?.providerScope,client?.archiveScope??"",()=>recoveryKey(client));
  if(!pending)return;
  const {id,index,feedback,signed,ready,retry,retryOf,draftAt,versions}=pending;
  if(!signed||!record.study.directions[index]||(record.book[index]?.length??0)!==versions)return;
  const draft=record.drafts?.[index];
  if(draftAt&&(!draft||draft.at!==draftAt||draft.chosen==="neither"))return;
  return {caseId:record.id,research:{study:record.study,ticket:signed},id,index,feedback,ready,retry,retryOf,
    rough:draftAt&&draft?{...draft,image:"",model:"",continuation:signed}:undefined};
}
const endpoint = "/api/identity/logo/test";
const blank:LogoBrief = {name:"",meaning:"",business:"",audience:"",personality:"",
  positioning:"",use:"",research:"",avoid:"",format:"open",preference:"open"};
const example:LogoBrief = {
  ...blank, name:"Folio Press",
  business:"An independent London bookbinder producing short runs of photographic books.",
  audience:"Photographers publishing their first limited editions.",
  meaning:"A folio starts with one sheet folded in half. The fold is the moment a photograph becomes part of a book.",
  positioning:"Each edition is hand-sewn, even when there are only ten copies.",
  personality:"Understated, precise and tactile, with one unexpected detail.",
  use:"A small blind impression on a linen cover and a single-colour imprint on a title page.",
  research:"Consider the rhythm of sewing stations, the tension in a thread and the gap between two pages.",
  avoid:"Open-book silhouettes, pen nibs, stock crests and simulated embossed mockups.",
};
const dollars = (cents:number) => "$"+(cents/100).toFixed(2);
const cost = (value:number) => Number.isFinite(value) && value>=0
  ? value>0 && value<0.0001 ? "under $0.0001" : "$"+value.toFixed(4) : "unconfirmed";
const serial = (n:number) => String(n).padStart(2,"0");
function safeLink(value:string) {
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url : null;
  } catch { return null; }
}
function stageFor(index:number,total:number) {
  return { index, message:"Drawing logo "+(index+1)+" of "+total+"…" };
}
function messageFor(error:unknown) {
  return error instanceof Error ? error.message : "The request failed. Check your access before trying again.";
}
class RequestError extends Error {
  constructor(message:string, readonly status:number, readonly remainingCents?:number, readonly heldCents?:number,
    readonly code?:string) { super(message); }
}

async function request<T>(payload?:Record<string,unknown>, signal?:AbortSignal, client?:ClientAccess,checkSunburst=false):Promise<T> {
  const preview=payload?.action==="projectBrief";
  let response:Response;
  try {
    response = await fetch(client?"/api/identity/logo/client":!payload&&checkSunburst?endpoint+"?imageModel="+sunburstModel:endpoint,{
      method:payload ? "POST" : "GET", credentials:"same-origin", cache:"no-store",
      redirect:"error", signal,
      headers:payload ? {"content-type":"application/json",...(client?.token?{authorization:"Bearer "+client.token}:{})} : undefined,
      body:payload ? JSON.stringify(preview ? payload : {...payload,confirmed:true,...(client?{}:{enableForTest:true}),requestId:payload.requestId??crypto.randomUUID()}) : undefined,
    });
  } catch {
    if(client)throw new RequestError("The connection dropped. Check the saved sketches before starting again.",0);
    throw new RequestError(preview ? "Couldn’t load this project. No generation was requested." : payload ? "The connection dropped. The last request may have been billed. Check the remaining budget before continuing." :
      "We couldn’t check access. Try again when the connection is stable.",0);
  }
  const data = await response.json().catch(()=>null);
  if (!response.ok || !data || data.error) {
    const message = typeof data?.message === "string" && data.message ? data.message :
      response.status === 401 ? (client?"Reopen your interview to continue.":"Sign in as an administrator, then check access again.") :
      response.status === 429 ? "Please wait a moment before trying again." :
      "The service couldn’t complete this request. Your saved work is still available.";
    throw new RequestError(message,response.status,data?.remainingCents,data?.heldCents,data?.error);
  }
  return data as T;
}

// Export only visible, validated design copy. Keep tickets, requests,
// private inputs and the image payloads out of the text download.
function saveResearch(name:string,study:Study,choice:Choice|null) {
  const lines=[name,"Logo stories",choice
    ? "Selected logo "+serial(choice.index+1)+" · "+study.directions[choice.index].title+" · v"+(choice.version+1)
    : "No logo selected"];
  study.directions.forEach((d,i)=>{
    lines.push("",serial(i+1)+" / "+d.title,d.idea,d.rationale,"How the mark is built",d.construction);
    if(d.strategy)lines.push(d.strategy.form,d.strategy.technique,d.strategy.why,d.strategy.feature,d.strategy.basis??"");
    if(d.strategy?.studies)lines.push("Proposed pencil alternatives","A · "+d.strategy.studies.left,"B · "+d.strategy.studies.right);
    if(d.process)lines.push("Proposed working drawings",d.process.source,d.process.extraction,d.process.application);
    if(d.notes)lines.push("Starting point — "+d.notes.origin,"Change — "+d.notes.revision,
      "Meaning — "+d.notes.meaning,...(d.notes.test?["To test — "+d.notes.test]:[]));
    if(d.mark)lines.push("Secondary mark — "+d.mark.kind,d.mark.story,d.mark.construction);
    if(d.source)lines.push("Source "+d.source);
  });
  lines.push("","Research cost in USD "+study.costUSD,"",...study.findings,
    "","Sources",...study.sources.map((s,i)=>(i+1)+". "+s.title+" — "+s.url));
  const link=document.createElement("a");
  const url=URL.createObjectURL(new Blob([lines.join("\n")],{type:"text/plain;charset=utf-8"}));
  link.href=url;
  link.download=(name.replace(/[^\p{L}\p{M}0-9_-]+/gu,"-").slice(0,48)||"IMPRINT")+"-research.txt";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}

function FoldStudy() {
  const dialog=useRef<HTMLDialogElement>(null);
  const [shown,setShown]=useState(false);
  const [failed,setFailed]=useState(false);
  const sheet=endpoint+"?example=fold-study";
  return <>
    <button className={s.link} type="button" data-testid="paid-preview" onClick={()=>{
      setShown(true);setFailed(false);dialog.current?.showModal();
    }}>View annotated sketch <span aria-hidden="true">↗</span></button>
    <dialog className={s.dialog} ref={dialog} aria-label="Folio Press fold study" onClose={()=>setShown(false)}>
      <div className={s.row}>
        <span className={s.label}>Folio Press / Reference sheet</span>
        <button className={s.link} type="button" onClick={()=>dialog.current?.close()}>Close ×</button>
      </div>
      {shown && <img src={sheet} alt="The block resembles a C. A folded sheet inspires two cuts in an F. The chosen fold reappears in the P. The seam still needs a small linen proof." onError={()=>setFailed(true)}/>}
      {failed ? <p role="alert" className={s.warn}>Couldn’t load the reference. Close this window and check access.</p>
        : <div className={s.row}>
          <p className={s.note}>Illustrated example only. The 8 mm linen test is still to come.</p>
          <a className={s.link} href={sheet} download="Folio-Press-Fold-Study.jpg">Download example ↓</a>
        </div>}
    </dialog>
  </>;
}

const reviewPrompts=[
  ["Feels generic","Use a specific detail that sets this business or its customer experience apart. Make it visible in the chosen form at small sizes with the notes covered."],
  ["Missing process","Draw the source, trace the exact edge or movement, then show where it appears in the finished logo. Keep the direction and count consistent. Explain each change in ordinary words."],
  ["Unclear lettering or notes","Preserve the construction. Correct spelling and accents, enlarge the handwriting and point each note at the exact feature it explains."],
] as const;

const developmentPrompts=[
  ["Feels generic","Use a visible detail of the customer experience that another brand could not claim. Keep the idea clear without captions."],
  ["Stronger construction","Try two different structures for the same idea. Change the silhouette, spacing or gesture enough to test which one reads better."],
  ["Refine the lettering","Check the exact name and accents. Balance the spaces between letters and echo a distinctive feature of the drawing."],
] as const;

// Never show a previous sheet's private review stamp, even briefly on a
// version switch. The same clean copy serves both the preview and download.
function useClientSheet(sketch?:Sketch,client=false){
  const source=client && sketch?.development?.verdict==="rework"?sketch.image:undefined;
  const [copy,setCopy]=useState<{source:string;image:string|null}>();
  useEffect(()=>{
    if(!source){setCopy(undefined);return;}
    let live=true;
    clientSheetCopy(source).then(
      image=>{if(live)setCopy({source,image});},
      ()=>{if(live)setCopy({source,image:null});},
    );
    return ()=>{live=false;};
  },[source]);
  return source ? (copy?.source===source?copy.image:undefined) : sketch?.image;
}

function AdminExploration({plan}:{plan:NonNullable<Study["exploration"]>}){
  const {people,candidates,selected,issue}=plan;
  return <div className={s.description} data-testid="paid-exploration">
    <details className={s.transcript} open={!!issue}>
      <summary>Creative exploration{candidates.length>0 && " · "+candidates.length+" ideas"}</summary>
      {issue && <p className={s.warn}>Planning stopped. {issue}</p>}
      <p className={s.note}>IMPRINT’s proposed interpretation of the brief</p>
      <dl>
        <dt>Buyer</dt><dd>{people.buyer}</dd>
        <dt>User</dt><dd>{people.user}</dd>
        <dt>Need</dt><dd>{people.need}</dd>
        <dt>Intended feeling</dt><dd>{people.feeling}</dd>
        <dt>Moment</dt><dd>{people.moment}</dd>
      </dl>
      {candidates.map(c=><details key={c.id}>
        <summary>{c.title} · {selected.includes(c.id)?"Shortlisted":issue?"Considered":"Set aside"}</summary>
        <p>{c.story}</p>
        <p><strong>Visual idea</strong> · {c.hook}</p>
        <p className={s.note}>{c.decision}</p>
      </details>)}
    </details>
  </div>;
}

// Compare the three first drawings only. A private revision or selected
// logo never changes the comparison, and missing crops suppress the note.
function AdminTrioReview({book}:{book:SketchBook}){
  const first=book[0]?.[0],second=book[1]?.[0],third=book[2]?.[0];
  const [match,setMatch]=useState<Sketch[]>();
  useEffect(()=>{
    if(!first?.crop||!second?.crop||!third?.crop)return;
    let live=true;
    const originals=[first,second,third];
    const samples=originals.map(async sketch=>{
      const {canvas}=await readWordmark(sketch.image,sketch.crop!);
      const proof=document.createElement("canvas");
      proof.width=proof.height=sampleSize;
      const ctx=proof.getContext("2d");
      if(!ctx)return null;
      const scale=sampleSize/Math.max(canvas.width,canvas.height);
      const w=canvas.width*scale,h=canvas.height*scale;
      ctx.imageSmoothingQuality="high";
      ctx.drawImage(canvas,(sampleSize-w)/2,(sampleSize-h)/2,w,h);
      return reduceInk(ctx.getImageData(0,0,sampleSize,sampleSize).data);
    });
    void Promise.all(samples).then(proofs=>{
      if(live)setMatch(similarWideTrio(proofs)?originals:undefined);
    }).catch(()=>{if(live)setMatch(undefined);});
    return ()=>{live=false;};
  },[first,second,third]);
  if(!match||match[0]!==first||match[1]!==second||match[2]!==third)return null;
  return <p className={s.note} role="status" data-testid="admin-trio-review">
    At 64 px, all three original logos look wide and carry similar visual weight.
    Check whether each idea reads differently without its story.
  </p>;
}

function Drawing({name,index,concept,versions,canPay,refinements,price,active,draw,choice,choose,canDraw,queued,record,change,locked,frame,review}:{
  review?:{version:number;latest:()=>void};
  frame:(index:number,version:number,crop:LogoCrop|null)=>void;
  record:CaseRecord|null; change:Change; locked:boolean;
  name:string; index:number; concept:Concept; versions:Sketch[]; canPay:boolean;
  refinements:number|"unlimited"; price:string; active:boolean; canDraw:boolean; queued:boolean;
  choice:Choice|null; choose:(choice:Choice|null)=>void;
  draw:(index:number,feedback?:string)=>Promise<boolean>;
}) {
  const [chosen,setChosen]=useState<number|null>(()=>choice?.index===index?choice.version:null);
  const [editing,setEditing]=useState(false);
  const [feedback,setFeedback]=useState("");
  const [failed,setFailed]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const version=review?.version ?? chosen ?? versions.length-1;
  const sketch=versions[version];
  const draft=review?record?.drafts?.[index]:undefined;
  const rejected=draft?.chosen==="neither";
  const visual=!!(sketch?.development||draft);
  const prompts:readonly (readonly [string,string])[]=visual?developmentPrompts:reviewPrompts;
  const selected=choice?.index===index && choice.version===version;
  const [view,setView]=useState<number|null>(null);
  const history=record?.marks[index]??[];
  const revision=view??history.length-1;
  const proof=useSketchProof(sketch,record?.clientStudy?undefined:history[revision]);
  const sheet=useClientSheet(sketch,!!review);
  const extension=sheet?.match(/^data:image\/(png|jpe?g|webp);base64,/i)?.[1]?.toLowerCase();
  const filename=name.replace(/[^\p{L}\p{M}0-9_-]+/gu,"-").slice(0,48)+"-sketch-"+serial(index+1)+"-v"+(version+1)+"."+extension;
  const detail=name+" · "+concept.title+" · Sketch "+(index+1)+", version "+(version+1);
  const download=sheet && extension && <button type="button" onClick={()=>downloadFile(filename,bytes(sheet),"image/"+extension)}
    data-testid="paid-download" className={s.link}>Download full size <span aria-hidden="true">↓</span></button>;
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canPay || !refinements || feedback.trim().length<4) return;
    if (await draw(index,feedback.trim())) {
      review?.latest(); setChosen(null); setEditing(false); setFailed(false); setFeedback("");
    }
  }
  return <article className={review?s.sketchDetails:s.direction} data-testid={review?"wordmark-detail":"paid-direction"} data-selected={selected}>
    {!review&&<div className={s.row}>
      <span className={s.label}>Logo / {serial(index+1)}</span>
      {selected && <span className={s.badge}>Your choice</span>}
    </div>}
    <div>
      {(!review||sketch)&&<figure className={s.paper} data-proof={!!proof?.url}>
        {sketch && !sheet ? <p className={s.waiting} role="status">{sheet===null
          ?"The annotated preview couldn’t open. The pencils and ink are available below."
          :"Preparing your sketch…"}</p> : sketch && extension ? <>
          <button className={s.art} type="button" onClick={()=>dialog.current?.showModal()} aria-label={"Enlarge "+detail}>
            <img data-testid={review?"wordmark-sheet":"paid-sketch"} src={proof?.url??sheet??undefined} alt={detail} onError={()=>setFailed(true)} />
          </button>
          {failed && <p className={s.warn}>The preview couldn’t open. Download the original file to inspect it.</p>}
        </> : <p className={s.waiting}>{active ? "Drawing…" : queued ? "Up next" : "Undrawn"}</p>}
      </figure>}
      {review&&sketch&&sheet&&<div className={s.row}>
        <button type="button" className={s.link} onClick={()=>dialog.current?.showModal()}>Enlarge sketch</button>
        {download}
      </div>}
      {draft&&(!active||rejected)&&<div className={s.pencilStudy} data-testid={rejected?"rough-rework":"rough-pending"}>
        <h3>{rejected?"Pencil studies only":"Pencil studies saved"}</h3>
        <p>{rejected?"Neither sketch was sent for inking.":"No finished ink drawing was saved."}
          {sketch&&" Your previous version is unchanged."}</p>
        <img src={draft.rough} data-testid={rejected?"rough-rework-image":undefined}
          alt={"Pencil alternatives A and B for "+concept.title}/>
        {!rejected&&<>
          <p><strong>Sketch notes</strong> {draft.observation}</p>
          <p><strong>Proposed edit</strong> {draft.revision}</p>
        </>}
        <button type="button" className={s.link} onClick={()=>downloadFile(
          filePart(name)+"-pencils-"+serial(index+1)+"-"+draft.at.replace(/[^0-9]/g,"")+".png",
          bytes(draft.rough),"image/png")}>Download these sketches ↓</button>
      </div>}
      {proof && <ProofControls key={version+"-"+revision} result={proof} filename={filename} revision={revision}
        disabled={locked} apply={crop=>frame(index,version,crop)}/>}
      {!record?.clientStudy && sketch && sketch.crop===undefined && history.length>0 && <p className={s.note}>Earlier study. The hand-drawn symbol may differ from the editable mark below.</p>}
      {!review && sketch && versions.length>1 && <div className={s.row}>
        <div className={s.inline}>
          {versions.map((_,i)=><button type="button" key={i} className={s.version}
            aria-pressed={i===version} onClick={()=>{setChosen(i);setFailed(false);}}>{i===0?"Original":"V"+(i+1)}</button>)}
        </div>
      </div>}

      <dialog className={s.dialog} ref={dialog} aria-label={"Enlarged "+detail}>
        <div className={s.row}>
          <span className={s.label}>{concept.title}</span>
          <button className={s.link} type="button" onClick={()=>dialog.current?.close()}>Close ×</button>
        </div>
        {sketch && extension && <img src={proof?.url??sheet??undefined} alt={detail}/>}
      </dialog>
    </div>
    <div className={s.description}>
      <h3>{review?sketch?"Behind the sketch":"The original idea":concept.title}</h3>
      <div className={s.story} data-testid={review?"wordmark-rationale":"paid-story"}>
        {!review&&<><span className={s.label}>The story</span>
        <p>{concept.idea}</p></>}
        <p>{concept.rationale}</p>
        {sketch?.development&&<div>
          <p><strong>Rough review</strong> {sketch.development.observation}</p>
          <p><strong>Requested edit</strong> {sketch.development.revision}</p>
          <div className={s.row}>
            <button className={s.link} type="button" onClick={()=>downloadFile(filename.replace(/\.png$/,"-roughs.png"),bytes(sketch.development!.rough),"image/png")}>Download pencil studies</button>
            <button className={s.link} type="button" onClick={()=>downloadFile(filename.replace(/\.png$/,"-ink.png"),bytes(sketch.development!.master),"image/png")}>Download ink drawing</button>
          </div>
        </div>}
        {!review&&concept.strategy&&<p>{concept.strategy.why}</p>}
      </div>
      {!review && sketch && <div className={s.row}>
        <button type="button" data-testid="paid-choose" className={s.choose}
          disabled={locked || !record || (!selected&&!completeLogoSet(record.study,record.book,{index,version}))} aria-pressed={selected} aria-label={"Choose "+concept.title+", version "+(version+1)}
          onClick={()=>choose(selected?null:{index,version})}>
          {selected?"✓ Selected":"Choose this logo"}
        </button>
        {download}
      </div>}
      <details><summary>{sketch?.development?"Original design brief":record?.clientStudy?"How the logo is built":"How the mark is built"}</summary><p>{concept.construction}</p>
        {concept.strategy?.basis&&<p className={s.note}>{concept.strategy.basis}</p>}
        {concept.strategy?.insight&&<p>{concept.strategy.insight}</p>}
        {concept.strategy?.studies&&<div className={s.story}>
          <strong>Proposed pencil alternatives</strong>
          <p>A · {concept.strategy.studies.left}</p>
          <p>B · {concept.strategy.studies.right}</p>
        </div>}
        {concept.source && <p className={s.note}>Research source {concept.source}</p>}
      </details>
      {(concept.notes || concept.process) && <details className={s.transcript} data-testid="paid-notes">
        <summary>{version>0?"Original design intent":"Design intent"}</summary>
        {concept.process && <dl>
          <dt>Source</dt><dd>{concept.process.source}</dd>
          <dt>Trace</dt><dd>{concept.process.extraction}</dd>
          <dt>In the logo</dt><dd>{concept.process.application}</dd>
        </dl>}
        {concept.notes && <dl>
          <dt>Starting point</dt><dd>{concept.notes.origin}</dd>
          <dt>What changes</dt><dd>{concept.notes.revision}</dd>
          <dt>What it means</dt><dd>{concept.notes.meaning}</dd>
          {concept.notes.test && <><dt>Still to test</dt><dd>{concept.notes.test}</dd></>}
        </dl>}
        <p className={s.note}>These are the planning notes. Check that the drawing makes sense with the handwriting covered.</p>
      </details>}
      {price && sketch && <p className={s.note}>{sketch.model} · {cost(sketch.costUSD)} estimated from recorded usage</p>}
      {record && !record.clientStudy && record.brief.secondary && record.brief.secondary!=="none" && sketch &&
        <LogoMark view={view} setView={setView} record={record} change={change} index={index} version={version} disabled={locked}/>}
      {!sketch&&!draft ? (canDraw && !queued && !active && <button type="button" className={s.primary} data-testid="paid-draw"
        disabled={!canPay} onClick={()=>void draw(index)}>Draw this logo{price && " · up to "+price}</button>) :
        !canDraw ? null : !refinements ? <p className={s.note}>Both refinements have been used.</p> :
        !editing ? <button type="button" className={s.secondary} data-testid="paid-refine"
          onClick={()=>setEditing(true)} disabled={!canPay}>{rejected?"Request new sketches":"Refine direction"}</button> :
        <form className={s.edit} onSubmit={submit}>
          <div className={s.issues} role="group" aria-label="Refinement suggestions">
            {rejected&&<button type="button" className={s.secondary} disabled={active||!!feedback}
              onClick={()=>setFeedback(draft.revision)}>Suggest a new approach</button>}
            {prompts.map(([label,prompt])=><button key={label} type="button" className={s.secondary}
              disabled={active || feedback.length+prompt.length+1>300 || feedback.includes(prompt)}
              onClick={()=>setFeedback(old=>[old.trim(),prompt].filter(Boolean).join(" "))}>{label}</button>)}
          </div>
          <label className={s.field}>What should change or stay?
            <textarea rows={4} value={feedback} maxLength={300} minLength={4} required disabled={active}
              placeholder="Keep the angled join. Open up the space around it." onChange={e=>setFeedback(e.target.value)}/>
          </label>
          <p className={s.note}>{visual?"Your feedback starts two new pencil sketches and an independent review. Only a successful sketch proceeds to ink. The original work stays in your study.":"This sends the original concept and your feedback to the image model for a fresh drawing. The previous image stays here."}{refinements!=="unlimited"&&<> {refinements} of 2 refinements left.</>}</p>
          <div className={s.inline}>
            <button type="submit" className={s.primary} data-testid="paid-submit-refine" disabled={!canPay||feedback.trim().length<4}>Redraw{price && " · up to "+price}</button>
            <button type="button" className={s.link} disabled={active} onClick={()=>setEditing(false)}>Cancel</button>
          </div>
        </form>}
    </div>
  </article>;
}

export default function PaidLogoLab({client,back,reload}:{client?:ClientAccess;back?:()=>void;reload?:()=>void}) {
  const [validationError,setValidationError]=useState("");
  const archive=useLogoCases(client);
  const [briefPage,setBriefPage]=useState<import("./ClientLogoBrief").BriefPage>("brief");
  const [packing,setPacking]=useState(false);
  const [access,setAccess]=useState<Access|null>(null);
  const [checking,setChecking]=useState(!client);
  const [accessError,setAccessError]=useState("");
  const [brief,setBrief]=useState<LogoBrief>(client?.project.brief??blank);
  const [publicTopic,setTopic]=useState(client?.project.publicTopic??"");
  const [projectId,setProjectId]=useState<string|null>(null);
  const [project,setProject]=useState<LogoProject>();
  const [projectError,setProjectError]=useState("");
  const [refresh,setRefresh]=useState(0);
  const linked=projectId!==null;
  const needsProject=linked && (!project || project.sessionId!==projectId || !access?.authorized);
  const historical=!client && !!archive.record?.source && !project;
  const [consent,setConsent]=useState(false);
  const [sunburst,setSunburst]=useState(false);
  const canCompareModel=!client && !linked && !project && !historical && brief.format==="open" &&
    (!brief.secondary || brief.secondary==="none");
  const useSunburst=canCompareModel && sunburst;
  const [autoResearch,setAutoResearch]=useState(false);
  const automatic=canCompareModel && autoResearch;
  const previewTopic=automatic?offerTopic(brief.name,brief.business):"";
  const [result,setResult]=useState<Research|null>(null);
  const [recovery,setRecovery]=useState<Recovery>();
  const [recoveryWarning,setRecoveryWarning]=useState("");
  async function checkpoint(next:Recovery){
    setRecovery(next);
    const record=archive.current.current;
    if(!record||record.id!==next.caseId)throw Error("Reopen your original study.");
    try{await saveRedraw(record,next,client);setRecoveryWarning("");}
    catch{forgetRedraw(record.id,client);setRecoveryWarning("Keep this tab open. Recovery after refresh is unavailable.");}
  }
  function dismissRecovery(){
    const id=archive.current.current?.id;
    if(id)forgetRedraw(id,client);
    setRecovery(undefined);setRecoveryWarning("");
  }
  const [choice,choose]=useState<Choice|null>(null);
  const [screen,setScreen]=useState<"logos"|"confirmed"|"mark"|"transition"|"type">("logos");
  const [selecting,setSelecting]=useState(false);
  const [markBusy,setMarkBusy]=useState(false);
  const wantsMark=!!client && !!brief.secondary && brief.secondary!=="none";
  function openMark(){window.scrollTo(0,0);setScreen("mark");}
  function showTypography() {
    window.scrollTo(0,0);
    setScreen(window.matchMedia("(prefers-reduced-motion: reduce)").matches?"type":"transition");
  }
  function returnToLogos(){
    setScreen("logos");
    focus(top);
  }
  const [book,setBook]=useState<SketchBook>({});
  const [stage,setStage]=useState<Stage|null>(null);
  const [stopping,setStopping]=useState(false);
  const [error,setError]=useState("");
  const [resetting,setResetting]=useState(false);
  const pending=useRef(false),stop=useRef(false),check=useRef<AbortController|null>(null);
  const status=useRef<HTMLDivElement>(null),top=useRef<HTMLDivElement>(null);
  const busy=stage!==null;
  const researching=stage!==null && "phase" in stage && stage.phase==="research";
  const study=result?.study;
  const versions=Object.values(book);
  const hasTrio=!!study && isLogoTrio(study.directions) && (!!result?.ticket || !result?.message);
  const partial=!!client&&!!study?.directions.length&&study.directions.length<3&&distinct(study.directions);
  const canDraw=!!result?.ticket && (hasTrio||partial);
  // A rejected pencil request still used a refinement. Conversely, an ink
  // version following two rejected roughs can be the very first saved ink.
  const visualAttempts=[...versions.flat(),...Object.values(archive.record?.drafts??{}),
    ...(archive.record?.roughHistory??[])];
  const refinements=client?.testing?"unlimited":Math.max(0,2-(client&&study?.references?.length
    ? visualAttempts.filter(row=>!!row.feedback).length
    : versions.reduce((n,rows)=>n+Math.max(0,rows.length-1),0)));
  const costs=study ? [study.costUSD,...versions.flat().map(v=>v.costUSD)] : [];
  const completedCost=costs.every(n=>Number.isFinite(n)&&n>=0) ? cost(costs.reduce((sum,n)=>sum+n,0)) : "unconfirmed";
  const enough=client?client.ready:!!access?.authorized && access.ready && !accessError;
  const maximum=access ? access.studyCents+3*access.sketchCents : 0;
  const minimum=access ? access.sketchCents : 0;
  const funds=!!client || !!access && access.remainingCents>=(study ? minimum : maximum);
  const matchingModel=!!client || (!!access?.model?.includes(sunburstModel)===useSunburst);
  const canStart=(!recovery||recovery.caseId!==archive.record?.id)&&(!automatic || !!previewTopic) && matchingModel && !needsProject && !historical && enough && funds && !checking && !busy && !archive.reading && (study?!archive.failure:!archive.saving);
  const checkAccess=useCallback(async(useSun=false)=>{
    if (pending.current) return;
    check.current?.abort();
    const controller = new AbortController();
    check.current = controller;
    setChecking(true);setAccessError("");
    try {
      const info=await request<Access>(undefined,controller.signal,undefined,useSun);
      if (controller.signal.aborted) return;
      if (info.authorized && info.ready && (![info.remainingCents,info.sketchCents,info.studyCents].every(n=>Number.isSafeInteger(n)&&n>=0)
          || !info.sketchCents || !info.studyCents)) throw new Error("The cost estimate is unavailable. Check again before starting.");
      setAccess(previous=>{if(previous?.providerScope!==info.providerScope)setConsent(false);return info;});
      if (!info.authorized || !info.ready) setConsent(false);
    } catch (e) {
      if (!controller.signal.aborted) { setAccess(null);setConsent(false);setAccessError(messageFor(e)); }
    } finally {
      if (!controller.signal.aborted) setChecking(false);
    }
  },[]);
  useEffect(()=>{
    if(client)return ()=>{stop.current=true;};
    // Admin opens a fresh tab. Only the project ID travels in the fragment.
    const params=new URLSearchParams(window.location.hash.slice(1));
    setProjectId(params.get("project"));
    void checkAccess(useSunburst);
    return ()=>{ check.current?.abort();stop.current=true; };
  },[checkAccess,client,useSunburst]);
  useEffect(()=>{
    if(project && access && !access.authorized && !study) {
      setProject(undefined);setBrief(blank);setTopic("");setConsent(false);
    }
    if(projectId===null || !access?.authorized || project || study)return;
    const controller=new AbortController();
    setProjectError("");setConsent(false);
    void request<{project:LogoProject}>({action:"projectBrief",sessionId:projectId},controller.signal)
      .then(({project:loaded})=>{
        if(controller.signal.aborted)return;
        if(!loaded || loaded.sessionId!==projectId || !loaded.brief?.name ||
           !/^[a-f0-9]{64}$/.test(loaded.sourceRevision) || !Array.isArray(loaded.sources))
          throw Error("Check the approved name and reopen the project in Admin.");
        setBrief(loaded.brief);setTopic(loaded.publicTopic);setProject(loaded);
      }).catch(e=>{if(!controller.signal.aborted)setProjectError(messageFor(e));});
    return ()=>controller.abort();
  },[projectId,access?.authorized,project,refresh,study]);
  useEffect(()=>{
    if(client||access?.authorized)void archive.reload();
  },[client,access?.authorized,archive.reload]);
  useEffect(()=>{
    if (!busy && !markBusy && !archive.saving && !archive.failure) return;
    function leaving(e:BeforeUnloadEvent) { e.preventDefault();e.returnValue=true; }
    window.addEventListener("beforeunload",leaving);
    return ()=>window.removeEventListener("beforeunload",leaving);
  },[busy,markBusy,archive.saving,archive.failure]);

  function focus(ref:{current:HTMLDivElement|null}) {
    requestAnimationFrame(()=>{
      ref.current?.focus({preventScroll:true});
      if(client&&ref===top)window.scrollTo(0,0);
      else ref.current?.scrollIntoView({block:"start"});
    });
  }
  function updateBudget(receipt:Cost) {
    const remainingCents=receipt.remainingCents;
    if(client||typeof remainingCents!=="number")return;
    setAccess(previous=>previous ? {...previous,remainingCents,heldCents:receipt.heldCents??previous.heldCents} : null);
  }
  function report(e:unknown) {
    if (e instanceof RequestError) {
      if (typeof e.remainingCents==="number") updateBudget({remainingCents:e.remainingCents,heldCents:e.heldCents});
      if ([401,403,0].includes(e.status)) {setAccess(null);setConsent(false);}
    }
    setError(messageFor(e));focus(status);
  }
  async function sketch(research:Research,index:number,feedback?:string,resume?:Recovery) {
    if(!research.ticket || !research.study.directions[index])throw new Error("Choose a logo from this set.");
    setStage(client && research.study.references?.length ? {index,message:"Sketching two alternatives and comparing them · "+(index+1)+" of 3…"} : feedback ? {index,message:"Redrawing direction "+serial(index+1)+"…"} : stageFor(index,research.study.directions.length));
    if(resume)setStage({index,message:resume.retry?"Retrying logo "+serial(index+1)+"…":resume.ready?"Developing the saved rough…":feedback?"Checking the original redraw…":"Checking the original drawing…"});
    if(!resume&&!await archive.change({},feedback?"Refinement requested":"Drawing requested","Logo "+(index+1)+(feedback?" · "+feedback:"")))
      throw Error("The study couldn’t be saved. No drawing was requested.");
    if(stop.current)throw Error("Drawing stopped before the next request.");
    const caseId=archive.current.current!.id;
    const id=resume&&!resume.retry?resume.id:crypto.randomUUID();
    async function submit<T>(attempt:Recovery,body:Record<string,unknown>){
      const lookup=!!resume&&!resume.ready&&!resume.retry;
      const retryOf=resume?.retry?resume.id:undefined;
      // Save the new ID before dispatch. On a dropped connection we can
      // only look up that exact attempt, never issue a second replacement.
      if(!lookup&&(attempt.rough||feedback||archive.current.current!.source?.sourceRevision))
        await checkpoint({...attempt,retryOf});
      if(stop.current)throw Error("Drawing stopped before the next request.");
      try{
        return await request<T>({...body,index,requestId:attempt.id,recoverOnly:lookup||undefined,retryOf},undefined,client);
      }catch(e){
        if(e instanceof RequestError&&e.code==="redraw_retry_available")
          await checkpoint({...attempt,retry:true});
        else if(e instanceof RequestError&&e.code==="redraw_not_found"&&resume?.retryOf)
          await checkpoint({...attempt,id:resume.retryOf,retry:true});
        throw e;
      }
    }
    const drawing=resume?.rough??await submit<SketchReply>({caseId,research,index,feedback,id},
      {action:feedback?"refine":"draw",ticket:research.ticket,...(feedback?{feedback}:{})});
    let receipt:Omit<Sketch,"at"> & Cost=drawing;
    let drafts=archive.current.current!.drafts;
    if(client && research.study.references?.length){
      if(!drawing.rough || !/^data:image\/png;base64,iVBORw0KGgo[a-z0-9+/]+=*$/i.test(drawing.rough) ||
          !(drawing.chosen==="left"||drawing.chosen==="right"||drawing.chosen==="neither") ||
          !drawing.observation || !drawing.revision || !Number.isFinite(drawing.costUSD) || drawing.costUSD<0)
        throw Error("The roughs couldn’t be verified. No ink drawing was requested.");
      const draft:Draft={rough:drawing.rough,chosen:drawing.chosen,observation:drawing.observation,
        revision:drawing.revision,at:new Date().toISOString(),feedback,costUSD:drawing.costUSD};
      drafts={...drafts,[index]:draft};
      if(!resume?.rough&&!await archive.change({drafts},draft.chosen==="neither"?"Pencil studies saved without ink":"Pencil studies reviewed",
        "Logo "+(index+1)+" · "+draft.observation+" · "+draft.revision))
        throw Error("The pencil studies couldn’t be saved. No edit was requested.");
      // A negative creative verdict is a completed review, not a transport
      // failure. Never ink either rough, retry it, or stop the other directions.
      if(draft.chosen==="neither"){dismissRecovery();return {remainingCents:drawing.remainingCents};}
      if(!drawing.continuation)throw Error("The pencil studies are saved. Permission to make the ink drawing is missing.");
      const inkId=resume?.rough?id:crypto.randomUUID();
      const ink={caseId,research,index,feedback,id:inkId,rough:drawing};
      // Looking up the rough must never start the separately metered ink phase.
      if(resume&&!resume.rough){
        await checkpoint({...ink,ready:true});
        return {remainingCents:drawing.remainingCents};
      }
      if(stop.current)throw Error("Pencil studies saved. Stopped before the ink drawing.");
      setStage({index,message:"Developing the selected sketch and checking it against the original · "+(index+1)+" of 3…"});
      const art=await submit<{image:string;model:string;costUSD:number}&Pick<Development,"fidelity"|"creative"|"critique"|"feature"|"verdict">>(
        ink,{action:"develop",ticket:drawing.continuation});
      if(!art.image || !art.critique || !art.feature || !["ready","rework"].includes(art.verdict) ||
          (art.fidelity!=="pass"&&art.fidelity!=="rework") || (art.creative!=="pass"&&art.creative!=="rework"))
        throw Error("The final review is missing. Your pencil studies are saved.");
      const development:Development={rough:draft.rough,chosen:draft.chosen,observation:draft.observation,revision:draft.revision,
        master:art.image,feature:art.feature,critique:art.critique,
        verdict:art.fidelity==="pass"&&art.creative==="pass"?art.verdict:"rework",
        fidelity:art.fidelity,creative:art.creative,reviewedAt:new Date().toISOString()};
      const sheet=await composeDevelopmentSheet(research.study.directions[index].title,development);
      receipt={...sheet,development,model:art.model,costUSD:Number((draft.costUSD+art.costUSD).toFixed(9))};
      drafts={...drafts}; delete drafts[index];
    }
    updateBudget(receipt);
    if (!/^data:image\/(?:png|jpe?g|webp);base64,[a-z0-9+/]+=*$/i.test(receipt.image)) {
      throw new Error("The image service returned no usable drawing.");
    }
    const saved:Sketch={image:receipt.image,model:receipt.model,costUSD:receipt.costUSD,at:new Date().toISOString(),feedback};
    if(receipt.development){saved.development=receipt.development;saved.crop=receipt.crop;}
    else if(research.study.directions[index].strategy || (archive.current.current!.brief.secondary && archive.current.current!.brief.secondary!=="none")){
      saved.crop=await detectCrop(receipt.image).catch(()=>null);
    }
    const previous=archive.current.current!.book;
    const next={...previous,[index]:[...(previous[index]??[]),saved]};
    setBook(next);
    if(!await archive.change({book:next,...(drafts?{drafts}:{})},feedback?"Refinement received":"Original sketch received",
      "Logo "+(index+1)+" · v"+next[index].length))
      throw Error("The drawing is on this page. Download a ZIP before leaving. Further drawing has stopped.");
    dismissRecovery();
    if(client&&completeLogoSet(research.study,next))clearLogoGrant(caseId,client.archiveScope);
    return receipt;
  }
  async function developStudy(fresh:Research){
    updateBudget(fresh);
    const directions=fresh.study?.directions;
    const savedBefore=archive.current.current;
    const prior=savedBefore?.study?.directions??[];
    const partialGrant=!!client&&!!fresh.completionTicket&&Array.isArray(directions)&&directions.length<3;
    if (!Array.isArray(directions) || directions.length>3 ||
        (fresh.ticket && !(partialGrant?directions.length>0&&distinct(directions):isLogoTrio(directions))) ||
        (fresh.completionTicket && !partialGrant) ||
        prior.some((d,i)=>d.title!==directions[i]?.title||d.idea!==directions[i]?.idea||
          d.construction!==directions[i]?.construction||d.strategy?.feature!==directions[i]?.strategy?.feature) ||
        !Array.isArray(fresh.study.findings) || !fresh.study.sources?.length) {
      throw new Error("The research was incomplete. No drawings were requested.");
    }
    setStage({index:-1,message:"Saving the research…"});
    setResult(fresh);
    focus(status);
    const saved=archive.change({study:fresh.study,marks:client?{}:markVersions(fresh.study),message:fresh.message},
      fresh.ticket&&!fresh.completionTicket?"Research completed":"Research saved",fresh.message??fresh.study.directions.map(d=>d.title).join(" · "));
    const record=archive.current.current;
    if(client&&record){
      try{await saveLogoGrant(record,client.providerScope,fresh,()=>recoveryKey(client),client.archiveScope);}
      catch{setRecoveryWarning("Keep this tab open to finish your logos. We couldn’t save a shortcut for refreshing.");}
    }
    if(!await saved || !fresh.ticket)return;
    let remaining=fresh.remainingCents;
    // Finish only commissions the appended directions. A legacy completion-only
    // grant never allowed any drawing, so that first upgrade can draw the set.
    const from=result?.ticket?prior.length:0;
    for(let i=from;i<fresh.study.directions.length;i++){
      if (stop.current) break;
      if(savedBefore?.book[i]?.length||savedBefore?.drafts?.[i]||savedBefore?.events.some(event=>
        event.action==="Drawing requested"&&event.detail==="Logo "+(i+1)))continue;
      if (!client && (remaining===undefined||remaining<minimum)) throw new Error("There are insufficient funds for the next sketch. Earlier results remain available.");
      remaining=(await sketch(fresh,i)).remainingCents;
    }
    if(stop.current)await archive.change({},"Generation stopped");
  }
  // Only this explicit click can ask for the missing concepts.
  async function finishSet(){
    if(!client || !result?.completionTicket || hasTrio || pending.current || !canStart || locked)return;
    pending.current=true;stop.current=false;setError("");setStopping(false);
    setStage({index:-1,message:"Finishing the three logo ideas…"});
    let received=false;
    try{
      if(!await archive.change({},"Missing logo ideas requested"))return;
      if(stop.current)return;
      const fresh=await request<Research>({action:"research",completionTicket:result.completionTicket,
        visualConsent:true,providerScope:client.providerScope},undefined,client);
      received=true;
      await developStudy(fresh);
    }catch(e){
      // A later drawing error must not discard newly saved ideas and grants.
      if(!received&&e instanceof RequestError && ["expired_ticket","provider_consent_required","invalid_ticket","duplicate_request","generation_failed"].includes(e.code??"")){
        if(archive.current.current)clearLogoGrant(archive.current.current.id,client.archiveScope);
        setResult({...result,completionTicket:undefined});
      }
      report(e);
    }finally{pending.current=false;setStage(null);setStopping(false);}
  }
  async function start(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending.current || !consent || !canStart || study || archive.saving) return;
    const topic=automatic?previewTopic:publicTopic.trim().replace(/\s+/g," ");
    if (topic.length<2 || topic.length>85 || topic.split(" ").length>10 ||
        /[@<>\r\n]|(?:https?:|www\.)|(?:\d[ ().+-]*){7}/i.test(topic)) {
      setError("Use 2–85 characters and up to 10 public keywords. Leave out names, contact details and URLs."); focus(status); return;
    }
    if(brief.secondary==="monogram" && !/^(?:\p{L}\p{M}{0,5}){1,3}$/u.test(brief.initials??"")){
      setError("Use one to three letters for your monogram.");focus(status);return;
    }
    const scopeConfirmed=!!client?.project.scope?.resolve.length&&new FormData(e.currentTarget).get("scopeChoice")==="on";
    if(client?.project.scope?.resolve.length&&!scopeConfirmed){setError("Confirm which materials can change before starting.");return;}
    pending.current=true;stop.current=false;
    setError("");setStopping(false);
    setStage({index:-1,message:"Saving the logo brief…"});
    try {
      if(!await archive.begin(brief,topic,client?.project??project))throw Error("Couldn’t save this brief. No paid request was sent.");
      if(stop.current){await archive.change({},"Stopped before research");return;}
      setStage({index:-1,phase:"research"});focus(status);
      const fresh=await request<Research>({action:"research",brief,publicTopic:topic,providerScope:logoResearchRequest(client,access??undefined),
        ...(automatic?{researchMode:"auto"}:{}),
        ...(useSunburst?{imageModel:sunburstModel}:{}),
        ...(client?{visualConsent:true,...(scopeConfirmed?{scopeConfirmed:client.project.sourceRevision}:{}),sourceRevision:client.project.sourceRevision,designEvidence:client.project.designEvidence}:project?{project:{sessionId:project.sessionId,sourceRevision:project.sourceRevision}}:{})},undefined,client);
      await developStudy(fresh);
    } catch(e) { report(e);setConsent(false);void archive.change({},"Generation interrupted"); }
    finally { pending.current=false; setStage(null);setStopping(false); }
  }
  async function draw(index:number,feedback?:string) {
    if (!result?.ticket || !canDraw || pending.current || !canStart || (feedback && (!hasTrio||!refinements))) return false;
    pending.current=true;stop.current=false;setError("");
    try { await sketch(result,index,feedback);return true; }
    catch(e) { report(e);void archive.change({},"Drawing interrupted","Logo "+(index+1));return false; }
    finally { pending.current=false;setStage(null); }
  }
  async function checkRedraw(){
    if(!recovery||pending.current||recovery.caseId!==archive.current.current?.id||archive.saving||archive.failure||
       client&&client.project.sourceRevision!==archive.current.current?.source?.sourceRevision)return;
    pending.current=true;stop.current=false;setError("");
    try{await sketch(recovery.research,recovery.index,recovery.feedback,recovery);}
    catch(e){report(e);}
    finally{pending.current=false;setStage(null);}
  }
  function reset() {
    if (pending.current) return;
    setRecovery(undefined);setRecoveryWarning("");
    choose(null);setBook({});setResult(null);setConsent(false);setResetting(false);setError("");
    if(client){
      if(archive.current.current)setLogoStudyOpen(archive.current.current.id,client.archiveScope,false);
      reload?.();return;
    }
    if (historical) {setBrief(blank);setTopic("");}
    archive.reset();void archive.reload();void checkAccess(useSunburst);focus(top);
  }
  async function restore(id:string,automatic=false) {
    if(linked||pending.current||archive.reading||(!client&&!access?.authorized))return;
    pending.current=true;
    try{
      const saved=await archive.reopen(id,client?.project);
      if(!saved)return;
      setRecoveryWarning("");
      let recovered:Recovery|undefined;
      try{recovered=await readRedraw(saved,client);}
      catch{setRecoveryWarning("We couldn’t unlock redraw recovery. Reopen this study before ordering another drawing.");}
      if(client&&!saved.study){archive.reset();setError("This study ended before any results were saved. Your current brief is ready to review.");return;}
      let grant:LogoGrant={};
      if(client&&saved.study&&!completeLogoSet(saved.study,saved.book)){
        try{grant=await readLogoGrant(saved,client.project.sourceRevision,client.providerScope,()=>recoveryKey(client),client.archiveScope);}
        catch{setRecoveryWarning("We couldn’t reopen drawing access. Your saved work is still here.");}
      }
      if(client&&completeLogoSet(saved.study,saved.book))clearLogoGrant(id,client.archiveScope);
      if(automatic&&!grant.ticket&&!grant.completionTicket&&!recovered){archive.reset();return;}
      if(client)setLogoStudyOpen(id,client.archiveScope,true);
      setRecovery(recovered);
      setSunburst((saved.study as (Study & {imageModel?:string})|undefined)?.imageModel===sunburstModel);
      setAutoResearch(saved.study?.researchMode==="auto");
      setBrief(saved.brief);setTopic(saved.publicTopic);setBook(saved.book);choose(saved.choice);
      setResult(saved.study?{study:saved.study,message:saved.message,remainingCents:access?.remainingCents,...grant}:null);
      setConsent(false);setResetting(false);
      setError(saved.study?"":"Only the brief was recovered. Starting a new test requires fresh consent.");
      focus(top);
    } finally {pending.current=false;}
  }
  const attemptedRestore=useRef(false);
  useEffect(()=>{
    if(!client||attemptedRestore.current||archive.reading||archive.record||pending.current||briefPage!=="brief"||!archive.resumeId)return;
    attemptedRestore.current=true;
    void restore(archive.resumeId,true);
  },[client,archive.resumeId,archive.reading,archive.record,briefPage]);
  async function exportStudy(){
    if(!archive.record||packing)return;
    setPacking(true);
    try{downloadFile(filePart(archive.record.brief.name)+"-case-study.zip",await casePackage(archive.record,logoColourPng));}
    catch{setError("Couldn’t create the ZIP. Keep this page open and download the individual files.");focus(status);}
    finally{setPacking(false);}
  }
  function frame(index:number,version:number,crop:LogoCrop|null){
    const book=archive.current.current?.book;
    if(!book?.[index]?.[version]||busy||archive.failure)return;
    const previous=book[index][version].crop;
    if(previous===undefined)return;
    const next={...book,[index]:book[index].map((row,i)=>i===version?{...row,crop}:row)};
    setBook(next);
    void archive.change({book:next},"Pairing crop changed",
      "Logo "+(index+1)+" · v"+(version+1)+" · "+JSON.stringify({previous,crop}));
  }
  async function select(next:Choice|null){
    if(client && (locked||!next))return;
    if(next && (!hasTrio||!completeLogoSet(study,book,next)))return;
    const detail=next?study!.directions[next.index].title+" · v"+(next.version+1):"";
    if(!client){
      choose(next);
      void archive.change({choice:next},next?"Logo selected":"Selection cleared",detail);
      return;
    }
    setSelecting(true);
    try {
      // The study owns the choice. Do not advance on an interrupted or conflicting save.
      const saved=await archive.change({choice:next},next?"Logo selected":"Selection cleared",detail);
      if(!saved){focus(status);return;}
      choose(next);
      if(next)setScreen("confirmed");
    } finally {setSelecting(false);}
  }
  function field(key:Field,label:string,placeholder:string,rows=1,optional=false) {
    const props={
      name:key, value:brief[key], required:!optional, readOnly:key==="name" && linked,
      placeholder:linked ? "" : placeholder,
      maxLength:key==="name"?48:key==="research"?800:320,
      onChange:(e:{currentTarget:{value:string}})=>{
        const value=e.currentTarget.value;setBrief(old=>({...old,[key]:value,...(key==="name" && old.secondary==="monogram" &&
          (!old.initials || old.initials===logoInitials(old.name))?{initials:logoInitials(value)}:{})}));setConsent(false);setError("");
      }
    };
    return <label className={s.field}>
      <span>{label}{optional && <small> · optional</small>}
        {key==="name" && project && <small> · {project.nameSource==="naming"?"Selected in Naming":"Existing name"} · locked</small>}
        {project && !optional && key!=="name" && !brief[key].trim() && <small> · add for this test</small>}
      </span>
      {rows===1 ? <input type="text" {...props} pattern={optional?undefined:".*\\S.*"}/> : <textarea {...props} rows={rows}/>}
    </label>;
  }
  const accessPanel=<div className={s.access} aria-live="polite">
    <div className={s.row}>
      <span className={s.label}>{checking?"Checking access…":!access?.authorized?"Admin access":enough?"Admin test enabled":"Testing unavailable"}</span>
      {access?.authorized && Number.isFinite(access.remainingCents) && <strong>{dollars(access.remainingCents)} remaining</strong>}
    </div>
    {access?.authorized && (access.heldCents??0)>0 && <p className={s.note} data-testid="paid-holds">
      {dollars(access.heldCents??0)} reserved pending verification. The remaining budget already excludes this amount. Actual charges are unconfirmed.
    </p>}
    {!checking && (accessError || !enough) && <p>{accessError || access?.message || "The paid test isn’t available yet."}</p>}
    {!checking && !access?.authorized && <>
      <p>Open the admin page in a new tab and sign in with your existing IMPRINT admin key. Return here and check access. Your brief stays on this page.</p>
      <a className={s.primary} href="/admin" target="_blank" rel="noopener noreferrer">Sign in at /admin <span aria-hidden="true">↗</span></a>
    </>}
    {enough && !funds && (!study || study.directions.length>0) && <p>There isn’t enough left for {study?"another sketch":"a complete test"}. No further requests will be sent.</p>}
    <div className={s.row}>
      {enough && <span className={s.note}>{access?.model}</span>}
      <button className={s.link} data-testid="paid-check" type="button" onClick={()=>void checkAccess(useSunburst)} disabled={busy||checking}>Check access</button>
    </div>
  </div>;
  const stopButton=<button type="button" className={s.link} disabled={stopping}
    data-testid={researching?"logo-stop-research":undefined} onClick={()=>{stop.current=true;setStopping(true);}}>
    {stopping?"Stopping after this request…":"Stop after this request"}
  </button>;
  const stale=!!client&&!!archive.record&&archive.record.source?.sourceRevision!==client.project.sourceRevision;
  const saveTime=archive.savedAt&&<time dateTime={archive.savedAt} data-testid="paid-saved">
    Last saved {new Date(archive.savedAt).toLocaleString()}</time>;
  const retrySave=client&&archive.failure&&<button className={s.link} type="button"
    disabled={archive.saving||busy||stale} onClick={()=>void archive.retry()}>Retry save</button>;
  const progress=<div className={s.status} tabIndex={-1} ref={status}>
    {researching?<ImprintResearchStage context="logo" caption="Logo research"
      title={"Exploring ideas for "+brief.name}
      detail={client?"We’re studying visual references alongside your brand story to shape three directions.":"We’re looking at your category and the story behind your name to develop three distinct logo ideas."}>
      {stopButton}
    </ImprintResearchStage>:<div role="status" aria-live="polite">
      {stage && "message" in stage && <div className={s.activity}>
        <p><span className={s.pulse}/>{stage.message}</p>
        {(stage.index===-1 || client || study && stage.index<study.directions.length-1 && !book[stage.index]) && stopButton}
      </div>}
    </div>}
    {client&&archive.listError&&<p role="alert" className={s.warn}>{archive.listError}</p>}
    {archive.failure && <p role="alert" className={s.warn}>Changes aren’t saved. {archive.failure} {study?"Download the ZIP before leaving.":""} {retrySave}</p>}
    {recoveryWarning&&<p className={s.warn} role="status">{recoveryWarning}</p>}
    {recovery&&recovery.caseId===archive.record?.id&&!busy&&!stale&&<div className={s.row}>
      {recovery.ready&&<p className={s.note}>Logo {serial(recovery.index+1)} · Your original pencil studies are saved. Developing the selected rough starts inking and review.</p>}
      <button className={s.secondary} type="button" data-testid="recover-redraw" disabled={archive.saving||!!archive.failure}
        onClick={()=>void checkRedraw()}>{recovery.retry?
          (recovery.rough?"Retry ink drawing":recovery.feedback?"Retry refinement":"Retry sketch")+" · Logo "+serial(recovery.index+1):
          recovery.ready?(client?"Develop saved rough":"Develop saved rough · up to $0.45"):recovery.feedback?"Check original redraw · no charge":"Check original drawing · no charge"}</button>
      <button className={s.link} type="button" onClick={dismissRecovery}>Dismiss recovery</button>
    </div>}
    {error && <p className={s.warn} role="alert">{error} No automatic retry was made.</p>}
  </div>;


  const pendingChange=busy||selecting||markBusy||archive.saving||packing;
  const locked=pendingChange||!!archive.failure||stale||!archive.record;
  // Share the same selection rule when resuming an earlier study.
  const eligible=!!choice&&hasTrio&&completeLogoSet(study,book,choice);
  if(client && screen!=="logos" && choice && eligible && archive.record && study){
    return <div className={clientStyle.page} data-testid="client-logo">
      {screen==="confirmed"?<>
        <LogoHeader stage="logos" back={returnToLogos} disabled={pendingChange}/>
        <LogoSelected record={archive.record} choice={choice} back={returnToLogos} disabled={locked}
          proceed={wantsMark?openMark:showTypography}/>
      </>:screen==="mark"?<>
        <LogoHeader stage="mark" markLabel={brief.secondary==="monogram"?"Monogram":"Symbol"} back={returnToLogos} toLogos disabled={pendingChange}
          onLogos={returnToLogos} onType={locked?undefined:showTypography}/>
        <ClientMark project={client.project} token={client.token} onBusyChange={setMarkBusy} record={archive.record} choice={choice} change={archive.change}
          failure={archive.failure} saving={archive.saving} onContinue={showTypography}/>
      </>:screen==="transition"
        ?<><LogoHeader stage="type" back={returnToLogos} toLogos disabled={archive.saving}/>
          <LogoTypeTransition name={archive.record.brief.name} onComplete={()=>setScreen("type")}/></>
        :<StudyJourney studioToken={client.token} onMark={openMark} record={archive.record} choice={choice} change={archive.change}
          project={client.project} back={returnToLogos} saving={archive.saving} failure={archive.failure} />}
      <div role="status" className={s.note}>{saveTime} {retrySave}</div>
    </div>;
  }
  if(client&&!study)return <div className={clientStyle.page} ref={top} tabIndex={-1} data-testid="client-logo">
    <LogoHeader stage="logos" back={briefPage==="brief"?back:()=>setBriefPage(briefPage==="styles"?"brief":"styles")} disabled={busy||archive.saving}/>
    {researching?progress:<ClientLogoBrief page={briefPage} onPage={setBriefPage} client={client} brief={brief} setBrief={setBrief} topic={publicTopic} setTopic={setTopic}
      consent={consent} confirm={value=>{setConsent(value);setError("")}} canStart={canStart}
      busy={busy} start={start} progress={progress} saved={archive.list} restore={restore}
      warning={archive.listError||archive.failure||error} reload={reload}/>}
  </div>;
  const clientHeader=client&&<LogoHeader stage="logos" markLabel={brief.secondary==="monogram"?"Monogram":"Symbol"} includeMark={wantsMark||!!archive.record?.core} back={back} disabled={pendingChange}
    onMark={eligible&&!locked?openMark:undefined} onType={eligible&&!locked?showTypography:undefined}/>;
  const finishAction=client&&!hasTrio&&result?.completionTicket&&!stale?
    <button type="button" data-testid="complete-logo-trio" className={s.primary}
      disabled={!canStart||locked} onClick={()=>void finishSet()}>Finish my 3 logos</button>:null;
  const lab=<div className={s.lab+(client?" "+s.client:"")} data-testid="paid-logo-lab">
    <div className={s.wrap} tabIndex={-1} ref={top}>
      {!client&&<div className={s.top}>
        <div className="imprint-brand-lockup"><ImprintMark decorative/><span className={s.wordmark}>imprint.</span></div>
        <span className={s.label}>Lab 02 / Logo</span>
        <a href="/logo?mode=vector" target="_blank" rel="noopener noreferrer" className={s.link}>Vector layout tool ↗</a>
      </div>}

      {researching?progress:!study ? <div className={s.split}>
        <div className={s.intro}>
          <span className={s.label}>Identity System / 01</span>
          <h1>Logo<br/><em>sketchbook</em></h1>
          <p className={s.lead}>Get three distinct logos for your brand. Each comes with its story and a sketch showing how the idea took shape. You choose which one to take forward.</p>
          {linked ? <div className={s.project} aria-live="polite">
            {projectError ? <div role="alert" data-testid="project-brief-error">
              <p>{projectError}</p>
              <button type="button" className={s.link} onClick={()=>setRefresh(v=>v+1)}>Reload project</button>
            </div> : project && access?.authorized ? <div data-testid="project-brief">
              <span className={s.label}>From your project</span>
              <h3>{project.brief.name}</h3>
              <p>{project.sources.join(" · ")}</p>
              <p className={s.note}>Review the brief and fill in any gaps. Edits here apply only to this logo test.</p>
              <button type="button" className={s.link} disabled={busy||archive.saving}
                onClick={()=>{setConsent(false);setProject(undefined);setError("");setBrief(blank);setTopic("");archive.reset();}}>
                Reload original brief
              </button>
            </div> : access?.authorized && <p>Loading the project brief…</p>}
            <a href="/admin" className={s.link} target="_blank" rel="noreferrer">Project reports ↗</a>
          </div> : <div className={s.examples}>
          {access?.authorized && <a className={s.link} href="/admin" target="_blank" rel="noreferrer"
            title="Open the logo brief from a completed Ava report or naming review">Use an IMPRINT project ↗</a>}
          {access?.authorized && !busy && <FoldStudy/>}
          <button className={s.link} data-testid="paid-example" type="button" disabled={busy}
            onClick={()=>{archive.reset();setAutoResearch(false);setBrief(example);setTopic("independent bookbinding London");setConsent(false);setError("");}}>
            Try Folio Press <span aria-hidden="true">↘</span>
          </button>
          </div>}
          {accessPanel}
          {access?.authorized && !linked && <div className={s.savedList}>
            {archive.listError && <p className={s.warn} role="alert">{archive.listError}</p>}
            {!!archive.list.length && <>
              <span className={s.label}>On this browser · {archive.list.length} saved</span>
              {archive.list.map(item=><button key={item.id} type="button" className={s.link} data-testid="paid-open-case"
                disabled={busy||checking||archive.reading||!item.updated} onClick={()=>void restore(item.id)}>
                {item.name} {item.updated && <small>{new Date(item.updated).toLocaleString()}</small>} ↗
              </button>)}
            </>}
          </div>}
        </div>
        <form className={s.form} onSubmit={start} aria-describedby={validationError?"logo-validation-error":undefined}
          onInputCapture={()=>setValidationError("")} onInvalidCapture={event=>{event.preventDefault();setValidationError(revealLogoValidation(event.currentTarget));}}>
          {validationError&&<p id="logo-validation-error" role="alert">{validationError}</p>}
          <fieldset className={s.fields} disabled={busy||needsProject||historical}>
            {historical && <p className={s.note}>Saved project brief. For a new test, open the current project in Admin.</p>}
            <span className={s.label}>01 / The brief</span>
            <h2>The name & its story</h2>
            {field("name","Brand name","Include any accents")}
            {field("meaning","What does the name mean?","Origin, pronunciation or the story behind it",2,true)}
            {field("business","What do you offer?","Hand-bound books in small editions",2)}
            {field("audience","Who is it for?","Independent photographers")}
            {field("positioning","Why choose this business?","Every copy is sewn by hand",2,true)}
            <div className={s.rule}/>
            <span className={s.label}>02 / Art direction</span>
            <h2>How it should feel</h2>
            {field("personality","Brand character","Quiet, precise, tactile")}
            {field("use","Where will the logo appear?","An impression on a linen cover")}
            {access?.authorized && <>
              <label className={s.field}>Would you like a mark that works without the full name?
                <select data-testid="paid-secondary" value={brief.secondary??"none"} onChange={e=>{
                  const secondary=e.target.value as LogoBrief["secondary"];
                  setBrief(old=>({...old,secondary,initials:secondary==="monogram"?logoInitials(old.name):undefined}));
                  setConsent(false);setError("");
                }}>
                  <option value="none">Just the logo</option>
                  <option value="monogram">Logo with a monogram</option>
                  <option value="symbol">Logo with a standalone symbol</option>
                  <option value="surprise">Surprise me</option>
                </select>
              </label>
              {brief.secondary==="monogram" && <label className={s.field}>Letters to combine · one to three
                <input data-testid="paid-initials" type="text" required maxLength={24} value={brief.initials??""}
                  onChange={e=>{setBrief({...brief,initials:e.target.value.normalize("NFC")});setConsent(false);setError("");}}/>
              </label>}
              {brief.secondary && brief.secondary!=="none" && <p className={s.note}>Each direction explores the logo, the separate mark and how they fit together. Review the editable mark independently. No extra image requests.</p>}
            </>}
            {field("avoid","What should the artist avoid?","Common symbols, clichés or colours",2,true)}
            {field("research","Reference notes","Useful observations, materials or cultural context",3,true)}
            <div className={s.rule}/>
            <span className={s.label}>03 / Market research</span>
            <h2>What to look up</h2>
            {access?.authorized && canCompareModel && <label className={s.check}>
              <input type="checkbox" data-testid="paid-auto-research" checked={autoResearch}
                onChange={e=>{setAutoResearch(e.target.checked);setConsent(false);setError("");}}/>
              <span>Let IMPRINT choose the searches from my offer</span>
            </label>}
            {automatic ? <div className={s.note} data-testid="paid-query-preview" aria-live="polite">
              {previewTopic ? <>
                <strong>Public searches</strong>
                <ul>{marketQueries(previewTopic).map(q=><li key={q}>{q}</li>)}</ul>
                Check both searches for personal details or confidential terms before enabling paid AI.
              </> : "Describe the product or service in your offer, or switch to manual keywords. No search has started."}
            </div> : <>
            <label className={s.field}>Public search keywords
              <input name="publicTopic" type="text" value={publicTopic} minLength={2} maxLength={85} required
                placeholder={linked?"Public category":"independent bookbinding"} onChange={e=>{setTopic(e.target.value);setConsent(false);setError("");}}/>
            </label>
            <p className={s.note}>Use up to ten public keywords about the category. Location is optional. Keep contact details, URLs and confidential material out of all fields.</p>
            </>}
            {access?.authorized && canCompareModel && <label className={s.field}>Drawing model · admin test
              <select data-testid="paid-model" value={sunburst?"sunburst":"flare"} disabled={busy||checking}
                onChange={e=>{setSunburst(e.target.value==="sunburst");setConsent(false);setError("");}}>
                <option value="flare">Flare · High quality</option>
                <option value="sunburst">Sunburst · High quality</option>
              </select>
              <span className={s.note}>The same model draws all three logos. Changing it requires a new study.</span>
            </label>}
            <div className={s.confirm}>
              <div className={s.row}>
                <strong>Paid test</strong>{enough && <strong>Up to {dollars(maximum)}</strong>}
              </div>
              {enough && access && <p>One research pass up to {dollars(access.studyCents)}, then three annotated logo sketches up to {dollars(access.sketchCents)} each. Choosing or switching is free. Optional redraws cost extra.</p>}
              <label className={s.check}>
                <input type="checkbox" data-testid="paid-consent" checked={consent} disabled={!canStart}
                  required onChange={e=>setConsent(e.target.checked)}/>
                <span>I’ve reviewed the spelling and brief. Enable paid AI for this admin test only. Share the reviewed brief and drawings with {access?.providerLabel??"the selected provider"} for planning, drawing and critique, and public search keywords with Firecrawl.</span>
              </label>
              <p className={s.note}>Studies save automatically in this browser, encrypted for admin access. Download a private ZIP before changing devices, clearing site data or rotating the admin key.</p>
              <button className={s.primary} type="submit" data-testid="paid-start" disabled={!consent||!canStart}>
                {busy?"Working…":"Generate 3 logos"} <span aria-hidden="true">→</span>
              </button>
              {!enough && !checking && <button className={s.link} type="button" onClick={()=>focus(top)}>Review admin access ↑</button>}
            </div>
          </fieldset>
          {progress}
        </form>
      </div> : <div data-testid="paid-results">
        {client?<>{progress}
          {stale&&<p className={s.warn} role="alert">Your brief has changed. You can still view and download this earlier study.</p>}
          {hasTrio||partial?<WordmarkComparison key={archive.record?.id} name={brief.name} token={client.token}
            finishAction={finishAction}
            study={study} book={book} record={archive.record} choice={choice}
            stageIndex={stage?.index} saving={selecting} locked={locked} select={select}
            openMark={openMark} showTypography={showTypography}
            details={(index,version,latest)=><Drawing index={index} name={brief.name} concept={study.directions[index]}
              versions={book[index]??[]} review={{version,latest}} record={archive.record} change={archive.change}
              locked={locked} active={stage?.index===index} queued={!!stage&&stage.index<index&&!book[stage.index]}
              choice={choice} choose={select} frame={frame} draw={draw}
              canDraw={canDraw&&(hasTrio||(!book[index]?.length&&!archive.record?.drafts?.[index]))} price=""
              canPay={canStart&&canDraw&&!locked} refinements={refinements}/>}
          />:<div className={s.resultHead}><h1>Research for {brief.name}</h1></div>}
        </>:<div className={s.resultHead}>
          <span className={s.label}>Identity System / Logo</span>
          <h1>{brief.name}</h1>
          <div className={s.row}>
            <p className={s.lead} aria-live="polite">{choice
              ? "Your choice · "+study.directions[choice.index].title+" · v"+(choice.version+1)
              : hasTrio ? "Choose the logo that feels most like "+brief.name+"." : "Research and design notes"}</p>
            <button type="button" data-testid="paid-save-study" className={s.link}
              onClick={()=>saveResearch(brief.name,study,choice)}>Download stories and research ↓</button>
          </div>
          {access?.authorized && archive.record && <div className={s.archiveBar}>
            <div>
              {archive.failure ? <strong>Save interrupted</strong> : archive.saving ? "Saving…" :
                <strong data-testid="paid-saved">Saved in this browser</strong>}
              <p className={s.note}>The private ZIP contains your brief, original artwork and decision history. Keep a copy before clearing browser data.</p>
              {!result?.ticket && hasTrio && <p className={s.note}>Reopened for review. Further drawing is available only in the original session.</p>}
            </div>
            <button type="button" className={s.secondary} data-testid="paid-case-zip" disabled={packing||busy||archive.saving}
              onClick={()=>void exportStudy()}>{packing?"Preparing…":"Download case study ZIP ↓"}</button>
          </div>}
        </div>}
        {!client&&progress}
        {!hasTrio&&!partial && <p role="alert" className={s.warn}>{result?.message || "A full set of three logos was unavailable. No image requests were sent."}</p>}
        {client&&finishAction&&<div className={s.draft}>
          {partial&&result?.message&&<p role="status">{result.message}</p>}
          <p>We’ll keep your research and saved drawings and ask {client.providerLabel||"the same provider"} only for what’s missing.
            {!client.testing&&" This uses up to $2.80 from the shared budget."}</p>
          {!partial&&finishAction}
        </div>}
        {client&&!busy&&!stale&&!canDraw&&!result?.completionTicket&&!completeLogoSet(study,book)&&!recovery&&
          <p className={s.note}>Return to the brief to start a new set. Your saved work stays here.</p>}
        {!client && access?.authorized && hasTrio && archive.record && !archive.record.clientStudy &&
          <AdminTrioReview key={archive.record.id} book={book}/>}
        {!client && hasTrio && <section className={s.gallery} aria-label="Compare three logos">
          {study.directions.map((concept,index)=><Drawing key={index} name={brief.name} index={index}
            concept={concept} versions={book[index]??[]} active={stage?.index===index} canPay={canStart&&canDraw}
            frame={frame} record={access?.authorized?archive.record:null} change={archive.change} locked={busy||!!archive.failure}
            choice={choice} choose={select} canDraw={canDraw} queued={!!stage && stage.index<index && !book[stage.index]}
            refinements={refinements} price={minimum>0 ? dollars(minimum) : "unavailable"} draw={draw}/>)}
        </section>}
        {client&&<div className={s.files}>
          {archive.record&&<div>
            <div role="status">{archive.failure?"Save interrupted":archive.saving?"Saving…":
              saveTime}</div>
            <p className={s.note}>The private ZIP includes the brief, original artwork and decisions.</p>
            {!result?.ticket&&hasTrio&&<p className={s.note}>Only the original session can request new logo drawings.</p>}
          </div>}
          <div className={s.inline}>
            <button type="button" className={s.link} data-testid="paid-save-study"
              onClick={()=>saveResearch(brief.name,study,choice)}>Download stories and research</button>
            {archive.record&&<button type="button" className={s.link} data-testid="paid-case-zip"
              disabled={pendingChange} onClick={()=>void exportStudy()}>{packing?"Preparing…":"Download case study ZIP"}</button>}
          </div>
        </div>}
        {(client||access?.authorized) && archive.record && <>
          <CoreMark record={archive.record} change={archive.change} disabled={client?locked:busy||!!archive.failure}/>
          {client?<details className={s.history}><summary>Creative journal and history</summary>
            <CaseJournal record={archive.record} change={archive.change} disabled={locked}/>
          </details>:<CaseJournal record={archive.record} change={archive.change} disabled={busy||!!archive.failure}/>}
        </>}
        {!client && !hasTrio && study.directions.map((d,index)=><div className={s.draft} key={index}>
          <h3>{d.title}</h3><p>{d.idea}</p><p>{d.rationale}</p>
        </div>)}
        {!client && access?.authorized && study.researchMode==="auto" && !archive.record?.clientStudy &&
          <details className={s.note}><summary>Searches chosen from the offer</summary>
            <ul>{study.queries?.map(q=><li key={q}>{q}</li>)}</ul>
          </details>}
        {!client && access?.authorized && study.exploration && !archive.record?.clientStudy &&
          <AdminExploration plan={study.exploration}/>}
        <div className={s.research}>
          <details open={client?false:!canDraw}>
            <summary>Research and sources</summary>
            {study.references?.length?<div data-testid="visual-evidence">
              <h3>What we saw</h3>
              {study.references.map(ref=><div key={ref.source}><p><strong>Source {ref.source}</strong> {ref.observation}</p>
                <p>{ref.avoid}</p></div>)}
              <p className={s.note}>Only the numbered observations above come from image review. The links include other search results.</p>
            </div>:study.findings.map((finding,i)=><p key={i}>{finding}</p>)}
            <h3>Sources</h3>
            {study.sources.map((source,i)=>{
              const link=safeLink(source.url);
              return link ? <a className={s.source} key={i} href={link.href} rel="noopener noreferrer" target="_blank">
                <span>{study.references?.length?(i+1)+". ":""}{source.title||link.hostname}<small>{link.hostname}</small>
                  {source.description && <small>{source.description}</small>}</span><span aria-hidden="true">↗</span>
              </a> : null;
            })}
          </details>
          {!client&&<div>
            {accessPanel}
            <div className={s.summary}>
              <div className={s.row}><span>Research</span><strong>{cost(study.costUSD)}</strong></div>
              <div className={s.row}><span>Estimated total</span><strong>{completedCost}</strong></div>
              <p className={s.note}>Costs use recorded usage and the admin price table. Unpriced search credits retain their full reserved allowance. These estimates are not provider invoices. The budget rounds each step up to the next cent.</p>
            </div>
          </div>}
        </div>
        <div className={s.reset}>
          {resetting ? <>
            <p>{archive.failure?"Some changes haven’t saved. Download your ZIP first.":client?"This study stays in your project.":"This closes the view. The saved study stays on this browser."} {historical?"Reopen the brief from Admin.":client?"You’ll return to your current project.":"The brief stays."} {!client&&"The budget won’t reset."}</p>
            <div className={s.inline}>
              <button type="button" className={s.secondary} onClick={reset} disabled={busy||archive.saving||packing}>{client?"Close study":"Clear results"}</button>
              <button type="button" className={s.link} onClick={()=>setResetting(false)}>Cancel</button>
            </div>
          </> : <button type="button" className={s.link} disabled={busy} onClick={()=>setResetting(true)}>Return to the brief</button>}
        </div>
      </div>}
    </div>
  </div>;
  return client?<div className={clientStyle.page}>{clientHeader}{lab}</div>:lab;
}
