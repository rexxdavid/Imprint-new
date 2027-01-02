import {useEffect,useRef,useState,type PointerEvent} from "react";
import {renderProof} from "../../src/lib/identity-engine/logo-proof";
import {downloadFile, type Sketch, type MarkVersion} from "../../src/lib/identity-engine/logo-case";
import type {LogoCrop} from "../../src/lib/identity-engine/logo-crop";
import s from "./paid-logo.module.css";

type Result={sketch:Sketch;mark:MarkVersion;url?:string;blob?:Blob};
export function useSketchProof(sketch?:Sketch,mark?:MarkVersion) {
  const [result,setResult]=useState<Result>();
  useEffect(()=>{
    if(!sketch || !mark || sketch.crop===undefined){setResult(undefined);return;}
    let active=true,url:string|undefined;
    renderProof(sketch.image,mark,sketch.crop).then(blob=>{
      if(!active)return;
      url=URL.createObjectURL(blob);
      setResult({sketch,mark,url,blob});
    }).catch(()=>{if(active)setResult({sketch,mark});});
    return ()=>{active=false;if(url)URL.revokeObjectURL(url);};
  },[sketch,mark]);
  return result && result.sketch===sketch && result.mark===mark ? result : undefined;
}

type Point={x:number;y:number};
export function Frame({sketch,apply,disabled}:{sketch:Sketch;apply:(crop:LogoCrop|null)=>void;disabled:boolean}){
  const origin=useRef<Point|null>(null);
  const [size,setSize]=useState({w:0,h:0});
  const [draft,setDraft]=useState(sketch.crop);
  const {w,h}=size;
  function point(e:PointerEvent<HTMLDivElement>){
    const box=e.currentTarget.getBoundingClientRect();
    return {x:Math.min(w,Math.max(0,Math.round((e.clientX-box.left)*w/box.width))),
      y:Math.min(h,Math.max(0,Math.round((e.clientY-box.top)*h/box.height)))};
  }
  function move(e:PointerEvent<HTMLDivElement>){
    const a=origin.current;
    if(!a)return;
    const b=point(e);
    setDraft({x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(a.x-b.x),height:Math.abs(a.y-b.y)});
  }
  const bounds=draft && w && h ? {left:draft.x,top:draft.y,right:draft.x+draft.width,bottom:draft.y+draft.height}:null;
  return <div className={s.stack}>
    <p className={s.note}>Drag around the complete logo or adjust the edges below. This sets the source area for your mark. The original sheet stays intact.</p>
    <div className={s.frame} onPointerDown={e=>{
      if(!w||!h||!e.isPrimary)return;
      e.currentTarget.setPointerCapture(e.pointerId);origin.current=point(e);
    }} onPointerMove={move} onPointerUp={e=>{move(e);origin.current=null;}} onLostPointerCapture={()=>{origin.current=null;}}>
      <img alt="Original sheet for framing" src={sketch.image} draggable={false}
        onLoad={e=>setSize({w:e.currentTarget.naturalWidth,h:e.currentTarget.naturalHeight})}/>
      {bounds && <span style={{left:100*bounds.left/w+"%",top:100*bounds.top/h+"%",
        width:100*(bounds.right-bounds.left)/w+"%",height:100*(bounds.bottom-bounds.top)/h+"%"}}/>}
    </div>
    {bounds ? <div className={s.edges}>
      {(["left","right","top","bottom"] as const).map(edge=><label key={edge}>{edge}
        <input type="range" aria-label={edge+" edge"} value={bounds[edge]}
          min={edge==="right"?bounds.left+1:edge==="bottom"?bounds.top+1:0}
          max={edge==="left"?bounds.right-1:edge==="top"?bounds.bottom-1:edge==="right"?w:h}
          onChange={e=>{const b={...bounds,[edge]:+e.target.value};
            setDraft({x:b.left,y:b.top,width:b.right-b.left,height:b.bottom-b.top});}}/>
      </label>)}
    </div>:<button type="button" className={s.link} disabled={!w} onClick={()=>setDraft({x:0,y:Math.floor(h/2),width:w,height:Math.ceil(h/2)})}>Start with the lower half</button>}
    <div className={s.inline}>
      <button type="button" data-testid="paid-crop-apply" className={s.secondary}
        disabled={disabled||!draft||draft.width<16||draft.height<12} onClick={()=>draft && apply(draft)}>Use crop</button>
      {sketch.crop && <button type="button" className={s.link} disabled={disabled} onClick={()=>apply(null)}>Remove pairing</button>}
    </div>
  </div>;
}

export function ProofControls({result,filename,revision,disabled,apply}:{
  result:Result;filename:string;revision:number;disabled:boolean;apply:(crop:LogoCrop|null)=>void;
}){
  const [editing,setEditing]=useState(false);
  const {sketch,blob}=result;
  if(!blob)return <p className={s.warn}>The preview couldn’t be composed. You can still download both originals.</p>;
  return <div className={s.proof}>
    {sketch.crop ? <p className={s.note} data-testid="paid-lockup">Mark v{revision+1} · Shown alone and beside a crop of this sketch. Check the pairing at full size.</p>
      : <p className={s.note} data-testid="paid-no-crop">Mark v{revision+1} · Shown alone. Select a crop of the logo to see them together.</p>}
    <div className={s.inline}>
      <button type="button" className={s.link} data-testid="paid-proof-download"
        onClick={()=>downloadFile(filename.replace(/\.[^.]+$/,"")+"-mark-v"+(revision+1)+".png",blob)}>Download sheet with mark ↓</button>
      <button type="button" className={s.link} data-testid="paid-crop" onClick={()=>setEditing(v=>!v)}>{editing?"Cancel":sketch.crop?"Adjust crop":"Select crop"}</button>
    </div>
    {editing && <Frame sketch={sketch} disabled={disabled} apply={crop=>{setEditing(false);apply(crop);}}/>}
  </div>;
}
