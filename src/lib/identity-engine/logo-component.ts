import type {LogoCrop} from "./logo-crop";

// Frame suggestions only. A white gutter can separate a picture from its
// lettering, but cannot tell us which part the client wants to use.
type Raster={data:Uint8ClampedArray;width:number;height:number};

export function componentFrame({data,width:w,height:h}:Raster,standalone=false){
  if(!Number.isInteger(w)||!Number.isInteger(h)||Math.min(w,h)<12||
     Math.max(w,h)>2048||w*h>2097152||data.length!==4*w*h)return null;

  const rows=new Uint32Array(h),cols=new Uint32Array(w),mask=new Uint8Array(w*h);
  let total=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x,p=4*i;
    if((765-data[p]-data[p+1]-data[p+2])*data[p+3]<255*3*85)continue;
    rows[y]++;cols[x]++;mask[i]=1;total++;
  }
  if(total<36||total>h*w*.92)return null;

  function inspect(b:LogoCrop){
    if(![b.x,b.y,b.width,b.height].every(Number.isInteger)||b.x<0||b.y<0||
      b.width<12||b.height<12||b.x+b.width>w||b.y+b.height>h)return "bounds";
    let count=0;
    const right=b.x+b.width,bottom=b.y+b.height;
    for(let y=b.y;y<bottom;y++)for(let x=b.x;x<right;x++){
      const i=y*w+x;
      if(!mask[i])continue;
      count++;
      if((x===b.x&&x>0&&mask[i-1])||(x===right-1&&right<w&&mask[i+1])||
        (y===b.y&&y>0&&mask[i-w])||(y===bottom-1&&bottom<h&&mask[i+w]))return "cut";
    }
    if(count<24)return "empty";
    // Dropping outer paper is not extracting a symbol. Only a standalone
    // mark may deliberately be reused in its entirety.
    if(!standalone&&total-count<Math.max(18,total*.015))return "whole";
    return "ok";
  }
  const full={x:0,y:0,width:w,height:h};
  function trim(box:LogoCrop){
    let left=w,top=h,right=0,bottom=0;
    for(let y=box.y;y<box.y+box.height;y++)for(let x=box.x;x<box.x+box.width;x++){
      if(!mask[y*w+x])continue;
      left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x+1);bottom=Math.max(bottom,y+1);
    }
    const pad=Math.ceil(Math.max(right-left,bottom-top)*.055);
    const x=Math.max(left-pad,box.x),y=Math.max(top-pad,box.y);
    return {x,y,width:Math.min(right+pad,box.x+box.width)-x,height:Math.min(bottom+pad,box.y+box.height)-y};
  }
  if(standalone){
    const all=trim(full);
    return {suggestion:inspect(all)==="ok"?all:full,inspect};
  }
  const splits:{axis:"x"|"y";at:number;gap:number}[]=[];
  function gutters(axis:"x"|"y",sums:Uint32Array){
    let last=-1;
    for(let n=0;n<sums.length;n++){
      if(!sums[n])continue;
      const gap=n-last-1;
      if(last>=0&&gap>=Math.max(2,sums.length*.008))
        splits.push({axis,at:n-Math.floor(gap/2),gap:gap/sums.length});
      last=n;
    }
  }
  gutters("x",cols);gutters("y",rows);
  let suggestion:LogoCrop|null=null,best=0;
  // Bound work on text-heavy or noisy images. Examine both sides of the
  // widest gaps so horizontal, stacked and right-aligned artwork can work.
  for(const {axis,at,gap} of splits.sort((a,b)=>b.gap-a.gap).slice(0,4)){
    const pieces=axis==="x"?[{...full,width:at},{...full,x:at,width:w-at}]:
      [{...full,height:at},{...full,y:at,height:h-at}];
    for(const piece of pieces){
      const crop=trim(piece);
      const score=Math.min(crop.width,crop.height)**2/Math.max(crop.width,crop.height)*(1+gap);
      if(score>best&&inspect(crop)==="ok"){best=score;suggestion=crop;}
    }
  }
  // A tall initial can rise beside a symbol's tail. In that case there
  // may be no clear line across the full design. Test a tight rectangle
  // around a prominent, compact ink shape, preserving its interior gaps.
  const seen=new Uint8Array(w*h),queue=new Int32Array(w*h);
  let prominence=0,body:LogoCrop|undefined;
  for(let start=0;start<mask.length;start++){
    if(!mask[start]||seen[start])continue;
    seen[start]=1;queue[0]=start;
    let end=1,left=w,right=0,top=h,bottom=0;
    const visit=(i:number)=>{
      if(mask[i]&&!seen[i]){seen[i]=1;queue[end++]=i;}
    };
    for(let head=0;head<end;head++){
      const i=queue[head],x=i%w,y=Math.floor(i/w);
      left=Math.min(left,x);right=Math.max(right,x+1);
      top=Math.min(top,y);bottom=Math.max(bottom,y+1);
      if(x>0)visit(i-1);
      if(x+1<w)visit(i+1);
      if(y>0)visit(i-w);
      if(y+1<h)visit(i+w);
    }
    const score=end*Math.min(right-left,bottom-top)/Math.max(right-left,bottom-top);
    if(end>=total*.15&&score>prominence){
      prominence=score;body={x:left,y:top,width:right-left,height:bottom-top};
    }
  }
  if(body){
    const size=Math.min(body.width,body.height),span=Math.max(body.width,body.height);
    if(size*size/span>best*1.12){
      for(const pad of [Math.ceil(span*.05),Math.ceil(span*.02),1]){
        const x=Math.max(0,body.x-pad),y=Math.max(0,body.y-pad);
        const candidate={x,y,width:Math.min(w,body.x+body.width+pad)-x,
          height:Math.min(h,body.y+body.height+pad)-y};
        if(inspect(candidate)==="ok"){suggestion=candidate;break;}
      }
    }
  }
  return {suggestion,inspect};
}
