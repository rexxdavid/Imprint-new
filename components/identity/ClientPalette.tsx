"use client";

import {useEffect,useRef,useState} from "react";
import {ImprintResearchStage} from "../naming/ImprintResearchMotion";
import {sameChoice,type CaseRecord} from "../../src/lib/identity-engine/logo-case";
import {LogoColourArt} from "./LogoColourArt";
import {customPalette,paletteStudies,type PaletteStudy,type CustomColours} from "../../src/lib/identity-engine/palette-study";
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

function ColourEditor({record,base,value,busy,apply,close}:{
  record:CaseRecord; base:PaletteStudy; value?:CustomColours; busy:boolean;
  apply:(palette:PaletteStudy)=>void; close:()=>void;
}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [draft,setDraft]=useState<CustomColours>(()=>value??{
    base:base.id, primary:base.roles[1].hex, secondary:"", accent:""
  });
  const [expanded,setExpanded]=useState(!!draft.secondary||!!draft.accent||draft.accentMode==="none");
  const result=customPalette(record,draft);
  const [paper,ink,accent]=(result.palette??base).roles;
  const noAccent=(draft.accentMode??result.palette?.custom?.accentMode)==="none";
  useEffect(()=>{
    const sheet=dialog.current!;
    sheet.showModal();
    return ()=>sheet.close();
  },[]);
  function row(key:"primary"|"secondary"|"accent",label:string,colour:string){
    const change=(v:string)=>setDraft(d=>({...d,[key]:v}));
    return <div className={s.row}>
      <label htmlFor={"custom-"+key}>{label}</label>
      <input type="color" aria-label={"Pick "+key+" colour"} value={colour}
        onChange={e=>change(e.currentTarget.value)}/>
      <input type="text" id={"custom-"+key} aria-label={label+" hex code"}
        autoComplete="off" autoCapitalize="characters" spellCheck={false}
        value={draft[key]} placeholder={key==="primary"?colour:"Auto"} maxLength={7}
        onChange={e=>change(e.currentTarget.value)} onFocus={e=>e.currentTarget.select()}
        aria-invalid={result.field===key} aria-describedby="custom-error"/>
    </div>;
  }
  return <dialog ref={dialog} className={s.sheet} aria-labelledby="custom-title"
    onCancel={e=>{e.preventDefault();close();}}>
    <form onSubmit={e=>{e.preventDefault();if(result.palette&&!busy)apply(result.palette);}}>
      <h2 id="custom-title">Your colours</h2>
      <p>Pick a primary colour or enter its hex code. IMPRINT can choose the rest.</p>
      <div className={s.logo} style={{background:paper.hex,color:ink.hex,borderBottomColor:accent?.hex??ink.hex}}>
        <LogoColourArt record={record} choice={record.choice!} ink={ink.hex}/>
      </div>
      {row("primary","Primary",ink.hex)}
      <button type="button" className={s.more} aria-controls="custom-support" aria-expanded={expanded}
        onClick={()=>setExpanded(v=>!v)}>Secondary &amp; accent <small>Optional</small>
        <span aria-hidden="true">{expanded?"−":"+"}</span></button>
      <div id="custom-support" hidden={!expanded}>
        {row("secondary","Secondary",paper.hex)}
        <label><input type="checkbox" checked={noAccent} onChange={e=>{
          const checked=e.currentTarget.checked;
          setDraft(d=>({...d,accentMode:checked?"none":"auto",accent:checked?"":d.accent}));
        }}/> Two colours only, no accent</label>
        {!noAccent&&row("accent","Accent",accent?.hex??ink.hex)}
        <p>Leave a code blank for IMPRINT to choose it.</p>
      </div>
      <p role="status" id="custom-error">{result.error??
        "Primary on secondary "+result.palette.contrast.toFixed(1)+":1 contrast"}</p>
      {result.error&&result.conflict&&<button type="button" className={s.more}
        onClick={()=>setDraft(d=>({...d,confirmedColours:[...(d.confirmedColours??[]),result.conflict!]}))}>
        Use {result.conflict} for this palette</button>}
      <div className={s.actions}>
        <button type="button" onClick={close} className={s.cancel}>Cancel</button>
        <button type="submit" disabled={busy||!result.palette} className={ui.next}>Apply colours</button>
      </div>
    </form>
  </dialog>;
}

export default function ClientPalette({record,onSelect,saving,failure,onContinue,onReady,line}:Props){
  const {brief,choice,typography:type,palette}=record;
  const saved=palette&&sameChoice(choice,palette.logo)&&palette.typeAt===type?.at?palette:undefined;
  const [options,setOptions]=useState<PaletteStudy[]|null>(()=>saved?paletteStudies(record):null);
  const [ready,setReady]=useState(false);
  const [fontError,setFontError]=useState(false);
  const [editing,setEditing]=useState(false);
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

  const canAdvance=!editing&&!saving&&!failure&&!!saved&&!!options&&(!preview||preview===saved.id);
  useEffect(()=>{onReady(canAdvance);},[canAdvance,onReady]);
  if(!type||!choice||!sameChoice(type.logo,choice)||!record.book[choice.index]?.[choice.version]||(!saved&&options?.length===0))
    return <p className={ui.stage} role="status">Return to your logo and type pairing to review colours.</p>;
  if(!options)return <ImprintResearchStage context="palette" caption="Identity System / Colour"
    title={ready?"Three palettes for "+brief.name:"Finding colours for "+brief.name}
    detail={ready?"Each palette has a text and background pairing checked for contrast.":
      "Comparing your design references, selected sketch and type pairing with your colour preferences."}/>;

  // Keep archived swatches and their original explanations even if suggestions evolve.
  const choices=saved&&!saved.custom&&!options.some(p=>p.id===saved.id)?[saved,...options.slice(0,2)]:
    options.map(p=>saved&&p.id===saved.id?saved:p);
  const sample=choices.find(p=>p.id===preview)??saved??choices[0];
  const applied=sample.id===saved?.id;
  const custom=saved?.custom&&options.some(p=>p.id===saved.custom?.base)?saved.custom:undefined;
  const base=options.find(p=>p.id===(sample.custom?.base??sample.id))??options[0];
  return <section data-testid="client-palette" className={ui.stage}>
    <div className={ui.split}>
      <div className={ui.proof} ref={proof} tabIndex={-1}>
        <IdentitySpecimen record={record} choice={choice} pair={type} line={line} palette={sample}/>
        <ColourKey palette={sample}/>
        {fontError&&<p role="alert">A typeface couldn’t load. The sample may use a substitute.</p>}
      </div>
      <div className={ui.controls}>
        <div className={ui.kicker}>Colour palette · <bdi>{brief.name}</bdi></div>
        <h1 ref={heading} tabIndex={-1}>{sample.title}</h1>
        <p className={ui.description}>{sample.conflict??sample.rationale}</p>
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
        {base&&<button type="button" className={s.more} data-testid="custom-colours" aria-haspopup="dialog"
          onClick={()=>setEditing(true)} disabled={saving||!!failure}>
          {custom?"Edit my colours":"Use my own colours"} <NextArrow/>
        </button>}
        {editing&&base&&<ColourEditor record={record} base={base} value={custom} busy={saving||!!failure}
          close={()=>setEditing(false)} apply={p=>{
            setEditing(false);
            setPreview(undefined);
            if(p.id!==saved?.id)onSelect(p);
          }}/>}
        <div role="status" className={ui.status}>
          {failure?<p role="alert">Couldn’t save this palette. {failure}</p>:saving?"Saving your palette…":
            applied?<span data-testid="palette-selected">{sample.title} saved in this browser.</span>:
            saved?<span data-testid="palette-impact">Using this palette replaces {saved.title}.{record.review?" You’ll need to confirm the direction again.":""} Earlier choices stay in your history.</span>:
            "Preview any palette before saving your choice."}
        </div>
        <div className={s.actions}>
          {applied?<button type="button" data-testid="continue-logo-colour" disabled={saving||!!failure}
            className={ui.next} onClick={onContinue}>Apply colours to your logo <NextArrow/></button>:
            <button type="button" data-testid="apply-palette" disabled={saving||!!failure||!!sample.conflict}
              className={ui.next} onClick={()=>onSelect(sample)}>Use this palette</button>}
          <button type="button" className={s.jump} onClick={()=>{
            proof.current?.focus({preventScroll:true});proof.current?.scrollIntoView({block:"start"});
          }}>View sample</button>
        </div>
      </div>
    </div>
  </section>;
}
