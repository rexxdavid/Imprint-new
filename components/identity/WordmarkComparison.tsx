"use client";

import {useCallback,useEffect,useRef,useState,type ReactNode} from "react";
import {sameChoice,selectableSketch,type CaseRecord,type Choice,type Sketch,type SketchBook,type Study} from "../../src/lib/identity-engine/logo-case";
import {detectCrop} from "../../src/lib/identity-engine/logo-proof";
import type {LogoCrop} from "../../src/lib/identity-engine/logo-crop";
import {logoFormLabel} from "../../src/lib/identity-engine/logo-strategy";
import {proofSize,sampleSize,reduceInk,similarProofs} from "../../src/lib/identity-engine/logo-visual-review";
import v from "./logo-visual-review.module.css";
import {NextArrow} from "./LogoIntroduction";
import s from "./paid-logo.module.css";

type Props = {
  name:string; study:Study; book:SketchBook;
  record:CaseRecord|null; choice:Choice|null;
  stageIndex?:number; locked:boolean; saving:boolean;
  select:(choice:Choice)=>void;
  openMark?:()=>void; showTypography:()=>void;
  details:(index:number,version:number,latest:()=>void)=>ReactNode;
};

type Mode="original"|"small"|"reverse";
type Report=(index:number,proof:HTMLCanvasElement|null)=>void;

function drawProof(image:HTMLImageElement,crop:LogoCrop,target:HTMLCanvasElement){
  if(image.naturalWidth>4096||image.naturalHeight>4096||!image.src.startsWith("data:image/"))return false;
  const temp=document.createElement("canvas");
  temp.width=temp.height=sampleSize;
  const ctx=temp.getContext("2d"),output=target.getContext("2d");
  if(!ctx||!output)return false;
  const scale=sampleSize/Math.max(crop.width,crop.height);
  const w=crop.width*scale,h=crop.height*scale;
  ctx.imageSmoothingQuality="high";
  ctx.drawImage(image,crop.x,crop.y,crop.width,crop.height,(sampleSize-w)/2,(sampleSize-h)/2,w,h);
  const proof=reduceInk(ctx.getImageData(0,0,sampleSize,sampleSize).data);
  if(!proof)return false;
  const pixels=output.createImageData(proofSize,proofSize);
  pixels.data.set(proof);
  output.putImageData(pixels,0,0);
  return true;
}

// The comparison clips the original in CSS. Never regenerate, overwrite or
// extract lettering from a substitute font. Fall back to the full sheet when
// the saved study has no reliable crop.
function Thumbnail({sketch,label,mode,blind,index,report}:{
  sketch:Sketch;label:string;mode:Mode;blind:boolean;index:number;report?:Report
}) {
  const source=useRef<HTMLImageElement>(null);
  const canvas=useRef<HTMLCanvasElement>(null);
  const [ready,setReady]=useState(false);
  const [detected,setCrop]=useState<LogoCrop|null>();
  const crop=sketch.crop===undefined?detected:sketch.crop;
  const [size,setSize]=useState({width:0,height:0});
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    if(sketch.crop!==undefined)return;
    let live=true;
    void detectCrop(sketch.image).then(box=>{if(live)setCrop(box);}).catch(()=>{if(live)setCrop(null);});
    return ()=>{live=false;};
  },[sketch]);
  const frame=crop && crop.width>0 && crop.height>0 && crop.x>=0 && crop.y>=0 &&
    crop.x+crop.width<=size.width && crop.y+crop.height<=size.height ? crop:null;
  useEffect(()=>{
    if(!report)return;
    let available=false;
    try{
      if(frame && source.current && canvas.current && !failed)
        available=drawProof(source.current,frame,canvas.current);
    }catch{ /* Canvas access is optional. Always leave the original accessible. */ }
    setReady(available);
    report(index,available?canvas.current:null);
    return ()=>report(index,null);
  },[index,frame,report,failed,sketch.image]);
  if(failed)return <>Preview unavailable</>;
  const small=mode!=="original";
  const hideSource=small || (blind&&!frame);
  return <>
    {report&&<canvas className={v.proof} ref={canvas} width={proofSize} height={proofSize}
      hidden={!small||!ready} role="img" aria-label={label+" reduced to 64 pixels"}/>}
    {hideSource&&(!small||!ready)&&<span className={v.missing}>
      {!size.width||crop===undefined?"Preparing preview…":small?"No small preview":"Show stories to see the full sheet"}
    </span>}
    <span className={s.imageFrame} aria-hidden={hideSource} data-cropped={!!frame} style={hideSource?{display:"none"}:frame?{
    width:"min(90%, "+82*frame.width/frame.height+"cqh)",aspectRatio:frame.width+" / "+frame.height,
  }:undefined}>
    <img ref={source} data-testid="paid-sketch" src={sketch.image} alt={label}
      onLoad={e=>setSize({width:e.currentTarget.naturalWidth,height:e.currentTarget.naturalHeight})}
      onError={()=>setFailed(true)} style={frame?{
        width:100*size.width/frame.width+"%",height:100*size.height/frame.height+"%",
        left:-100*frame.x/frame.width+"%",top:-100*frame.y/frame.height+"%",
      }:undefined}/>
  </span></>;
}

export default function WordmarkComparison({name,study,book,record,choice,stageIndex,locked,saving,
  select,openMark,showTypography,details}:Props){
  const [index,setIndex]=useState(choice?.index??0);
  const [revisions,setRevisions]=useState<Record<number,number|undefined>>(
    ()=>choice?{[choice.index]:choice.version}:{});
  function versionOf(i:number){return revisions[i]??(book[i]?.length??0)-1;}
  function preview(i:number,version?:number){
    setIndex(i);
    if(version!==undefined)setRevisions(current=>({...current,[i]:version}));
  }
  const version=versionOf(index);
  const chosen=sameChoice(choice,{index,version});
  const concept=study.directions[index];
  const versions=book[index]??[];
  const sketch=versions[version];
  const blocked=!!sketch&&!selectableSketch(sketch);
  const draft=record?.drafts?.[index];
  const ink=useRef<HTMLDialogElement>(null);
  const rejectedOnly=!sketch&&draft?.chosen==="neither";
  const wantsMark=record?.brief.secondary&&record.brief.secondary!=="none";
  const affected=[
    record?.core&&"standalone mark",record?.typography&&"typography",
    record?.palette&&"colour palette",record?.review&&"identity confirmation",
  ].filter(Boolean).join(", ");
  const adaptive=study.directions.some(direction=>!!direction.strategy);
  const noun=wantsMark&&!adaptive?"wordmark":"logo";
  const [mode,setMode]=useState<Mode>("original");
  const [blind,setBlind]=useState(false);
  const proofs=useRef<Array<HTMLCanvasElement|null>>([null,null,null]);
  const [overlap,setOverlap]=useState<[number,number][]>([]);
  const report=useCallback<Report>((i,canvas)=>{
    proofs.current[i]=canvas;
    try{
      const samples=proofs.current.map(node=>node?.getContext("2d")?.getImageData(0,0,proofSize,proofSize).data??null);
      setOverlap(similarProofs(samples));
    }catch{setOverlap([]);}
  },[]);
  const title=(i:number)=>blind?"Direction "+(i+1):study.directions[i].title;
  const ready=study.directions.filter((_,i)=>book[i]?.some(row=>selectableSketch(row))).length;
  const needsWork=study.directions.some((_,i)=>record?.drafts?.[i]?.chosen==="neither"||
    book[i]?.some(row=>!selectableSketch(row)));
  return <section className={s.comparison} aria-label={"Compare three "+noun+"s for "+name}>
    <h1>Choose a {noun}</h1>
    {needsWork&&stageIndex===undefined&&ready<study.directions.length&&
      <p className={s.availability} role="status" data-testid="review-count">
        {ready} of {study.directions.length} directions ready. You can inspect and download the other studies while they await refinement.
      </p>}
    {adaptive&&<div className={v.controls}>
      <div className={v.modes} role="group" aria-label="Preview size and contrast">
        {([["original","As drawn"],["small","64 px"],["reverse","64 px reverse"]] as const).map(([id,label])=>
          <button key={id} type="button" aria-pressed={mode===id} onClick={()=>setMode(id)}>{label}</button>)}
      </div>
      <button type="button" className={s.link} onClick={()=>setBlind(prev=>!prev)}>{blind?"Show stories":"Hide stories"}</button>
    </div>}
    <div className={s.faces} role="group" aria-label="Preview a direction">
      {study.directions.map((direction,i)=>{
        const revision=versionOf(i),image=book[i]?.[revision];
        const current=sameChoice(choice,{index:i,version:revision});
        const pair=record?.drafts?.[i];
        const rework=image?!selectableSketch(image):pair?.chosen==="neither";
        return <div key={i} data-testid="paid-direction">
          <button type="button" className={s.preview} data-testid="paid-choose"
            aria-pressed={index===i} onClick={()=>preview(i)} disabled={saving}
            aria-label={"Preview "+title(i)+(image?", version "+(revision+1):"")+(current?", saved":"")+(rework?", needs refinement":"")}>
            <span className={s.surface} data-proof-mode={mode}>
              {image?<Thumbnail key={revision} sketch={image} label={name+" · "+title(i)}
                mode={mode} blind={blind} index={i} report={adaptive?report:undefined}/>
                :pair&&stageIndex!==i?<span>{rework?"Pencils only":"Ink pending"}</span>
                :<span>{stageIndex===i?"Drawing…":stageIndex!==undefined&&stageIndex<i?"Up next":"Concept only"}</span>}
            </span>
            <span>{title(i)}{!blind&&direction.strategy&&<small>{logoFormLabel(direction.strategy.form)}</small>}
              {current&&<small>Saved</small>}{rework&&<small className={s.rework}>Needs refinement</small>}</span>
            <span className={s.pick} aria-hidden="true"/>
          </button>
        </div>;
      })}
    </div>
    {adaptive&&<div className={v.observations} role="status">
      {mode!=="original"&&<p>Single-colour previews use the original crops. Check the silhouette, spacing and any lettering at this size.</p>}
      {overlap.length>0&&<p>Similar silhouettes at 64 px in {overlap.map(([a,b])=>
        title(a)+" and "+title(b)).join(", ")}. Can you tell them apart?</p>}
    </div>}
    <div className={s.decision}>
      <div>
        <div aria-live="polite">
          <h2>{title(index)}</h2>
          {versions.length>1&&<div className={s.inline} role="group" aria-label="Sketch versions">
            {versions.map((_,i)=><button key={i} type="button" className={s.version}
              aria-pressed={version===i} disabled={saving} onClick={()=>preview(index,i)}>
              {i===0?"Original":"Version "+(i+1)}</button>)}
          </div>}
          {!blind&&<>
            <p data-testid="paid-story">{concept.idea}</p>
            {concept.strategy&&<div className={v.reason}>
              <p><strong>Why this form</strong> {concept.strategy.why}</p>
              <p><strong>{sketch?.development?"Visible detail":"Design intent"}</strong> {sketch?.development?.feature??concept.strategy.feature}</p>
              {sketch?.development&&<div data-testid={blocked?"critique-rework":"critique-ready"}>
                <p><strong>Independent AI critique</strong> {sketch.development.critique}</p>
                {sketch.development.fidelity&&sketch.development.creative&&
                  <div className={s.verdicts}>
                    <span>Fidelity · {sketch.development.fidelity==="pass"?"Pass":"Rework"}</span>
                    <span>Creative fit · {sketch.development.creative==="pass"?"Pass":"Rework"}</span>
                  </div>}
              </div>}
            </div>}
          </>}
        </div>
        {(blocked||rejectedOnly)&&<p className={s.warning} role="status">
          {blind?"Show stories to read the review.":rejectedOnly?"Neither pencil sketch passed the review.":"This version needs refinement before selection."}
        </p>}
        {sketch&&!blocked&&!chosen&&choice&&affected&&<p className={s.warning} data-testid="wordmark-warning" role="status">
          Switching to this {noun} clears the current {affected}. Your previous choices stay in the history.
        </p>}
      </div>
      <div className={s.decisionButtons}>
        {sketch&&(chosen&&!blocked?<>{openMark&&<button type="button" className={record?.core||!wantsMark?s.link:s.action}
          disabled={locked} data-testid="open-mark" onClick={openMark}>{record?.core?"Review your mark":wantsMark?"Develop your mark":"Take an icon from this logo"}</button>}
          <button type="button" className={wantsMark&&!record?.core?s.link:s.action}
            disabled={locked} data-testid="continue-typography" onClick={showTypography}>Continue to typography <NextArrow/></button>
        </>:<button type="button" className={s.action} disabled={locked||blocked} data-testid="use-wordmark"
          onClick={()=>select({index,version})}>{blocked?"Needs refinement":saving?"Saving…":choice?"Switch "+noun:"Use this "+noun} {!blocked&&<NextArrow/>}</button>)}
        {sketch?.development&&<>
          <button type="button" className={s.link} data-testid="inspect-ink" onClick={()=>ink.current?.showModal()}>Enlarge logo ↗</button>
          <dialog className={s.dialog} ref={ink} aria-label={title(index)+" ink drawing"}>
            <div className={s.row}>
              <span className={s.label}>{title(index)} · Ink drawing</span>
              <button type="button" className={s.link} onClick={()=>ink.current?.close()}>Close ×</button>
            </div>
            <img data-testid="ink-master" src={sketch.development.master} alt={title(index)+" original ink drawing"}/>
          </dialog>
        </>}
        {!chosen&&choice&&<button type="button" className={s.link} disabled={saving}
          onClick={()=>preview(choice.index,choice.version)}>Back to my choice</button>}
      </div>
    </div>
    {study.directions.map((_,i)=><div key={i} hidden={blind||index!==i}>
      {details(i,versionOf(i),()=>setRevisions(current=>({...current,[i]:undefined})))}
    </div>)}
  </section>;
}
