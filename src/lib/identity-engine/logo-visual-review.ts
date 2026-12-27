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
