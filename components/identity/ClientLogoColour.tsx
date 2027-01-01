"use client";

import {TestingFeedback} from "../TestingFeedback";

import {useEffect,useRef,useState} from "react";
import {currentLogoColour,sameChoice,type CaseRecord,type Choice} from "../../src/lib/identity-engine/logo-case";
import {logoColourOptions,type LogoColourOption} from "../../src/lib/identity-engine/logo-colour";
import {ColourEditor} from "./ClientPalette";
import type {PaletteStudy} from "../../src/lib/identity-engine/palette-study";
import {LogoColourArt,downloadLogoColour,separatePart} from "./LogoColourArt";
import {NextArrow} from "./LogoIntroduction";
import ui from "./identity-specimen.module.css";
import s from "./client-logo-colour.module.css";
import {IdentitySpread,PreviewPicks} from "./IdentitySpread";
import spread from "./identity-spread.module.css";

type Props={
  studioToken?:string;
  record:CaseRecord;choice:Choice;saving:boolean;failure:string;
  onCustom?:(palette:PaletteStudy)=>void;onSelect:(value:LogoColourOption)=>void;onContinue:()=>void;onReady:(ready:boolean)=>void;
};
const proofs=[
  {id:"black",title:"Black",ink:"#000000",paper:"#FFFFFF"},
  {id:"white",title:"White",ink:"#FFFFFF",paper:"#000000"},
];

export default function ClientLogoColour({studioToken,record,choice,saving,failure,onSelect,onContinue,onReady,onCustom}:Props){
  const {palette,typography,core}=record;
  const linked=core&&sameChoice(core,choice)?core:undefined;
  const mark=linked&&record.marks[linked.index]?.[linked.mark];
  const valid=!!palette&&!!typography&&sameChoice(choice,record.choice)&&
    sameChoice(choice,typography.logo)&&sameChoice(choice,palette.logo)&&palette.typeAt===typography.at;
  const options=valid?logoColourOptions(palette):[];
  const saved=valid?currentLogoColour(record):undefined;
  const [preview,setPreview]=useState<string>();
  const [proof,setProof]=useState<string>();
  type Part="logo"|"mark"|"icon"|"lettering";
  const [part,setPart]=useState<Part>("logo");
  const [editing,setEditing]=useState(false);
  const [logoReady,setLogoReady]=useState<boolean>();
  const [markReady,setMarkReady]=useState<boolean>();
  const [downloading,setDownloading]=useState(false);
  const [downloadFailed,setDownloadFailed]=useState(false);
  const heading=useRef<HTMLHeadingElement>(null);
  const chosen=options.find(o=>o.id===preview)??saved??options[0];
  const sample=proofs.find(o=>o.id===proof)??chosen;
  const applied=!!saved&&saved.id===chosen?.id;
  const rendered=logoReady===true&&(!linked||!!mark&&markReady===true);
  const unavailable=logoReady===false||!!linked&&(!mark||markReady===false);
  const busy=saving||downloading||!!failure;
  const canAdvance=!busy&&!editing&&applied&&rendered&&!proof;
  useEffect(()=>{onReady(canAdvance);},[canAdvance,onReady]);
  useEffect(()=>{heading.current?.focus({preventScroll:true});},[]);
  if(!palette||!sample||!record.book[choice.index]?.[choice.version])
    return <p className={ui.stage} role="alert">Return to Colour and choose a palette for this logo.</p>;

  function show(id:string,monochrome?:string){
    if(preview===id&&proof===monochrome)return;
    if((monochrome??id)!==sample.id){
      setLogoReady(undefined);
      setMarkReady(undefined);
    }
    setPreview(id);
    setProof(monochrome);
    setDownloadFailed(false);
  }
  async function download(part:"logo"|"mark"){
    setDownloading(true);
    setDownloadFailed(false);
    try{await downloadLogoColour(record,choice,sample.ink,part);}
    catch{setDownloadFailed(true);}
    finally{setDownloading(false);}
  }
  const name=(hex:string)=>palette.roles.find(r=>r.hex===hex)?.name??hex;
  const markName=mark?.kind==="monogram"?"Monogram":"Icon";
  const art=record.book[choice.index][choice.version].development;
  const icon=mark?undefined:separatePart(art,"icon"),lettering=separatePart(art,"lettering");
  const previews:[Part,string][]=[["logo","Logo"]];
  if(mark)previews.push(["mark",markName]);
  else if(icon)previews.push(["icon","Icon"]);
  if(lettering)previews.push(["lettering","Lettering"]);
  const selected=previews.some(([id])=>id===part)?part:"logo";
  const piece=selected==="icon"?icon:selected==="lettering"?lettering:undefined;
  const optionIndex=options.findIndex(o=>o.id===chosen.id);
  const label=(title:string)=>title==="Primary"?"Main colours":title==="Reverse"?"Reversed":title;
  const pick=(id:string)=>show(id);
  return <IdentitySpread testId="client-logo-colour" actions={<>
        {proof?<button type="button"  disabled={busy}
          onClick={()=>show(chosen.id)}>Back to palette colours</button>:
          applied?<button type="button"  data-testid="continue-production" disabled={!canAdvance}
            onClick={onContinue}>Preview logo files <NextArrow/></button>:
            <button type="button"  data-testid="apply-logo-colour" disabled={busy||!rendered}
              onClick={()=>onSelect(chosen)}>Use these colours <NextArrow/></button>}
  </>}>
    <div className={spread.left} id="ink-preview" role="tabpanel" aria-labelledby={"ink-option-"+optionIndex}>
      <div className={spread.face} style={{backgroundColor:sample.paper,color:sample.ink}}
        data-testid="logo-colour-proof" data-ink={sample.ink} data-paper={sample.paper} data-linked={!!mark}>
        <div hidden={selected!=="logo"} className={s.inkFace}>
          <LogoColourArt key={sample.id} record={record} choice={choice} ink={sample.ink}
            className={s.logo} onReady={setLogoReady}/>
        </div>
        {mark&&<div hidden={selected!=="mark"} className={s.inkFace} aria-label={markName}>
          <LogoColourArt key={sample.id} record={record} choice={choice} ink={sample.ink}
            part="mark" className={s.icon} onReady={setMarkReady}/>
        </div>}
        {piece&&<div role="img" aria-label={record.brief.name+" "+selected+" in "+sample.ink}
          className={s.inkFace} style={{backgroundColor:sample.ink,mask:'url("'+piece+'") center / contain no-repeat',WebkitMask:'url("'+piece+'") center / contain no-repeat'}}/>}
      </div>
      {previews.length>1&&<PreviewPicks options={previews} active={selected} set={setPart} disabled={busy}/>}
      {proof&&<PreviewPicks options={[["black","Black"],["white","White"]]} active={proof}
        set={value=>show(chosen.id,value)} disabled={busy}/>}
    </div>
    <div className={spread.right}>
      <div className={spread.kicker}>Colour · {palette.title}</div>
      <h1 ref={heading} tabIndex={-1}>Which finish?</h1>
      <p>Pick the version people should see most often.{icon&&lettering?" The icon and lettering use the same colours.":mark?" The logo and "+markName.toLowerCase()+" use the same colours.":""}</p>
      <div className={spread.list} role="tablist" aria-orientation="vertical" aria-label="Choose logo colours">
        {options.map((o,i)=><button key={o.id} type="button" data-testid="logo-colour-choice"
          id={"ink-option-"+i} role="tab" aria-selected={chosen.id===o.id} aria-controls="ink-preview"
          tabIndex={chosen.id===o.id?0:-1} title={name(o.ink)+" on "+name(o.paper)}
          disabled={busy} onClick={()=>pick(o.id)} onKeyDown={event=>{
            const n=options.length,index=event.key==="ArrowDown"?(i+1)%n:event.key==="ArrowUp"?(i+n-1)%n:
              event.key==="Home"?0:event.key==="End"?n-1:undefined;
            if(index===undefined)return;
            event.preventDefault();pick(options[index].id);document.getElementById("ink-option-"+index)?.focus();
          }}>
          <span className={spread.ink} style={{backgroundColor:o.paper}} aria-hidden="true">
            <LogoColourArt record={record} choice={choice} ink={o.ink} maxSize={240}/>
          </span>
          <span>{label(o.title)}</span>
          {chosen.id===o.id&&<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" strokeWidth="2" fill="none"><path d="m4 13 5 5L20 6"/></svg>}
        </button>)}
      </div>
      {onCustom&&!proof&&<button type="button" data-testid="finish-custom-colours" aria-haspopup="dialog"
        disabled={busy} onClick={()=>setEditing(true)}>{palette.custom?"Edit my colours":"Use my own colours"} <NextArrow/></button>}
      {editing&&onCustom&&<ColourEditor record={record} base={palette} value={palette.custom} busy={busy}
        close={()=>setEditing(false)} apply={p=>{setEditing(false);if(p.id!==palette.id)onCustom(p)}}/>}
      <details className={spread.detail}><summary>Colour details and downloads</summary>
        {!proof&&<button type="button" disabled={busy} onClick={()=>show(chosen.id,"black")}>Check in black and white</button>}
        <div className={s.key} aria-live="polite">
          <span><i style={{backgroundColor:sample.ink}}/>Logo <code>{sample.ink}</code></span>
          <span><i style={{backgroundColor:sample.paper}}/>Background <code>{sample.paper}</code></span>
        </div>
        <div className={s.exports}>
          <button type="button" data-testid="download-logo-colour" disabled={!logoReady||downloading}
            onClick={()=>void download("logo")}>Logo PNG <span aria-hidden="true">↓</span></button>
          {mark&&<button type="button" data-testid="download-mark-colour" disabled={!markReady||downloading}
            onClick={()=>void download("mark")}>{markName} PNG <span aria-hidden="true">↓</span></button>}
          <span>Transparent background</span>
        </div>
        {downloadFailed&&<p role="alert">Couldn’t prepare this PNG. Please try again.</p>}
      </details>
        <div role="status" className={spread.note}>
          {failure?<p role="alert">Couldn’t save the logo colours. {failure}</p>:
            unavailable?<p role="alert">Check the saved artwork before applying colour. Your original is unchanged.</p>:
            saving?"Saving your logo colours…":!rendered?"Preparing the preview…":
            proof?"This monochrome preview is for download. Your palette stays the same.":
            applied?<span data-testid="logo-colour-selected">Logo colours saved to your project.</span>:
            saved&&record.review?"Changing the logo colours will reopen your identity review.":
            mark?"The logo and "+markName.toLowerCase()+" will use the same ink. Both originals stay saved.":
            "Your original drawing stays saved."}
        </div>
      {record.clientStudy&&rendered&&<TestingFeedback token={studioToken??""} stage="identity"
        item={"Logo finish · "+sample.title}
        version={[record.id,"finish",choice.index,choice.version,sample.ink.slice(1),sample.paper.slice(1)].join("-")}/>}
    </div>
  </IdentitySpread>;
}
