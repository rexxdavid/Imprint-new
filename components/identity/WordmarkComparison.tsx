"use client";

import {completeLogoSet} from "../../src/lib/identity-engine/client-logo-set";
import {TestingFeedback} from "../TestingFeedback";

import {useCallback,useEffect,useRef,useState,type ReactNode} from "react";
import {sameChoice,selectableSketch,type CaseRecord,type Choice,type Sketch,type SketchBook,type Study} from "../../src/lib/identity-engine/logo-case";
import {detectCrop} from "../../src/lib/identity-engine/logo-proof";
import type {LogoCrop} from "../../src/lib/identity-engine/logo-crop";
import {logoFormLabel} from "../../src/lib/identity-engine/logo-strategy";
import {proofSize,sampleSize,reduceInk,similarProofs} from "../../src/lib/identity-engine/logo-visual-review";
import v from "./logo-visual-review.module.css";
import {NextArrow} from "./LogoIntroduction";
import s from "./paid-logo.module.css";
import {LogoColourArt,separatePart} from "./LogoColourArt";
import {LogoInUse,applicationLabel} from "./IdentityApplication";
import {IdentitySpread,PreviewPicks,numberLabel} from "./IdentitySpread";
import spread from "./identity-spread.module.css";

type Props = {
  token?:string; name:string; study:Study; book:SketchBook;
  record:CaseRecord|null; choice:Choice|null;
  stageIndex?:number; locked:boolean; saving:boolean; finishAction?:ReactNode;
  select:(choice:Choice)=>void;
  openMark?:()=>void; showTypography:()=>void;
  details:(index:number,version:number,latest:()=>void)=>ReactNode;
};

type Mode="original"|"small"|"reverse";
type Extra="use"|"icon"|"lettering";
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
  // A historical annotated sheet can include a review stamp outside
  // the artwork. Show its cropped logo only, even during image load.
  const hideSource=small || (!frame&&(blind||sketch.development?.verdict==="rework"));
  return <>
    {report&&<canvas className={v.proof} ref={canvas} width={proofSize} height={proofSize}
      hidden={!small||!ready} role="img" aria-label={label+" reduced to 64 pixels"}/>}
    {hideSource&&(!small||!ready)&&<span className={v.missing}>
      {!size.width||crop===undefined?"Preparing preview…":small?"No small preview":blind?"Show stories to see the full sheet":"See the sketch below"}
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

export default function WordmarkComparison({token,name,study,book,record,choice,stageIndex,locked,saving,
  select,openMark,showTypography,details,finishAction}:Props){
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
  const practical=[sketch?.development?.feature,concept.strategy?.why,concept.rationale,concept.process?.application]
    .find(line=>line?.trim()&&line.trim()!==concept.idea.trim());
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
  const [extra,setExtra]=useState<Extra>();
  const briefDialog=useRef<HTMLDialogElement>(null);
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
  const complete=completeLogoSet(study,book);
  const canSelect=complete&&completeLogoSet(study,book,{index,version});
  const showArt=!!record&&!!sketch?.development?.master&&!blocked&&!blind;
  const linked=record?.core&&sameChoice(record.core,{index,version})&&chosen?record.marks[index]?.[record.core.mark]:undefined;
  const icon=linked?.component?.png??separatePart(sketch?.development,"icon");
  const lettering=separatePart(sketch?.development,"lettering");
  const part=showArt&&extra&&(extra==="use"||(extra==="icon"?(icon||linked):lettering))?extra:undefined;
  return <>
    <IdentitySpread testId="wordmark-comparison" tabs={{
      label:"Preview a direction",testId:"paid-choose",active:index,disabled:saving,
      choose:i=>preview(i),options:study.directions.map((direction,i)=>({
        title:title(i),detail:title(i)+(sameChoice(choice,{index:i,version:versionOf(i)})?", saved":"")+
          (!blind&&direction.strategy?", "+logoFormLabel(direction.strategy.form):"")
      }))
    }} actions={<>
      {record&&<button type="button" disabled={blind} onClick={()=>briefDialog.current?.showModal()}>Your brief <NextArrow/></button>}
        {finishAction||(sketch&&(chosen&&!blocked&&canSelect?<>{openMark&&<button type="button" className={record?.core||!wantsMark?s.link:s.action}
          disabled={locked} data-testid="open-mark" onClick={openMark}>{record?.core?"Review your mark":wantsMark?"Develop your mark":"Take an icon from this logo"}</button>}
          <button type="button" className={wantsMark&&!record?.core?s.link:s.action}
            disabled={locked} data-testid="continue-typography" onClick={showTypography}>Continue to typography <NextArrow/></button>
        </>:<button type="button" className={s.action} disabled={locked||blocked||!canSelect} data-testid="use-wordmark"
          onClick={()=>select({index,version})}>{blocked?"Drawing on hold":!complete?"Waiting for all three logos":!canSelect?"Choose another version":saving?"Saving…":choice?"Switch "+noun:"Choose "+noun+" "+numberLabel(index)} {!blocked&&<NextArrow/>}</button>))}
      {!finishAction&&!sketch&&<button type="button" disabled>Awaiting artwork</button>}
    </>}>
      <div className={spread.left}>
        {part==="use"&&record&&<LogoInUse brief={record.brief} source={sketch.development!.master}/>}
        {part==="icon"&&record&&<div className={spread.face}>{icon?<img src={icon} alt={name+" icon"}/>:
          <LogoColourArt record={record} choice={{index,version}} part="mark" ink="#161714"/>}</div>}
        {part==="lettering"&&<div className={spread.face}><img src={lettering} alt={name+" lettering"}/></div>}
        {study.directions.map((_,i)=>{
          const revision=versionOf(i),image=book[i]?.[revision];
          const pair=record?.drafts?.[i];
          return <div className={spread.face+" "+s.surface} key={i} data-testid="paid-direction"
            data-proof-mode={mode} hidden={i!==index||!!part}>
            {image?<>{image.development?.master&&mode==="original"&&!blind&&!blocked&&<img src={image.development.master} alt={name+" · "+title(i)}/>}
              <div hidden={!!image.development?.master&&mode==="original"&&!blind&&!blocked} className={s.thumb}>
                <Thumbnail key={revision} sketch={image} label={name+" · "+title(i)}
                  mode={mode} blind={blind} index={i} report={adaptive?report:undefined}/>
              </div></>:pair&&stageIndex!==i?<span>{pair.chosen==="neither"?"Pencils only":"Ink pending"}</span>
              :<span>{stageIndex===i?"Drawing…":stageIndex!==undefined&&stageIndex<i?"Up next":"Concept only"}</span>}
          </div>;
        })}
        <PreviewPicks<Mode|Extra> active={part??mode} label="Preview size and contrast"
          set={value=>{
            if(value==="use"||value==="icon"||value==="lettering"){setExtra(value);setMode("original");}
            else {setExtra(undefined);setMode(value);}
          }}
          options={[["original","Logo"],
            ...(showArt&&(icon||linked)?[["icon",linked?.kind==="monogram"?"Monogram":"Icon"]] as const:[]),
            ...(showArt&&lettering?[["lettering","Lettering"]] as const:[]),
            ...(showArt&&record?[["use",applicationLabel(record.brief)]] as const:[]),
            ...(adaptive?[["small","64 px"],["reverse","64 px reverse"]] as const:[])]}/>
    {adaptive&&<div className={v.observations} role="status">
      {mode!=="original"&&<p>Single-colour previews use the original crops. Check the silhouette, spacing and any lettering at this size.</p>}
      {overlap.length>0&&<p>Similar silhouettes at 64 px in {overlap.map(([a,b])=>
        title(a)+" and "+title(b)).join(", ")}. Can you tell them apart?</p>}
    </div>}
      </div>
      <div className={spread.right} aria-live="polite">
        <div className={spread.kicker}>{name} · {chosen?"Saved":"Logo"} {numberLabel(index)}</div>
        <h1>{title(index)}.</h1>
    {!complete&&stageIndex===undefined&&
      <p className={s.availability} role="status" data-testid="review-count">
        {ready===3?"Two directions use the same drawing. Refine one to complete your set.":
          ready+" of 3 logos ready. Finish the remaining artwork to choose your logo."}
      </p>}
          {versions.length>1&&<div className={s.inline} role="group" aria-label="Sketch versions">
            {versions.map((_,i)=><button key={i} type="button" className={s.version}
              aria-pressed={version===i} disabled={saving} onClick={()=>preview(index,i)}>
              {i===0?"Original":"Version "+(i+1)}</button>)}
          </div>}
        {!blind&&<>
          <p data-testid="paid-story">{concept.idea}</p>
          {practical&&<p className={spread.practical}>{practical}</p>}
        </>}
        {(blocked||rejectedOnly)&&<p className={s.warning} role="status">
          {rejectedOnly?"This direction needs new sketches before it can be finished.":
            sketch?.development?.fidelity==="rework"?
              "The drawing may differ from the sketch or be hard to read at a small size. Choose another version to continue.":
              "This drawing’s artwork check is incomplete. Choose another version to continue."}
        </p>}
        {sketch&&!blocked&&!chosen&&choice&&affected&&<p className={s.warning} data-testid="wordmark-warning" role="status">
          Switching to this {noun} clears the current {affected}. Your previous choices stay in the history.
        </p>}
        <div className={spread.links}>
        {sketch?.development&&<>
          <button type="button" className={s.link} data-testid="inspect-ink" onClick={()=>ink.current?.showModal()}>View larger ↗</button>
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
          {adaptive&&<button type="button" onClick={()=>setBlind(prev=>!prev)}>{blind?"Show stories":"Hide stories"}</button>}
          {!blind&&<button type="button" onClick={()=>document.getElementById("logo-sketch-details")?.scrollIntoView({block:"start"})}>Sketches and files ↓</button>}
        </div>
        {!blind&&concept.strategy&&<details className={spread.detail}><summary>About this logo</summary>
          <p>{concept.strategy.why}</p><p>{concept.strategy.feature}</p></details>}
        {record?.clientStudy&&sketch&&!blind&&<TestingFeedback token={token??""} stage="logo"
          item={"Logo "+numberLabel(index)+" · "+concept.title} version={[record.id,index,version].join("-")}/>}
        {record&&<dialog className={s.dialog} ref={briefDialog} aria-label="Your brief">
          <button type="button" onClick={()=>briefDialog.current?.close()}>Close ×</button>
          <h2>{record.brief.name}</h2><p>{record.brief.business}</p><p>{record.brief.audience}</p><p>{record.brief.personality}</p>
          <p>{record.brief.use}</p>{record.brief.avoid&&<p>{record.brief.avoid}</p>}
        </dialog>}
      </div>
    </IdentitySpread>
    <div id="logo-sketch-details">
    {study.directions.map((_,i)=><div key={i} hidden={blind||index!==i}>
      {details(i,versionOf(i),()=>setRevisions(current=>({...current,[i]:undefined})))}
    </div>)}
    </div>
  </>;
}
