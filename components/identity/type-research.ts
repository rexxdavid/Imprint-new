import type {CaseRecord,Choice} from "../../src/lib/identity-engine/logo-case";
import {wordmarkOptics} from "../../src/lib/identity-engine/logo-proof";
import {rankType,studyFonts,typeSampleText,type FontMeasure} from "../../src/lib/identity-engine/type-specimens";

async function measuredFace(family:string,name:string,copy:string,signal:AbortSignal):Promise<FontMeasure|undefined>{
  const weight=family==="Nunito Sans"?800:700;
  const spec=(w:number,size:number)=>w+" "+size+'px "'+family+'"';
  const ready=await Promise.all([...new Set([400,700,weight])].map(async w=>{
    const faces=await document.fonts.load(spec(w,48),"Ax "+name+" "+copy);
    return faces.length>0 && faces.every(face=>face.status==="loaded");
  }));
  if(signal.aborted||!ready.every(Boolean))return;
  const canvas=document.createElement("canvas");
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  if(!ctx)return;
  // Reject missing glyphs that switch between the two fallback families.
  for(const w of [weight,400,700]){
    const text=w===400?name+" "+copy:name;
    ctx.font=spec(w,32)+", monospace";
    const width=ctx.measureText(text).width;
    ctx.font=spec(w,32)+", serif";
    if(Math.abs(ctx.measureText(text).width-width)>.01)return;
  }
  ctx.font=spec(400,32);
  const xHeight=ctx.measureText("x").actualBoundingBoxAscent/32;
  ctx.font=spec(400,16);
  const copyWidth=ctx.measureText(copy).width/16/Math.max(1,Array.from(copy).length);
  ctx.font=spec(weight,48);
  const box=ctx.measureText(name);
  const width=box.actualBoundingBoxLeft+box.actualBoundingBoxRight;
  const height=box.actualBoundingBoxAscent+box.actualBoundingBoxDescent;
  if(!(width>0&&height>0))return;
  const scale=Math.min(1,1600/width,144/height);
  canvas.width=Math.ceil(width*scale);
  canvas.height=Math.ceil(height*scale);
  ctx.scale(scale,scale);
  ctx.font=spec(weight,48);
  ctx.fillText(name,box.actualBoundingBoxLeft,box.actualBoundingBoxAscent);
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
  let coverage=0;
  for(let i=3;i<pixels.length;i+=4)coverage+=pixels[i]/255;
  return {family,weight,xHeight,copyWidth,nameAspect:width/height,stroke:coverage/(pixels.length/4)};
}

export async function researchTypography(record:CaseRecord,choice:Choice,signal:AbortSignal){
  const name=record.brief.name.trim(),sheet=record.book[choice.index][choice.version];
  const copy=typeSampleText(record.brief,record.study!.directions[choice.index]);
  const measures:FontMeasure[]=[];
  const read=Promise.all(studyFonts.map(async font=>{
    const face=await measuredFace(font.family,name,copy,signal).catch(()=>undefined);
    if(face)measures.push(face);
  }));
  let timer:number|undefined;
  const timeout=new Promise<void>(resolve=>{timer=window.setTimeout(resolve,16000);});
  const [optics]=await Promise.all([
    wordmarkOptics(sheet.image,sheet.crop).catch(()=>undefined),
    Promise.race([read,timeout]),
  ]).finally(()=>window.clearTimeout(timer));
  // Network completion order must never decide a tie or change a saved study.
  const samples=studyFonts.flatMap(f=>measures.filter(m=>m.family===f.family));
  const measured=optics??{sampled:false,ink:0,aspect:0,roundness:0};
  return {...rankType(record,choice,samples,measured),optics:measured,samples};
}
export type TypeResearch=Awaited<ReturnType<typeof researchTypography>>;
