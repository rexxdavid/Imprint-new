import test from "node:test";
import assert from "node:assert/strict";
import {logoInkMask} from "../src/lib/identity-engine/logo-ink-mask";

function samples(values:number[][],width:number){
  const data=new Uint8ClampedArray(values.flatMap(([gray,alpha=255])=>[gray,gray,gray,alpha]));
  const box=logoInkMask({width,height:values.length/width,data});
  return {box,alpha:Array.from(data).filter((_,i)=>i%4===3)};
}

test("ink recolouring retains counters, detached strokes and anti-aliasing",()=>{
  const {box,alpha}=samples([
    [255],[255],[255],[0],[255],
    [255],[255],[255],[255],[255],
    [255],[0],[0],[0],[255],
    [255],[128],[255],[0],[255],
    [255],[0],[0],[0],[255]
  ],5);
  assert.deepEqual(box,{x:1,y:0,width:3,height:5});
  assert.deepEqual(alpha,[0,0,0,255,0, 0,0,0,0,0, 0,255,255,255,0, 0,127,0,255,0, 0,255,255,255,0]);
});

test("existing transparency is retained and dark ink is fully saturated",()=>{
  assert.deepEqual(samples([[0,0],[16,64],[16],[16,118],[255]],5).alpha,[0,64,255,118,0]);
  assert.deepEqual(samples([[8],[128],[248],[128,128]],4).alpha,[255,128,0,64]);
});

test("empty images, solid sheets and oversized masks are rejected",()=>{
  for(const value of [0,150,255])assert.throws(()=>samples([[value]],1),/missing_monochrome_ink/);
  assert.throws(()=>samples([[0,0],[255,0]],2),/missing_monochrome_ink/);
  assert.throws(()=>samples([[0],[255]],1.5),/invalid_ink_size/);
  assert.throws(()=>samples(Array.from({length:2049},()=>[0]),2049),/invalid_ink_size/);
});
