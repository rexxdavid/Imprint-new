export type LogoCrop = {x:number; y:number; width:number; height:number};

// A framing suggestion for an annotated sheet, never recognition or approval of the logo.
export function findLogoCrop(data:Uint8ClampedArray,width:number,height:number):LogoCrop|null {
  if (!(data instanceof Uint8ClampedArray) || !Number.isInteger(width) || !Number.isInteger(height) ||
      Math.min(width,height)<64 || Math.max(width,height)>4096 || data.length!==4*width*height ||
      Math.abs(width-height)>0.1*height) return null;

  // Count solid 2x2 patches of neutral dark ink. Ignore paper grain, light grids and red arrows.
  const ink=new Uint8Array(width*height);
  const rows=new Uint16Array(height);
  const columns=new Uint16Array(width);
  let paper=0;
  for(let y=0;y<height;y++) {
    let dark=0;
    for(let x=0;x<width;x++) {
      const i=y*width+x, p=i*4;
      if(data[p+3]<230) continue;
      const r=data[p],g=data[p+1],b=data[p+2];
      const light=Math.min(r,g,b), peak=Math.max(r,g,b);
      if(light>=175) paper++;
      if(peak>120 || peak-light>50) continue;
      if(++columns[x]>height*.95 || ++dark>width*.95) return null; // dark frame
      if(x && y && ink[i-1] && ink[i-width] && ink[i-width-1]) rows[y]++;
      ink[i]=1;
    }
  }
  if(paper<width*height*.58) return null;

  // Keep close rows of type, ascenders and detached accents in the same band.
  type Band={top:number; bottom:number; weight:number};
  const bands:Band[]=[];
  for(let y=1;y<height;y++) {
    if(rows[y]<Math.ceil(width*.004)) continue;
    let band=bands[bands.length-1];
    if(!band || y-1-band.bottom>height*.045) {
      band={top:y-1,bottom:y,weight:0};
      bands.push(band);
    }
    band.bottom=y;
    band.weight+=rows[y];
  }
  const lower=bands.filter(b=>b.bottom>=height*.45).sort((a,b)=>b.weight-a.weight);
  const main=lower[0];
  if(!main || main.weight<width*height*.007 || (lower[1] && lower[1].weight>main.weight*.35)) return null;
  const {top,bottom}=main;
  const span=bottom-top+1;
  if(top<height*.36 || (top+bottom)/2<height*.49 || span<height*.055 || span>height*.47) return null;

  columns.fill(0);
  for(let y=top+1;y<=bottom;y++) {
    for(let x=1;x<width;x++) {
      const i=y*width+x;
      if(ink[i] && ink[i-1] && ink[i-width] && ink[i-width-1]) columns[x]++;
    }
  }
  let left=width,right=-1;
  for(let x=1;x<width;x++) {
    if(!columns[x]) continue;
    if(right>=0 && x-right>width*.18) return null; // separated alternatives
    left=Math.min(left,x-1);
    right=x;
  }
  const pad=Math.ceil(width*.016);
  if(right-left+1<width*.28 || left<pad || right+pad>=width || bottom+pad>=height) return null;
  return {x:left-pad,y:top-pad,width:right-left+1+2*pad,height:span+2*pad};
}
