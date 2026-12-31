// Server-only adapter for the same file plan the founder saw in Logo proof.
// The caller supplies the approved revision, never a vector found in the ZIP.
import sharp from "sharp";
import {logoColourOptions} from "../identity-engine/logo-colour";
import {productionFiles,type ArtInput,type ProofFile} from "../identity-engine/production-files";
import {proofSvg} from "../identity-engine/production-formats";
import {productionLayouts} from "../identity-engine/production-layouts";
import type {VectorShape} from "../identity-engine/production-trace";
import {assertStudioMaster} from "./master";

export type ProductionInput={
  svg:string;
  mark?:string;
  colours:readonly {role:string;name:string;hex:string}[];
  productionCount?:number;
};

const folder="Production/";
function check(ok:unknown):asserts ok{
  if(!ok)throw Error("invalid_studio_production");
}

// Only round-trip the exact numeric paths the browser proof compiler emits.
// No tracing, guessing contours, stripping transforms or closing open paths.
function original(svg:string){
  assertStudioMaster(svg);
  const size=svg.match(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="([\d.]{1,16})" height="([\d.]{1,16})"/);
  if(!size)return;
  check(svg.length<=1_070_000);
  const paths:string[]=[];
  let ink="";
  for(const match of svg.matchAll(/<path fill="(#[a-fA-F0-9]{6})" fill-rule="evenodd" d="([MLQCZ0-9. ]+)"\/>/g)){
    ink=match[1];
    paths.push(match[2]);
    check(paths.length<=512);
  }
  const shape={width:Number(size[1]),height:Number(size[2]),paths};
  if(!paths.length||proofSvg(shape,ink)!==svg)return;
  return {svg,shape,ink};
}

// Scale vector coordinates directly. The browser gives a square icon 1/16
// padding per side on its longest axis. All other formats use the full box.
async function raster(shape:VectorShape,ink:string,edge:number,format:"png"|"webp",square=false):Promise<Uint8Array>{
  const scale=(square?edge*7/8:edge)/Math.max(shape.width,shape.height);
  const width=square?edge:Math.max(1,Math.round(shape.width*scale));
  const height=square?edge:Math.max(1,Math.round(shape.height*scale));
  const x=(width-shape.width*scale)/2,y=(height-shape.height*scale)/2;
  const transform=square?"translate("+x+" "+y+") scale("+scale+")":
    "scale("+width/shape.width+" "+height/shape.height+")";
  const svg=proofSvg(shape,ink);
  const paths=svg.slice(svg.indexOf(">")+1,-6);
  const image=sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+width+
    '" height="'+height+'"><g transform="'+transform+'">'+paths+'</g></svg>'),
    {limitInputPixels:4096*4096,failOn:"warning"}).ensureAlpha();
  const bytes=await (format==="png"?image.png():image.webp({lossless:true})).toBuffer();
  if(!square&&edge===512&&format==="png"){
    const alpha=await sharp(bytes).extractChannel("alpha").raw().toBuffer();
    check(alpha.some(value=>value>0));
  }
  return bytes;
}

function plan(input:ProductionInput):ProofFile[]{
  const {svg,colours,productionCount}=input;
  const logo=original(svg);
  const mark=input.mark===undefined?undefined:original(input.mark);
  if(!logo||(input.mark!==undefined&&!mark)){
    // Legacy exports may have no production promise and non-proof artwork.
    // Once a quantity is recorded, unsupported artwork always holds delivery.
    check(productionCount===undefined);
    return [];
  }
  check(colours.length>=2&&colours.length<=4&&colours.every((c,i)=>
    c.role===["canvas","ink","accent","support"][i]&&/^#[\da-f]{6}$/i.test(c.hex)));
  const options=logoColourOptions({roles:colours});
  const selected=options.find(c=>c.ink.toLowerCase()===logo.ink.toLowerCase());
  check(selected&&(!mark||mark.ink.toLowerCase()===logo.ink.toLowerCase()));
  const inks=[selected,...options,{title:"Black",ink:"#000000",paper:"#FFFFFF"},
    {title:"White",ink:"#FFFFFF",paper:"#000000"}];
  const art:ArtInput[]=[{id:"logo",shape:logo.shape}];
  if(mark)art.push({id:"mark",shape:mark.shape});
  const build=()=>productionFiles(art,inks,mark?"mark":"logo",raster);
  let files=build();
  // A separate mark has two lockups only when the selected proof included
  // them. A component extracted from the logo must never reappear twice.
  if(mark&&productionCount!==undefined&&productionCount>files.length){
    art.push(...productionLayouts(logo.shape,mark.shape));
    files=build();
  }
  check(productionCount===undefined||productionCount===files.length);
  return files.map(file=>{
    // productionFiles normalises ink to lowercase. Retain the initial signed
    // SVG byte-for-byte, including hex casing, in addition to the kit master.
    const primary=file.name==="art-logo/logo-"+logo.ink.slice(1).toLowerCase()+".svg"?logo:
      mark&&file.name==="art-mark/mark-"+mark.ink.slice(1).toLowerCase()+".svg"?mark:undefined;
    return {name:folder+file.name,render:primary?async()=>Buffer.from(primary.svg):file.render};
  });
}

export function productionPaths(input:ProductionInput):string[]{
  return plan(input).map(file=>file.name);
}

export async function renderProduction(input:ProductionInput){
  const entries:{name:string;data:Uint8Array}[]=[];
  for(const file of plan(input)){
    entries.push({name:file.name,data:await file.render()});
  }
  return entries;
}

// Validate the exact inventory first. Rebuild in order, retaining no second
// copy of the full edition and allowing only one large raster job at a time.
export async function verifyProduction(input:ProductionInput,files:ReadonlyMap<string,Uint8Array>):Promise<void>{
  const planned=plan(input);
  const supplied=[...files.keys()].filter(name=>name.normalize("NFKC").toLowerCase().startsWith("production/"));
  check(supplied.length===planned.length&&planned.every(file=>files.has(file.name)));
  for(const file of planned){
    const data=files.get(file.name);
    check(data&&Buffer.from(data.buffer,data.byteOffset,data.byteLength).equals(await file.render()));
  }
}
