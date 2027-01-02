"use client";

import {LogoColourArt} from "./LogoColourArt";
import type {LogoColourOption} from "../../src/lib/identity-engine/logo-colour";
import {useEffect,useState} from "react";
import {sameChoice,type CaseRecord,type Choice,type Sketch,type TypePreference} from "../../src/lib/identity-engine/logo-case";
import {detectCrop} from "../../src/lib/identity-engine/logo-proof";
import {typeSampleText} from "../../src/lib/identity-engine/type-specimens";
import type {PaletteStudy} from "../../src/lib/identity-engine/palette-study";
import {markSvg} from "../../src/lib/identity-engine/mark-art";
import {exactContrast} from "../../src/lib/identity-engine/colour-math";
import s from "./identity-specimen.module.css";

export function SelectedSketch({sketch,label}:{sketch:Sketch;label:string}){
  const [detected,setDetected]=useState<{image:string;crop:Sketch["crop"]}>();
  useEffect(()=>{
    // A display-only crop for a legacy sheet. Never write back to the artwork.
    if(sketch.crop!==undefined)return;
    let live=true;
    void detectCrop(sketch.image).then(crop=>{
      if(live)setDetected({image:sketch.image,crop});
    }).catch(()=>{ /* Keep the full sheet when a crop cannot be verified. */ });
    return ()=>{live=false;};
  },[sketch.image,sketch.crop]);
  const crop=sketch.crop===undefined&&detected?.image===sketch.image?detected?.crop:sketch.crop;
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

type SpecimenProps={
  record:CaseRecord;choice:Choice;line:string;palette?:PaletteStudy;treatment?:LogoColourOption;
  pair:Pick<TypePreference,"display"|"weight"|"body"|"bodyWeight">;
};

// One composition and one set of real project text across all comparisons.
// A light mount keeps dark sketches legible on reverse colourways, without
// tinting, inverting or substituting a font for the selected lettering.
export function IdentitySpecimen({record,choice,pair,line,palette,treatment}:SpecimenProps){
  const {index,version}=choice;
  const {brief,core}=record;
  const sketch=record.book[index][version];
  const direction=record.study!.directions[index];
  const mark=core&&sameChoice(core,choice)?record.marks[core.index]?.[core.mark]:undefined;
  const title=line.trim()||brief.name;
  const copy=typeSampleText(brief,direction);
  const [paper,ink,...accents]=palette?.roles??[];
  const mount=!treatment&&paper&&exactContrast("#20241D",paper.hex)<4.5;
  return <div className={s.paper} data-testid="identity-specimen"
    style={{backgroundColor:paper?.hex,color:ink?.hex}}>
    <div className={s.label} style={{fontFamily:'"'+pair.body+'"',fontWeight:pair.bodyWeight??400}}>
      <div className={s.lockup} data-mount={!!mount}>
        {treatment?<div className={s.treated} style={{background:treatment.paper}} data-testid="review-logo-colour"
          data-ink={treatment.ink} data-paper={treatment.paper}>
          {mark&&!mark.component&&<LogoColourArt record={record} choice={choice} ink={treatment.ink} part="mark" className={s.mark}/>}
          <LogoColourArt record={record} choice={choice} ink={treatment.ink} className={s.artwork}/>
        </div>:<>
        {mark&&!mark.component&&<svg viewBox="0 0 100 100" className={s.mark} role="img" aria-label={"Selected "+mark.kind}>
          <image width="100" height="100" href={"data:image/svg+xml;charset=utf-8,"+encodeURIComponent(markSvg(mark.art,mark.ink))}/>
        </svg>}
        <SelectedSketch sketch={sketch} label={brief.name+" · "+direction.title+" · v"+(version+1)}/>
        </>}
      </div>
      <div>
        <div className={s.headline} style={{fontFamily:'"'+pair.display+'"',fontWeight:pair.weight,
          fontSize:"clamp(26px,"+Math.min(11,133/Math.max(1,Array.from(title).length))+"cqi,82px)"}}>{title}</div>
        {copy!==title&&<p className={s.copy}>{copy}</p>}
      </div>
      <div className={s.base}>
        <strong>{title===brief.name?direction.title:brief.name}</strong>
        {accents.map(r=><span key={r.role} aria-hidden="true" style={{background:r.hex}}/>)}
      </div>
    </div>
  </div>;
}

export function ColourKey({palette}:{palette:PaletteStudy}){
  return <div className={s.key}>
    <ul aria-label="Suggested colour proportions">
      {palette.roles.map(r=><li key={r.role}>
        <i style={{background:r.hex}} aria-hidden="true"/>
        <div><strong>{r.name}</strong><span>{r.role} {r.proportion}%</span><code>{r.hex}</code></div>
      </li>)}
    </ul>
    <p>Suggested colour proportions</p>
  </div>;
}
