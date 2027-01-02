import type { Development } from "./logo-case";
import type { LogoCrop } from "./logo-crop";

const ink="#1c211c", note="#934729", margin=64, size=1536;
type Pen=CanvasRenderingContext2D;
function surface(width:number,height:number) {
  const canvas=document.createElement("canvas");
  canvas.width=width;
  canvas.height=height;
  const ctx=canvas.getContext("2d");
  if(!ctx)throw Error("The drawing board is unavailable.");
  ctx.fillStyle="#fff";
  ctx.fillRect(0,0,width,height);
  return ctx;
}

async function raster(src:string) {
  if(src.length>12*1024*1024 || !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(src))
    throw Error("The study needs the original PNG.");
  const image=new Image();
  image.src=src;
  await image.decode();
  if(image.naturalWidth<64||image.naturalHeight<64||image.naturalWidth>2048||image.naturalHeight>2048)
    throw Error("Unexpected drawing dimensions.");
  return image;
}

// Trim the outer paper only. Both halves of the rough remain in their
// original order and at the same scale. Preserve disconnected details.
function bounds(image:HTMLImageElement,rough:boolean):LogoCrop{
  const width=image.naturalWidth,height=image.naturalHeight;
  const ctx=surface(width,height);
  ctx.drawImage(image,0,0);
  const pixels=ctx.getImageData(0,0,width,height).data;
  const threshold=rough?205:190;
  let x=width,y=height,right=-1,bottom=-1;
  for(let row=0;row<height;row++){
    for(let col=0;col<width;col++){
      const i=(row*width+col)*4;
      if(pixels[i]+pixels[i+1]+pixels[i+2]>=3*threshold)continue;
      x=Math.min(x,col);y=Math.min(y,row);
      right=Math.max(right,col);bottom=Math.max(bottom,row);
    }
  }
  if(right<=x||bottom<=y)return {x:0,y:0,width,height};
  const pad=Math.ceil(Math.max(width,height)*.024);
  x=rough?0:Math.max(0,x-pad);
  y=Math.max(0,y-pad);
  return {x,y,width:rough?width:Math.min(width,right+pad+1)-x,height:Math.min(height,bottom+pad+1)-y};
}

function place(ctx:Pen,source:HTMLImageElement,box:LogoCrop,rough=false):LogoCrop {
  const b=bounds(source,rough);
  const scale=Math.min(box.width/b.width,box.height/b.height);
  const width=Math.max(12,Math.round(b.width*scale)),height=Math.max(12,Math.round(b.height*scale));
  const x=box.x+Math.floor((box.width-width)/2),y=box.y+Math.floor((box.height-height)/2);
  ctx.drawImage(source,b.x,b.y,b.width,b.height,x,y,width,height);
  return {x,y,width,height};
}

// Fit short annotations in a reserved space, even on systems without the
// preferred serif. The complete copy stays available in the review and ZIP.
function annotation(ctx:Pen,copy:string,x:number,y:number,w:number,h:number,maxFont:number) {
  const words=copy.trim().replace(/\s+/gu," ").split(" ");
  ctx.fillStyle=ink;
  let lines:string[]=[],leading=0;
  for(let font=maxFont;font>=24;font-=2){
    ctx.font=font+"px Georgia, serif";
    leading=Math.ceil(font*1.18);
    lines=[];
    let line="";
    for(const word of words){
      const next=line?line+" "+word:word;
      if(line && ctx.measureText(next).width>w){lines.push(line);line=word;}
      else line=next;
    }
    lines.push(line);
    if(lines.length*leading<=h)break;
  }
  const count=Math.floor(h/leading);
  for(let i=0;i<Math.min(count,lines.length);i++){
    const extra=i===count-1&&lines.length>count?"…":"";
    ctx.fillText(lines[i]+extra,x,y+leading*i,w);
  }
}

/** Compose the two actual pencil alternatives and the later ink image.
 * The crop is recorded at draw time so comparison never includes labels.
 * Keep the source images untouched in the private study. */
export async function composeDevelopmentSheet(title:string,development:Development):Promise<{image:string;crop:LogoCrop}> {
  const [rough,master]=await Promise.all([raster(development.rough),raster(development.master)]);
  const ctx=surface(size,size);
  ctx.textBaseline="top";
  ctx.imageSmoothingQuality="high";
  const label=(text:string,x:number,y:number,color=note)=>{
    ctx.fillStyle=color;
    ctx.font="bold 25px Arial, sans-serif";
    ctx.fillText(text,x,y);
  };
  const rule=(y:number)=>{
    ctx.fillStyle="#c8c8bf";
    ctx.fillRect(margin,y,size-2*margin,2);
  };

  ctx.fillStyle=ink;
  ctx.font="italic 62px Georgia, serif";
  ctx.fillText(title.trim(),margin,38,1040);
  ctx.textAlign="right";
  label("PENCIL TO INK",size-margin,64,ink);
  ctx.textAlign="left";
  rule(134);

  // Left and right describe the two experiments within a single direction,
  // never the client's choice between the three brand directions.
  place(ctx,rough,{x:margin,y:165,width:792,height:402},true);
  ctx.textAlign="center";
  const left=development.chosen==="left";
  label(left?"A  ·  DEVELOPED":"A",262,588,left?note:ink);
  label(left?"B":"B  ·  DEVELOPED",658,588,left?ink:note);
  ctx.textAlign="left";
  label("ROUGH REVIEW",900,168);
  annotation(ctx,development.observation,900,211,572,182,34);
  label("REQUESTED EDIT",900,405);
  annotation(ctx,development.revision,900,448,572,182,34);
  rule(658);

  label("INK STUDY",margin,694,ink);
  const crop=place(ctx,master,{x:margin,y:744,width:size-2*margin,height:556});
  rule(1336);
  label("VISIBLE DETAIL",margin,1381);
  annotation(ctx,development.feature,330,1373,1142,136,38);
  const image=ctx.canvas.toDataURL("image/png");
  if(!image.startsWith("data:image/png;base64,"))throw Error("Unable to save the annotated sheet.");
  return {image,crop};
}

// Earlier sheets printed an internal review stamp in the right half of the
// ink heading. Clean only that reserved label band on a presentation copy.
// The artwork starts at y=744. The archived PNG and its hash stay intact.
export async function clientSheetCopy(source:string) {
  const image=await raster(source);
  if(image.naturalWidth!==size||image.naturalHeight!==size)
    throw Error("Unrecognised sketch layout.");
  const ctx=surface(size,size);
  ctx.drawImage(image,0,0);
  const x=size/2,y=668,w=size/2,h=70;
  const band=ctx.getImageData(x,y,w,h).data;
  if(!band.some(value=>value!==255))return source;
  ctx.fillStyle="#fff";
  ctx.fillRect(x,y,w,h);
  const copy=ctx.canvas.toDataURL("image/png");
  if(!copy.startsWith("data:image/png;base64,"))throw Error("Unable to display sketch.");
  return copy;
}
