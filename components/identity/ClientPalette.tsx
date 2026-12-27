"use client";

import {useEffect,useRef,useState} from "react";
import {ImprintResearchStage} from "../naming/ImprintResearchMotion";
import {sameChoice,type CaseRecord} from "../../src/lib/identity-engine/logo-case";
import {paletteStudies,type PaletteStudy} from "../../src/lib/identity-engine/palette-study";
import {wcagForPair} from "../../src/lib/identity-engine/colour-math";
import {SelectedSketch} from "./ClientTypography";
import s from "./client-palette.module.css";

type Props={
  record:CaseRecord;onSelect:(palette:PaletteStudy)=>void;
  saving:boolean;failure:string;onContinue:()=>void;
};
function Strip({palette}:{palette:PaletteStudy}){
  return <span className={s.strip} aria-hidden="true">
    {palette.roles.map(r=><i key={r.role} style={{background:r.hex,flex:r.proportion}}/>)}
  </span>;
}

export default function ClientPalette({record,onSelect,saving,failure,onContinue}:Props){
  const {brief,choice,typography:type,palette}=record;
  const saved=palette&&sameChoice(choice,palette.logo)&&palette.typeAt===type?.at?palette:undefined;
  const [options,setOptions]=useState<PaletteStudy[]|null>(()=>saved?paletteStudies(record):null);
  const [ready,setReady]=useState(false);
  const [fontError,setFontError]=useState(false);
  const heading=useRef<HTMLHeadingElement>(null);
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

  if(!type||!choice||!record.book[choice.index]?.[choice.version]||options?.length===0)
    return <p className={s.stage} role="status">Return to your logo and type pairing to review colours.</p>;
  if(!options)return <ImprintResearchStage context="palette" caption="Identity System / Colour"
    title={ready?"Three palettes for "+brief.name:"Finding colours for "+brief.name}
    detail={ready?"Each palette has a text and background pairing checked for contrast.":
      "Comparing your design references, selected sketch and type pairing with your colour preferences."}/>;

  // A reopened study always previews the exact saved colours, even when a
  // future version of the local suggestions produces different alternatives.
  const choices=saved&&!options.some(p=>p.id===saved.id)?[saved,...options.slice(0,2)]:
    options.map(p=>saved&&p.id===saved.id?saved:p);
  const active=saved??choices[0];
  const [canvas,ink]=active.roles;
  const contrast=wcagForPair(ink.hex,canvas.hex);
  const sketch=record.book[choice.index][choice.version];
  return <section data-testid="client-palette" className={s.stage}>
    <div className={s.intro}>
      <div>
        <span className={s.tag}>Identity System <span>/</span> Colour</span>
        <h1 ref={heading} tabIndex={-1}>Colour for {brief.name}</h1>
        <p>Select a palette to see it in use and save it with your sketch.</p>
      </div>
      <div className={s.logo}>
        <SelectedSketch sketch={sketch} label={brief.name+" · Logo "+(choice.index+1)+", version "+(choice.version+1)}/>
      </div>
    </div>
    <div className={s.picker} role="group" aria-label="Choose a palette">
      {choices.map((p,i)=><button type="button" key={p.id} className={s.option} data-testid="palette-choice"
        aria-pressed={saved?.id===p.id} disabled={saving||!!failure} onClick={()=>{if(saved?.id!==p.id)onSelect(p);}}>
        <Strip palette={p}/>
        <span className={s.caption}>
          <span>0{i+1}</span><span>{p.title}</span>
          <span className={s.check} aria-hidden="true">{saved?.id===p.id?"✓":""}</span>
        </span>
      </button>)}
    </div>
    <div className={s.spread}>
      <div className={s.sheet} style={{background:canvas.hex,color:ink.hex}}>
        <div className={s.meta}><span>{active.title}</span><span>{contrast.contrast_ratio.toFixed(1)}∶1 · {contrast.wcag_normal}</span></div>
        <div className={s.sample} key={active.id}>
          <div style={{fontFamily:'"'+type.display+'"',fontWeight:type.weight,
            fontSize:"clamp(28px,"+Math.min(17,138/Math.max(1,Array.from(brief.name).length))+"cqi,104px)"}}>{brief.name}</div>
          <p style={{fontFamily:'"'+type.body+'"',fontWeight:type.bodyWeight??400}}>{active.rationale}</p>
        </div>
        <div className={s.meta}><span>{type.display} · {type.weight}</span><span>{type.body} · {type.bodyWeight??400}</span></div>
        <Strip palette={active}/>
      </div>
      <div className={s.details}>
        <h2>Colour roles</h2>
        <ul aria-label="Suggested proportions">
          {active.roles.map(r=><li key={r.role}>
            <i style={{background:r.hex}} aria-hidden="true"/>
            <span>{r.name}<small>{r.role}</small></span>
            <code>{r.hex}</code>
            <span>{r.proportion}%</span>
          </li>)}
        </ul>
        {fontError&&<p role="alert">A typeface couldn’t load. The sample may use a substitute.</p>}
        <div role="status" className={s.status}>
          {failure?<p role="alert">Couldn’t save this palette. {failure}</p>:saving?"Saving your palette…":
            saved?<span data-testid="palette-selected">✓ {saved.title} saved in this browser.</span>:
              "Previewing the first palette. Choose one above to save it."}
        </div>
        {saved&&<button type="button" data-testid="continue-review" disabled={saving||!!failure}
          className={s.next} onClick={onContinue}>Review your identity <span aria-hidden="true">→</span></button>}
      </div>
    </div>
  </section>;
}
