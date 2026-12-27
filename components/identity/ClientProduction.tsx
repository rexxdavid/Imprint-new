"use client";

import {useEffect,useRef,useState} from "react";
import {currentProduction,type CaseRecord,type Choice,type ProductionProof} from "../../src/lib/identity-engine/logo-case";
import {prepareProduction,type ProductionPreview} from "./prepareProduction";
import {NextArrow} from "./LogoIntroduction";
import ui from "./identity-specimen.module.css";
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
    heading.current?.focus({preventScroll:true});
    let active=true;
    prepareProduction(input.record,input.choice).then(result=>{
      if(!active)return;
      if(!result.designs.length||!result.colours.length||!result.designs.some(d=>d.id===result.iconFrom))setFailed(true);
      else setPreview(result);
    }).catch(()=>{if(active)setFailed(true);});
    return ()=>{active=false;};
  },[input]);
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

  return <section className={ui.stage} data-testid="client-production">
    <header className={s.heading}>
      <h1 tabIndex={-1} ref={heading}>Logo production</h1>
      <p>Compare the edges, spacing and fine details of {record.brief.name} with the original artwork.</p>
    </header>
    {failed?<p role="alert" data-testid="production-unavailable">We couldn’t prepare this preview. Go back to your logo colours and check the saved artwork. Your original is unchanged.</p>:
      !preview||!design||!colour?<p role="status">Preparing your artwork for comparison…</p>:
      <div className={s.layout}>
        <div className={s.gallery}>
          {preview.designs.length>1&&<div className={s.tabs} role="group" aria-label="Artwork">
            {preview.designs.map((d,i)=><button type="button" key={d.id} aria-pressed={item===i}
              data-testid="production-design" onClick={()=>{if(item!==i){setPainted("");setItem(i);}}}>{d.title}</button>)}
          </div>}
          <div className={s.tools}>
            <div className={s.tabs} role="group" aria-label="Compare artwork">
              {views.map(v=><button key={v} type="button" aria-pressed={view===v} onClick={()=>setView(v)}>{v}</button>)}
            </div>
            <button className={s.clear} data-testid="production-transparent" type="button"
              aria-pressed={transparent} onClick={()=>setTransparent(!transparent)}><i aria-hidden="true"/> Transparent</button>
          </div>
          <div ref={art} data-ready={painted===frame}>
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
            <div className={s.swatches} role="group" aria-label="Preview colours">
              {preview.colours.map((c,i)=><button key={i} type="button" aria-pressed={swatch===i}
                data-testid="production-colour" onClick={()=>{if(swatch!==i){setPainted("");setSwatch(i);}}}>
                <i aria-hidden="true" style={{backgroundColor:c.paper,color:c.ink}}/>{c.title}</button>)}
            </div>
            <div className={s.mini}>
              <div><h2>Favicon</h2><p>{preview.iconFrom==="mark"?"Your separate mark":"Your logo"} at actual size</p></div>
              <div key={"icons"+frame} className={s.sizes}>{sizes.map(size=><figure key={size}>
                <div style={{backgroundColor:colour.paper}} data-transparent={transparent}>
                  <canvas width={size} height={size} role="img" aria-label={size+" pixel favicon"}
                    data-testid="production-favicon"/>
                </div>
                <figcaption>{size} px</figcaption>
              </figure>)}</div>
            </div>
            {preview.smallWarning&&<p className={s.warning}>Fine details may disappear at small sizes. Check that you can still recognise the shape at 16 px.</p>}
          </div>
        </div>
        <div className={s.summary}>
          <h2>Planned files <span>{preview.fileCount}</span></h2>
          <dl>
            <div><dt>Scalable artwork</dt><dd>SVG, PDF and EPS</dd></div>
            <div><dt>Transparent PNG and WebP</dt><dd>512, 1024, 2048 and 4096 px</dd></div>
            <div><dt>Favicons and app icons</dt><dd>PNG at 16, 32, 48, 180, 192 and 512 px, plus ICO</dd></div>
          </dl>
          <div className={s.lock} data-testid="production-locked">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
              <rect x="4" y="10" width="16" height="12" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3m-5 5v2"/>
            </svg>
            <div><strong>Preview only</strong><p>Individual downloads and the full ZIP stay locked until final delivery, after your case study and brand guidelines are complete.</p></div>
          </div>
          {applied?<p className={s.checked} role="status" data-testid="production-selected">Visual check saved in this browser.</p>:
            <label className={s.check}>
              <input data-testid="production-check" type="checkbox" checked={checked} disabled={!ready}
                onChange={e=>setChecked(e.target.checked)}/>
              I’ve compared the artwork and checked the favicon at small sizes.
            </label>}
          {failure&&<p role="alert">{failure}</p>}
          {applied?<button type="button" className={ui.next} data-testid="continue-review" disabled={!ready}
            onClick={onContinue}>Review your identity <NextArrow/></button>:
            <button type="button" className={ui.next} disabled={!ready||!checked} data-testid="apply-production"
              onClick={()=>onSelect(preview.proof)}>{saving?"Saving…":"Save visual check"} <NextArrow/></button>}
          <p className={s.note}>Your final identity approval is a separate step.</p>
        </div>
      </div>}
  </section>;
}
