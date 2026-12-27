// Trace only enclosed negative space. Paper connected to any edge is outside
// the letter. An open notch must never turn into an invented closed counter.
export function isolateOpenings({data,width:w,height:h}:{
  data:Uint8ClampedArray;width:number;height:number
}){
  if(!Number.isInteger(w)||!Number.isInteger(h)||Math.min(w,h)<12||w*h>2097152||data.length!==4*w*h)return null;
  const white=new Uint8Array(w*h);
  for(let i=0;i<white.length;i++){
    const k=i*4;
    white[i]=Number(data[k+3]<128 || data[k]+2*data[k+1]+data[k+2]>580);
  }
  const queue=new Int32Array(w*h);
  let count=0;
  function take(i:number){
    if(white[i]){white[i]=0;queue[count++]=i;}
  }
  for(let i=0;i<w;i++){take(i);take(w*(h-1)+i);}
  for(let i=0;i<h;i++){take(i*w);take(i*w+w-1);}
  for(let i=0;i<count;i++){
    const at=queue[i];
    if(at%w)take(at-1);
    if(at%w!==w-1)take(at+1);
    if(at>=w)take(at-w);
    if(at<w*(h-1))take(at+w);
  }
  const result=new Uint8ClampedArray(w*h*4).fill(255);
  let enclosed=0;
  for(let i=0;i<white.length;i++)if(white[i]){
    result[4*i]=result[4*i+1]=result[4*i+2]=0;
    enclosed++;
  }
  return enclosed>=w*h*.025?{data:result,width:w,height:h}:null;
}
