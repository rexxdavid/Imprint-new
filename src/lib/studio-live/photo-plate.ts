// Server worker only. An application can be a flattened photograph with type,
// transparent glass and shadows. There is no reliable product cut-out in it.
// Use only the generator's outer set. Keep the entire proof at native scale.
import sharp from "sharp";
import {readProofText} from "./proof-inspection";
import {ArtworkRepairHold} from "../artwork-guards";

type Reader=(bytes:Uint8Array)=>Promise<string>;
type Size={width:number;height:number};
type RGB=Size & {pixels:Buffer};
const raw=({width,height}:Size)=>({width,height,channels:3 as const});
function check(ok:unknown,reason:string):asserts ok {
  if(!ok)throw Error("studio_photo_"+reason);
}
async function decode(bytes:Uint8Array,expected?:Size):Promise<RGB>{
  check(bytes?.length&&bytes.length<=16*1024*1024,"size");
  const image=sharp(bytes,{failOn:"warning",limitInputPixels:6_000_000});
  const meta=await image.metadata();
  const {width,height}=meta;
  check((meta.format==="png"||(!expected&&meta.format==="jpeg"))&&
    meta.depth==="uchar"&&(!meta.pages||meta.pages===1)&&(!meta.orientation||meta.orientation===1),"format");
  check(expected?width===expected.width&&height===expected.height:
    width>=768&&width<=2304&&width*2===height*3,"dimensions");
  const {data,info}=await image.toColourspace("srgb").raw().toBuffer({resolveWithObject:true});
  if(info.channels===3)return {width,height,pixels:data};
  check(info.channels===4,"format");
  // Never let the set bleed through the approved artwork, even by one pixel.
  const pixels=Buffer.alloc(width*height*3);
  for(let i=0,j=0;i<data.length;i+=4){
    check(data[i+3]===255,"alpha");
    pixels[j++]=data[i];pixels[j++]=data[i+1];pixels[j++]=data[i+2];
  }
  return {width,height,pixels};
}

function layout(frame:Size){
  const width=Math.round(frame.width*1.25),height=Math.round(frame.height*1.25);
  return {width,height,left:Math.floor((width-frame.width)/2),top:Math.floor((height-frame.height)/2)};
}

// Check each edge separately. Allow natural texture but reject a mean drift
// above 35/255 or a sustained high-contrast step across 1/12 of an edge.
const feather=16;
function perimeter(frame:RGB,canvas:Buffer,exact:boolean,distance=1){
  const {width:w,height:h,pixels}=frame;
  const {width,left,top}=layout(frame);
  function edge(length:number,i:number,j:number,sourceStep:number,sceneStep:number){
    let total=0,streak=0;
    for(let n=0;n<length;n++,i+=sourceStep,j+=sceneStep){
      const delta=Math.max(Math.abs(pixels[i]-canvas[j]),Math.abs(pixels[i+1]-canvas[j+1]),
        Math.abs(pixels[i+2]-canvas[j+2]));
      total+=delta;
      streak=delta>80?streak+1:0;
      check(exact?delta===0:streak<length/12,"seam");
    }
    check(total<=length*35,"seam");
  }
  const first=(top*width+left)*3;
  edge(w,0,first-distance*width*3,3,3);
  edge(w,(h-1)*w*3,first+(h-1+distance)*width*3,3,3);
  edge(h,0,first-distance*3,w*3,width*3);
  edge(h,(w-1)*3,first+(w-1+distance)*3,w*3,width*3);
}

function place(frame:RGB,canvas:Buffer){
  const {width:w,height:h,pixels}=frame;
  const {width,left,top}=layout(frame);
  // Transition across 16 pixels entirely OUTSIDE the immutable rectangle.
  for(let y=-feather;y<h+feather;y++){
    const sy=Math.min(h-1,Math.max(y,0));
    const row=((y+top)*width+left)*3;
    if(y===sy)pixels.copy(canvas,row,y*w*3,(y+1)*w*3);
    for(let x=-feather;x<w+feather;x++){
      if(y===sy&&x>=0&&x<w)continue;
      const sx=Math.min(w-1,Math.max(x,0));
      const d=Math.max(Math.abs(x-sx),Math.abs(y-sy));
      const t=(d-1)/feather;
      const weight=t*t*(3-2*t);
      for(let c=0;c<3;c++){
        const i=(sy*w+sx)*3+c,j=row+x*3+c;
        canvas[j]=Math.round(pixels[i]*(1-weight)+canvas[j]*weight);
      }
    }
  }
}

async function inspect(frame:RGB,output:Uint8Array,recognize:Reader){
  const geometry=layout(frame),{left,top,width}=geometry;
  const {pixels}=await decode(output,geometry);
  perimeter(frame,pixels,true);
  // Don't let a correct first pixel disguise a hard border after the blend.
  perimeter(frame,pixels,false,feather+1);
  for(let y=0;y<frame.height;y++){
    const start=((y+top)*width+left)*3, stride=frame.width*3;
    check(frame.pixels.subarray(y*stride,(y+1)*stride).equals(pixels.subarray(start,start+stride)),"pixels");
    // OCR only the generated exterior. Do not treat a low-confidence
    // reading of an approved label as a new offer or a price.
    pixels.fill(255,start,start+stride);
  }
  const border=await sharp(pixels,{raw:raw(geometry)}).png().toBuffer();
  const text=await recognize(border);
  // Sparse OCR can report isolated punctuation or single glyphs on texture.
  // A blank reading is never a substitute for the private visual review.
  check(!/\p{L}{3,}|\p{Sc}\s*\d|\d\s*¢|\d\s*(?:ml|cl|oz|kg|g|%)|\d{3,}/iu.test(text.normalize("NFC")),"text");
}

export async function composePhoto(approved:Uint8Array,surround:Uint8Array,recognize:Reader=readProofText):Promise<Buffer>{
  try{
    const frame=await decode(approved);
    const scene=await decode(surround,{width:1536,height:1024});
    const size=layout(frame);
    const canvas=await sharp(scene.pixels,{raw:raw(scene)}).resize(size.width,size.height,{fit:"fill"}).raw().toBuffer();
    perimeter(frame,canvas,false);
    place(frame,canvas);
    const output=await sharp(canvas,{raw:raw(size)}).png().toBuffer();
    await inspect(frame,output,recognize);
    return output;
  }catch(error){
    if(error instanceof ArtworkRepairHold)throw error;
    if(error instanceof Error&&error.message.startsWith("studio_photo_"))throw error;
    throw Error("studio_photo_invalid");
  }
}

export async function verifyPhoto(approved:Uint8Array,composite:Uint8Array,recognize:Reader=readProofText):Promise<void>{
  try{
    await inspect(await decode(approved),composite,recognize);
  }catch(error){
    if(error instanceof ArtworkRepairHold)throw error;
    if(error instanceof Error&&error.message.startsWith("studio_photo_"))throw error;
    throw Error("studio_photo_invalid");
  }
}
