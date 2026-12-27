"use client";

import {useEffect,useState,type ReactNode} from "react";
import {sameChoice,type CaseRecord,type Choice,type Sketch,type SketchBook,type Study} from "../../src/lib/identity-engine/logo-case";
import {detectCrop} from "../../src/lib/identity-engine/logo-proof";
import type {LogoCrop} from "../../src/lib/identity-engine/logo-crop";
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

// The comparison clips the original in CSS. Never regenerate, overwrite or
// extract lettering from a substitute font. Fall back to the full sheet when
// the saved study has no reliable crop.
function Thumbnail({sketch,label}:{sketch:Sketch;label:string}) {
  const [crop,setCrop]=useState<LogoCrop|null|undefined>(sketch.crop);
  const [size,setSize]=useState({width:0,height:0});
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    if(sketch.crop!==undefined)return;
    let live=true;
    void detectCrop(sketch.image).then(box=>{if(live)setCrop(box);}).catch(()=>{if(live)setCrop(null);});
    return ()=>{live=false;};
  },[sketch]);
  if(failed)return <>Preview unavailable</>;
  const frame=crop && crop.width>0 && crop.height>0 && crop.x>=0 && crop.y>=0 &&
    crop.x+crop.width<=size.width && crop.y+crop.height<=size.height ? crop:null;
  return <span className={s.imageFrame} data-cropped={!!frame} style={frame?{
    width:"min(90%, "+82*frame.width/frame.height+"cqh)",aspectRatio:frame.width+" / "+frame.height,
  }:undefined}>
    <img data-testid="paid-sketch" src={sketch.image} alt={label}
      onLoad={e=>setSize({width:e.currentTarget.naturalWidth,height:e.currentTarget.naturalHeight})}
      onError={()=>setFailed(true)} style={frame?{
        width:100*size.width/frame.width+"%",height:100*size.height/frame.height+"%",
        left:-100*frame.x/frame.width+"%",top:-100*frame.y/frame.height+"%",
      }:undefined}/>
  </span>;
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
  const affected=[
    record?.core&&"standalone mark",record?.typography&&"typography",
    record?.palette&&"colour palette",record?.review&&"identity confirmation",
  ].filter(Boolean).join(", ");
  const noun=openMark?"wordmark":"logo";
  return <section className={s.comparison} aria-label={"Compare three "+noun+"s for "+name}>
    <h1>Choose a {noun}</h1>
    <div className={s.faces} role="group" aria-label="Preview a direction">
      {study.directions.map((direction,i)=>{
        const revision=versionOf(i),image=book[i]?.[revision];
        const current=sameChoice(choice,{index:i,version:revision});
        return <div key={i} data-testid="paid-direction">
          <button type="button" className={s.preview} data-testid="paid-choose"
            aria-pressed={index===i} onClick={()=>preview(i)} disabled={saving}
            aria-label={"Preview "+direction.title+(image?", version "+(revision+1):"")+(current?", saved":"")}>
            <span className={s.surface}>
              {image?<Thumbnail key={revision} sketch={image} label={name+" · "+direction.title}/>
                :<span>{stageIndex===i?"Drawing…":stageIndex!==undefined&&stageIndex<i?"Up next":"Concept only"}</span>}
            </span>
            <span>{direction.title}{current&&<small>Saved</small>}</span>
            <span className={s.pick} aria-hidden="true"/>
          </button>
        </div>;
      })}
    </div>
    <div className={s.decision}>
      <div>
        <div aria-live="polite">
          <h2>{concept.title}</h2>
          {versions.length>1&&<div className={s.inline} role="group" aria-label="Sketch versions">
            {versions.map((_,i)=><button key={i} type="button" className={s.version}
              aria-pressed={version===i} disabled={saving} onClick={()=>preview(index,i)}>
              {i===0?"Original":"Version "+(i+1)}</button>)}
          </div>}
          <p data-testid="paid-story">{concept.idea}</p>
        </div>
        {sketch&&!chosen&&choice&&affected&&<p className={s.warning} data-testid="wordmark-warning" role="status">
          Switching to this {noun} clears the current {affected}. Your previous choices stay in the history.
        </p>}
      </div>
      <div className={s.decisionButtons}>
        {sketch&&(chosen?<>{openMark&&<button type="button" className={record?.core?s.link:s.action}
          disabled={locked} data-testid="open-mark" onClick={openMark}>{record?.core?"Review your mark":"Develop your mark"}</button>}
          <button type="button" className={openMark&&!record?.core?s.link:s.action}
            disabled={locked} data-testid="continue-typography" onClick={showTypography}>Continue to typography <NextArrow/></button>
        </>:<button type="button" className={s.action} disabled={locked} data-testid="use-wordmark"
          onClick={()=>select({index,version})}>{saving?"Saving…":choice?"Switch "+noun:"Use this "+noun} <NextArrow/></button>)}
        {!chosen&&choice&&<button type="button" className={s.link} disabled={saving}
          onClick={()=>preview(choice.index,choice.version)}>Back to my choice</button>}
      </div>
    </div>
    {study.directions.map((_,i)=><div key={i} hidden={index!==i}>
      {details(i,versionOf(i),()=>setRevisions(current=>({...current,[i]:undefined})))}
    </div>)}
  </section>;
}
