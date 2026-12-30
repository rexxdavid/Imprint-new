"use client";

import {useEffect,useRef,useState} from "react";
import {sameChoice,type CaseRecord,type Choice,type Change} from "../../src/lib/identity-engine/logo-case";
import {studyFonts} from "../../src/lib/identity-engine/type-specimens";
import {ImprintResearchStage} from "../naming/ImprintResearchMotion";
import {researchTypography,type TypeResearch} from "./type-research";
import {IdentitySpecimen} from "./IdentitySpecimen";
import {NextArrow} from "./LogoIntroduction";
import "./specimen-fonts";
import s from "./client-typography.module.css";
import ui from "./identity-specimen.module.css";

export {SelectedSketch} from "./IdentitySpecimen";

type Props={
  onReady:(ready:boolean)=>void;
  record:CaseRecord;choice:Choice;change:Change;saving:boolean;failure:string;onContinue:()=>void;
  line:string;setLine:(line:string)=>void;protectedColour:boolean;
};

export default function ClientTypography({record,choice,change,saving,failure,onContinue,onReady,line,setLine,protectedColour}:Props){
  const {brief,study}=record;
  const direction=study!.directions[choice.index];
  const label=direction.title+" · v"+(choice.version+1);
  const [result,setResult]=useState<TypeResearch|null>(null);
  const [retry,tryAgain]=useState(0);
  const [error,setError]=useState(false);
  const [editing,setEditing]=useState(false);
  const [preview,setPreview]=useState<TypeResearch["options"][number]>();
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

  const saved=sameChoice(record.typography?.logo,choice)?record.typography:undefined;
  const active=result?.options.find(p=>saved&&p.display===saved.display&&p.body===saved.body&&p.weight===saved.weight);
  const sample=preview??active??result?.options[0];
  const canAdvance=!!active&&active===sample;
  useEffect(()=>{onReady(canAdvance);},[canAdvance,onReady]);
  if(!result&&!error)return <ImprintResearchStage context="typography" caption="Identity System / Typography"
    title={"Finding type for "+brief.name}
    detail="Matching your logo and brief to headline shapes, small text and the letters in your name."/>;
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
  const title=line.trim()||brief.name;
  const body={fontFamily:'"'+sample.body+'"',fontWeight:400};
  const copy=samples.find(m=>m.family===sample.body);
  const headline=samples.find(m=>m.family===sample.display);
  const market=study!.sources;
  const matchedPalette=saved&&record.palette&&record.palette.typeAt===saved.at&&sameChoice(record.palette.logo,choice)
    ?record.palette:undefined;
  return <section className={ui.stage} data-testid="client-typography">
    <div className={ui.split}>
      <div className={ui.proof} ref={proof} tabIndex={-1}>
        <IdentitySpecimen record={record} choice={choice} pair={sample} line={line} palette={matchedPalette}/>
        <div className={s.tools}>
          <span>{label}</span>
          <button type="button" onClick={()=>setEditing(!editing)} aria-expanded={editing}>
            {editing?"Finish editing":"Edit sample"}
            <svg aria-hidden="true" viewBox="0 0 24 24"><path d={editing?"M5 12l5 5L20 6":"M4 16 16 4l4 4L8 20l-5 1zM13 7l4 4"}/></svg>
          </button>
        </div>
        {editing&&<input type="text" aria-label="Sample headline" ref={text} value={line} maxLength={72}
          placeholder={brief.name} onChange={e=>setLine(e.target.value)}
          onKeyDown={e=>{if(e.key==="Enter"||e.key==="Escape")setEditing(false);}}/>}
        <div className={s.roles} aria-live="polite">
          <div><h2>Primary</h2><span>{sample.display} {sample.weight}</span></div>
          <div><h2>Supporting</h2><span>{sample.body} 400</span></div>
          <div>
            <h2>Additional roles</h2>
            <dl>
              <div><dt>Subheading</dt><dd style={{...body,fontWeight:700}}>About {brief.name}</dd></div>
              <div><dt>Caption</dt><dd style={body}>{direction.title}</dd></div>
              <div><dt>Digital UI</dt><dd style={body}>Explore {brief.name}</dd></div>
            </dl>
          </div>
        </div>
      </div>
      <div className={ui.controls}>
        <div className={ui.kicker}><bdi>{brief.name}</bdi> · Typography</div>
        <h1 tabIndex={-1} ref={heading}>{canAdvance&&!saving&&!failure?"Your type is set.":"Choose a pairing"}</h1>
        {saved&&!active&&<p role="alert">Your saved pair, {saved.display} and {saved.body}, is unavailable.
          Your choice stays saved until you use a replacement. {retryButton}</p>}
        <p className={ui.description}>{sample.reason}</p>
        <div className={ui.choices} role="group" aria-label="Preview a type pairing">
          {options.map(pair=><button key={pair.display+"-"+pair.body} type="button" className={ui.choice}
            data-testid="type-choice" aria-pressed={pair===sample} disabled={saving||!!failure}
            onClick={()=>setPreview(pair)}>
            <span>
              <span className={s.headline} style={{fontFamily:'"'+pair.display+'"',fontWeight:pair.weight}}>{title}</span>
              <small style={{fontFamily:'"'+pair.body+'"'}}>{pair.display} and {pair.body}</small>
            </span>
            <i aria-hidden="true" className={ui.pick}/>
          </button>)}
        </div>
        <div className={ui.status} role="status">
          {failure?<p role="alert">This choice couldn’t be saved. {failure}</p>:
            saving?"Saving your choice…":sample===active?<span data-testid="type-selected">{sample.display} and {sample.body} saved with {label}.</span>:
            blocked?"Your palette is protected. You can preview other pairings here.":
            matchedPalette?<span data-testid="type-impact">Using this pairing replaces your saved type. You’ll need to choose colours again{record.review?" and reconfirm the direction":""}. Earlier choices stay in your history.</span>:
            saved?"Using this pairing replaces "+saved.display+" and "+saved.body+".":"Preview any pairing before saving your choice."}
        </div>
        <div className={s.actions}>
          {active===sample?<button type="button" className={ui.next} data-testid="continue-colour"
            disabled={saving||!!failure} onClick={onContinue}>Continue to colour <NextArrow/></button>:
            <button type="button" className={ui.next} data-testid="apply-type"
              disabled={saving||!!failure||blocked} onClick={()=>save(sample)}>Use this pairing</button>}
          <button type="button" className={s.jump} onClick={()=>{
            proof.current?.focus({preventScroll:true});proof.current?.scrollIntoView({block:"start"});
          }}>View sample</button>
        </div>
        <details className={s.research}>
          <summary>What informed this pairing?</summary>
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
      </div>
    </div>
  </section>;
}
