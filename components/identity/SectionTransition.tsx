"use client";

import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import s from "./section-transition.module.css";

type Destination = "naming"|"logo"|"colour"|"logo-colour"|"production"|"review";
type Completion = {onComplete:()=>void};
type Frame = Completion & {testId:string; title:string; caption:ReactNode; duration:number; children:ReactNode};

// Remember the introduction only within this tab. Never persist the project
// name, answers or credential, even on installations with storage disabled.
const seen = new Set<string>();
export function useSectionOpening(section:"naming"|"logo", eligible:boolean) {
  const [phase,setPhase] = useState<"check"|"enter"|"done">("check");
  const checked = useRef(false);
  useLayoutEffect(() => {
    if (!eligible || checked.current) return;
    checked.current = true;
    const key = "imprint:section-opening:"+section;
    let repeat = seen.has(key);
    seen.add(key);
    try {
      repeat ||= sessionStorage.getItem(key)==="1";
      sessionStorage.setItem(key,"1");
    } catch { /* in-memory marker still covers return visits */ }
    setPhase(repeat || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "done":"enter");
  }, [eligible,section]);
  return {pending:eligible && phase!=="done", show:phase==="enter", complete:()=>setPhase("done")};
}

export function TransitionFrame({testId,title,caption,duration,children,onComplete}:Frame) {
  const latest = useRef(onComplete);
  const completed = useRef(false);
  const [visible,setVisible] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => { latest.current = onComplete; }, [onComplete]);
  const finish = useCallback(() => {
    if (completed.current) return;
    completed.current = true;
    latest.current();
  }, []);

  useLayoutEffect(() => {
    const preference = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (preference?.matches) {
      finish();
      return;
    }
    window.scrollTo(0,0);
    setVisible(true);
    const timer = window.setTimeout(finish, duration);
    const skipMotion = () => { if (preference?.matches) finish(); };
    preference?.addEventListener?.("change", skipMotion);
    return () => {
      window.clearTimeout(timer);
      preference?.removeEventListener?.("change", skipMotion);
    };
  }, [duration,finish]);
  useLayoutEffect(() => { if(visible) heading.current?.focus({preventScroll:true}); }, [visible]);

  if (!visible) return null;
  return <section className={s.stage} data-testid={testId} data-identity={testId==="transition-colour"||testId==="transition-logo-colour"||testId==="transition-production"||testId==="transition-review"} style={{"--sequence":duration+"ms"} as CSSProperties}>
    <svg viewBox="0 0 480 260" className={s.art} aria-hidden="true" focusable="false">
      {children}
    </svg>
    <div className={s.copy}>
      <p role="status" aria-atomic="true">{caption}</p>
      <h1 tabIndex={-1} ref={heading}>{title}</h1>
      <button type="button" onClick={finish}>Skip
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M2 10h15m-6-6 6 6-6 6" />
        </svg>
      </button>
    </div>
  </section>;
}

function Naming() {
  return <>
    <g className={s.voice}>
      {[26,54,34,102,74,150,90,46,128,84,54,96,52,34,18].map((height,i)=>
        <rect className={s.level} key={i} x={108+18*i} y={130-height/2} rx="6" width="12" height={height}
          fill={i%3===0?"var(--highlight)":"currentColor"} style={{animationDelay:i*18+"ms"}}/>)}
    </g>
    <g className={s.letter}>
      <circle cx="236" cy="130" r="107" fill="var(--highlight)" />
      <g transform="rotate(-10 236 130)" fill="currentColor">
        <path fillRule="evenodd" d="M171 112C176 85 199 71 229 71C262 71 280 85 280 112V166Q280 181 287 190H254L250 178C243 187 228 193 212 193C185 193 170 180 170 159C170 135 191 125 222 121L240 119Q250 118 250 109C250 98 241 94 227 94C211 94 202 100 200 115ZM250 137Q245 141 229 143C210 145 201 148 201 158Q201 171 218 171C237 171 250 162 250 147Z"/>
        <circle className={s.period} cx="307" cy="178" r="13"/>
      </g>
    </g>
  </>;
}

function Logo() {
  const curve="M63 176C155 1 228 302 341 126";
  return <>
    <g className={s.handles} stroke="currentColor" strokeWidth="1.5" fill="var(--paper,#fffefa)">
      <path d="M63 176L138 33M341 126L274 230" />
      <circle cx="138" cy="33" r="4"/><circle cx="274" cy="230" r="4"/>
    </g>
    <path d={curve} stroke="currentColor" strokeWidth="1.4" fill="none" strokeDasharray="3 6" opacity=".28"/>
    <path className={s.stroke} d={curve} pathLength="1" fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="round"/>
    <rect x="57" y="170" width="12" height="12" fill="var(--highlight)" stroke="currentColor" strokeWidth="2"/>
    <g>
      <animateMotion path={curve} begin="0.15s" dur="1s" fill="freeze"/>
      <g className={s.nib} stroke="currentColor" strokeWidth="3" strokeLinejoin="round">
        <path fill="var(--highlight)" d="M0 0 12-53 39-68 68-39 53-12Z"/>
        <path d="M0 0 26-26"/><circle cx="26" cy="-26" r="5" fill="currentColor"/>
        <path fill="currentColor" d="M35-75 51-91 91-51 75-35Z"/>
      </g>
    </g>
  </>;
}

type Preview={display?:string;weight?:number;colours?:string[]};
function Colour({colours}:Preview) {
  // The demonstration fan is decorative until a palette is saved. Never persist these swatches.
  const swatches=colours?.slice(0,4)??["#301F18","#F9F4F1","#E5A77B","#463511"];
  return <>
    {swatches.map((fill,i)=>
      <g key={i} className={s.swatch} style={{"--angle":(i-(swatches.length-1)/2)*(swatches.length<4?44:32)+"deg"} as CSSProperties}>
        <rect x="200" y="24" width="80" height="214" rx="6" fill={fill} stroke="currentColor" strokeWidth="1.5"/>
        <path d="M201 75H279M201 126H279M201 177H279" fill="none" stroke="currentColor" opacity=".25"/>
        <path d="M201 75H279V126H201ZM201 126H279V177H201Z" fill="#fff" opacity=".14"/>
        <path d="M201 126H279V177H201Z" fill="#fff" opacity=".36"/>
      </g>)}
    <circle cx="240" cy="207" r="10" fill="currentColor"/>
    <circle cx="240" cy="207" r="4" fill="var(--paper,#fffefa)"/>
  </>;
}

function Review({display,weight,colours}:Preview) {
  const swatches=colours??["currentColor","#376758","var(--highlight)"];
  return <g stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
    <g className={s.cover}>
      <path d="M240 56 87 41V210L240 226Z" fill="currentColor"/>
      <path d="M240 48C188 26 138 28 95 35V202Q174 189 240 221Z" fill={colours?.[0]??"var(--highlight)"}/>
      <g transform="rotate(4 165 120)" fill={colours?.[1]??"currentColor"} stroke="none">
        <circle cx="161" cy="89" r="12"/>
        <path d="M149 108H173V159H149Z"/>
        <circle cx="193" cy="149" r="11"/>
      </g>
    </g>
    <g className={s.sheet}>
      <path d="M240 56 393 41V210L240 226Z" fill="currentColor"/>
      <path d="M240 48C292 26 342 28 385 35V202Q306 189 240 221Z" fill="var(--paper,#fffefa)"/>
      <g transform="rotate(-4 306 128)">
        <text x="263" y="118" fontSize="73" fontFamily={display??"Georgia,serif"} fontWeight={weight??400} letterSpacing="-5" fill="currentColor" stroke="none">Aa</text>
        <path d="M263 132H358M263 140H331" strokeWidth="1"/>
        {swatches.map((fill,i)=>
          <circle key={i} className={s.chip} cx={310+(i-(swatches.length-1)/2)*24} cy="166" r="13" fill={fill}
            strokeWidth="1" style={{animationDelay:70*i+"ms"}}/>)}
      </g>
    </g>
  </g>;
}

export default function SectionTransition({to,name,onComplete,display,weight,colours}:Completion & Preview & {to:Destination;name?:string}) {
  const safe=colours?.filter(hex=>/^#[0-9a-f]{6}$/i.test(hex)).slice(0,5);
  const stages = {
    naming:{title:"Let’s find a name.", caption:"From your Brand DNA", Art:Naming},
    logo:{title:"Next, your logo.", caption:name?<bdi>{name}</bdi>:"Identity System", Art:Logo},
    colour:{title:"Next, colour.", caption:name?<>Typography selected for <bdi>{name}</bdi></>:"Typography selected", Art:Colour},
    "logo-colour":{title:"Your logo in colour.", caption:name?<bdi>{name}</bdi>:"Identity System", Art:Colour},
    production:{title:"Your logo at every size.", caption:name?<bdi>{name}</bdi>:"Identity System", Art:Logo},
    review:{title:"Review your identity.", caption:name?<bdi>{name}</bdi>:"Identity System", Art:Review},
  };
  const {title,caption,Art}=stages[to];
  return <TransitionFrame key={to} testId={"transition-"+to} title={title} caption={caption} duration={1650}
    onComplete={onComplete}><Art display={display} weight={weight} colours={safe&&safe.length>1?safe:undefined}/></TransitionFrame>;
}
