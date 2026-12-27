// Local reconstruction of a single ink mask. Coordinates are in the original
// crop's pixel space. Close all contours in one even-odd path so that counters,
// islands inside counters, and detached details survive every format.
export type VectorShape={width:number;height:number;paths:string[]};
type Point={x:number;y:number};
type Mask=Pick<ImageData,"data"|"width"|"height">;
const threshold=127.5;
const sq=(v:number)=>v*v;
const distance=(a:Point,b:Point)=>sq(b.x-a.x)+sq(b.y-a.y);
const pair=(p:Point)=>Math.round(100*p.x)/100+" "+Math.round(100*p.y)/100;

// Sampling at pixel centres bevels an otherwise sharp right angle by half a
// pixel. Restore an axis intersection only when both sides have a straight
// run. A staircase on a diagonal must not be promoted to dozens of corners.
function corners(points:Point[]):Point[]{
  const n=points.length;
  if(n<12)return points;
  const at=(i:number)=>points[(i+n)%n];
  const result:Point[]=[];
  let wrapped=false;
  for(let i=0;i<n;i++){
    const p=at(i),q=at(i+1);
    if(Math.abs(q.x-p.x)===.5&&Math.abs(q.y-p.y)===.5){
      const a=at(i-2),b=at(i-1),c=at(i+2),d=at(i+3);
      if(a.x===p.x&&b.x===p.x&&q.y===c.y&&q.y===d.y&&
        q.y-p.y===(p.y-a.y)/4&&q.x-p.x===(d.x-q.x)/4){
        result.push({x:p.x,y:q.y});
        wrapped=i===n-1;
        i++;
        continue;
      }
      if(a.y===p.y&&b.y===p.y&&q.x===c.x&&q.x===d.x&&
        q.x-p.x===(p.x-a.x)/4&&q.y-p.y===(d.y-q.y)/4){
        result.push({x:q.x,y:p.y});
        wrapped=i===n-1;
        i++;
        continue;
      }
    }
    result.push(p);
  }
  // If the final edge of the ring was a corner the first point was consumed.
  if(wrapped)result.shift();
  return result;
}

function fit(loop:Point[],width:number,height:number,tolerance:number,emit:(s:string)=>void){
  const n=loop.length;
  const lengths=new Float64Array(n+1);
  let opposite=1;
  loop.push(loop[0]);
  for(let i=1;i<=n;i++){
    lengths[i]=lengths[i-1]+Math.sqrt(distance(loop[i],loop[i-1]));
    if(distance(loop[0],loop[i])>distance(loop[0],loop[opposite]))opposite=i;
  }
  // Preserve the vertices of even the smallest accent. Larger contours use
  // adaptive subdivision, first trying a line, then a fitted quadratic.
  emit("M "+pair(loop[0]));
  if(n<=8){
    for(let i=1;i<n;i++)emit("L "+pair(loop[i]));
    emit("Z");
    return;
  }
  // A detached hairline can be narrower than the normal fit tolerance.
  // Measure thickness perpendicular to its longest chord and tighten the
  // bound so the two sides cannot both reduce to that same straight line.
  const start=loop[0],end=loop[opposite],axis=Math.sqrt(distance(start,end));
  let thickness=0;
  for(const p of loop){
    const cross=(p.x-start.x)*(end.y-start.y)-(p.y-start.y)*(end.x-start.x);
    thickness=Math.max(thickness,Math.abs(cross)/axis);
  }
  if(!thickness)throw Error("invalid_logo_outline");
  tolerance=Math.min(tolerance,thickness*.2);
  const stack=[[opposite,n],[0,opposite]];
  while(stack.length){
    const [lo,hi]=stack.pop()!;
    const a=loop[lo],b=loop[hi],dx=b.x-a.x,dy=b.y-a.y;
    const len2=distance(a,b),span=lengths[hi]-lengths[lo];
    let lineError=0,pivot=lo,weight=0,cx=0,cy=0;
    for(let i=lo+1;i<hi;i++){
      const v=loop[i];
      const along=len2?Math.max(0,Math.min(1,((v.x-a.x)*dx+(v.y-a.y)*dy)/len2)):0;
      const err=sq(v.x-a.x-dx*along)+sq(v.y-a.y-dy*along);
      if(err>lineError){lineError=err;pivot=i;}
      // Least squares with fixed endpoints and arc-length parameterisation.
      const t=(lengths[i]-lengths[lo])/span,u=1-t,w=2*u*t;
      cx+=w*(v.x-u*u*a.x-t*t*b.x);
      cy+=w*(v.y-u*u*a.y-t*t*b.y);
      weight+=w*w;
    }
    if(lineError<=sq(tolerance)){
      if(hi!==n)emit("L "+pair(b));
      continue;
    }
    const c={x:Math.max(0,Math.min(width,cx/weight)),y:Math.max(0,Math.min(height,cy/weight))};
    // Keep joins and cusps sharp. An accepted curve must follow each measured
    // crossing in order, including reversals, never only the endpoints.
    if(span<=1.5*Math.sqrt(len2) && hi-lo>=4){
      let error=0;
      for(let i=lo+1;i<hi;i++){
        const v=loop[i],t=(lengths[i]-lengths[lo])/span,u=1-t,w=2*u*t;
        const e=sq(v.x-u*u*a.x-w*c.x-t*t*b.x)+sq(v.y-u*u*a.y-w*c.y-t*t*b.y);
        if(e>error)error=e;
        if(error>sq(tolerance))break;
      }
      if(error<=sq(tolerance)){
        emit("Q "+pair(c)+" "+pair(b));
        continue;
      }
    }
    // Bound worst-case work on adversarial zigzags and very long thin shapes.
    if(Math.min(hi-pivot,pivot-lo)<(hi-lo)/8)pivot=(hi+lo)>>1;
    stack.push([pivot,hi],[lo,pivot]);
  }
  emit("Z");
}

export function traceLogo({data,width,height}:Mask):VectorShape {
  if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||Math.min(width,height)<2||
     Math.max(width,height)>2048||!(data instanceof Uint8ClampedArray)||data.length!==4*width*height)
    throw Error("invalid_logo_mask");
  const stride=width+2;
  // Transparent exterior closes a stroke right against any of the four edges.
  const alpha=new Uint8Array(stride*(height+2));
  let ink=0,dark=0,soft=0;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const a=data[(y*width+x)*4+3];
    alpha[(y+1)*stride+x+1]=a;
    if(a>threshold)ink++;
    if(a>=192)dark++;
    if(a>16&&a<239)soft++;
  }
  if(!dark||!ink||ink===width*height)throw Error("missing_logo_outline");

  // Marching squares. Each horizontal/vertical crossing has a single stable
  // key. At a diagonal contact, join the crossings around each ink corner
  // separately so that two touching letters do not become a single outline.
  const next=new Map<number,number>();
  for(let y=0;y<=height;y++)for(let x=0;x<=width;x++){
    const p=y*stride+x;
    const a=alpha[p]>threshold,b=alpha[p+1]>threshold;
    const c=alpha[p+stride+1]>threshold,d=alpha[p+stride]>threshold;
    if(a===b&&b===c&&c===d)continue;
    const top=2*p,right=top+3,bottom=top+2*stride,left=top+1;
    if(a&&!b)next.set(top,!d?left:!c?bottom:right);
    if(b&&!c)next.set(right,!a?top:!d?left:bottom);
    if(c&&!d)next.set(bottom,!b?right:!a?top:left);
    if(d&&!a)next.set(left,!c?bottom:!b?right:top);
    if(next.size>160000)throw Error("logo_outline_too_complex");
  }
  const crossing=(edge:number):Point=>{
    const p=edge>>1,vertical=edge&1;
    const first=alpha[p],last=alpha[p+(vertical?stride:1)];
    // Keep a minimum separation at near-threshold diagonal contacts even
    // after rounding to hundredths of a pixel for SVG, EPS and PDF.
    const t=Math.min(.99,Math.max(.01,(threshold-first)/(last-first)));
    return {x:p%stride-.5+(vertical?0:t),y:Math.floor(p/stride)-.5+(vertical?t:0)};
  };
  const tolerance=soft>next.size*.1 ? .34 : .58;
  const commands:string[]=[];
  let characters=0,contours=0,tiny=0;
  function emit(s:string){
    characters+=s.length+1;
    if(commands.length>=58000||characters>990000)throw Error("logo_outline_too_complex");
    commands.push(s);
  }
  for(const start of next.keys()){
    const loop:Point[]=[];
    let edge=start;
    do{
      const successor=next.get(edge);
      if(successor===undefined)throw Error("open_logo_outline");
      next.delete(edge);
      loop.push(crossing(edge));
      edge=successor;
    }while(edge!==start);
    if(loop.length<4)throw Error("invalid_logo_outline");
    if(++contours>1024||(loop.length<=8&&++tiny>128))throw Error("logo_outline_too_complex");
    fit(corners(loop),width,height,tolerance,emit);
  }
  if(!commands.length)throw Error("missing_logo_outline");
  return {width,height,paths:[commands.join(" ")]};
}
