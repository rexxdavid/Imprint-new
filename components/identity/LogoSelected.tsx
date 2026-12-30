"use client";

import {useEffect,useRef} from "react";
import {sameChoice,selectableSketch,type CaseRecord,type Choice} from "../../src/lib/identity-engine/logo-case";
import {SelectedSketch} from "./IdentitySpecimen";
import {NextArrow} from "./LogoIntroduction";
import ui from "./identity-specimen.module.css";

// Render only what the archive actually acknowledged. This screen is a
// receipt, so it must never issue another selection or accept a preview.
export default function LogoSelected({record,choice,back,proceed,disabled}:{
  record:CaseRecord;choice:Choice;back:()=>void;proceed:()=>void;disabled:boolean;
}){
  const heading=useRef<HTMLHeadingElement>(null);
  const sketch=record.book[choice.index]?.[choice.version];
  const direction=record.study?.directions[choice.index];
  const name=record.brief.name;
  useEffect(()=>{window.scrollTo(0,0);heading.current?.focus({preventScroll:true})},[]);
  if(!sketch||!direction||!sameChoice(choice,record.choice)||!selectableSketch(sketch))
    return <section className={ui.stage} role="alert"><h1 ref={heading} tabIndex={-1}>Check the saved logo.</h1>
      <button className={ui.next} type="button" onClick={back}>See all three</button></section>;
  return <section className={ui.stage} data-testid="logo-confirmed">
    <div className={ui.split}>
      <div className={ui.receiptArt}>
        {sketch.development?.master?<img src={sketch.development.master} alt={name+" · "+direction.title}/>:
          <SelectedSketch sketch={sketch} label={name+" · "+direction.title}/>}
      </div>
      <div className={ui.controls}>
        <span className={ui.tick} aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m4 13 5 5L20 6"/></svg></span>
        <div className={ui.kicker}><bdi>{name}</bdi> · Logo</div>
        <h1 ref={heading} tabIndex={-1}>Your logo is set.</h1>
        <p className={ui.description}>You chose <strong>{direction.title}</strong>.</p>
        <p className={ui.description}>{record.brief.secondary&&record.brief.secondary!=="none"?
          "Next, we’ll work on your "+record.brief.secondary+" using this logo.":
          "Now let’s find the type for headlines and smaller details. We’ll keep the lettering in your logo exactly as it is."}</p>
      </div>
    </div>
    <div className={ui.receiptActions}>
      <button className={ui.again} type="button" onClick={back}>See all three</button>
      <button type="button" className={ui.next} disabled={disabled} data-testid="logo-confirmed-next" onClick={proceed}>{record.brief.secondary&&record.brief.secondary!=="none"?"Continue to "+(record.brief.secondary==="monogram"?"Monogram":"Symbol"):"Continue to Typography"} <NextArrow/></button>
    </div>
  </section>;
}
