"use client";

import {journeyTabs} from "../journey-tabs";

import {useEffect,useRef,useState} from "react";
import {currentProduction,type CaseRecord,type Choice,type ProductionProof} from "../../src/lib/identity-engine/logo-case";
import {prepareProduction,type ProductionPreview} from "./prepareProduction";
import {NextArrow} from "./LogoIntroduction";
import {IdentitySpread, PreviewPicks} from "./IdentitySpread";
import spread from "./identity-spread.module.css";
import s from "./client-production.module.css";

type Props={
  record:CaseRecord;choice:Choice;saving:boolean;failure:string;
  onSelect:(proof:ProductionProof)=>void;onContinue:()=>void;onReady:(ready:boolean)=>void;
};

const sizes=[16,32,48];
const views=["Compare","Original","Vector"] as const;

function colourVector(svg:string,from:string,to:string){
  return "data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg.replaceAll(from,to));
}

// Draw a display proof only. The source and vector stay in memory. The
// background belongs to the viewing surface, never to the transparent artwork.
async function paint(canvas:HTMLCanvasElement,src:string,ink:string,icon=false){
  const image=new Image();
  image.src=src;
  await image.decode();
  if(!canvas.isConnected)return;
  const ctx=canvas.getContext("2d");
  if(!ctx||!image.naturalWidth||!image.naturalHeight)throw new Error("Missing proof");
  const scale=Math.min(canvas.width/image.naturalWidth,canvas.height/image.naturalHeight)*(icon?7/8:1);
  const w=image.naturalWidth*scale,h=image.naturalHeight*scale;
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(image,(canvas.width-w)/2,(canvas.height-h)/2,w,h);
  ctx.globalCompositeOperation="source-in";
  ctx.fillStyle=ink;
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.globalCompositeOperation="source-over";
  const rgba=ctx.getImageData(0,0,canvas.width,canvas.height).data;
  for(let i=3;i<rgba.length;i+=4)if(rgba[i])return;
  throw new Error("Empty proof");
}

export default function ClientProduction(props:Props){
  const {record,choice}=props;
  const core=record.core;
  const key=JSON.stringify([record.id,choice.index,choice.version,record.book[choice.index]?.[choice.version]?.at,
    core,core&&record.marks[core.index]?.[core.mark]?.at,record.logoColour,record.palette?.at,record.typography?.at]);
  return <Production key={key} {...props}/>;
}

function Production({record,choice,saving,failure,onSelect,onContinue,onReady}:Props){
  const heading=useRef<HTMLHeadingElement>(null);
  const art=useRef<HTMLDivElement>(null);
  const [input]=useState(()=>({record,choice}));
  const [preview,setPreview]=useState<ProductionPreview>();
  const [failed,setFailed]=useState(false);
  const [item,setItem]=useState(0);
  const [swatch,setSwatch]=useState(0);
  const [view,setView]=useState<typeof views[number]>("Compare");
  const [transparent,setTransparent]=useState(false);
  const [checked,setChecked]=useState(false);
  const [painted,setPainted]=useState("");
  const frame=item+"-"+swatch;
  const design=preview?.designs[item];
  const colour=preview?.colours[swatch];
  const applied=!!preview&&currentProduction(record)?.digest===preview.proof.digest;
  const ready=painted===frame&&!failed&&!saving&&!failure;

  useEffect(()=>{

    let active=true;
    prepareProduction(input.record,input.choice).then(result=>{
      if(!active)return;
      if(!result.designs.length||!result.colours.length||!result.designs.some(d=>d.id===result.iconFrom))setFailed(true);
      else setPreview(result);
    }).catch(()=>{if(active)setFailed(true);});
    return ()=>{active=false;};
  },[input]);
  useEffect(()=>{heading.current?.focus({preventScroll:true});},[preview]);
  useEffect(()=>{onReady(applied&&ready);},[applied,ready,onReady]);

  useEffect(()=>{
    if(!preview||!design||!colour||!art.current)return;
    let active=true;
    const icon=preview.designs.find(d=>d.id===preview.iconFrom);
    const original=art.current.querySelector<HTMLCanvasElement>('[data-testid="production-original"]');
    const vector=art.current.querySelector<HTMLCanvasElement>('[data-testid="production-vector"]');
    const icons=Array.from(art.current.querySelectorAll<HTMLCanvasElement>('[data-testid="production-favicon"]'));
    if(!icon||!original||!vector||icons.length!==sizes.length){setFailed(true);return;}
    const recolour=(svg:string)=>colourVector(svg,preview.colours[0].ink,colour.ink);
    Promise.all([paint(original,design.source,colour.ink),paint(vector,recolour(design.svg),colour.ink),
      ...icons.map(c=>paint(c,recolour(icon.svg),colour.ink,true))])
      .then(()=>{if(active)setPainted(frame);})
      .catch(()=>{if(active)setFailed(true);});
    return ()=>{active=false;};
  },[preview,design,colour,frame]);

  if(failed||!preview||!design||!colour)return <section className={s.wait} data-testid="client-production">
    {failed?<p role="alert" data-testid="production-unavailable">We couldn’t prepare this preview. Go back to your logo colours and check the saved artwork. Your original is unchanged.</p>:
      <p role="status">Preparing your artwork for comparison…</p>}
  </section>;

  return <IdentitySpread testId="client-production" actions={<>
    <button className={s.clear} data-testid="production-transparent" type="button"
      aria-pressed={transparent} onClick={()=>setTransparent(!transparent)}><i aria-hidden="true"/> Transparent</button>
    {applied?<button type="button" data-testid="continue-review" disabled={!ready}
      onClick={onContinue}>Review your identity <NextArrow/></button>:
      <button type="button" disabled={!ready||!checked} data-testid="apply-production"
        onClick={()=>onSelect(preview.proof)}>{saving?"Saving…":"Save visual check"} <NextArrow/></button>}
  </>}>
    <div className={spread.left} ref={art} data-ready={painted===frame}>
      {preview.designs.length>1&&<div data-journey-tabs="preview" className={s.tabs} role="group" aria-label="Artwork">
        {journeyTabs(preview.designs).map(({label,props},i)=><button type="button" {...props} key={preview.designs[i].id} aria-pressed={item===i}
          data-testid="production-design" onClick={()=>{if(item!==i){setPainted("");setItem(i);}}}>{label}</button>)}
      </div>}
      <div key={"art"+frame} className={s.surface} data-compare={view==="Compare"} data-transparent={transparent}
        style={{backgroundColor:colour.paper}}>
        <figure hidden={view==="Vector"}>
          <canvas width="960" height="960" role="img" aria-label={design.title+" original"}
            data-testid="production-original"/>
          <figcaption>Original</figcaption>
        </figure>
        <figure hidden={view==="Original"}>
          <canvas width="960" height="960" role="img" aria-label={design.title+" vector trace"}
            data-testid="production-vector" data-ink={colour.ink} data-score={design.score}/>
          <figcaption>Vector trace</figcaption>
        </figure>
      </div>
      <PreviewPicks label="Compare artwork" options={views.map(v=>[v,v] as const)} active={view} set={setView}/>
      <div className={s.mini}>
        <div><h2>At smaller sizes</h2><p>{preview.iconFrom==="mark"?"Your separate mark":"Your logo"} at actual size</p></div>
        <div key={"icons"+frame} className={s.sizes}>{sizes.map(size=><figure key={size}>
          <div style={{backgroundColor:colour.paper}} data-transparent={transparent}>
            <canvas width={size} height={size} role="img" aria-label={size+" pixel favicon"}
              data-testid="production-favicon"/>
          </div>
          <figcaption>{size} px</figcaption>
        </figure>)}</div>
      </div>
    </div>
    <div className={spread.right}>
      <div className={spread.kicker}><bdi>{record.brief.name}</bdi> · Logo proof</div>
      <h1 tabIndex={-1} ref={heading} className={s.title}>Check the details.</h1>
      <p>Compare the edges and spacing with your original. Can you still recognise the logo at its smallest size?</p>
      <div className={s.swatches} role="group" aria-label="Preview colours">
        {preview.colours.map((c,i)=><button key={i} type="button" aria-pressed={swatch===i}
          data-testid="production-colour" onClick={()=>{if(swatch!==i){setPainted("");setSwatch(i);}}}>
          <i aria-hidden="true" style={{backgroundColor:c.paper,color:c.ink}}/>{c.title}</button>)}
      </div>
      {preview.smallWarning&&<div className={s.warning}>Fine details may disappear at 16 px. Check the smallest version before you continue.</div>}
      {preview.overlapWarning&&<div className={s.warning}>The traced outline differs from the source artwork. Check the edges before you continue.</div>}
      {applied?<p role="status" data-testid="production-selected">Visual check saved to your project.</p>:
        <label className={s.check}>
          <input data-testid="production-check" type="checkbox" checked={checked} disabled={!ready}
            onChange={e=>setChecked(e.target.checked)}/>
          I’ve compared the artwork and checked the favicon at small sizes.
        </label>}
      {failure&&<p role="alert">{failure}</p>}
      <details className={s.files}>
        <summary>Planned files <span>{preview.fileCount}</span></summary>
        <dl>
          <div><dt>Scalable artwork</dt><dd>SVG, PDF and EPS</dd></div>
          <div><dt>Transparent PNG and WebP</dt><dd>512, 1024, 2048 and 4096 px</dd></div>
          <div><dt>Favicons and app icons</dt><dd>PNG at 16, 32, 48, 180, 192 and 512 px, plus ICO</dd></div>
        </dl>
      </details>
      <div className={spread.note} data-testid="production-locked">
        Preview only. Your files unlock at final delivery, after your case study and brand guidelines are complete.
      </div>
    </div>
  </IdentitySpread>;
}
