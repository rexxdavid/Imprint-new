"use client";

import {useEffect,useRef,useState} from "react";
import {ImprintResearchStage} from "../naming/ImprintResearchMotion";
import {sameChoice,type CaseRecord} from "../../src/lib/identity-engine/logo-case";
import {LogoColourArt} from "./LogoColourArt";
import {customPalette,paletteStudies,type PaletteStudy,type CustomColours} from "../../src/lib/identity-engine/palette-study";
import {wcagForPair} from "../../src/lib/identity-engine/colour-math";
import {ApplicationPreview} from "./IdentityApplication";
import {IdentitySpread,numberLabel,tabLabel} from "./IdentitySpread";
import spread from "./identity-spread.module.css";
import SectionTransition from "./SectionTransition";
import {NextArrow} from "./LogoIntroduction";
import s from "./client-palette.module.css";
import ui from "./identity-specimen.module.css";

type Props={
  onReady:(ready:boolean)=>void;
  record:CaseRecord;onSelect:(palette:PaletteStudy)=>void;line:string;
  saving:boolean;failure:string;onContinue:()=>void;
};
export function ColourEditor({record,base,value,busy,apply,close}:{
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
  const [swatch,setSwatch]=useState<string>();
  const [replaying,setReplaying]=useState(false);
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
  if(replaying)return <SectionTransition to="colour" name={brief.name} display={type.display} weight={type.weight} colours={sample.roles.map(r=>r.hex)} onComplete={()=>setReplaying(false)}/>;
  const index=choices.findIndex(p=>p.id===(sample.custom?.base??sample.id));
  const [canvas,ink]=sample.roles;
  const contrast=wcagForPair(ink.hex,canvas.hex);
  return <IdentitySpread testId="client-palette" tabs={{
    label:"Preview a palette",testId:"palette-choice",active:Math.max(0,index),
    options:choices.map(p=>({title:p.title,short:tabLabel(p.title,"compact" in p?p.compact:undefined)})),
    disabled:saving||!!failure,choose:i=>{setPreview(choices[i].id);setSwatch(undefined)}
  }} actions={<>
    <button type="button" disabled={saving||!!failure} onClick={()=>setReplaying(true)}>Replay opening</button>
    {applied?<button type="button" data-testid="continue-logo-colour" disabled={saving||!!failure}
      onClick={onContinue}>Apply colours to your logo <NextArrow/></button>:
      <button type="button" data-testid="apply-palette" disabled={saving||!!failure||!!sample.conflict}
        onClick={()=>onSelect(sample)}>Choose palette {numberLabel(index)} <NextArrow/></button>}
  </>}>
    <div className={spread.left}>
      <ApplicationPreview record={record} choice={choice} pair={type} line={line} palette={sample}/>
      {fontError&&<p role="alert">A typeface couldn’t load. The sample may use a substitute.</p>}
    </div>
    <div className={spread.right}>
      <div className={spread.kicker}>Colour palette · {numberLabel(Math.max(0,index))} of {numberLabel(choices.length-1)}</div>
      <h1 ref={heading} tabIndex={-1}>{sample.title}.</h1>
      <p>{sample.conflict??sample.rationale}</p>
      <div className={spread.list}>
        {sample.roles.map(r=><button type="button" key={r.role} aria-expanded={swatch===r.role}
          onClick={()=>setSwatch(swatch===r.role?undefined:r.role)}>
          <i style={{background:r.hex}}/><span>{r.name}{swatch===r.role&&<small>{r.role} · {r.proportion}% suggested use</small>}</span><small><code>{r.hex}</code></small>
        </button>)}
      </div>
      <span className={spread.note}>Ink on paper · {contrast.contrast_ratio.toFixed(1)}:1 contrast ({contrast.wcag_normal})</span>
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
        <div role="status" className={spread.note}>
          {failure?<p role="alert">Couldn’t save this palette. {failure}</p>:saving?"Saving your palette…":
            applied?<span data-testid="palette-selected">{sample.title} saved to your project.</span>:
            saved?<span data-testid="palette-impact">Using this palette replaces {saved.title}.{record.review?" You’ll need to confirm the direction again.":""} Earlier choices stay in your history.</span>:
            null}
        </div>
    </div>
  </IdentitySpread>;
}
