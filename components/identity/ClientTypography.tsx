"use client";

import {useEffect,useRef,useState} from "react";
import {sameChoice,type CaseRecord,type Choice,type Change} from "../../src/lib/identity-engine/logo-case";
import {studyFonts} from "../../src/lib/identity-engine/type-specimens";
import {ImprintResearchStage} from "../naming/ImprintResearchMotion";
import {researchTypography,type TypeResearch} from "./type-research";
import {ApplicationPreview} from "./IdentityApplication";
import {IdentitySpread,numberLabel,tabLabel} from "./IdentitySpread";
import spread from "./identity-spread.module.css";
import LogoTypeTransition from "./LogoTypeTransition";
import {NextArrow} from "./LogoIntroduction";
import "./specimen-fonts";
import s from "./client-typography.module.css";
import ui from "./identity-specimen.module.css";

export {SelectedSketch} from "./IdentitySpecimen";

type Props={
  onReady:(ready:boolean)=>void;returnToReview?:()=>void;
  record:CaseRecord;choice:Choice;change:Change;saving:boolean;failure:string;onContinue:()=>void;
  line:string;setLine:(line:string)=>void;protectedColour:boolean;
};

export default function ClientTypography({record,choice,change,saving,failure,onContinue,onReady,line,setLine,protectedColour,returnToReview}:Props){
  const {brief,study}=record;
  const direction=study!.directions[choice.index];
  const label=direction.title+" · v"+(choice.version+1);
  const [result,setResult]=useState<TypeResearch|null>(null);
  const [retry,tryAgain]=useState(0);
  const [error,setError]=useState(false);
  const [editing,setEditing]=useState(false);
  const [preview,setPreview]=useState<TypeResearch["options"][number]>();
  const [comparing,setComparing]=useState(!!returnToReview);
  const [replaying,setReplaying]=useState(false);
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
  useEffect(()=>{if(result)heading.current?.focus({preventScroll:true});},[result,comparing,replaying,saving]);
  useEffect(()=>{if(editing)text.current?.select();},[editing]);

  const saved=sameChoice(record.typography?.logo,choice)?record.typography:undefined;
  const active=result?.options.find(p=>saved&&p.display===saved.display&&p.body===saved.body&&p.weight===saved.weight);
  const sample=preview??active??result?.options[0];
  const canAdvance=!!active&&active===sample;
  useEffect(()=>{onReady(canAdvance);},[canAdvance,onReady]);
  if(!result&&!error)return <ImprintResearchStage context="typography" caption="Identity System / Typography"
    title={"Finding type for "+brief.name}
    detail="Matching your logo and brief to headline shapes, small text and the letters in your name."/>;
  if(replaying)return <LogoTypeTransition name={brief.name} onComplete={()=>setReplaying(false)}/>;
  const retryButton=<button type="button" className={s.retry} disabled={saving||!!failure}
    onClick={()=>{setPreview(undefined);setResult(null);setError(false);tryAgain(n=>n+1);}}>Check fonts again</button>;
  if(!result||!sample)return <section className={ui.stage}>
    <h1>Type for {brief.name}</h1>
    <p role="alert">We couldn’t verify a complete pairing for this name. Your saved choices are safe.</p>
    {retryButton}
  </section>;
  const {optics,options,samples,pairs,families}=result;
  const blocked=protectedColour&&!!record.palette;
  function save(pair:TypeResearch["options"][number]){
    if(saving||failure||blocked||pair===active)return;
    const typography={logo:choice,display:pair.display,body:pair.body,weight:pair.weight,bodyWeight:400,
      optics,rationale:pair.reason+" "+pair.support,at:new Date().toISOString()};
    void change({typography},"Typography selected",label+" · "+pair.display+" + "+pair.body);
  }

  const body={fontFamily:'"'+sample.body+'"',fontWeight:400};
  const copy=samples.find(m=>m.family===sample.body);
  const headline=samples.find(m=>m.family===sample.display);
  const market=study!.sources;
  const matchedPalette=saved&&record.palette&&record.palette.typeAt===saved.at&&sameChoice(record.palette.logo,choice)
    ?record.palette:undefined;
  const index=options.indexOf(sample);
  const title=(p:typeof sample)=>p.angle||(p.support?.length<36?p.support:p.display);
  const receipt=canAdvance&&!saving&&!failure&&!comparing;
  return <IdentitySpread key={receipt?"receipt":"options"} testId="client-typography" tabs={receipt?undefined:{
    label:"Preview a type pairing",testId:"type-choice",active:index,disabled:saving||!!failure,
    options:options.map(p=>({title:title(p),short:tabLabel(title(p),"short" in p?p.short:undefined),detail:title(p)+" · "+p.display+" and "+p.body})),
    choose:i=>setPreview(options[i])
  }} actions={receipt?<><button type="button" onClick={()=>setComparing(true)}>See all {options.length===3?"three":"options"}</button>
    <button type="button" data-testid="continue-colour" onClick={onContinue}>Continue to Colour <NextArrow/></button></>:<>
    {returnToReview&&sample!==active?<button type="button" data-testid="type-return-review" onClick={returnToReview}>Back to review</button>:
      <button type="button" onClick={()=>setReplaying(true)}>Replay opening</button>}
    <button type="button" data-testid="apply-type" disabled={saving||!!failure||blocked&&sample!==active}
      onClick={()=>{if(returnToReview&&sample===active)return returnToReview();setComparing(false);save(sample)}}>{returnToReview&&sample===active?"Keep my type":"Choose type "+numberLabel(index)} <NextArrow/></button></>}>
    <div className={spread.left}>
      <ApplicationPreview record={record} choice={choice} pair={sample} line={line} confirmed={receipt}/>
    </div>
    <div className={spread.right}>
      {receipt&&<span className={ui.tick} aria-hidden="true">✓</span>}
      <div className={spread.kicker}>{receipt?brief.name+" · Typography":"Typography · "+numberLabel(index)+" of "+numberLabel(options.length-1)}</div>
      <h1 tabIndex={-1} ref={heading}>{receipt?"Your type is set.":title(sample)+"."}</h1>
      {receipt?<><p data-testid="type-selected" data-choice-index={index}>You chose <strong>{sample.display} with {sample.body}</strong>.</p>
        <p>Now let’s see how the colours bring your logo and type together.</p></>:<>
        {saved&&!active&&<p role="alert">Your saved pair, {saved.display} and {saved.body}, is unavailable.
          Your choice stays saved until you use a replacement. {retryButton}</p>}
        <p>{sample.reason}</p>
        <div className={spread.list+" "+s.pair} aria-live="polite">
          <div><b style={{fontFamily:'"'+sample.display+'"',fontWeight:sample.weight}}>Aa</b><span><small>Headlines</small><strong>{sample.display}</strong></span></div>
          <div><b style={body}>Aa</b><span><small>Body text</small><strong>{sample.body}</strong></span></div>
        </div>
        <button type="button" onClick={()=>setEditing(!editing)} aria-expanded={editing}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d={editing?"M5 12l5 5L20 6":"M4 16 16 4l4 4L8 20l-5 1zM13 7l4 4"}/></svg>
          {editing?"Finish editing":"Try your own words"}
        </button>
        {editing&&<input type="text" className={s.headline} aria-label="Sample headline" ref={text} value={line} maxLength={72}
          placeholder={brief.name} onChange={e=>setLine(e.target.value)}
          onKeyDown={e=>{if(e.key==="Enter"||e.key==="Escape")setEditing(false);}}/>}
        <span className={spread.note}>The lettering inside your logo stays as drawn.</span>
        <div className={spread.note} role="status">
          {failure?<p role="alert">This choice couldn’t be saved. {failure}</p>:
            saving?"Saving your choice…":sample===active?<span data-testid="type-selected" data-choice-index={index}>{sample.display} and {sample.body} saved with {label}.</span>:
            blocked?"Your palette is protected. You can preview other pairings here.":
            matchedPalette?<span data-testid="type-impact">Using this pairing replaces your saved type. You’ll need to choose colours again{record.review?" and reconfirm the direction":""}. Earlier choices stay in your history.</span>:
            saved?"Using this pairing replaces "+saved.display+" and "+saved.body+".":null}
        </div>
        <details className={s.research}>
          <summary>What informed this pairing?</summary>
          <p>{label}</p>
          <p>Headlines · {sample.display} {sample.weight}. Body text · {sample.body} 400.</p>
          <h2>Additional roles</h2>
          <dl className={s.roleSamples}>
            <div><dt>Subheading</dt><dd style={{...body,fontWeight:700}}>About {brief.name}</dd></div>
            <div><dt>Caption</dt><dd style={body}>{direction.title}</dd></div>
            <div><dt>Digital text</dt><dd style={body}>Explore {brief.name}</dd></div>
          </dl>
          <p>{sample.support}</p>
          <p>{families} suitable families · {pairs} pairings compared</p>
          <p>We could measure “{brief.name}” in {samples.length} of the {studyFonts.length} open-licence families.
            We compared your name, brief, sketch notes and {market.length?market.length+" saved market "+(market.length===1?"source":"sources"):"available research"} on this device.</p>
          <p>{optics.sampled?"The selected logo measures "+optics.aspect.toFixed(1)+" times as wide as it is tall, with "+Math.round(optics.ink*100)+"% ink coverage.":
            "The sketch has no reliable logo crop. We used its concept and construction notes without measuring the artwork."}
            {headline&&" The headline sample measures "+headline.nameAspect.toFixed(1)+" times as wide as it is tall."}
            {copy&&" At 16px, the supporting text averages "+(copy.copyWidth*16).toFixed(1)+"px per character."}</p>
          {market.length>0&&<ul>{market.map((source,i)=><li key={i}>{source.title}</li>)}</ul>}
          <a className={s.licence} href="/font-licences.txt" target="_blank" rel="noopener noreferrer">Font licences ↗</a>
        </details>
      </>}
    </div>
  </IdentitySpread>;
}
