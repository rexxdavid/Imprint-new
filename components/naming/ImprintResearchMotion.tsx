"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { researchStage } from "../../src/lib/naming-progress";
import styles from "./naming-art.module.css";

const ridges = [
  "M108 159C88 132 103 95 132 91C162 87 186 106 183 137C181 158 166 172 143 173",
  "M133 182C104 179 90 157 91 129C92 101 109 86 131 82C171 74 194 103 193 136C192 154 187 165 174 174",
  "M166 186C139 200 105 191 87 163C71 136 83 88 112 78C143 66 168 69 187 90C214 120 204 167 193 182",
  "M81 169C66 144 72 99 85 83C109 54 165 49 195 85C214 108 226 162 186 194C168 209 122 211 98 190",
  "M77 183C99 210 129 221 167 213C199 206 227 177 222 130C218 91 197 66 162 56C132 47 89 62 75 87C65 104 62 130 60 151",
  "M52 136C52 99 62 67 100 52C154 30 198 53 220 90C241 125 233 169 213 196C191 226 139 235 102 215C74 200 57 177 38 177",
  "M41 146C42 115 42 75 82 52C119 30 168 24 207 60C251 102 253 163 224 198C206 219 187 233 164 235M121 233C87 224 62 188 34 190",
  "M32 135C30 100 42 64 69 48C115 19 160 17 196 39C230 60 247 95 252 130C257 159 244 188 227 211M107 240C85 233 62 204 42 206",
  "M24 114C27 80 45 51 78 34C126 9 167 14 201 33C245 57 261 99 261 142C261 165 253 182 246 194",
];

function ImprintPrint() {
  return <svg className={styles.print} viewBox="0 0 285 264" fill="none" strokeLinecap="round" strokeWidth="3.8" aria-hidden="true">
    {ridges.map((d,i)=><g key={i}>
      <path d={d} stroke="currentColor" opacity=".07"/>
      <path d={d} pathLength={100} stroke="currentColor" className={styles.trace} style={{["--i" as string]:i}}/>
    </g>)}
  </svg>;
}

export function ImprintFingerprint({paused=false,testId}:{paused?:boolean;testId?:string}) {
  return <div className={styles.finger} data-testid={testId} data-paused={paused||undefined} aria-hidden="true">
    <ImprintPrint/>
    <span className={styles.stamp}>i.</span>
  </div>;
}

// One persistent print, outside the conditional research/results subtree.
// Its position is relative to Studio so a scroll never detaches it from the page.
export function ResearchTransfer({research,run,paused,step}:{
  research:boolean;run?:string;paused:boolean;step?:number
}) {
  const node=useRef<HTMLDivElement>(null);
  const last=useRef<{run?:string;pose:string}|null>(null);
  useLayoutEffect(()=>{
    const print=node.current!;
    const root=print.parentElement!;
    const idle=()=>{root.dataset.motion="idle";print.hidden=true};
    const position=(el:Element,angle=0,zoom=1)=>{
      const box=el.getBoundingClientRect(), origin=root.getBoundingClientRect();
      const dx=box.left-origin.left+box.width/2-142.5;
      const dy=box.top-origin.top+box.height/2-132;
      return "translate3d("+dx+"px,"+dy+"px,0) rotate("+angle+"deg) scale("+box.width/285*zoom+")";
    };
    const slot=root.querySelector("[data-print-slot]");
    if(research&&slot){
      print.hidden=false;
      root.dataset.motion="research";
      const place=()=>{
        const pose=position(slot);
        print.style.transform=pose;
        last.current={pose,run};
      };
      place();
      const resize=new ResizeObserver(place);
      resize.observe(slot);
      resize.observe(root);
      window.addEventListener("resize",place);
      return ()=>{resize.disconnect();window.removeEventListener("resize",place)};
    }
    const from=last.current;
    last.current=null;
    const target=root.querySelector("[data-testid='naming-review'] [data-print-target]");
    const reduce=window.matchMedia("(prefers-reduced-motion: reduce)");
    // Opening a saved round, cancelling or returning to a previous result
    // never masquerades as a successful research event.
    if(!from||!run||from.run===run||!target||paused||reduce.matches||!print.animate){
      idle();return;
    }
    root.dataset.motion="revealing";
    const words=target.matches("mark");
    // Mobile toolbars and late font loads can resize the result between the
    // last checkpoint and the landing. Keep the current animation time.
    const frames=()=>{
      const destination=position(target,-10,words ? .62 : 1.03);
      const inside=position(target,8,words ? .16 : .53);
      return [
        {transform:from.pose,opacity:1,offset:0,easing:"cubic-bezier(.5,0,.18,1)"},
        {transform:destination,opacity:1,offset:.43,easing:"cubic-bezier(.4,0,.15,1)"},
        {transform:inside,opacity:0,offset:.73},
        {transform:inside,opacity:0,offset:1}
      ];
    };
    const flight=print.animate(frames(),{duration:1680,fill:"both"});
    const retarget=()=>{
      const effect=flight.effect as KeyframeEffect|null;
      effect?.setKeyframes?.(frames());
    };
    const resize=new ResizeObserver(retarget);
    resize.observe(target);
    resize.observe(root);
    const settle=()=>{
      resize.disconnect();
      window.removeEventListener("resize",retarget);
      reduce.removeEventListener("change",settle);
      flight.onfinish=null;
      idle();flight.cancel();
    };
    flight.onfinish=settle;
    window.addEventListener("resize",retarget);
    reduce.addEventListener("change",settle,{once:true});
    return settle;
  },[research,run,paused,step]);
  return <div hidden ref={node} aria-hidden="true" data-testid="naming-fingerprint" className={styles.flight}>
    <ImprintFingerprint paused={paused}/>
  </div>;
}

export function ResearchReplay({title,onSkip}:{title:string;onSkip:()=>void}) {
  return <section className={styles.stage} data-testid="naming-replay">
    <div aria-hidden="true" className={styles.slot} data-print-slot=""/>
    <h1 tabIndex={-1}>{title}</h1>
    <p>From your direction to a name.</p>
    <div className={styles.caption}>Replay · Saved round</div>
    <button type="button" className={styles.motionControl} onClick={onSkip}>Skip animation</button>
  </section>;
}

type ResearchProps =
  | {step:number; paused?:boolean; shared?:boolean; children?:ReactNode}
  | {context:string; caption:string; title:string; detail:string; children?:ReactNode};

// Naming supplies real worker checkpoints. A single research request only
// supplies its subject and actions, so it never displays invented progress.
export function ImprintResearchStage(props:ResearchProps) {
  const [paused,setPaused]=useState(false);
  if("step" in props){
    const stage=researchStage(props.step);
    // Keep the print and the live region mounted between worker checkpoints.
    // A checkpoint should never add a visible banner or restart the entrance.
    return <>
      <section className={styles.stage} data-testid="naming-research">
        {props.shared?<div aria-hidden="true" className={styles.slot} data-print-slot=""/>:
          <ImprintFingerprint paused={props.paused} testId="naming-fingerprint"/>}
        <div className={styles.researchStatus} data-research-status="">
          <h1 tabIndex={-1}>Researching names</h1>
          <p role="status" aria-live="polite" aria-atomic="true">{stage.title}. {stage.detail}</p>
        </div>
      </section>
      {props.children&&<div className={styles.beat+" "+styles.namingActions}>{props.children}</div>}
    </>;
  }
  return <section className={styles.stage} data-testid={props.context+"-research"} data-indeterminate>
    <ImprintFingerprint paused={paused} testId={props.context+"-fingerprint"}/>
    <div className={styles.beat}>
      <div className={styles.caption}>{props.caption}</div>
      <h1 tabIndex={-1}>{props.title}</h1>
      <p role="status" aria-live="polite">{props.detail}</p>
    </div>
    <div className={styles.researchControls}>
      <button type="button" className={styles.motionControl} data-testid={props.context+"-pause-motion"}
        onClick={()=>setPaused(value=>!value)}>{paused?"Resume motion":"Pause motion"}</button>
      {props.children}
    </div>
  </section>;
}

export { ImprintResearchStage as ImprintResearchMotion };
