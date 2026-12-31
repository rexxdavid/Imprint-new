import type {VectorShape} from "./production-trace";
import {proofSvg,proofPdf,proofEps,faviconIco} from "./production-formats";
import {caseZip} from "./logo-case-zip";

export type ArtInput={id:string;shape:VectorShape};
export type InkInput={ink:string;paper:string;title:string};
export type ProofFile={name:string;render:()=>Promise<Uint8Array>};
type SourceFile={name:string;data:Uint8Array};

const encoder=new TextEncoder();
const maxFile=32*1024*1024;
const maxTotal=128*1024*1024;
const faviconSizes=[16,32,48];

// Start from vector coordinates at every size. Paper is a preview aid only.
// A browser without a WebP encoder may silently return PNG. Fail closed.
async function raster(shape:VectorShape,ink:string,edge:number,format:"png"|"webp",square=false){
  const canvas=document.createElement("canvas");
  const {width,height,paths}=shape;
  const scale=(square?edge*7/8:edge)/Math.max(width,height);
  canvas.width=square?edge:Math.max(1,Math.round(width*scale));
  canvas.height=square?edge:Math.max(1,Math.round(height*scale));
  try{
    const ctx=canvas.getContext("2d",{alpha:true});
    if(!ctx)throw Error("missing_proof_canvas");
    if(square)ctx.setTransform(scale,0,0,scale,(edge-width*scale)/2,(edge-height*scale)/2);
    else ctx.setTransform(canvas.width/width,0,0,canvas.height/height,0,0);
    ctx.fillStyle=ink;
    for(const d of paths)ctx.fill(new Path2D(d),"evenodd");
    const mime="image/"+format;
    const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,mime,1));
    if(!blob||blob.type!==mime||!blob.size)throw Error("unsupported_proof_"+format);
    if(blob.size>maxFile)throw Error("proof_too_large");
    return new Uint8Array(await blob.arrayBuffer());
  }finally{
    canvas.width=canvas.height=0;
  }
}

// The caller puts the selected ink first, followed by any approved alternates
// and monochromes. Keep one transparent variant per distinct ink. No drawing,
// data URLs or downloads occur when planning a set.
export function productionFiles(art:ArtInput[],colours:InkInput[],iconFrom:"logo"|"mark",rasterize=raster):ProofFile[]{
  if(!art.length||art.length>8||!colours.length||colours.length>16||
    (iconFrom!=="logo"&&iconFrom!=="mark"))throw Error("invalid_proof_set");
  const inks=new Set<string>();
  for(const {ink} of colours){
    if(typeof ink!=="string"||!/^#[0-9a-f]{6}$/i.test(ink))throw Error("invalid_proof_ink");
    inks.add(ink.toLowerCase());
  }
  const selected=colours[0].ink.toLowerCase();
  const designs=new Map<string,VectorShape>();
  const files:ProofFile[]=[];
  for(const {id,shape:input} of art){
    if(typeof id!=="string"||!/^[a-z][a-z0-9-]{0,31}$/.test(id)||designs.has(id))
      throw Error("invalid_proof_design");
    // Snapshot all geometry once. Subsequent edits must not change any file
    // in an in-flight set or bypass the outline parser used for validation.
    if(!Array.isArray(input.paths)||input.paths.length>512)throw Error("invalid_proof_geometry");
    const shape={width:input.width,height:input.height,paths:input.paths.slice()};
    proofSvg(shape,selected);
    designs.set(id,shape);
    for(const ink of inks){
      const stem="art-"+id+"/"+id+"-"+ink.slice(1);
      files.push(
        {name:stem+".svg",render:async()=>encoder.encode(proofSvg(shape,ink))},
        {name:stem+".pdf",render:async()=>proofPdf(shape,ink)},
        {name:stem+".eps",render:async()=>encoder.encode(proofEps(shape,ink))},
      );
      for(const size of [512,1024,2048,4096]){
        for(const format of ["png","webp"] as const){
          files.push({name:stem+"-"+size+"."+format,render:()=>rasterize(shape,ink,size,format)});
        }
      }
    }
  }
  const icon=designs.get(iconFrom);
  if(!icon)throw Error("missing_favicon_source");
  const iconPng=(size:number)=>rasterize(icon,selected,size,"png",true);
  for(const size of [...faviconSizes,180,192,512]){
    files.push({name:"icons/icon-"+size+".png",render:()=>iconPng(size)});
  }
  files.push({name:"icons/favicon.ico",render:async()=>{
    const images=[];
    for(const size of faviconSizes)images.push({size,png:await iconPng(size)});
    return faviconIco(images);
  }});
  return files;
}

// Internal proofs only. Never add these files to the creative journal ZIP.
// Keep originals byte-exact, limit retained data before caseZip copies it,
// and allocate at most one large raster surface at a time.
export async function productionProofZip(art:ArtInput[],colours:InkInput[],iconFrom:"logo"|"mark",
    originals:SourceFile[]):Promise<Blob>{
  if(!originals.length||originals.length>16)throw Error("invalid_proof_originals");
  const files:SourceFile[]=[];
  const names=new Set<string>();
  let total=0;
  function checkSize(data:Uint8Array){
    if(!(data instanceof Uint8Array)||!data.length||data.length>maxFile||(total+=data.length)>maxTotal)
      throw Error("invalid_proof_size");
  }
  for(const {name,data} of originals){
    if(typeof name!=="string"||!/^[a-z0-9][a-z0-9_-]{0,79}\.(png|webp|jpe?g|svg)$/i.test(name)||
      /^(con|prn|aux|nul|com\d|lpt\d)\./i.test(name)||names.has(name.toLowerCase()))
      throw Error("invalid_proof_original_name");
    names.add(name.toLowerCase());
    checkSize(data);
    files.push({name:"originals/"+name,data:new Uint8Array(data)});
  }
  for(const file of productionFiles(art,colours,iconFrom)){
    const data=await file.render();
    checkSize(data);
    files.push({name:file.name,data});
  }
  return caseZip(files);
}
