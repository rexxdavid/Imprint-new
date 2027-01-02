"use client";

import {useEffect,useRef,useState,type ComponentType,type PointerEvent} from "react";
import {ImprintResearchStage} from "../naming/ImprintResearchMotion";
import {bytes,downloadFile,filePart,fingerprint,sameChoice,type CaseRecord,type Change,type Choice,type MarkVersion,type Sketch} from "../../src/lib/identity-engine/logo-case";
import {componentFrame} from "../../src/lib/identity-engine/logo-component";
import {detectCrop} from "../../src/lib/identity-engine/logo-proof";
import type {LogoCrop} from "../../src/lib/identity-engine/logo-crop";
import {traceParts} from "../../src/lib/identity-engine/mark-trace";
import {markSvg,type MarkArt} from "../../src/lib/identity-engine/mark-art";
import s from "./client-mark.module.css";

type Props={
  record:CaseRecord;choice:Choice;change:Change;saving:boolean;failure:string;
  stale:boolean;onBusyChange:(busy:boolean)=>void;onContinue:()=>void;
  Exports:ComponentType<{mark:MarkVersion;name:string;rules?:string}>;
};
type Details={box:LogoCrop;png?:string;art?:MarkArt;error?:string};
const warnings={
  whole:"Leave the name outside the frame. The entire logo can’t be saved as a separate detail.",
  cut:"The edge crosses a stroke. Adjust the frame to leave clear space around the icon.",
  empty:"Include the detail you want to use inside the frame.",
  bounds:"Choose an area at least 12 pixels wide and tall."
};

async function prepare(sketch:Sketch,standalone:boolean){
  const src=sketch.development?.master??sketch.image;
  if(src.length>12*1024*1024||!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(src))
    throw Error("invalid_icon_source");
  const image=new Image();image.src=src;await image.decode();
  const width=image.naturalWidth,height=image.naturalHeight;
  // A previous-generation sheet needs a known logo area. Never propose
  // sketch notes or an entire annotated page as source artwork.
  const region=sketch.development?{x:0,y:0,width,height}:sketch.crop??await detectCrop(src);
  if(!region||Math.max(width,height)>4096)return null;
  const {x,y,width:w,height:h}=region;
  if(![x,y,w,h].every(Number.isInteger)||x<0||y<0||w<12||h<12||x+w>width||y+h>height||
    Math.max(w,h)>2048||w*h>2097152)return null;
  const canvas=document.createElement("canvas");canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  if(!ctx)return null;
  ctx.drawImage(image,x,y,w,h,0,0,w,h);
  const bounds=componentFrame(ctx.getImageData(0,0,w,h),standalone);
  if(!bounds)return null;
  const initial=bounds.suggestion??{x:0,y:0,width:w,height:h};
  function isolate(box:LogoCrop):Details{
    const status=bounds!.inspect(box);
    if(status!=="ok")return {box,error:warnings[status]};
    const pixels=ctx!.getImageData(box.x,box.y,box.width,box.height);
    const out=document.createElement("canvas");out.width=box.width;out.height=box.height;
    const pen=out.getContext("2d");
    if(!pen)throw Error("icon_canvas_unavailable");
    // Preserve source pixels, including alpha. The vector is a separate,
    // explicitly reviewed interpretation and never overwrites this PNG.
    pen.putImageData(pixels,0,0);
    const png=out.toDataURL("image/png");
    if(!png.startsWith("data:image/png;base64,"))throw Error("invalid_icon_png");
    const art=traceParts([pixels]);
    return art?{box,png,art}:{box,png,error:"This detail is too complex for a clean trace. Download the source PNG or adjust the frame."};
  }
  return {url:sketch.development?src:canvas.toDataURL("image/png"),initial,region,isolate};
}
type Source=NonNullable<Awaited<ReturnType<typeof prepare>>>;

export default function LogoComponent({record,choice,change,saving,stale,failure,onContinue,onBusyChange,Exports}:Props){
  const {index,version}=choice;
  const {brief,core}=record,sketch=record.book[index][version],concept=record.study!.directions[index];
  const versions=record.marks[index]??[];
  const linked=core&&sameChoice(core,choice)?versions[core.mark]:undefined;
  const saved=linked?.component&&sameChoice(linked.component.logo,choice)?linked:undefined;
  const standalone=concept.strategy?.presentation==="symbol";
  const [source,setSource]=useState<Source|null>();
  const [custom,setCustom]=useState<LogoCrop>();
  const [detail,setDetail]=useState<Details>();
  const [checked,setChecked]=useState(false);
  const [edit,setEdit]=useState(!saved);
  const [rules,setRules]=useState(saved&&core?core.rules:"Keep the proportions and surrounding space. Use this icon alone where the brand is already identified.");
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const lock=useRef(false),drag=useRef<{x:number;y:number} | null>(null);
  const disabled=busy||saving||stale||!!failure;
  const box=custom??source?.initial;
  const title=concept.title+" · v"+(version+1);
  const prefix=filePart(brief.name)+"-logo-"+(index+1)+"-v"+(version+1)+"-icon-"+(edit?"draft":"v"+((core?.mark??0)+1));
  useEffect(()=>{
    let live=true;
    void prepare(sketch,standalone).then(value=>{if(live)setSource(value);}).catch(()=>{if(live)setSource(null);});
    return ()=>{live=false;};
  },[sketch,standalone]);
  useEffect(()=>{
    if(!source||!box||!edit)return;
    const id=setTimeout(()=>{
      try{setDetail(source.isolate(box));}
      catch{setDetail({box,error:"We couldn’t preview this area. Try a smaller frame."});}
    },80);
    return ()=>clearTimeout(id);
  },[source,box,edit]);
  const draft=detail?.box===box?detail:undefined;
  const png=edit?draft?.png:saved?.component?.png;
  const art=edit?draft?.art:saved?.art;
  const trace=art?"data:image/svg+xml;charset=utf-8,"+encodeURIComponent(markSvg(art,"#20241d")):undefined;
  function adjust(next?:LogoCrop){setCustom(next);setChecked(false);setError("");}
  function point(e:PointerEvent<HTMLDivElement>){
    const rect=e.currentTarget.getBoundingClientRect();
    const {width:w,height:h}=source!.region;
    return {x:Math.max(0,Math.min(w,Math.round((e.clientX-rect.left)*w/rect.width))),
      y:Math.max(0,Math.min(h,Math.round((e.clientY-rect.top)*h/rect.height)))};
  }
  async function select(){
    if(!edit||!checked||!source||!art||!png||!box||disabled||!rules.trim()||lock.current)return;
    lock.current=true;setBusy(true);onBusyChange(true);setError("");
    try{
      const at=new Date().toISOString();
      const crop={...box,x:source.region.x+box.x,y:source.region.y+box.y};
      const mark:MarkVersion={kind:"symbol",art,ink:"#20241d",at,
        story:"An icon taken from “"+concept.title+"” for "+brief.name+".",
        construction:"Source PNG and reviewed single-colour trace from logo v"+(version+1)+".",
        reason:"Reuse the chosen artwork at small sizes.",
        component:{logo:choice,crop,source:sketch.development?"master":"sketch",png,sha256:await fingerprint(bytes(png))}};
      const ok=await change({marks:{...record.marks,[index]:[...versions,mark]},
        core:{...choice,mark:versions.length,at,rules:rules.trim()}},
        "Logo detail selected for Core elements",title+" · "+mark.construction+" "+rules.trim());
      if(ok){setEdit(false);window.scrollTo(0,0);}
    }catch{setError("The icon couldn’t be saved. Your logo is unchanged.");}
    finally{lock.current=false;setBusy(false);onBusyChange(false);}
  }
  if(source===undefined&&edit)return <ImprintResearchStage context="mark" caption="Identity System / Icon"
    title={"Opening "+brief.name} detail="Reading the selected artwork on this device."/>;
  return <section className={s.stage} data-testid="client-mark">
    <span className={s.label}>Identity System / {title}</span>
    <h1 className={s.componentTitle}>{edit?"Take an icon from your logo":"Your icon"}</h1>
    {(failure||error||stale)&&<p role="alert">{failure||error||"Your brief has changed. Reopen the current project to continue."}</p>}
    <div className={s.grid}>
      <div>
        <h2>{brief.name}</h2>
        {edit&&<p className={s.note}>{standalone?"Use the symbol itself or frame a detail.":"Drag around the symbol, leaving the name outside. You can fine-tune the edges below."} This works on your device at no cost.</p>}
        {source&&<div className={s.componentSource} data-edit={edit}
          style={{maxWidth:Math.min(490,350*source.region.width/source.region.height)}}
          onPointerDown={e=>{
            if(!edit||disabled||!e.isPrimary||e.button!==0)return;
            e.currentTarget.setPointerCapture(e.pointerId);drag.current=point(e);
          }}
          onPointerMove={e=>{
            if(!drag.current||!e.isPrimary||disabled||!edit)return;
            const start=drag.current,end=point(e);
            const width=Math.abs(start.x-end.x),height=Math.abs(start.y-end.y);
            if(width>=12&&height>=12)adjust({x:Math.min(start.x,end.x),y:Math.min(start.y,end.y),width,height});
          }}
          onLostPointerCapture={()=>{drag.current=null;}}>
          <img data-testid="component-source" src={source.url} alt={brief.name+" · selected logo"} draggable={false}/>
          {edit&&box&&<span aria-hidden="true" style={{left:100*box.x/source.region.width+"%",top:100*box.y/source.region.height+"%",
            width:100*box.width/source.region.width+"%",height:100*box.height/source.region.height+"%"}}/>}
        </div>}
        {!source&&<p role="status">We couldn’t isolate the logo in this study. Your existing artwork is safe.</p>}
        {edit&&source&&box&&<details>
          <summary>Adjust the frame</summary>
          <div className={s.sliders}>
            {(["Left","Right","Top","Bottom"] as const).map(edge=>{
              const horizontal=edge==="Left"||edge==="Right";
              const first=edge==="Left"||edge==="Top";
              const start=horizontal?box.x:box.y,end=start+(horizontal?box.width:box.height);
              return <label key={edge}>{edge}<input type="range" disabled={disabled} min={first?0:start+12}
                max={first?end-12:horizontal?source.region.width:source.region.height}
                value={first?start:end} onChange={e=>{
                  const value=Number(e.target.value),a=first?value:start,b=first?end:value;
                  adjust(horizontal?{...box,x:a,width:b-a}:{...box,y:a,height:b-a});
                }}/></label>;
            })}
          </div>
          <button type="button" className={s.link} disabled={disabled} onClick={()=>adjust()}>Reset frame</button>
        </details>}
      </div>
      <div>
        {png&&<>
          <div className={s.componentBoard}>
            <figure><img data-testid="component-original" src={png} alt={"Original icon from "+brief.name}/><figcaption>Original pixels</figcaption></figure>
            {trace&&<figure><img data-testid="component-trace" src={trace} alt="Single-colour outline"/><figcaption>Vector trace</figcaption></figure>}
          </div>
          {trace&&<div className={s.componentSizes}>{[24,64].map(px=><span key={px}><img width={px} height={px} alt="" src={trace}/>{px}px</span>)}</div>}
          <button type="button" className={s.link} data-testid="component-download"
            onClick={()=>downloadFile(prefix+"-source.png",bytes(png),"image/png")}>Source PNG ↓</button>
        </>}
        {edit&&draft?.error&&<p role="status">{draft.error}</p>}
        {edit&&trace&&<>
          <p className={s.note}>The source PNG keeps the original pixels. Compare the editable trace carefully, especially the gaps and fine lines.</p>
          <details><summary>Core elements usage</summary>
            <textarea aria-label="Mark usage rules" maxLength={500} disabled={disabled} value={rules}
              onChange={e=>{setRules(e.target.value);setChecked(false);}}/></details>
          <label className={s.check}><input type="checkbox" data-testid="mark-check" disabled={disabled} checked={checked}
            onChange={e=>setChecked(e.target.checked)}/>I checked the icon and its trace at small sizes.</label>
          {record.review&&<p>Changing the icon will reopen your identity review.</p>}
          <button type="button" className={s.cta} data-testid="select-mark" disabled={disabled||!checked||!rules.trim()}
            onClick={()=>void select()}>{busy?"Saving…":linked?"Replace saved mark":"Use this icon"}</button>
        </>}
        {!edit&&saved&&<>
          <Exports mark={saved} name={prefix} rules={core?.rules}/>
          <p data-testid="mark-saved" role="status">Saved for Core elements in this study.</p>
          {source&&<button type="button" className={s.link} disabled={disabled} onClick={()=>{
            const b=saved.component!.crop;
            adjust({...b,x:b.x-source.region.x,y:b.y-source.region.y});setEdit(true);
          }}>Reframe icon</button>}
        </>}
      </div>
    </div>
    <div className={s.footer}>
      {edit&&saved&&<button type="button" className={s.link} disabled={disabled} onClick={()=>setEdit(false)}>Keep saved icon</button>}
      <button type="button" className={edit?s.link:s.cta} disabled={disabled} data-testid="mark-to-type" onClick={onContinue}>
        {edit?linked?"Continue with saved mark":"Continue without an icon":"Continue to typography"} →</button>
    </div>
  </section>;
}
