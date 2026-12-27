import {parseMarkArt,type MarkArt} from "./mark-art";

// Input is a user-selected detail, never a whole sheet or a guessed initial.
// Pixel coordinates stay in the crop's own space until the final fit.
type Slice={data:Uint8ClampedArray;width:number;height:number};
type Point={x:number;y:number};
type Shape={loops:Point[][];left:number;right:number;top:number;bottom:number;baseline:number;body:number;
  leading:number;trailing:number};
const sq=(n:number)=>n*n;
const distance=(a:Point,b:Point)=>sq(a.x-b.x)+sq(a.y-b.y);

function extract({data,width:w,height:h}:Slice):Shape|null{
  const size=w*h;
  if(!(data instanceof Uint8ClampedArray)||!Number.isInteger(w)||!Number.isInteger(h)||
    Math.min(w,h)<12||Math.max(w,h)>2048||size>2097152||data.length!==size*4)return null;
  const stride=w+2,mask=new Uint8Array(stride*(h+2)),hist=new Uint32Array(256);
  // Composite transparency over white. Ignore saturated annotations, and
  // separate the two tails of the actual paper/ink distribution.
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const p=4*(y*w+x),r=data[p],g=data[p+1],b=data[p+2];
    const v=Math.max(r,g,b)-Math.min(r,g,b)>68?255:
      Math.round(255-(255-(r*.299+g*.587+b*.114))*data[p+3]/255);
    mask[(y+1)*stride+x+1]=v;
    hist[v]++;
  }
  function quantile(f:number){
    let remaining=size*f;
    for(let i=0;i<256;i++)if((remaining-=hist[i])<=0)return i;
    return 255;
  }
  const dark=quantile(.015),paper=quantile(.94);
  if(dark>142||paper<170||paper-dark<90)return null;
  const threshold=(dark+paper)*.5;
  for(let y=1;y<=h;y++)for(let x=1;x<=w;x++){
    const p=y*stride+x;
    mask[p]=mask[p]<=threshold?1:0;
  }

  // Label four-connected ink. Remove speckles independently of the main
  // outline so a detached dot, acute or cedilla survives the cleanup.
  const queue=new Int32Array(size),offsets=[1,stride,-1,-stride];
  const minimum=Math.max(3,Math.round(size*.00016));
  let left=w,right=0,top=h,bottom=0,area=0,dust=0,parts=0;
  let largest=0,body=0,baseline=0;
  for(let start=stride;start<mask.length-stride;start++){
    if(mask[start]!==1)continue;
    mask[start]=2;
    queue[0]=start;
    let end=1,x0=w,x1=0,y0=h,y1=0;
    for(let head=0;head<end;head++){
      const p=queue[head],x=p%stride-1,y=Math.floor(p/stride)-1;
      x0=Math.min(x0,x);x1=Math.max(x1,x+1);y0=Math.min(y0,y);y1=Math.max(y1,y+1);
      for(const offset of offsets){
        const q=p+offset;
        if(mask[q]===1){mask[q]=2;queue[end++]=q;}
      }
    }
    if(end<minimum){
      dust+=end;
      if(dust>size*.015)return null;
      for(let j=0;j<end;j++)mask[queue[j]]=0;
      continue;
    }
    if(++parts>7)return null;
    area+=end;
    left=Math.min(left,x0);right=Math.max(right,x1);
    top=Math.min(top,y0);bottom=Math.max(bottom,y1);
    if(end>largest){largest=end;body=y1-y0;baseline=y1;}
  }
  const box=(right-left)*(bottom-top);
  if(area<size*.015||area>size*.91||dust>area*.08||area>=box*.995||largest<area*.34||
    body<5||Math.min(right-left,bottom-top)<3||right-left>4*(bottom-top))return null;

  // Each exposed pixel side contributes a directed edge with ink on its
  // right. At a diagonal contact turn right, keeping the contours separate.
  const edges=new Map<number,number>();
  const add=(p:number,d:number)=>edges.set(p,(edges.get(p)??0)|(1<<d));
  for(let y=top+1;y<=bottom;y++)for(let x=left+1;x<=right;x++){
    const p=y*stride+x;
    if(!mask[p])continue;
    if(!mask[p-stride])add(p,0);
    if(!mask[p+1])add(p+1,1);
    if(!mask[p+stride])add(p+stride+1,2);
    if(!mask[p-1])add(p+stride,3);
    if(edges.size>Math.min(32000,22*(w+h)))return null;
  }
  const loops:Point[][]=[];
  let holes=0;
  while(edges.size){
    const start=edges.keys().next().value!;
    let p=start,prior=-1,twiceArea=0;
    const points:Point[]=[];
    do{
      const directions=edges.get(p);
      if(!directions)return null;
      const d=[1,0,3,2].map(turn=>(prior+turn)%4).find(dir=>directions&(1<<dir));
      if(d===undefined)return null;
      const rest=directions&~(1<<d);
      if(rest)edges.set(p,rest);else edges.delete(p);
      const x=p%stride-1,y=Math.floor(p/stride)-1;
      if(d!==prior)points.push({x,y});
      twiceArea+=[-y,x,y,-x][d];
      p+=offsets[d];prior=d;
    }while(p!==start);
    if(Math.abs(twiceArea)<minimum*2){if(++holes>18)return null;continue;}
    if(points.length<4||loops.length>=12)return null;
    loops.push(points);
  }
  // A tall vertical stem needs more air than a tapered or open edge.
  // Measure the ink beside both edges in the body, excluding accents.
  const band=Math.max(1,Math.round(Math.min(body*.08,(right-left)/3)));
  let leading=0,trailing=0;
  for(let y=baseline-body+1;y<=baseline;y++)for(let j=0;j<band;j++){
    if(mask[y*stride+left+1+j])leading++;
    if(mask[y*stride+right-j])trailing++;
  }
  return loops.length?{loops,left,right,top,bottom,baseline,body,
    leading:leading/(body*band),trailing:trailing/(body*band)}:null;
}

// Split the ring at a distant point before simplifying. Always measure
// error to the finite chord, including its endpoints at sharp reversals.
function simplify(points:Point[],tolerance:number){
  const ring=[...points,points[0]],last=points.length;
  let split=1;
  for(let i=2;i<last;i++)if(distance(ring[0],ring[i])>distance(ring[0],ring[split]))split=i;
  const keep=new Set([0,split]),stack=[[0,split],[split,last]];
  while(stack.length){
    const [lo,hi]=stack.pop()!;
    const a=ring[lo],b=ring[hi],dx=b.x-a.x,dy=b.y-a.y,len=distance(a,b);
    let maximum=tolerance*tolerance,pivot=0;
    for(let i=lo+1;i<hi;i++){
      const v=ring[i],t=len?Math.min(1,Math.max(0,((v.x-a.x)*dx+(v.y-a.y)*dy)/len)):0;
      const error=sq(v.x-a.x-t*dx)+sq(v.y-a.y-t*dy);
      if(error>maximum){maximum=error;pivot=i;}
    }
    if(pivot){
      keep.add(pivot);
      if(keep.size>320)return [];
      stack.push([lo,pivot],[pivot,hi]);
    }
  }
  return keep.size<3?points:points.filter((_,i)=>keep.has(i));
}

function curve(points:Point[],scale:number,ox:number,oy:number,precision:number){
  const n=points.length;
  if(n<3)return "";
  const at=(i:number)=>points[(i+n)%n];
  const pair=(v:Point)=>+(v.x*scale+ox).toFixed(precision)+" "+ +(v.y*scale+oy).toFixed(precision);
  const middle=(a:Point,b:Point)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
  const smooth=points.map((v,i)=>{
    const a=at(i-1),b=at(i+1);
    const cosine=((v.x-a.x)*(b.x-v.x)+(v.y-a.y)*(b.y-v.y))/Math.sqrt(distance(v,a)*distance(v,b));
    // Preserve corners and long angled strokes. Short gradual turns are
    // quadratic splines with common tangents at their shared midpoints.
    return n>4&&cosine>.48&&(cosine>.92||Math.min(distance(a,v),distance(b,v))<sq(13/scale));
  });
  let path="M"+pair(smooth[0]?middle(at(-1),at(0)):at(0));
  for(let i=0;i<n;i++){
    if(smooth[i])path+="Q"+pair(at(i))+" "+pair(middle(at(i),at(i+1)));
    else{
      if(i)path+="L"+pair(at(i));
      if(smooth[(i+1)%n])path+="L"+pair(middle(at(i),at(i+1)));
    }
  }
  return path+"Z";
}

/** Trace 1–3 actual slices. Scale the dominant bodies to the same height,
 * align their baselines and reserve the full bounds of detached accents. */
export function traceParts(parts:Slice[]):MarkArt|null{
  if(!Array.isArray(parts)||!parts.length||parts.length>3)return null;
  const shapes:Shape[]=[];
  for(const part of parts){
    const shape=part&&extract(part);
    if(!shape)return null;
    shapes.push(shape);
  }
  const top=Math.min(...shapes.map(s=>(s.top-s.baseline)/s.body));
  const bottom=Math.max(...shapes.map(s=>(s.bottom-s.baseline)/s.body));
  let width=0;
  const origins=shapes.map((s,i)=>{
    if(i)width+=.03+.023*(shapes[i-1].trailing+s.leading);
    const start=width;
    width+=(s.right-s.left)/s.body;
    return start;
  });
  const size=88/Math.max(width,bottom-top);
  // The parser caps all paths together at 2,200 characters. Retry with
  // bounded geometric simplification, never omit a counter or an accent.
  for(const quality of [1,1.35,1.75]){
    const paths:string[]=[];
    for(const [i,s] of shapes.entries()){
      const scale=size/s.body,ox=50+size*(origins[i]-width/2)-scale*s.left;
      const oy=50-size*(top+bottom)/2-scale*s.baseline;
      let path="";
      for(const loop of s.loops){
        const reduced=simplify(loop,Math.max(1.12,s.body*.004,.25/scale)*quality);
        const contour=curve(reduced,scale,ox,oy,quality===1?2:1);
        if(!contour){path="";break;}
        path+=contour;
      }
      paths.push(path);
    }
    if(paths.some(p=>!p)||paths.join("").length>2200)continue;
    try{return parseMarkArt({paths});}catch{return null;}
  }
  return null;
}

export function traceMark(data:Uint8ClampedArray,width:number,height:number):MarkArt|null{
  return traceParts([{data,width,height}]);
}
