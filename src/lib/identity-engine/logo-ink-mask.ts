import type {LogoCrop} from "./logo-crop";

// Convert a private pixel copy of a monochrome drawing to an opacity mask.
// The darkest ink and lightest paper establish the ends of the ramp. Keep
// intermediate edge coverage and multiply it by the original source alpha.
export function logoInkMask({data,width,height}:Pick<ImageData,"data"|"width"|"height">):LogoCrop {
  if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||Math.min(width,height)<1||
    Math.max(width,height)>2048||data.length!==4*width*height)throw Error("invalid_ink_size");
  let black=255,white=0,transparent=0;
  for(let i=0;i<data.length;i+=4){
    const alpha=data[i+3];
    if(!alpha){transparent++;continue;}
    const light=(data[i]+2*data[i+1]+data[i+2]+2)>>2;
    data[i]=light;
    if(alpha>=192){
      black=Math.min(black,light);
      white=Math.max(white,light);
    }
  }
  if(transparent>0)white=255;
  if(black>112||white<204)throw Error("missing_monochrome_ink");

  let x=width,y=height,right=-1,bottom=-1;
  for(let i=0;i<data.length;i+=4){
    const coverage=Math.max(0,Math.min(1,(white-data[i])/(white-black)));
    data[i+3]=Math.round(data[i+3]*coverage);
    if(!data[i+3])continue;
    const row=Math.floor(i/4/width),col=(i/4)%width;
    x=Math.min(x,col);y=Math.min(y,row);
    right=Math.max(right,col);bottom=Math.max(bottom,row);
  }
  if(right<x||bottom<y)throw Error("missing_monochrome_ink");
  // Include detached details and every non-transparent edge pixel.
  return {x,y,width:right-x+1,height:bottom-y+1};
}
