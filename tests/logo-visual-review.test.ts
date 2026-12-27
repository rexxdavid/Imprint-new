import test from "node:test";
import assert from "node:assert/strict";
import {proofSize,sampleSize,reduceInk,similarProofs} from "../src/lib/identity-engine/logo-visual-review";

function panel(left:number,width=72,grey=32) {
  const data=new Uint8ClampedArray(sampleSize*sampleSize*4);
  for(let y=0;y<sampleSize;y++)for(let x=0;x<sampleSize;x++){
    const ink=x>=left && x<left+width && y>=20 && y<210;
    data.set(ink?[grey,grey,grey,255]:[244,240,231,255],(y*sampleSize+x)*4);
  }
  return data;
}

test("single-colour proof reduces the actual crop with partial coverage and leaves it unchanged",()=>{
  const source=panel(10),copy=source.slice();
  const proof=reduceInk(source);
  assert.ok(proof);
  assert.deepEqual(source,copy);
  assert.equal(proof.length,proofSize*proofSize*4);
  const at=(x:number)=>Array.from(proof.slice(4*(proofSize*8+x),4*(proofSize*8+x+1)));
  assert.deepEqual(at(0),[255,255,255,255]);
  assert.deepEqual(at(2),[128,128,128,255]);
  assert.deepEqual(at(3),[0,0,0,255]);
});

test("flag close overlaps with slightly different contours while ignoring absent or unrelated crops",()=>{
  const left=reduceInk(panel(10)),close=reduceInk(panel(14,74,60)),other=reduceInk(panel(148));
  assert.deepEqual(similarProofs([left,other,close]),[[0,2]]);
  assert.deepEqual(similarProofs([null,left,left]),[[1,2]]);
  assert.deepEqual(similarProofs([other,null,left]),[]);
});

test("abstain for clipped data, paper, transparent ink, noise or uniform black",()=>{
  assert.equal(reduceInk(new Uint8ClampedArray(100)),null);
  assert.equal(reduceInk(panel(8,130,186)),null);
  assert.equal(reduceInk(panel(8,1)),null);
  const rgba=panel(8);
  for(let i=3;i<rgba.length;i+=4)rgba[i]=0;
  assert.equal(reduceInk(rgba),null);
  rgba.fill(0);
  for(let i=3;i<rgba.length;i+=4)rgba[i]=255;
  assert.equal(reduceInk(rgba),null);
  const blank=new Uint8ClampedArray(proofSize*proofSize*4).fill(255);
  assert.deepEqual(similarProofs([blank,blank,blank]),[]);
});
