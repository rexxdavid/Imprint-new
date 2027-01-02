"use client";

import {useEffect,useRef,useState} from "react";
import {downloadFile,filePart,sameChoice,type CaseRecord,type Choice,type Sketch} from "../../src/lib/identity-engine/logo-case";
import {type LogoCrop} from "../../src/lib/identity-engine/logo-crop";
import {logoInkMask} from "../../src/lib/identity-engine/logo-ink-mask";
import {detectCrop,readWordmark} from "../../src/lib/identity-engine/logo-proof";
import {parseMarkArt} from "../../src/lib/identity-engine/mark-art";

// Separate parts are optional, local assets of this exact drawing. A fused
// mark stays intact. Never substitute a typed version or another study's icon.
export function separatePart(art:Sketch["development"],key:"icon"|"lettering"){
  if(!art||!(key in art))return;
  const source=(art as Record<string,unknown>)[key];
  return typeof source==="string"&&source.length<=12*1024*1024&&/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(source)?source:undefined;
}

type Part="logo"|"mark";
type Props={record:CaseRecord;choice:Choice;ink:string;part?:Part;className?:string;
  maxSize?:number;onReady?:(ready:boolean)=>void};
type Mask={canvas:HTMLCanvasElement;box:LogoCrop};

// Keep one transient mask per immutable sketch, shared across swatches.
// Neither the archived PNG nor the approved trace is modified.
const masks=new WeakMap<Sketch,Promise<Mask>>();
async function prepare(sketch:Sketch):Promise<Mask>{
  let canvas:HTMLCanvasElement,ctx:CanvasRenderingContext2D;
  if(sketch.development){
    // The stored sheet crop is in annotation coordinates. Use the actual
    // ink master at source resolution instead of re-sampling the sheet.
    const src=sketch.development.master;
    if(!src||src.length>12*1024*1024||!/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(src))
      throw Error("invalid_ink_source");
    const image=new Image();
    image.src=src;await image.decode();
    const width=image.naturalWidth,height=image.naturalHeight;
    if(Math.min(width,height)<12||Math.max(width,height)>2048)throw Error("invalid_ink_size");
    canvas=document.createElement("canvas");
    canvas.width=width;canvas.height=height;
    const pen=canvas.getContext("2d");
    if(!pen)throw Error("missing_colour_canvas");
    ctx=pen;ctx.drawImage(image,0,0);
  }else{
    const crop=sketch.crop===undefined?await detectCrop(sketch.image):sketch.crop;
    if(!crop)throw Error("missing_logo_crop");
    ({canvas,ctx}=await readWordmark(sketch.image,crop));
  }
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
  const box=logoInkMask(pixels);
  ctx.putImageData(pixels,0,0);
  return {canvas,box};
}

export async function colourCanvas(record:CaseRecord,choice:Choice,ink:string,part:Part,maxSize=2048){
  if(!/^#[0-9a-f]{6}$/i.test(ink)||!Number.isInteger(maxSize)||maxSize<1||maxSize>2048||
    !sameChoice(record.choice,choice))throw Error("invalid_colour_selection");
  const sketch=record.book[choice.index]?.[choice.version];
  if(!sketch)throw Error("missing_colour_source");
  const canvas=document.createElement("canvas");
  const ctx=canvas.getContext("2d");
  if(!ctx)throw Error("missing_colour_canvas");
  if(part==="mark"){
    const link=record.core;
    const mark=link&&sameChoice(link,choice)&&record.marks[link.index]?.[link.mark];
    if(!mark)throw Error("missing_linked_mark");
    const parent=mark.component?.logo??mark.origin?.logo??mark.trace?.logo;
    if(parent&&!sameChoice(parent,choice))throw Error("stale_linked_mark");
    canvas.width=canvas.height=Math.min(1600,maxSize);
    ctx.scale(canvas.width/100,canvas.height/100);
    ctx.fillStyle=ink;
    for(const path of parseMarkArt(mark.art).paths)ctx.fill(new Path2D(path),"evenodd");
  }else{
    const pending=masks.get(sketch)??prepare(sketch);
    masks.set(sketch,pending);
    const {canvas:source,box:{x,y,width,height}}=await pending;
    const scale=Math.min(1,maxSize/Math.max(width,height));
    canvas.width=Math.max(1,Math.round(width*scale));
    canvas.height=Math.max(1,Math.round(height*scale));
    // Avoid resampling the approved alpha channel for a native-size copy.
    ctx.imageSmoothingEnabled=scale!==1;
    if(scale!==1)ctx.imageSmoothingQuality="high";
    ctx.drawImage(source,x,y,width,height,0,0,canvas.width,canvas.height);
    ctx.globalCompositeOperation="source-in";
    ctx.fillStyle=ink;
    ctx.fillRect(0,0,canvas.width,canvas.height);
  }
  return canvas;
}

export async function logoColourPng(record:CaseRecord,choice:Choice,ink:string,part:Part="logo"):Promise<Blob>{
  const image=await colourCanvas(record,choice,ink,part);
  return new Promise<Blob>((resolve,reject)=>image.toBlob(blob=>blob?resolve(blob):reject(Error("colour_export_failed")),"image/png"));
}

export async function downloadLogoColour(record:CaseRecord,choice:Choice,ink:string,part:Part="logo"){
  const png=await logoColourPng(record,choice,ink,part);
  const version=part==="mark"?record.core!.mark:choice.version;
  downloadFile(filePart(record.brief.name)+"-"+part+"-d"+(choice.index+1)+"-v"+(version+1)+"-"+ink.slice(1)+".png",png);
}

export function LogoColourArt({record,choice,ink,part="logo",className,maxSize,onReady}:Props){
  const ref=useRef<HTMLCanvasElement>(null);
  const [failed,setFailed]=useState(false);
  const report=useRef(onReady);
  useEffect(()=>{report.current=onReady;},[onReady]);
  useEffect(()=>{
    let active=true;
    const target=ref.current!;
    target.width=0;
    setFailed(false);
    void colourCanvas(record,choice,ink,part,maxSize).then(image=>{
      if(!active)return;
      target.width=image.width;target.height=image.height;
      const ctx=target.getContext("2d");
      if(!ctx)throw Error("missing_colour_canvas");
      ctx.drawImage(image,0,0);
      report.current?.(true);
    }).catch(()=>{
      if(!active)return;
      setFailed(true);
      report.current?.(false);
    });
    return ()=>{active=false;};
  },[record,choice,ink,part,maxSize]);
  return <>
    <canvas ref={ref} className={className} role="img" hidden={failed}
      data-testid={maxSize?"colour-thumbnail-"+part:"colour-art-"+part} aria-label={record.brief.name+(part==="logo"?" logo":" icon")+" in "+ink}/>
    {failed&&!maxSize&&<span role="status">This {part==="logo"?"logo":"icon"} needs a separate ink drawing for a colour preview.</span>}
  </>;
}
