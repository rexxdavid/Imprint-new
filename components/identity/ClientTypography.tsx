"use client";

import {useEffect,useRef,useState} from "react";
import {sameChoice,type CaseRecord,type Choice,type Change,type Sketch} from "../../src/lib/identity-engine/logo-case";
import {detectCrop} from "../../src/lib/identity-engine/logo-proof";
import {typeSampleText,studyFonts} from "../../src/lib/identity-engine/type-specimens";
import {ImprintResearchStage} from "../naming/ImprintResearchMotion";
import {researchTypography,type TypeResearch} from "./type-research";
import "./specimen-fonts";
import s from "./client-typography.module.css";

export function SelectedSketch({sketch,label}:{sketch:Sketch;label:string}){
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
  return <div className={s.artwork}>
    <img src={sketch.image} alt={label} hidden={!!framed}
      onLoad={e=>setSize({width:e.currentTarget.naturalWidth,height:e.currentTarget.naturalHeight})}/>
    {framed && <svg role="img" aria-label={label} viewBox={[crop.x,crop.y,crop.width,crop.height].join(" ")} overflow="hidden">
      <image href={sketch.image} width={size.width} height={size.height}/>
    </svg>}
  </div>;
}

type Props={
  record:CaseRecord; choice:Choice; change:Change; saving:boolean; failure:string; onContinue:()=>void;
};

export default function ClientTypography({record,choice,change,saving,failure,onContinue}:Props){
  const {brief,study}=record;
  const direction=study!.directions[choice.index];
  const sketch=record.book[choice.index][choice.version];
  const label=direction.title+" · v"+(choice.version+1);
  const [result,setResult]=useState<TypeResearch|null>(null);
  const [retry,tryAgain]=useState(0);
  const [error,setError]=useState(false);
  const [line,setLine]=useState(brief.name);
  const [editing,setEditing]=useState(false);
  const proof=useRef<HTMLDivElement>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  const text=useRef<HTMLInputElement>(null);
  useEffect(()=>{
    window.scrollTo(0,0);
    const controller=new AbortController();
    const {signal}=controller;
    const frame=requestAnimationFrame(()=>{
      void researchTypography(record,choice,signal).then(data=>{
        if(!signal.aborted)setResult(data);
      }).catch(()=>{if(!signal.aborted)setError(true);});
    });
    return ()=>{controller.abort();cancelAnimationFrame(frame);};
  },[record.id,choice.index,choice.version,retry]);
  useEffect(()=>{if(result)heading.current?.focus({preventScroll:true});},[result]);
  useEffect(()=>{if(editing)text.current?.select();},[editing]);

  if(!result&&!error)return <ImprintResearchStage context="typography" caption="Identity System / Typography"
    title={"Finding type for "+brief.name}
    detail="Matching your logo and brief to headline shapes, small text and the letters in your name."/>;
  const saved=sameChoice(record.typography?.logo,choice)?record.typography:undefined;
  const active=result?.options.find(p=>p.display===saved?.display&&p.body===saved.body&&p.weight===saved.weight);
  const sample=active??result?.options[0];
  const retryButton=<button type="button" className={s.next}
    onClick={()=>{setResult(null);setError(false);tryAgain(n=>n+1);}}>Check fonts again</button>;
  if(!result||!sample)return <section className={s.stage}>
    <h1>Type for {brief.name}</h1>
    <p role="alert">We couldn’t verify a complete pairing for this name. Your saved choices are safe.</p>
    {retryButton}
  </section>;
  const {optics,options,samples,pairs,families}=result;
  function save(pair:TypeResearch["options"][number]){
    if(saving||failure||pair===active)return;
    const typography={logo:choice,display:pair.display,body:pair.body,weight:pair.weight,bodyWeight:400,
      optics,rationale:pair.reason+" "+pair.support,at:new Date().toISOString()};
    void change({typography},"Typography selected",label+" · "+pair.display+" + "+pair.body);
  }
  const paragraph=typeSampleText(brief,direction);
  const title=line.trim()||brief.name;
  const display={fontFamily:'"'+sample.display+'"',fontWeight:sample.weight};
  const body={fontFamily:'"'+sample.body+'"',fontWeight:400};
  const copy=samples.find(m=>m.family===sample.body);
  const headline=samples.find(m=>m.family===sample.display);
  const market=study!.sources;
  return <section className={s.stage} data-testid="client-typography">
    <div className={s.intro}>
      <div>
        <span className={s.tag}>Identity System <span>/</span> Typography</span>
        <h1 tabIndex={-1} ref={heading}>Type for {brief.name}</h1>
        <p>{families} suitable families · {pairs} pairings compared</p>
      </div>
      <figure className={s.reference}>
        <div className={s.logo}><SelectedSketch sketch={sketch} label={brief.name+" · "+label}/></div>
        <figcaption>{label}</figcaption>
      </figure>
    </div>
    {saved&&!active&&<aside role="alert">Your saved pair, {saved.display} and {saved.body}, is unavailable.
      You’re previewing another option. Your choice stays saved until you choose a replacement. {retryButton}</aside>}
    <div className={s.grid}>
      <div className={s.proof} ref={proof} tabIndex={-1}>
        <div className={s.tools}>
          <span className={s.tag}>{sample.angle}</span>
          <button type="button" onClick={()=>setEditing(!editing)} aria-expanded={editing}>
            {editing?"Done":"Edit sample"}
            <svg aria-hidden="true" viewBox="0 0 24 24"><path d={editing?"M5 12l5 5L20 6":"M4 16 16 4l4 4L8 20l-5 1zM13 7l4 4"}/></svg>
          </button>
        </div>
        {editing&&<input type="text" aria-label="Sample headline" ref={text} value={line} maxLength={72}
          placeholder={brief.name} onChange={e=>setLine(e.target.value)}
          onKeyDown={e=>{if(e.key==="Enter"||e.key==="Escape")setEditing(false);}}/>}
        <div className={s.sheet} key={sample.display} aria-live="polite">
          <div className={s.role}><h3>Primary</h3><span>{sample.display} · {sample.weight}</span></div>
          <div className={s.purpose}>Headlines &amp; campaigns</div>
          <div className={s.title} style={{...display,
            fontSize:"clamp(30px,"+Math.min(15,139/Math.max(1,Array.from(title).length))+"cqi,86px)"}}>{title}</div>
          <div className={s.role}><h3>Supporting</h3><span>{sample.body} · 400</span></div>
          <div className={s.purpose}>Body text &amp; descriptions</div>
          <p style={body}>{paragraph}</p>
          <div className={s.role}><h3>Additional roles</h3><span>{sample.body}</span></div>
          <dl className={s.roles}>
            <div><dt>Subheading · 700</dt><dd style={{...body,fontWeight:700}}>About {brief.name}</dd></div>
            <div><dt>Caption · 400</dt><dd style={body}>{direction.title} / 0{choice.index+1}</dd></div>
            <div><dt>Digital UI · 400</dt><dd style={body}>Explore {brief.name} <span aria-hidden="true">→</span></dd></div>
          </dl>
        </div>
      </div>
      <div className={s.options}>
        <h2>Choose a pairing</h2>
        <div role="group" aria-label="Choose a type pairing">
          {options.map(pair=><button key={pair.display+"-"+pair.body} type="button" className={s.pair}
            data-testid="type-choice" aria-pressed={pair===active} disabled={saving||!!failure}
            onClick={()=>save(pair)}>
            <span className={s.letters} style={{fontFamily:'"'+pair.display+'"',fontWeight:pair.weight}} aria-hidden="true">Aa</span>
            <span className={s.names}>
              <span style={{fontFamily:'"'+pair.display+'"',fontWeight:pair.weight}}>{pair.display}</span>
              <small style={{fontFamily:'"'+pair.body+'"',fontWeight:400}}>{pair.body}</small>
            </span>
            <span aria-hidden="true" className={s.check}>{pair===active?"✓":""}</span>
          </button>)}
        </div>
        {active&&<button type="button" className={s.jump} onClick={()=>{
          proof.current?.focus({preventScroll:true});proof.current?.scrollIntoView({block:"start"});
        }}>See {brief.name} in this pairing ↑</button>}
        <p className={s.explain}>{sample.reason} {sample.support}</p>
        <details className={s.research}>
          <summary>What informed this pairing?</summary>
          <p>We could measure “{brief.name}” in {samples.length} of the {studyFonts.length} open-licence families.
            We compared your name, brief, sketch notes and {market.length?market.length+" saved market "+(market.length===1?"source":"sources"):"available research"} on this device.</p>
          <p>{optics.sampled?"The selected logo measures "+optics.aspect.toFixed(1)+" times as wide as it is tall, with "+Math.round(optics.ink*100)+"% ink coverage.":
            "The sketch has no reliable logo crop. We used its concept and construction notes without measuring the artwork."}
            {headline&&" The headline sample measures "+headline.nameAspect.toFixed(1)+" times as wide as it is tall."}
            {copy&&" At 16px, the supporting text averages "+(copy.copyWidth*16).toFixed(1)+"px per character."}</p>
          {market.length>0&&<ul>{market.map((source,i)=><li key={i}>{source.title}</li>)}</ul>}
          <a className={s.licence} href="/font-licences.txt" target="_blank" rel="noopener noreferrer">Font licences ↗</a>
        </details>
        <div className={s.saved} role="status">
          {failure?<p role="alert">This choice couldn’t be saved. {failure}</p>:
            saving?"Saving your choice…":active?<span data-testid="type-selected">✓ {active.display} + {active.body} saved with {label} in this browser.</span>:
            "Select a pair to save it with this sketch."}
        </div>
        <button type="button" className={s.next} data-testid="continue-colour" disabled={saving||!!failure||!active}
          onClick={onContinue}>Continue to colour <span aria-hidden="true">→</span></button>
      </div>
    </div>
  </section>;
}
