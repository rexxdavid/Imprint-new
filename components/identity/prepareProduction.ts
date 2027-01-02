"use client";

import {currentLogoColour,sameChoice,type CaseRecord,type Choice,type ProductionProof} from "../../src/lib/identity-engine/logo-case";
import {logoColourOptions} from "../../src/lib/identity-engine/logo-colour";
import {parseMarkArt} from "../../src/lib/identity-engine/mark-art";
import {traceLogo,type VectorShape} from "../../src/lib/identity-engine/production-trace";
import {productionLayouts} from "../../src/lib/identity-engine/production-layouts";
import {proofSvg} from "../../src/lib/identity-engine/production-formats";
import {productionFiles} from "../../src/lib/identity-engine/production-files";
import {colourCanvas} from "./LogoColourArt";

type Design={id:string;title:string;svg:string;source:string;score:number;small:boolean};
type Colour={title:string;ink:string;paper:string};
export type ProductionPreview={
  proof:ProductionProof; designs:Design[]; colours:Colour[]; fileCount:number;
  iconFrom:"mark"|"logo";smallWarning:boolean;overlapWarning?:boolean;
};

function surface(width:number,height:number){
  const canvas=document.createElement("canvas");
  canvas.width=width;canvas.height=height;
  const pen=canvas.getContext("2d",{willReadFrequently:true});
  if(!pen)throw Error("missing_preview_canvas");
  pen.imageSmoothingQuality="high";
  return pen;
}

// Compare rasterised contours with the actual ink, including the counters.
// Transparent paper does not earn points. These are technical checks only.
function compare(original:CanvasImageSource,vector:CanvasImageSource,width:number,height:number){
  const ctx=surface(width,height);
  ctx.drawImage(original,0,0,width,height);
  const a=ctx.getImageData(0,0,width,height).data;
  ctx.clearRect(0,0,width,height);
  ctx.drawImage(vector,0,0,width,height);
  const b=ctx.getImageData(0,0,width,height).data;
  let overlap=0,total=0,dark=0;
  for(let i=3;i<a.length;i+=4){
    overlap+=Math.min(a[i],b[i]);total+=a[i]+b[i];
    if(b[i]>=128) dark++;
  }
  return {score:total?Number((2*overlap/total).toFixed(4)):0,dark};
}

async function inspect(id:string,title:string,shape:VectorShape,original:HTMLCanvasElement,ink:string):Promise<Design>{
  const svg=proofSvg(shape,ink);
  const image=new Image();
  image.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg);
  await image.decode();
  const check=(edge:number)=>{
    const k=edge/Math.max(shape.width,shape.height);
    return compare(original,image,Math.max(1,Math.round(shape.width*k)),Math.max(1,Math.round(shape.height*k)));
  };
  const {score}=check(Math.min(1024,Math.max(original.width,original.height)));
  if(!Number.isFinite(score)||score<=0)throw Error("proof_mismatch");
  const tiny=check(16);
  const small=tiny.score<.8||tiny.dark<26||Math.min(shape.width,shape.height)/Math.max(shape.width,shape.height)<.5||check(32).score<.8;
  return {id,title,svg,source:original.toDataURL("image/png"),score,small};
}

export async function prepareProduction(record:CaseRecord,choice:Choice):Promise<ProductionPreview>{
  const colour=currentLogoColour(record);
  if(!colour||!record.palette||!record.typography||!sameChoice(choice,record.choice))throw Error("missing_treatment");
  const sketch=record.book[choice.index][choice.version];
  const {core}=record;
  const mark=core&&record.marks[core.index]?.[core.mark];
  if(core&&!mark)throw Error("missing_linked_mark");
  const colours:Colour[]=[];
  for(const {ink,paper,title} of [colour,...logoColourOptions(record.palette),
    {title:"Black",ink:"#000000",paper:"#FFFFFF"},{title:"White",ink:"#FFFFFF",paper:"#000000"}]){
    if(!colours.some(c=>c.ink.toLowerCase()===ink.toLowerCase()))colours.push({title,ink,paper});
  }
  const original=await colourCanvas(record,choice,colour.ink,"logo");
  const logo=traceLogo(original.getContext("2d")!.getImageData(0,0,original.width,original.height));
  const designs:Design[]=[];
  const art:{id:string;shape:VectorShape}[]=[];
  async function add(id:string,title:string,shape:VectorShape,reference:HTMLCanvasElement){
    designs.push(await inspect(id,title,shape,reference,colour!.ink));
    art.push({id,shape});
  }
  await add("logo","Primary logo",logo,original);
  if(mark){
    const shape={width:100,height:100,paths:parseMarkArt(mark.art).paths};
    const icon=await colourCanvas(record,choice,colour.ink,"mark");
    await add("mark",mark.kind==="monogram"?"Monogram":"Symbol",shape,icon);
    // A component already in the primary logo must never be added twice.
    if(!mark.component&&!mark.trace)for(const layout of productionLayouts(logo,shape)){
      const {width,height}=layout.shape;
      const k=Math.min(1,1536/Math.max(width,height));
      const pen=surface(Math.ceil(width*k),Math.ceil(height*k));
      pen.scale(pen.canvas.width/width,pen.canvas.height/height);
      pen.drawImage(original,layout.logo.x,layout.logo.y,logo.width*layout.logo.scale,logo.height*layout.logo.scale);
      pen.drawImage(icon,layout.mark.x,layout.mark.y,100*layout.mark.scale,100*layout.mark.scale);
      await add(layout.id,layout.title,layout.shape,pen.canvas);
    }
  }
  const iconFrom=mark?"mark":"logo";
  const smallWarning=designs.find(d=>d.id===iconFrom)!.small;
  const files=productionFiles(art,colours,iconFrom);
  const fileCount=files.length;
  const inputs=JSON.stringify(["logo-production/1",record.id,choice.index,choice.version,sketch.development?.master??sketch.image,
    sketch.crop,record.typography,record.palette,colour,core,mark?.art,designs.map(d=>d.svg),files.map(f=>f.name)]);
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(inputs));
  const digest=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
  const masterHash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(designs[0].svg));
  const masterDigest=Array.from(new Uint8Array(masterHash),b=>b.toString(16).padStart(2,"0")).join("");
  const proof:ProductionProof={masterDigest,
    engine:"logo-production/1",logo:choice,colourAt:colour.at,paletteAt:record.palette.at,typeAt:record.typography.at,
    markAt:core?.at,mark:core?.mark,digest,checkedAt:new Date().toISOString(),delivery:"locked",iconFrom,smallWarning,
    fileCount,comparisons:designs.map(({id,score})=>({id,score})),
  };
  return {designs,colours,fileCount,proof,iconFrom,smallWarning,overlapWarning:designs.some(d=>d.score<0.86)};
}
