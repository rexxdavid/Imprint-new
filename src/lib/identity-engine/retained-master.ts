import {proofPdf,proofSvg} from "./production-formats";
import {sha256Hex} from "./digest";
import {createHash} from "node:crypto";
import {originalPalette,originalType} from "./protected-style";
import type {LogoProject} from "./logo-contract";
import {logoColourOptions} from "./logo-colour";
import {exactContrast} from "./colour-math";

// Import only numeric single-ink outlines that reproduce the supplied PDF
// byte for byte. No PDF actions, text, embedded images or untrusted paths
// reach the browser. The download always uses the owner's original bytes.
export function retainedMaster(bytes:Buffer,fileId:string){
  if(!bytes.length||bytes.length>1_000_000)return;
  const text=bytes.toString("latin1");
  const box=text.match(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/);
  const stream=text.split("\nstream\nq\n")[1]?.split("\nQ\nendstream")[0];
  if(!box||!stream)return;
  const [matrix,colour,...lines]=stream.split("\n");
  const scale=Number(matrix.split(" ")[0]);
  if(!Number.isFinite(scale)||scale<=0||!colour?.endsWith(" rg")||lines.length>61000)return;
  const ink="#"+colour.slice(0,-3).split(" ").map(v=>Math.round(Number(v)*255).toString(16).padStart(2,"0")).join("").toUpperCase();
  if(!/^#[A-F0-9]{6}$/.test(ink))return;
  const dim=(v:string)=>Number((Number(v)/scale).toFixed(3));
  const paths:string[]=[];
  let path="",x=0,y=0;
  for(const line of lines){
    if(line==="f*"){paths.push(path);path="";continue;}
    if(line==="h"){path+="Z";continue;}
    if(line.length>110||!/^[0-9. ]+ [mlc]$/.test(line))return;
    let op=line.slice(-1).toUpperCase(),args=line.slice(0,-2).split(" ").map(Number);
    if(args.length!==(op==="C"?6:2)||args.some(n=>!Number.isFinite(n)))return;
    // Reverse the proof writer's quadratic-to-cubic conversion.
    if(op==="C"){
      const [a,b,c,d,e,f]=args;
      const qx=(3*a-x)/2,qy=(3*b-y)/2;
      if(Math.abs(qx-(3*c-e)/2)<=1e-7&&Math.abs(qy-(3*d-f)/2)<=1e-7){
        args=[Number(qx.toFixed(6)),Number(qy.toFixed(6)),e,f];op="Q";
      }
    }
    path+=op+args.join(" ");
    x=args[args.length-2];y=args[args.length-1];
  }
  const shape={width:dim(box[1]),height:dim(box[2]),paths};
  try{
    if(path||!bytes.equals(proofPdf(shape,ink)))return;
    return {fileId,ink,svg:proofSvg(shape,ink),digest:createHash("sha256").update(bytes).digest("hex")};
  }catch{return;}
}

export function retainedChoices(project:LogoProject){
  const master=project.keptMaster;
  if(!master)return;
  const style=project.styleEvidence;
  const types=style?.typeLock&&style.typeLock!=="open"?[originalType(style)].filter(t=>!!t):
    [{display:"Lora",body:"Figtree",weight:700,bodyWeight:400},
     {display:"DM Sans",body:"DM Sans",weight:700,bodyWeight:400},
     {display:"Newsreader",body:"DM Sans",weight:600,bodyWeight:400}];
  const palettes=style?.colourLock&&style.colourLock!=="open"?[originalPalette(style)].filter(p=>!!p):
    ["#FFFFFF","#F4F1EA","#111111","#000000"].filter(p=>exactContrast(p,master.ink)>=4.5).map(p=>({
      title:p==="#FFFFFF"?"White":p==="#F4F1EA"?"Parchment":p==="#111111"?"Charcoal":"Black",
      id:p,rationale:"Original ink",contrast:exactContrast(p,master.ink),
      roles:[{role:"canvas",hex:p,name:"Paper",proportion:70},{role:"ink",hex:master.ink,name:"Ink",proportion:30}]
    }));
  const colours=palettes.flatMap(p=>{
    const option=logoColourOptions(p).find(c=>c.ink===master.ink);
    return option?[{paper:option.paper,title:p.title,colours:p.roles}]:[];
  });
  return {source:project.sourceRevision,types,colours};
}
export function retainedDraft(project:LogoProject,body:Record<string,unknown>){
  const choices=retainedChoices(project);
  const type=choices?.types[Number(body.type)],palette=choices?.colours[Number(body.colour)];
  if(!project.keptMaster||!choices||!type||!palette||choices.source!==body.source||
     !Number.isSafeInteger(body.type)||!Number.isSafeInteger(body.colour))return;
  const selected={sourceRevision:choices.source,...type,colours:palette.colours,paper:palette.paper,logo:project.keptMaster.svg};
  return {...selected,revision:body.revision,proof:sha256Hex(JSON.stringify(selected))};
}
