"use client";

import {useEffect,useRef,useState} from "react";
import {ImprintResearchStage} from "../naming/ImprintResearchMotion";
import {sameChoice,type CaseRecord} from "../../src/lib/identity-engine/logo-case";
import {paletteStudies,type PaletteStudy} from "../../src/lib/identity-engine/palette-study";
import {wcagForPair} from "../../src/lib/identity-engine/colour-math";
import {ColourKey,IdentitySpecimen} from "./IdentitySpecimen";
import {NextArrow} from "./LogoIntroduction";
import s from "./client-palette.module.css";
import ui from "./identity-specimen.module.css";

type Props={
  onReady:(ready:boolean)=>void;
  record:CaseRecord;onSelect:(palette:PaletteStudy)=>void;line:string;
  saving:boolean;failure:string;onContinue:()=>void;
};
function Strip({palette}:{palette:PaletteStudy}){
  return <span className={s.strip} aria-hidden="true">
    {palette.roles.map(r=><i key={r.role} style={{background:r.hex,flex:r.proportion}}/>)}
  </span>;
}

export default function ClientPalette({record,onSelect,saving,failure,onContinue,onReady,line}:Props){
  const {brief,choice,typography:type,palette}=record;
  const saved=palette&&sameChoice(choice,palette.logo)&&palette.typeAt===type?.at?palette:undefined;
  const [options,setOptions]=useState<PaletteStudy[]|null>(()=>saved?paletteStudies(record):null);
  const [ready,setReady]=useState(false);
  const [fontError,setFontError]=useState(false);
  const [preview,setPreview]=useState<string>();
  const heading=useRef<HTMLHeadingElement>(null);
  const proof=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    window.scrollTo(0,0);
    if(!type||!choice)return;
    let live=true,finish=0;
    const frame=requestAnimationFrame(async()=>{
      const choices=saved?[]:paletteStudies(record);
      const fonts=await Promise.all([[type.display,type.weight],[type.body,type.bodyWeight??400]].map(async ([family,weight])=>{
        try{
          const loaded=await document.fonts.load(weight+' 22px "'+family+'"',"Aa "+brief.name);
          return loaded.length>0&&loaded.every(f=>f.status==="loaded");
        }catch{return false;}
      }));
      if(!live)return;
      setFontError(!fonts.every(Boolean));
      if(saved)return;
      // Only the completed reveal animates. No invented research steps.
      if(choices.length&&!window.matchMedia("(prefers-reduced-motion: reduce)").matches){
        setReady(true);
        finish=window.setTimeout(()=>setOptions(choices),700);
      }else setOptions(choices);
    });
    return ()=>{live=false;cancelAnimationFrame(frame);window.clearTimeout(finish);};
  },[record.id,choice?.index,choice?.version,type?.at]);
  useEffect(()=>{if(options)heading.current?.focus({preventScroll:true});},[options]);

  const canAdvance=!!saved&&!!options&&(!preview||preview===saved.id);
  useEffect(()=>{onReady(canAdvance);},[canAdvance,onReady]);
  if(!type||!choice||!sameChoice(type.logo,choice)||!record.book[choice.index]?.[choice.version]||(!saved&&options?.length===0))
    return <p className={ui.stage} role="status">Return to your logo and type pairing to review colours.</p>;
  if(!options)return <ImprintResearchStage context="palette" caption="Identity System / Colour"
    title={ready?"Three palettes for "+brief.name:"Finding colours for "+brief.name}
    detail={ready?"Each palette has a text and background pairing checked for contrast.":
      "Comparing your design references, selected sketch and type pairing with your colour preferences."}/>;

  // Keep archived swatches and their original explanations even if suggestions evolve.
  const choices=saved&&!options.some(p=>p.id===saved.id)?[saved,...options.slice(0,2)]:
    options.map(p=>saved&&p.id===saved.id?saved:p);
  const sample=choices.find(p=>p.id===preview)??saved??choices[0];
  const applied=sample.id===saved?.id;
  return <section data-testid="client-palette" className={ui.stage}>
    <div className={ui.split}>
      <div className={ui.proof} ref={proof} tabIndex={-1}>
        <IdentitySpecimen record={record} choice={choice} pair={type} line={line} palette={sample}/>
        <ColourKey palette={sample}/>
        {fontError&&<p role="alert">A typeface couldn’t load. The sample may use a substitute.</p>}
      </div>
      <div className={ui.controls}>
        <h1 ref={heading} tabIndex={-1}>Choose a palette</h1>
        <p className={ui.description}>{sample.rationale}</p>
        <div className={ui.choices} role="group" aria-label="Preview a palette">
          {choices.map(p=>{
            const [canvas,ink]=p.roles;
            const contrast=wcagForPair(ink.hex,canvas.hex);
            return <button type="button" key={p.id} className={ui.choice} data-testid="palette-choice"
              aria-pressed={sample.id===p.id} disabled={saving||!!failure} onClick={()=>setPreview(p.id)}>
              <Strip palette={p}/>
              <span>{p.title}<small>Ink on canvas {contrast.contrast_ratio.toFixed(1)}:1 ({contrast.wcag_normal})</small></span>
              <i className={ui.pick} aria-hidden="true"/>
            </button>;
          })}
        </div>
        <div role="status" className={ui.status}>
          {failure?<p role="alert">Couldn’t save this palette. {failure}</p>:saving?"Saving your palette…":
            applied?<span data-testid="palette-selected">{sample.title} saved in this browser.</span>:
            saved?<span data-testid="palette-impact">Using this palette replaces {saved.title}.{record.review?" You’ll need to confirm the direction again.":""} Earlier choices stay in your history.</span>:
            "Preview any palette before saving your choice."}
        </div>
        <div className={s.actions}>
          {applied?<button type="button" data-testid="continue-logo-colour" disabled={saving||!!failure}
            className={ui.next} onClick={onContinue}>Apply colours to your logo <NextArrow/></button>:
            <button type="button" data-testid="apply-palette" disabled={saving||!!failure}
              className={ui.next} onClick={()=>onSelect(sample)}>Use this palette</button>}
          <button type="button" className={s.jump} onClick={()=>{
            proof.current?.focus({preventScroll:true});proof.current?.scrollIntoView({block:"start"});
          }}>View sample</button>
        </div>
      </div>
    </div>
  </section>;
}
