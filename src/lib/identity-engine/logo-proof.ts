import {findLogoCrop, type LogoCrop} from "./logo-crop";
import {parseMarkArt, type MarkArt} from "./mark-art";

async function sheet(source:string) {
  const mime=typeof source==="string" && source.length<=12*1024*1024 &&
    /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.exec(source);
  if(!mime)throw new Error("invalid_sketch_source");
  const start=source.indexOf(",")+1;
  const header=atob(source.slice(start,start+16));
  const matches=mime[1]==="png" ? header.startsWith("\x89PNG\r\n\x1a\n")
    : mime[1]==="jpeg" ? header.startsWith("\xff\xd8\xff")
    : header.startsWith("RIFF") && header.slice(8,12)==="WEBP";
  if(!matches)throw new Error("invalid_sketch_source");
  const image=new Image();
  image.src=source;
  await image.decode();
  const width=image.naturalWidth, height=image.naturalHeight;
  if(width<1 || height<1 || width>4096 || height>4096)throw new Error("invalid_sketch_size");
  return {image,width,height};
}

function surface(width:number,height:number) {
  const canvas=document.createElement("canvas");
  canvas.width=width;
  canvas.height=height;
  const ctx=canvas.getContext("2d");
  if(!ctx)throw new Error("proof_canvas_unavailable");
  return {canvas,ctx};
}

/** Inspect only the original local raster, in its own pixel coordinates. */
export async function detectCrop(source:string):Promise<LogoCrop|null> {
  const {image,width,height}=await sheet(source);
  const {ctx}=surface(width,height);
  ctx.drawImage(image,0,0);
  return findLogoCrop(ctx.getImageData(0,0,width,height).data,width,height);
}

/** Give the local tracing tool only the actual wordmark pixels, in source order. */
export async function readWordmark(source:string,crop:LogoCrop){
  const {image,width,height}=await sheet(source);
  const {x,y,width:w,height:h}=crop;
  if(![x,y,w,h].every(Number.isInteger)||x<0||y<0||w<12||h<12||w>2048||h>2048||
     w*h>2097152||x+w>width||y+h>height)throw Error("invalid_wordmark_crop");
  const {canvas,ctx}=surface(w,h);
  ctx.fillStyle="#ffffff";ctx.fillRect(0,0,w,h);
  ctx.drawImage(image,x,y,w,h,0,0,w,h);
  return {canvas,ctx,crop};
}

/** Keep the full sketch intact and append the same vector master alone and, when selected, beside the actual logo crop. */
export async function renderProof(source:string,mark:{art:MarkArt;ink:string},crop:LogoCrop|null):Promise<Blob> {
  const {ink}=mark;
  if(typeof ink!=="string" || !/^#[\da-fA-F]{6}$/.test(ink))throw new Error("invalid_mark_ink");
  const paths=parseMarkArt(mark.art).paths.map(d=>new Path2D(d));
  const {image,width,height}=await sheet(source);
  if(crop && (![crop.x,crop.y,crop.width,crop.height].every(Number.isFinite) ||
    crop.x<0 || crop.y<0 || crop.width<1 || crop.height<1 ||
    crop.x+crop.width>width || crop.y+crop.height>height))throw new Error("invalid_logo_crop");

  const footer=Math.max(1,Math.round(width*.26)), centre=height+footer/2;
  const {canvas,ctx}=surface(width,height+footer);
  ctx.drawImage(image,0,0);
  ctx.fillStyle="#f8f5ee";
  ctx.fillRect(0,height,width,footer);
  ctx.fillStyle="#d6cfc1";
  const rule=Math.max(1,Math.round(width/1200));
  ctx.fillRect(0,height,width,rule);
  if(crop)ctx.fillRect(Math.round(width*.3),height+footer*.18,rule,footer*.64);

  const [r,g,b]=[1,3,5].map(i=>parseInt(ink.slice(i,i+2),16));
  const pale=r*.299+g*.587+b*.114>164;
  function drawMark(cx:number,size:number) {
    ctx.save();
    ctx.translate(cx-size/2,centre-size/2);
    ctx.scale(size/100,size/100);
    if(pale) {
      ctx.fillStyle="#24312b";
      ctx.fillRect(-12,-12,124,124);
    }
    ctx.fillStyle=ink;
    for(const path of paths)ctx.fill(path,"evenodd");
    ctx.restore();
  }
  drawMark(width*(crop ? .15 : .5),footer*.53);
  if(crop) {
    const scale=Math.min(width*.47/crop.width,footer*.53/crop.height,1);
    const w=crop.width*scale,h=crop.height*scale;
    const side=Math.min(footer*.38,h*.9);
    const gap=side*(pale ? .34 : .22);
    const left=width*.65-(side+gap+w)/2;
    drawMark(left+side/2,side);
    ctx.imageSmoothingQuality="high";
    ctx.drawImage(image,crop.x,crop.y,crop.width,crop.height,left+side+gap,centre-h/2,w,h);
  }
  return new Promise<Blob>((resolve,reject)=>{
    canvas.toBlob(blob=>blob ? resolve(blob) : reject(new Error("proof_png_unavailable")),"image/png");
  });
}

// Optical evidence, not a quality verdict. Only sample the selected artwork,
// never the handwritten notes, surrounding page or the supplementary symbol.
export async function wordmarkOptics(source:string,saved?:LogoCrop|null){
  const {image,width,height}=await sheet(source);
  const crop=saved===undefined?await detectCrop(source):saved;
  if(!crop || ![crop.x,crop.y,crop.width,crop.height].every(Number.isFinite) ||
    crop.width<12||crop.height<8||crop.x<0||crop.y<0||crop.x+crop.width>width||crop.y+crop.height>height)return;
  const scale=Math.min(1,512/Math.max(crop.width,crop.height));
  const w=Math.round(crop.width*scale),h=Math.round(crop.height*scale);
  if(w<10||h<7)return;
  const {ctx}=surface(w,h);
  ctx.fillStyle="#fff";ctx.fillRect(0,0,w,h);
  ctx.drawImage(image,crop.x,crop.y,crop.width,crop.height,0,0,w,h);
  const px=ctx.getImageData(0,0,w,h).data;
  const luma=new Float32Array(w*h);
  let ink=0;
  for(let i=0;i<luma.length;i++){
    luma[i]=(px[4*i]+2*px[4*i+1]+px[4*i+2])/4;
    if(luma[i]<140)ink++;
  }
  const density=ink/(w*h);
  if(density<.025||density>.9)return;
  // Histogram dispersion of edge orientations. A proxy for varied contours,
  // not a claim that individual glyphs, curves or letter spacing were identified.
  const bins=Array(12).fill(0) as number[];
  let count=0;
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=y*w+x;
    const dx=luma[i+1]-luma[i-1],dy=luma[i+w]-luma[i-w];
    if(dx*dx+dy*dy<4096)continue;
    bins[(Math.round(12*Math.atan2(dy,dx)/Math.PI)+12)%12]++;count++;
  }
  if(count<18)return;
  const entropy=bins.reduce((sum,n)=>n?sum-(n/count)*Math.log(n/count):sum,0);
  return {sampled:true,ink:density,aspect:crop.width/crop.height,roundness:entropy/Math.log(12)};
}
