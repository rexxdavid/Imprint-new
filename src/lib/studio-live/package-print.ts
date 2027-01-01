import sharp from "sharp";

// Native photograph coordinates. cx/cy pin the midpoint of the visible
// mark. Positive bend raises the ends relative to that point, before rotation.
export type Label={cx:number;cy:number;width:number;angle?:number;bend?:number};

function check(value:unknown,reason:string):asserts value{
  if(!value)throw Error("package_print_"+reason);
}
async function decode(bytes:Uint8Array,master=false){
  check(bytes?.length&&bytes.length<=24*1024*1024,"size");
  const image=sharp(bytes,{limitInputPixels:16_777_216,failOn:"warning"});
  const m=await image.metadata();
  check(m.depth==="uchar"&&(!m.pages||m.pages===1)&&(!m.orientation||m.orientation===1)&&
    (master?m.format==="png"&&m.hasAlpha:(m.format==="png"||m.format==="jpeg")&&m.space==="srgb"),"format");
  return image.toColourspace("srgb").raw().toBuffer({resolveWithObject:true});
}

async function inkPlate(master:Uint8Array){
  const {data,info:{width,height,channels}}=await decode(master,true);
  check(channels===4,"format");
  // Find bounds by alpha only. Trimming on RGB can lose isolated accents
  // or treat invisible colour in a transparent margin as part of a logo.
  let left=width,right=-1,top=height,bottom=-1,clear=false;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    if(!data[4*(y*width+x)+3]){clear=true;continue;}
    left=Math.min(left,x);right=Math.max(right,x);
    top=Math.min(top,y);bottom=Math.max(bottom,y);
  }
  check(clear&&right>=left&&bottom>=top,"master");
  const w=right-left+1,h=bottom-top+1;
  const density=Buffer.alloc(w*h*3);
  // Premultiply the light absorbed by the ink, not the visible RGB.
  // Resampling a transparent edge this way cannot introduce a white halo.
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=((top+y)*width+left+x)*4;
    for(let c=0;c<3;c++)density[(y*w+x)*3+c]=Math.round((255-data[i+c])*data[i+3]/255);
  }
  return {density,width:w,height:h};
}

// The source photograph is never resampled. Inverse-map a 4×4 sample
// grid through each rotated, curved impression into an oversampled ink plate.
const samples=4;
export async function printLabels(photo:Uint8Array,master:Uint8Array,labels:readonly Label[]):Promise<Buffer>{
  check(Array.isArray(labels)&&labels.length<=32,"count");
  const {data,info:{width:w,height:h,channels}}=await decode(photo);
  check(channels===3||channels===4,"format");
  const ink=await inkPlate(master);
  const printed=new Uint8Array(w*h);
  let remaining=4_000_000;
  for(const label of labels){
    check(label&&typeof label==="object","registration");
    const {cx,cy,width,angle=0,bend=0}=label;
    check([cx,cy,width,angle,bend].every(Number.isFinite)&&width>=1&&Math.abs(angle)<=180&&
      Math.abs(bend)<=width*.12,"registration");
    const height=width*ink.height/ink.width;
    const theta=angle*Math.PI/180,cos=Math.cos(theta),sin=Math.sin(theta);
    // Enclose the bent rectangle before rotation. Reject clipping instead
    // of silently dropping an edge of the approved artwork.
    const halfX=(Math.abs(cos)*width+Math.abs(sin)*(height+Math.abs(bend)))/2;
    const halfY=(Math.abs(sin)*width+Math.abs(cos)*(height+Math.abs(bend)))/2;
    const x0=cx+sin*bend/2,y0=cy-cos*bend/2;
    const l=Math.floor(x0-halfX+1e-8),r=Math.ceil(x0+halfX-1e-8);
    const t=Math.floor(y0-halfY+1e-8),b=Math.ceil(y0+halfY-1e-8);
    check(l>=0&&r<=w&&t>=0&&b<=h,"bounds");
    remaining-=(r-l)*(b-t);
    check(remaining>=0&&height>=1,"size");
    const sw=Math.ceil(width*samples),sh=Math.ceil(height*samples);
    const plate=await sharp(ink.density,{raw:{width:ink.width,height:ink.height,channels:3}})
      .resize(sw,sh,{fit:"fill"}).raw().toBuffer();
    let changed=false;
    for(let y=t;y<b;y++)for(let x=l;x<r;x++){
      let red=0,green=0,blue=0;
      for(let sy=0;sy<samples;sy++)for(let sx=0;sx<samples;sx++){
        const dx=x+(sx+.5)/samples-cx,dy=y+(sy+.5)/samples-cy;
        const u=(dx*cos+dy*sin)/width;
        const v=(dy*cos-dx*sin+4*bend*u*u)/height;
        if(u<-.5||u>=.5||v<-.5||v>=.5)continue;
        const p=(Math.floor((v+.5)*sh)*sw+Math.floor((u+.5)*sw))*3;
        red+=plate[p];green+=plate[p+1];blue+=plate[p+2];
      }
      if(!red&&!green&&!blue)continue;
      const pixel=y*w+x,offset=pixel*channels;
      check(!printed[pixel],"overlap");
      printed[pixel]=1;
      for(const [i,total] of [red,green,blue].entries()){
        const before=data[offset+i];
        const after=Math.round(before*(1-total/(255*samples*samples)));
        data[offset+i]=after;
        if(after!==before)changed=true;
      }
    }
    check(changed,"invisible");
  }
  return sharp(data,{raw:{width:w,height:h,channels}}).png().toBuffer();
}
