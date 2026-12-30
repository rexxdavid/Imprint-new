"use client";

import {useEffect,useRef,useState} from "react";
import {currentLogoColour,sameChoice,type CaseRecord,type Choice} from "../../src/lib/identity-engine/logo-case";
import {logoColourOptions,type LogoColourOption} from "../../src/lib/identity-engine/logo-colour";
import {LogoColourArt,downloadLogoColour} from "./LogoColourArt";
import {NextArrow} from "./LogoIntroduction";
import ui from "./identity-specimen.module.css";
import s from "./client-logo-colour.module.css";

type Props={
  record:CaseRecord;choice:Choice;saving:boolean;failure:string;
  onSelect:(value:LogoColourOption)=>void;onContinue:()=>void;onReady:(ready:boolean)=>void;
};
const proofs=[
  {id:"black",title:"Black",ink:"#000000",paper:"#FFFFFF"},
  {id:"white",title:"White",ink:"#FFFFFF",paper:"#000000"},
];

export default function ClientLogoColour({record,choice,saving,failure,onSelect,onContinue,onReady}:Props){
  const {brief,palette,typography,core}=record;
  const linked=core&&sameChoice(core,choice)?core:undefined;
  const mark=linked&&record.marks[linked.index]?.[linked.mark];
  const valid=!!palette&&!!typography&&sameChoice(choice,record.choice)&&
    sameChoice(choice,typography.logo)&&sameChoice(choice,palette.logo)&&palette.typeAt===typography.at;
  const options=valid?logoColourOptions(palette):[];
  const saved=valid?currentLogoColour(record):undefined;
  const [preview,setPreview]=useState<string>();
  const [proof,setProof]=useState<string>();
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
  const canAdvance=!busy&&applied&&rendered&&!proof;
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
  return <section className={ui.stage} data-testid="client-logo-colour">
    <div className={s.layout}>
      <div className={s.intro}>
        <div className={ui.kicker}>Colour · {palette.title}</div>
        <h1 ref={heading} tabIndex={-1}>Which finish?</h1>
        <p className={ui.description}>Choose how {brief.name} looks in your {palette.title} palette.</p>
      </div>
      <div className={s.preview}>
        <div className={s.tabs} role="group" aria-label="Preview logo in colour or monochrome">
          {[{id:undefined,title:"Palette"},...proofs].map(p=>
            <button key={p.id??"palette"} type="button" aria-pressed={proof===p.id}
              disabled={busy} onClick={()=>show(chosen.id,p.id)}>{p.title}</button>)}
        </div>
        <div className={s.proof} style={{backgroundColor:sample.paper,color:sample.ink}}
          data-testid="logo-colour-proof" data-ink={sample.ink} data-paper={sample.paper} data-linked={!!mark}>
          <div className={s.artwork}>
            <LogoColourArt key={sample.id} record={record} choice={choice} ink={sample.ink}
              className={s.logo} onReady={setLogoReady}/>
          </div>
          {mark&&<div className={s.artwork} aria-label={markName}>
            <LogoColourArt key={sample.id} record={record} choice={choice} ink={sample.ink}
              part="mark" className={s.icon} onReady={setMarkReady}/>
          </div>}
        </div>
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
      </div>
      <div className={s.controls}>
        <div className={ui.choices} role="group" aria-label="Choose logo colours">
          {options.map(o=><button key={o.id} type="button" data-testid="logo-colour-choice"
            className={ui.choice} aria-pressed={!proof&&chosen.id===o.id}
            disabled={busy} onClick={()=>show(o.id)}>
            <span className={s.thumbnail} style={{backgroundColor:o.paper}} aria-hidden="true">
              <LogoColourArt record={record} choice={choice} ink={o.ink} className={s.logo} maxSize={240}/>
            </span>
            <span>{o.title}<small>{name(o.ink)} on {name(o.paper)}</small></span>
            <i className={ui.pick} aria-hidden="true"/>
          </button>)}
        </div>
        <div role="status" className={ui.status}>
          {failure?<p role="alert">Couldn’t save the logo colours. {failure}</p>:
            unavailable?<p role="alert">Check the saved artwork before applying colour. Your original is unchanged.</p>:
            saving?"Saving your logo colours…":!rendered?"Preparing the preview…":
            proof?"This monochrome preview is for download. Your palette stays the same.":
            applied?<span data-testid="logo-colour-selected">Logo colours saved in this browser.</span>:
            saved&&record.review?"Changing the logo colours will reopen your identity review.":
            mark?"The logo and "+markName.toLowerCase()+" will use the same ink. Both originals stay saved.":
            "Your original drawing stays saved."}
        </div>
        {proof?<button type="button" className={ui.next} disabled={busy}
          onClick={()=>show(chosen.id)}>Back to palette colours</button>:
          applied?<button type="button" className={ui.next} data-testid="continue-production" disabled={!canAdvance}
            onClick={onContinue}>Preview logo files <NextArrow/></button>:
            <button type="button" className={ui.next} data-testid="apply-logo-colour" disabled={busy||!rendered}
              onClick={()=>onSelect(chosen)}>Use these colours <NextArrow/></button>}
      </div>
    </div>
  </section>;
}
