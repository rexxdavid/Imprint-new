"use client";

import { useId, useState, type ReactNode } from "react";
import { ImprintMark } from "../ImprintMark";
import s from "./client-logo.module.css";
import nav from "./logo-header.module.css";

type Step="logos"|"mark"|"type"|"colour"|"review";
type HeaderProps={
  back?:()=>void;disabled?:boolean;toLogos?:boolean;destination?:"type"|"palette"|"logo-colour"|"production";
  stage?:Step;markLabel?:string;includeMark?:boolean;onLogos?:()=>void;onMark?:()=>void;
  onType?:()=>void;onColour?:()=>void;onReview?:()=>void;
};

export function LogoHeader({back,disabled=false,toLogos=false,destination,stage,
  onLogos,onMark,onType,onColour,onReview,markLabel="Mark",includeMark=!!onMark}:HeaderProps){
  const testId=destination==="production"?"review-back":destination==="logo-colour"?"production-back":destination==="palette"?"logo-colour-back":destination==="type"?"palette-back":toLogos?"type-back":undefined;
  const label=destination==="production"?"Back to logo files":destination==="logo-colour"?"Back to logo colour":destination==="palette"?"Back to palette":destination==="type"?"Back to typography":toLogos?"Back to logos":"Back";
  const steps:[Step,string,(()=>void)|undefined][]=[
    ["logos","Logo",onLogos],["mark",markLabel,onMark],["type","Typography",onType],
    ["colour","Colour",onColour],["review","Review",onReview],
  ];
  return <div className={nav.head}>
    <div className="imprint-brand-lockup"><ImprintMark decorative/><span className="wordmark">imprint.</span></div>
    {stage&&<nav className={nav.steps} aria-label="Identity system">
      {steps.map(([key,title,visit])=>{
        if(key==="mark"&&!includeMark&&stage!=="mark")return null;
        const current=key===stage;
        return <button type="button" key={key} data-testid={"identity-nav-"+key}
          aria-current={current?"step":undefined} disabled={disabled||!visit||current} onClick={visit}>{title}</button>;
      })}
    </nav>}
    {back?<button className={nav.exit} type="button" onClick={back} disabled={disabled} data-testid={testId}>
      <span aria-hidden="true">←</span> {label}
    </button>:<a className={nav.exit} href="/" aria-disabled={disabled} onClick={e=>{if(disabled)e.preventDefault()}}>
      Brand discovery <span aria-hidden="true">↗</span>
    </a>}
  </div>;
}

const states=["Sketch","Construction","Mark"] as const;
const stem="M132 230 C154 187 195 159 232 159 C269 159 277 179 265 214 L228 311 C218 337 226 353 244 353 C260 353 280 339 297 318 L308 327 C279 375 237 407 192 407 C153 407 136 384 150 345 L193 235 C200 216 197 207 187 207 C174 207 157 221 143 239 Z";
function Construction(){
  const [step,setStep]=useState(1);
  const id=useId().replace(/:/g,"");
  const ink="#22241e";
  const circles=[[271,91,47],[351,364,43],[232,201,42],[192,364,43],[244,332,21]];
  return <div className={s.figure}>
    <svg className={s.art} viewBox="0 0 520 480" aria-hidden="true" data-stage={step}>
      <defs>
        <pattern id={id+"dots"} width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r=".75" fill={ink} opacity=".24"/></pattern>
        <pattern id={id+"shade"} width="3.5" height="3.5" patternUnits="userSpaceOnUse" patternTransform="rotate(24)"><path d="M0 0V4" stroke={ink} strokeWidth="2"/></pattern>
      </defs>
      <circle cx="262" cy="243" r="230" fill="var(--imprint-lime,#def67e)"/>
      <circle cx="262" cy="243" r="190" fill={"url(#"+id+"dots)"}/>
      {step!==2 && <g fill="none" stroke={ink} strokeWidth=".95" opacity={step===1?.54:.29}>
        <path d="M82 159H401 M60 407H445 M134 44H383 M159 138H366 M59 321H445 M41 364H474 M271 16V181 M351 270V444 M120 419L244 105 M190 447L306 146"/>
        <path d="M75 91H425 M192 292V450 M208 91H335 M269 258L214 409 M92 448L255 36 M104 201H371 M68 282H438 M308 254V438 M394 249V436" strokeDasharray="3 5"/>
        {circles.map(([cx,cy,r],i)=><g key={i}><circle cx={cx} cy={cy} r={r}/><path d={"M"+(cx-6)+" "+cy+"h12m-6 -6v12"}/></g>)}
        <circle cx="262" cy="243" r="190" strokeDasharray="2 4"/>
      </g>}
      <g className={s.finished} key={step} fill={step===0?"url(#"+id+"shade)":ink} stroke={ink} strokeWidth={step===0?1.3:0}>
        <path d={stem}/><circle cx="271" cy="91" r="47"/><circle cx="351" cy="364" r="43"/>
      </g>
      {step===0 && <g stroke={ink} fill="none" opacity=".6" strokeWidth="1.4">
        <path d={stem} transform="translate(-4 4) rotate(-1 250 230)"/>
        <path d={stem} transform="translate(4 -2) rotate(1 250 230)"/>
        <path d="M91 307Q231 103 291 159M146 372Q179 268 264 80M271 74Q236 219 156 422M144 413Q289 403 420 406M363 315C253 321 347 474 394 379Q409 316 349 322M294 53C188 4 211 166 284 137C337 118 324 45 257 40"/>
      </g>}
      {step===1&&<g stroke={ink} strokeWidth="1.2" fill="#fbfff3">
        <path d="M224 65V117 M318 65V117 M244 44H298 M325 407H377 M325 321H377 M132 230L154 187 M195 159H269"/>
        {[[224,91],[318,91],[271,44],[271,138],[351,321],[351,407],[308,364],[394,364],[132,230],[232,159],[192,407],[244,353]].map(([x,y])=><rect key={x+"-"+y} x={x-3.6} y={y-3.6} width="7.2" height="7.2"/>)}
        {[[224,65],[224,117],[318,65],[318,117],[244,44],[298,44],[325,407],[377,407],[325,321],[377,321],[154,187],[195,159],[269,159]].map(([x,y])=><circle key={x+"-"+y} cx={x} cy={y} r="2.5"/>)}
      </g>}
    </svg>
    <div className={s.tabs} role="group" aria-label="How the IMPRINT example takes shape">
      {states.map((title,i)=><button key={title} type="button" aria-pressed={i===step} onClick={()=>setStep(i)}>{title}</button>)}
    </div>
  </div>;
}

export function LogoIntro({children}:{children:ReactNode}){
  return <section className={s.intro}>
    <Construction/>
    <div className={s.introText}>
      <div className={s.label}>Identity System <span>/</span> Logo</div>
      {children}
    </div>
  </section>;
}

export function NextArrow(){
  return <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
    <path d="M3.5 12h16m-6.5-6.5L19.5 12 13 18.5" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}
