"use client";

import {useEffect,useRef,useState} from "react";
import {sameChoice,type CaseRecord,type Choice,type Change,type Sketch} from "../../src/lib/identity-engine/logo-case";
import {detectCrop} from "../../src/lib/identity-engine/logo-proof";
import {typeSpecimens} from "../../src/lib/identity-engine/type-specimens";
import "@fontsource/figtree/400.css";
import "@fontsource/nunito-sans/800.css";
import "@fontsource/playfair-display/700.css";
import "@fontsource/instrument-sans/400.css";
import "@fontsource/libre-franklin/700.css";
import "@fontsource/source-sans-3/400.css";
import s from "./client-typography.module.css";

function SelectedSketch({sketch,label}:{sketch:Sketch;label:string}){
  const [crop,setCrop]=useState(sketch.crop);
  useEffect(()=>{
    // A review-only crop for older or wordmark-only studies. Never rewrite the sheet.
    let live=true;
    if(sketch.crop===undefined)void detectCrop(sketch.image).then(box=>{
      if(live)setCrop(box);
    }).catch(()=>{if(live)setCrop(null);});
    return ()=>{live=false;};
  },[sketch]);
  const [size,setSize]=useState({width:0,height:0});
  const framed=crop && crop.x>=0 && crop.y>=0 && crop.width>0 && crop.height>0 &&
    crop.x+crop.width<=size.width && crop.y+crop.height<=size.height;
  return <div className={s.logo}>
    <img src={sketch.image} alt={label} hidden={!!framed}
      onLoad={e=>setSize({width:e.currentTarget.naturalWidth,height:e.currentTarget.naturalHeight})}/>
    {framed && <svg role="img" aria-label={label} viewBox={[crop.x,crop.y,crop.width,crop.height].join(" ")} overflow="hidden">
      <image href={sketch.image} width={size.width} height={size.height}/>
    </svg>}
  </div>;
}

type Props={
  record:CaseRecord; choice:Choice; change:Change; saving:boolean; failure:string;
};
export default function ClientTypography({record,choice,change,saving,failure}:Props){
  const brief=record.brief;
  const direction=record.study!.directions[choice.index];
  const sketch=record.book[choice.index][choice.version];
  const label=direction.title+" · v"+(choice.version+1);
  const options=typeSpecimens(brief,direction,sketch.feedback);
  const selected=sameChoice(record.typography?.logo,choice)?record.typography:undefined;
  const active=options.find(pair=>pair.display===selected?.display && pair.body===selected.body);
  const sample=active??options[0];
  const [line,setLine]=useState(brief.name);
  const [editing,setEditing]=useState(false);
  const [ready,setReady]=useState<Set<string>|null>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  const text=useRef<HTMLInputElement>(null);
  useEffect(()=>{
    window.scrollTo(0,0);
    heading.current?.focus({preventScroll:true});
    let live=true;
    // FontFaceSet.load must resolve to an actual registered face. An unknown
    // family can otherwise pass check() using system fallbacks alone.
    void Promise.all(options.map(async pair=>{
      const loaded=await Promise.all([[pair.display,pair.weight],[pair.body,400]].map(async ([name,w])=>{
        try {
          const faces=await document.fonts.load(w+' 24px "'+name+'"',"Aa "+brief.name);
          return faces.length>0 && faces.every(face=>face.status==="loaded");
        } catch {return false;}
      }));
      return loaded.every(Boolean)?pair.display:"";
    })).then(names=>{if(live)setReady(new Set(names.filter(Boolean)));});
    return ()=>{live=false;};
  },[record.id,choice.index,choice.version]);
  useEffect(()=>{if(editing)text.current?.select();},[editing]);
  function save(pair:typeof sample){
    if(!ready?.has(pair.display)||saving||failure||pair===active)return;
    const typography={logo:choice,display:pair.display,body:pair.body,weight:pair.weight,
      rationale:pair.reason,at:new Date().toISOString()};
    void change({typography},"Typography selected",label+" · "+pair.display+" + "+pair.body);
  }
  const paragraph=(brief.meaning||brief.positioning||brief.business||direction.idea).trim();
  const title=line.trim()||brief.name;
  return <section className={s.stage} data-testid="client-typography">
    <div className={s.intro}>
      <div>
        <span className={s.tag}>Identity System <span>/</span> Typography</span>
        <h1 tabIndex={-1} ref={heading}>Type for {brief.name}</h1>
        <p>Choose a pair for headlines and everyday text. Your logo stays exactly as drawn.</p>
      </div>
      <figure className={s.reference}>
        <SelectedSketch sketch={sketch} label={brief.name+" · "+label}/>
        <figcaption>{label}</figcaption>
      </figure>
    </div>
    {sample?<div className={s.grid}>
      <div className={s.proof}>
        <div className={s.tools}>
          <span className={s.tag}>Type preview</span>
          <button type="button" onClick={()=>setEditing(!editing)} aria-expanded={editing}>
            {editing?"Done":"Edit sample"}
            <svg aria-hidden="true" viewBox="0 0 24 24"><path d={editing?"M5 12l5 5L20 6":"M4 16 16 4l4 4L8 20l-5 1zM13 7l4 4"}/></svg>
          </button>
        </div>
        {editing&&<input type="text" aria-label="Sample headline" ref={text} value={line} maxLength={72}
          placeholder={brief.name} onChange={e=>setLine(e.target.value)}
          onKeyDown={e=>{if(e.key==="Enter"||e.key==="Escape")setEditing(false);}}/>}
        {ready?.has(sample.display)?<>
          <div className={s.sheet} key={sample.display}>
            <div className={s.title} style={{fontFamily:'"'+sample.display+'"',fontWeight:sample.weight,
              fontSize:"clamp(32px,"+Math.min(17,132/Math.max(1,Array.from(title).length))+"cqi,112px)"}}>{title}</div>
            <p style={{fontFamily:'"'+sample.body+'"'}}>{paragraph}</p>
          </div>
          <div className={s.detail}>
            <span>{sample.display} · {sample.weight}</span>
            <span>{sample.body} · 400</span>
          </div>
        </>:<p role="status">{ready?"This pair couldn’t load. Choose another pair or reopen your study.":"Loading typefaces…"}</p>}
      </div>
      <div className={s.options}>
        <h2>Font pairings</h2>
        <div role="group" aria-label="Choose a type pairing">
          {options.map(pair=><button key={pair.display} type="button" className={s.pair}
            data-testid="type-choice" aria-pressed={pair===active} disabled={saving||!!failure||!ready?.has(pair.display)}
            onClick={()=>save(pair)}>
            <span className={s.letters} style={{fontFamily:'"'+pair.display+'"',fontWeight:pair.weight}} aria-hidden="true">
              {ready?.has(pair.display)?"Aa":"…"}
            </span>
            <span className={s.names}>{pair.display}<small>{ready&&!ready.has(pair.display)?"Unavailable":pair.body}</small></span>
            <span aria-hidden="true" className={s.check}>{pair===active?"✓":""}</span>
          </button>)}
        </div>
        <p className={s.explain}>{sample.reason}</p>
        <div className={s.saved} role="status">
          {failure?<p role="alert">This choice couldn’t be saved. {failure}</p>:
            saving?"Saving your choice…":active?<span data-testid="type-selected">✓ {active.display} + {active.body} saved with {label} in this browser.</span>:
            "Select a pair to save it with this sketch."}
        </div>
      </div>
    </div>:<p role="status">No font pairs are available. You can return to your logos above.</p>}
    <a className={s.licence} href="/font-licences.txt" target="_blank" rel="noopener noreferrer">Font licences ↗</a>
  </section>;
}
