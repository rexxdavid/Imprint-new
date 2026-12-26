"use client";

import {useEffect,useRef,useState} from "react";
import {casePackage,downloadFile,filePart,sameChoice,type CaseRecord,type Choice,type Change} from "../../src/lib/identity-engine/logo-case";
import type {LogoProject} from "../../src/lib/identity-engine/logo-contract";
import {markSvg} from "../../src/lib/identity-engine/mark-art";
import {LogoHeader} from "./LogoIntroduction";
import ClientTypography,{SelectedSketch} from "./ClientTypography";
import ClientPalette from "./ClientPalette";
import SectionTransition from "./SectionTransition";
import s from "./study-journey.module.css";

type Props={
  record:CaseRecord;choice:Choice;change:Change;saving:boolean;failure:string;
  project:Omit<LogoProject,"sessionId">;back:()=>void;
};
type Step="type"|"to-colour"|"colour"|"to-review"|"review";

export default function StudyJourney(props:Props){
  const {record,choice,change,saving,failure,project,back}=props;
  const [step,setStep]=useState<Step>("type");
  function go(next:Step){
    window.scrollTo(0,0);
    setStep(next);
  }
  const type=record.typography;
  const name=record.brief.name;
  const rules=record.source?.styleEvidence;
  const stale=record.source?.sourceRevision!==project.sourceRevision;
  const protectedType=[rules?.typeLock,project.styleEvidence?.typeLock].some(lock=>lock&&lock!=="open");
  const protectedColour=[rules?.colourLock,project.styleEvidence?.colourLock].some(lock=>lock&&lock!=="open");
  const review=step==="review"||step==="to-review";
  const onType=step==="type";
  const header=<LogoHeader disabled={saving} toLogos={onType}
    destination={onType?undefined:review?"palette":"type"}
    back={onType?back:()=>go(review?"colour":"type")}/>;
  if(stale||protectedType||(!onType&&protectedColour)){
    const asset=protectedType?"typography":"colour palette";
    return <>{header}<section className={s.stage} role="status">
      <h1>{stale?"This brief has changed.":"Your "+asset+" is protected."}</h1>
      <p>{stale?"This sketch belongs to an earlier brief. Return to your logos to review the saved study.":
        "Your brief asks us to keep or carefully refine the existing "+asset+". We’ve paused here to preserve that choice."}</p>
    </section></>;
  }
  if(onType||!type)return <>{header}<ClientTypography {...props} onContinue={()=>go("to-colour")}/></>;
  if(step==="to-colour"||step==="to-review")return <>{header}
    <SectionTransition to={review?"review":"colour"} name={name} onComplete={()=>go(review?"review":"colour")}/>
  </>;
  if(step==="colour")return <>{header}<ClientPalette record={record} saving={saving} failure={failure}
    onSelect={palette=>{
      if(saving||failure)return;
      void change({palette:{...palette,logo:choice,typeAt:type.at,at:new Date().toISOString()}},
        "Colour palette selected",palette.title);
    }} onContinue={()=>go("to-review")}/></>;
  return <>{header}<StudyReview record={record} choice={choice} saving={saving} failure={failure} change={change}/></>;
}

function StudyReview({record,choice,saving,failure,change}:Omit<Props,"back"|"project">){
  const {brief,typography:type,palette,review,core}=record;
  const [exporting,setExporting]=useState(false);
  const [exportError,setExportError]=useState(false);
  const h=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{h.current?.focus({preventScroll:true});},[]);
  if(!type||!palette||!sameChoice(type.logo,choice)||!sameChoice(palette.logo,choice)||palette.typeAt!==type.at)
    return <p className={s.stage} role="alert">Return to colour and select a palette for this pairing.</p>;
  const confirmed=review&&sameChoice(review.logo,choice)&&review.typeAt===type.at&&review.paletteAt===palette.at;
  const mark=core&&sameChoice(core,choice)?record.marks[core.index]?.[core.mark]:undefined;
  const title=record.study!.directions[choice.index].title+" · v"+(choice.version+1);
  const [canvas,ink]=palette.roles;
  async function download(){
    setExportError(false);setExporting(true);
    try{downloadFile(filePart(brief.name)+"-case-study.zip",await casePackage(record));}
    catch{setExportError(true);}
    finally{setExporting(false);}
  }
  return <section className={s.stage} data-testid="identity-review">
    <span className={s.tag}>Identity System / Review</span>
    <h1 ref={h} tabIndex={-1}>{brief.name}, together.</h1>
    <div className={s.grid}>
      <div>
        <div className={s.art}>
          <div><SelectedSketch sketch={record.book[choice.index][choice.version]} label={brief.name+" · "+title}/></div>
          {mark&&<img src={"data:image/svg+xml;charset=utf-8,"+encodeURIComponent(markSvg(mark.art,mark.ink))} alt="Selected standalone mark"/>}
        </div>
        <p>Logo · {title}{mark?" and standalone mark":""}</p>
      </div>
      <div className={s.preview} style={{background:canvas.hex,color:ink.hex}}>
        <span className={s.tag}>Primary · {type.display} · {type.weight}</span>
        <div style={{fontFamily:'"'+type.display+'"',fontWeight:type.weight}}>{brief.name}</div>
        <span className={s.tag}>Supporting · {type.body} · {type.bodyWeight??400}</span>
        <p style={{fontFamily:'"'+type.body+'"',fontWeight:type.bodyWeight??400}}>{record.study!.directions[choice.index].idea}</p>
      </div>
    </div>
    <div className={s.colour}><h2>{palette.title}</h2><span>Text contrast {palette.contrast.toFixed(2)} to 1</span></div>
    <div className={s.strip} aria-hidden="true">
      {palette.roles.map(r=><i key={r.role} style={{background:r.hex,flex:r.proportion}}/>)}
    </div>
    <ul className={s.key}>
      {palette.roles.map(r=><li key={r.role}><i style={{background:r.hex}}/>
        <div><strong>{r.name}</strong><span>{r.role} · {r.proportion}%</span><code>{r.hex}</code></div>
      </li>)}
    </ul>
    <div className={s.footer}>
      <div><h2>{confirmed&&!saving&&!failure?<span data-testid="study-confirmed">Direction confirmed ✓</span>:"Ready to confirm?"}</h2>
        <p>Saved in this browser for design review. Final artwork and production approval come later.</p>
        <div role="status">{failure|| (saving?"Saving…":exportError?"Couldn’t prepare your study. Try downloading again.":"")}</div>
      </div>
      <div className={s.actions}>
        {!confirmed&&<button type="button" data-testid="confirm-study" disabled={saving||!!failure||exporting}
          onClick={()=>void change({review:{logo:choice,typeAt:type.at,paletteAt:palette.at,at:new Date().toISOString()}},
            "Identity direction confirmed",title+" · "+type.display+" + "+type.body+" · "+palette.title)}>
          Confirm identity direction</button>}
        <button type="button" className={s.download} disabled={saving||exporting} onClick={download}>
          {exporting?"Preparing…":"Download study ZIP ↓"}</button>
      </div>
    </div>
  </section>;
}
