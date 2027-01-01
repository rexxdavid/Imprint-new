"use client";

import {journeyTabs} from "../journey-tabs";

import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { TransitionFrame } from "../identity/SectionTransition";
import s from "./studio-ink.module.css";
import {currentLogoColour,selectableSketch,sameChoice,type CaseRecord,type Choice} from "../../src/lib/identity-engine/logo-case";
import {logoColourOptions} from "../../src/lib/identity-engine/logo-colour";
import {exactContrast} from "../../src/lib/identity-engine/colour-math";
import {colourCanvas} from "../identity/LogoColourArt";

import {currentMotionSource, type MotionSource} from "./motion-source";

type Source = MotionSource & {
  image:string; width:number; height:number; density:Uint32Array; top:Uint16Array;
};
type Drop = {fill:string; from:number; to:number; x:number; y:number; edge:boolean};
export type ApprovedMotion = {
  image:string; width:number; height:number; paper:string; ink:string; drops:Drop[];
  treatment?:{ink:string;paper:string};
};

// Read the same monochrome master or verified sheet crop as the swatch picker.
// Keep its true aspect ratio and an alpha profile for finding real landing sites.
async function prepareMotion(record:CaseRecord,choice:Choice):Promise<Source>{
  const sketch=record.book[choice.index]?.[choice.version];
  if(!sameChoice(record.choice,choice)||!selectableSketch(sketch))throw Error("unapproved_logo");
  const canvas=await colourCanvas(record,choice,"#FFFFFF","logo",1440);
  const {width,height}=canvas;
  const pixels=canvas.getContext("2d")?.getImageData(0,0,width,height).data;
  if(!pixels||!width||!height)throw Error("unavailable_logo");
  const density=new Uint32Array(width),top=new Uint16Array(width).fill(height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const alpha=pixels[4*(y*width+x)+3];
    if(alpha<24)continue;
    density[x]+=alpha;
    if(top[x]===height)top[x]=y;
  }
  const image=canvas.toDataURL("image/png");
  if(!density.some(Boolean)||!image.startsWith("data:image/png;base64,iVBORw0KGgo"))throw Error("invalid_logo_mask");
  return {caseId:record.id,index:choice.index,version:choice.version,sketch,image,width,height,density,top};
}

// Trim close to spaces in the drawing. For each zone, place a drop over an
// opaque stroke near its centre. A ligature, a short name or a tall symbol
// need not have the proportions of a particular demonstration wordmark.
function impacts(source:Source,inks:string[],paper:string):Drop[]{
  const {width,height,density,top}=source;
  const sum=[0];
  for(const weight of density)sum.push(sum[sum.length-1]+weight);
  const count=Math.min(inks.length,density.filter(Boolean).length);
  const cuts=[0];
  for(let i=1;i<count;i++){
    const target=sum[width]*i/count;
    let cost=Infinity,best=0;
    for(let x=cuts[i-1]+1;x<width;x++){
      if(sum[x]===sum[cuts[i-1]]||sum[x]===sum[width])continue;
      const score=Math.abs(sum[x]-target)/sum[width]+.08*(density[x-1]+density[x])/(height*510);
      if(score<cost){cost=score;best=x;}
    }
    if(!best)break;
    cuts.push(best);
  }
  cuts.push(width);
  return cuts.slice(1).map((end,i)=>{
    const start=cuts[i],fill=inks[i];
    let centre=start,cost=Infinity;
    for(let x=start;x<end;x++)if(density[x]){
      const score=Math.abs(x+.5-(start+end)/2)/(end-start)+.35*top[x]/height-.09*density[x]/(height*255);
      if(score<cost){cost=score;centre=x;}
    }
    return {fill,from:start/width,to:end/width,x:(centre+.5)/width,y:(top[centre]+.5)/height,edge:exactContrast(fill,paper)<2.5};
  });
}

export function selectedMotion(source:Source|undefined,record:CaseRecord,choice:Choice):ApprovedMotion|undefined{
  const {palette,typography}=record;
  if(!source||!currentMotionSource(source,record,choice)||
     !sameChoice(typography?.logo,choice)||!palette||!sameChoice(palette.logo,choice)||!typography||palette.typeAt!==typography.at)return;
  if(!logoColourOptions(palette).length)return;
  const [canvas,letter,...extra]=palette.roles;
  const paper=canvas.hex,ink=letter.hex;
  const inks=Array.from(new Set([ink,...extra.map(r=>r.hex)]
    .filter(hex=>/^#[0-9a-f]{6}$/i.test(hex)&&hex.toLowerCase()!==paper.toLowerCase())
    .map(hex=>hex.toUpperCase()))).slice(0,3);
  if(!inks.length)return;
  // Two landings are part of the reveal. Split a single approved foreground
  // across the original mask instead of inventing an extra brand colour.
  if(inks.length===1)inks.push(inks[0]);
  const {image,width,height}=source,choiceInColour=currentLogoColour(record);
  return {image,width,height,paper,ink,drops:impacts(source,inks,paper),
    treatment:choiceInColour&&{ink:choiceInColour.ink,paper:choiceInColour.paper}};
}

// Warm the mask during typography/palette review. Ignore a late decode after a
// revision, selection or project change. Nothing is saved or sent to a provider.
export function useApprovedLogoMotion(record:CaseRecord,choice:Choice,enabled:boolean){
  const [decoded,setDecoded]=useState<MotionSource & {source?:Source}>();
  const selected=enabled&&sameChoice(record.choice,choice)?record.book[choice.index]?.[choice.version]:undefined;
  useEffect(()=>{
    if(!selected||!selectableSketch(selected)||window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)return;
    let cancelled=false;
    const identity={caseId:record.id,index:choice.index,version:choice.version,sketch:selected};
    void prepareMotion(record,choice).then(source=>{if(!cancelled)setDecoded({...identity,source});},
      ()=>{if(!cancelled)setDecoded(identity);});
    return ()=>{cancelled=true;};
    // Immutable sketch versions are shared across preference-only changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[selected,record.id,choice.index,choice.version]);
  const current=selected&&currentMotionSource(decoded,record,choice);
  const approved=useMemo(()=>current?selectedMotion(decoded?.source,record,choice):undefined,[current,decoded,record,choice]);
  return {approved,pending:!!selected&&selectableSketch(selected)&&!current};
}

type Preview = { approved?: ApprovedMotion };

// Alpha image and coloured fields share one coordinate system. The geometry
// comes from the master, and the ink never spills outside its silhouette.
function LogoColour({approved}:Preview){
  const id=useId().replace(/[^a-zA-Z0-9_-]/g,"");
  if(!approved)return null;
  const {image,width,height,drops,ink}=approved;
  const scale=Math.min(440/width,146/height),w=width*scale,h=height*scale;
  const x=(480-w)/2,y=Math.max(89,144-h/2);
  const mask=id+"-ink";
  return <g className={s.colourMaster}>
    <defs>
      <mask id={mask} maskUnits="userSpaceOnUse" x={x-1} y={y-1} width={w+2} height={h+2} style={{maskType:"alpha"}}>
        <image href={image} x={x} y={y} width={w} height={h} preserveAspectRatio="xMidYMid meet"/>
      </mask>
      {drops.map((drop,i)=><clipPath id={id+"-pool-"+i} key={i}>
        <circle className={s.spread} style={{"--lag":i*.105} as CSSProperties}
          cx={x+w*drop.x} cy={y+h*drop.y} r={Math.hypot(w*(drop.to-drop.from),h)+3}/>
      </clipPath>)}
    </defs>
    <g style={drops.some(d=>d.edge)?{filter:`drop-shadow(0 0 .65px ${ink})`}:undefined}>
      <g mask={`url(#${mask})`}>
        <rect x={x-1} y={y-1} width={w+2} height={h+2} fill={ink} opacity=".18"/>
        {drops.map((drop,i)=><rect key={i} x={x+w*drop.from-.35} y={y-1}
          width={w*(drop.to-drop.from)+.7} height={h+2} clipPath={`url(#${id}-pool-${i})`} fill={drop.fill}/>)}
      </g>
    </g>
    {drops.map(({x:cx,y:cy,fill,edge,from,to},i)=>
      <g key={i} transform={`translate(${x+w*cx} ${y+h*cy}) scale(${Math.min(.8,Math.max(.2,w*(to-from)/61))})`}
        style={{"--lag":i*.105} as CSSProperties} fill={fill}>
        <g className={s.drop}><path d="M0 -41C-4 -32 -16 -20 -16 -13A16 16 0 0 0 16 -13C16 -20 4 -32 0 -41Z"
          stroke={edge?ink:"none"} strokeOpacity=".48" strokeWidth="1.35"/>
          <path d="M-8 -14Q-8 -9 -4 -8" fill="none" stroke="white" opacity=".75" strokeWidth="2.8" strokeLinecap="round"/></g>
        <g className={s.splash}>
          <circle cx="-25" cy="-14" r="4.6"/><circle cx="27" cy="-8" r="3.2"/><circle cx="12" cy="-25" r="4.5"/>
        </g>
      </g>)}
  </g>;
}

// Production uses the selected final foreground and paper, never a multicolour
// sample. The single master is uniformly scaled at all three proof sizes.
function Production({approved}:Preview){
  const id=useId().replace(/[^a-zA-Z0-9_-]/g,"");
  if(!approved?.treatment)return null;
  const {image,width,height,treatment:{ink,paper}}=approved;
  const scale=Math.min(260/width,68/height),w=width*scale,h=height*scale;
  return <>
    <g className={s.stock}>
      <rect x="69" y="23" width="358" height="226" rx="4" fill="var(--highlight)"/>
      <rect x="60" y="14" width="358" height="226" rx="4" fill={paper} stroke="currentColor" strokeWidth="2.4"/>
      <path d="M79 114H399M79 174H399" stroke={ink} opacity=".33" strokeDasharray="3 4"/>
      {[1,.6,.3].map((size,i)=>{
        const mask=id+"-size-"+i,centre=[65,144,194][i],x=78,y=centre-h*size/2;
        return <g key={size} style={{"--lag":i*.125} as CSSProperties} fill={ink}>
          <defs><mask id={mask} maskUnits="userSpaceOnUse" x={x-1} y={y-1} width={w*size+2} height={h*size+2} style={{maskType:"alpha"}}>
            <image href={image} x={x} y={y} width={w*size} height={h*size} preserveAspectRatio="xMidYMid meet"/>
          </mask></defs>
          <g className={s.impression}><rect mask={`url(#${mask})`} x={x-1} y={y-1} width={w*size+2} height={h*size+2}/></g>
          <text className={s.impression} x="395" y={centre+5} textAnchor="end" fontSize="14"
            fontWeight="600" fontFamily="ui-monospace,monospace">{Math.round(size*100)}%</text>
        </g>;
      })}
      <g className={s.measure} stroke={ink} strokeWidth="1.5">
        <path d="M79 223H399"/>
        {Array.from({length:33},(_,i)=><path key={i} d={`M${79+i*10} 223v-${i%4===0?10:4}`}/>)}
      </g>
    </g>
    <g className={s.registration} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
      <path d="M35 14h17m8-5V2 M426 14h17m-25-5V2 M35 240h17m8 8v10 M426 240h17m-25 8v10"/>
      {[34,445].map(x=><g key={x} transform={`translate(${x} 127)`}><circle r="8"/><path d="M-14 0h28M0-14v28"/></g>)}
    </g>
  </>;
}

type InkProps = Preview & {
  stage: "logo-colour" | "production";
  brandName: string;
  pending?: boolean;
  onComplete: () => void;
};

// No text imitation when the real master cannot be decoded. A skipped opening
// simply visits the next review screen and never approves its content.
export function StudioInkOpening({stage,brandName,approved,pending,onComplete}: InkProps) {
  const proof = stage === "production";
  const available = Boolean(proof ? approved?.treatment : approved);
  const skipped = useRef<string | undefined>(undefined);
  const latest = useRef(onComplete);
  useLayoutEffect(() => { latest.current=onComplete; }, [onComplete]);
  useLayoutEffect(() => {
    if (available || skipped.current === stage) return;
    const skip = () => {
      skipped.current = stage;
      latest.current();
    };
    // An approved mask can still be decoding after a quick selection. Give it
    // one opening interval. Never hang on, or substitute for, a broken image.
    if (pending && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      const timer=window.setTimeout(skip,1650);
      return ()=>window.clearTimeout(timer);
    }
    skip();
  }, [available,stage,pending]);
  if (!available || !approved) return pending ? <span role="status">Opening your artwork…</span> : null;
  const tones = proof ? undefined : {
    "--ink": approved.ink, "--muted": approved.ink, "--paper": approved.paper,
  } as CSSProperties;
  return <div className={s.inkStage} style={tones} data-kind={stage}>
    <TransitionFrame key={stage} testId={"transition-" + stage} caption={<bdi>{brandName}</bdi>}
      title={proof ? "Your logo at every size." : "Your logo in colour."} duration={1650} onComplete={onComplete}>
      {proof ? <Production approved={approved}/> : <LogoColour approved={approved}/>}
    </TransitionFrame>
  </div>;
}

type HeaderStep = "logos" | "mark" | "type" | "colour" | "production" | "review" | "core-elements";
type HeaderProps = {
  stage?: HeaderStep;
  saved?: boolean;
  transitioning?: boolean;
  back?: () => void;
  disabled?: boolean;
  toLogos?: boolean;
  destination?: "type" | "palette" | "logo-colour" | "production";
  markLabel?: string;
  includeMark?: boolean;
  onLogos?: () => void;
  onMark?: () => void;
  onType?: () => void;
  onColour?: () => void;
  onProduction?: () => void;
  onReview?: () => void;
};

export function StudioIdentityHeader({
  stage, back, saved=false, transitioning=false, disabled=false, destination, toLogos, onLogos, onType, onMark,
  onColour, onProduction, onReview, markLabel="Mark", includeMark=!!onMark,
}: HeaderProps) {
  const [testId,label] = destination ? {
    production: ["review-back","Back to logo files"],
    "logo-colour": ["production-back","Back to logo colour"],
    palette: ["logo-colour-back","Back to palette"],
    type: ["palette-back","Back to typography"],
  }[destination] : toLogos ? ["type-back","Back to logos"] : [undefined,"Back"];
  const steps: [HeaderStep,string,(() => void) | undefined][] = stage === "core-elements"
    ? [["review","Identity",onReview],["core-elements","Core elements",undefined]]
    : [["logos","Logo",onLogos],["type","Typography",onType],["colour","Colour",onColour]];
  // Keep optional live branches discoverable when they can actually be used.
  if (stage !== "core-elements") {
    if (includeMark || stage === "mark") steps.splice(1,0,["mark",markLabel,onMark]);
    if (!saved && (onProduction || stage === "production" || stage === "review")) steps.push(["production","Proof",onProduction]);
    if (onReview || stage === "review") steps.push(["review","Review",onReview]);
  }
  const index = steps.findIndex(([step]) => stage === step);
  const switchable=saved||!transitioning&&steps.some(([step,,visit])=>step!==stage&&!!visit);
  const labels=journeyTabs(steps.map(([,title])=>title));
  const nav=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    const rail=nav.current;
    const active=rail?.querySelector<HTMLElement>("[aria-current]");
    if(rail&&active&&rail.scrollWidth>rail.clientWidth)
      rail.scrollLeft=active.offsetLeft-(rail.clientWidth-active.offsetWidth)/2;
  },[stage,switchable,steps.length]);
  return <header data-testid="identity-header" className={s.header} data-switchable={stage&&switchable||undefined}>
    <span className={s.brand}><b aria-hidden="true">i.</b>imprint.</span>
    {stage && <>
      <nav ref={nav} data-journey-tabs={switchable?"steps":undefined} className={s.trail} aria-label="Identity system">
        {steps.map(([step,title,visit],i) => <Fragment key={step}>
          {i > 0 && <i aria-hidden="true"/>}
          <button type="button" {...(switchable?labels[i].props:{})} onClick={visit} disabled={disabled || !visit || i === index}
            data-testid={"identity-nav-" + step} data-past={i < index || undefined}
            aria-current={i === index ? "step" : undefined}>
            {i < index && <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
              <path d="m4 13 5 5L20 6"/>
            </svg>}
            {switchable?labels[i].label:title}
          </button>
        </Fragment>)}
      </nav>
      <span className={s.current} aria-current="step">{steps[index]?.[1]}</span>
    </>}
    {back ? <button type="button" data-testid={testId} aria-label={label} onClick={back}
      className={s.back} disabled={disabled}>
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12H4m6-6-6 6 6 6"/></svg>
      Back
    </button> : <a href="/" className={s.back} aria-label="Brand discovery" title="Brand discovery"
      aria-disabled={disabled} onClick={event => { if (disabled) event.preventDefault(); }}>
      <span>Brand discovery ↗</span>
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
        <path d="m3 10 9-7 9 7v10H15v-7H9v7H3Z"/>
      </svg>
    </a>}
  </header>;
}
