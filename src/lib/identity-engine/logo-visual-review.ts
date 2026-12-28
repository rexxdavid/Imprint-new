// A local, single-colour proof. The input is the selected artwork crop fitted
// into a square without changing its aspect ratio. Normalise paper before
// reducing so a reverse preview doesn't invert the page texture.
export const proofSize=64;
const sample=4;
export const sampleSize=proofSize*sample;

export function reduceInk(rgba:Uint8ClampedArray):Uint8ClampedArray|null{
  if(rgba.length!==sampleSize*sampleSize*4)return null;
  const output=new Uint8ClampedArray(proofSize*proofSize*4);
  let total=0;
  for(let y=0;y<proofSize;y++)for(let x=0;x<proofSize;x++){
    let coverage=0;
    for(let j=0;j<sample;j++)for(let i=0;i<sample;i++){
      const k=((y*sample+j)*sampleSize+x*sample+i)*4;
      if(rgba[k+3]>225 && rgba[k]+2*rgba[k+1]+rgba[k+2]<4*145)coverage++;
    }
    total+=coverage;
    const p=4*(y*proofSize+x);
    output[p]=output[p+1]=output[p+2]=255*(1-coverage/(sample*sample));
    output[p+3]=255;
  }
  // Avoid mistaking blank, tiny or solid areas for useful comparisons.
  const fraction=total/(sampleSize*sampleSize);
  return fraction<.008||fraction>.9?null:output;
}

// Fuzzy intersection over union of the dark ink. A prompt to look more
// closely, never a judgment about originality, legibility or brand fit.
export function similarProofs(proofs:readonly (Uint8ClampedArray|null)[]):[number,number][]{
  const pairs:[number,number][]=[];
  for(let i=0;i<proofs.length;i++)for(let j=i+1;j<proofs.length;j++){
    const a=proofs[i],b=proofs[j];
    if(!a||!b||a.length!==4*proofSize*proofSize||a.length!==b.length)continue;
    let common=0,union=0;
    for(let k=0;k<a.length;k+=4){
      const first=255-a[k],second=255-b[k];
      common+=Math.min(first,second);
      union+=Math.max(first,second);
    }
    if(union>0 && common/union>=.78)pairs.push([i,j]);
  }
  return pairs;
}

// A coarse, local description of the existing 64 px single-colour preview.
// It deliberately ignores letter identity, category, and the chosen logo form.
function wideInk(proof:Uint8ClampedArray|null){
  if(!proof || proof.length!==4*proofSize*proofSize)return null;
  const rows=new Float64Array(proofSize),columns=new Float64Array(proofSize);
  for(let p=0;p<proofSize*proofSize;p++){
    if(proof[4*p+3]!==255)return null;
    const ink=1-proof[4*p]/255;
    rows[Math.floor(p/proofSize)]+=ink;
    columns[p%proofSize]+=ink;
  }
  // Trim gutters and subpixel specks without hard-thresholding the ink itself.
  function bounds(a:Float64Array){
    let left=0,right=a.length;
    while(left<right&&a[left]<=.5)left++;
    while(left<right&&a[right-1]<=.5)right--;
    return {left,length:right-left};
  }
  const {left,length:w}=bounds(columns),{length:h}=bounds(rows);
  if(w<proofSize/2 || h<6 || w/h<2.5)return null;
  const quarters=[0,0,0,0];
  for(let x=0;x<w;x++)quarters[Math.floor(4*x/w)]+=columns[left+x];
  const sum=quarters.reduce((a,b)=>a+b,0),fill=sum/(w*h);
  if(fill<.35||fill>.8)return null;
  return {aspect:w/h,fill,weight:quarters.map(n=>n/sum)};
}

// An advisory about the whole set, independent of the pairwise overlap test.
// Similar proportions and weight can be intentional. Never rank or block.
export function similarWideTrio(proofs:readonly (Uint8ClampedArray|null)[]):boolean{
  if(proofs.length!==3)return false;
  const [a,b,c]=proofs.map(wideInk);
  if(!a||!b||!c)return false;
  for(const [x,y] of [[a,b],[a,c],[b,c]]){
    if(Math.max(x.aspect,y.aspect)>1.4*Math.min(x.aspect,y.aspect))return false;
    if(Math.abs(x.fill-y.fill)>.12)return false;
    // Total variation distance across the four equal-width bands.
    if(x.weight.reduce((d,n,i)=>d+Math.abs(n-y.weight[i]),0)/2>.15)return false;
  }
  return true;
}
