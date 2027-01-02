import assert from "node:assert/strict";
import test from "node:test";
import {findLogoCrop} from "../src/lib/identity-engine/logo-crop";

const side=300;
function sheet() {
  const data=new Uint8ClampedArray(side*side*4);
  function box(x:number,y:number,w:number,h:number,grey=23) {
    for(let j=y;j<y+h;j++) for(let i=x;i<x+w;i++) {
      data.set([grey,grey,grey,255],(j*side+i)*4);
    }
  }
  for(let y=0;y<side;y++) for(let x=0;x<side;x++) {
    data.set([247,238,225,255],(y*side+x)*4);
  }
  function word(x:number,y:number,count:number) {
    for(let i=0;i<count;i++) {
      box(x+i*16,y,6,30);
      box(x+i*16,y,13,5);
      box(x+i*16,y+13,10,4);
    }
  }
  return {data,box,word,crop:()=>findLogoCrop(data,side,side)};
}

test("isolates a lower wordmark on a noisy gridded sheet and leaves the master untouched",()=>{
  const {data,box,word,crop}=sheet();
  for(let i=0;i<side;i+=12) {box(i,0,1,side,202);box(0,i,side,1,202);}
  for(let i=0;i<1250;i++) box((i*43)%side,(i*97)%side,1,1);
  word(12,24,17); // heavy upper trials
  box(89,96,125,7,112); // note
  box(15,144,235,9,154); // graphite
  word(40,172,14);
  box(252,243,24,18); // tiny reduction
  const original=data.slice();
  assert.deepEqual(crop(),{x:35,y:167,width:231,height:40});
  assert.deepEqual(data,original);
});

test("keeps both lines of a stacked name, a detached dot and a tall symbol",()=>{
  const {box,word,crop}=sheet();
  word(100,136,9);
  word(96,177,11);
  box(137,124,6,5);
  box(45,130,34,55);
  assert.deepEqual(crop(),{x:40,y:119,width:234,height:93});
});

test("abstains for two competing bands, widely separated alternatives and no clear gap",()=>{
  const bands=sheet();
  bands.word(32,151,14);bands.word(64,220,10);
  assert.equal(bands.crop(),null);
  const pair=sheet();
  pair.word(24,163,5);pair.word(190,163,5);
  assert.equal(pair.crop(),null);
  const joined=sheet();
  joined.word(38,155,14);joined.box(60,85,36,64);
  assert.equal(joined.crop(),null);
});

test("abstains for empty, undersized, framed, dark or clipped art",()=>{
  const page=sheet();
  assert.equal(page.crop(),null);
  page.box(99,203,18,18);
  assert.equal(page.crop(),null);
  page.word(50,151,14);page.box(0,0,side,1);
  assert.equal(page.crop(),null);
  page.box(0,0,side,side);
  assert.equal(page.crop(),null);
  for(const [x,y] of [[0,153],[79,160],[48,270]]) {
    const clipped=sheet();
    clipped.word(x,y,14);
    assert.equal(clipped.crop(),null);
  }
});

test("rejects malformed buffers, dimensions and transparent pixels",()=>{
  const {data}=sheet();
  for(const [w,h] of [[0,0],[NaN,side],[side,Infinity],[-side,-side],[450,200],[299.5,side]]) {
    assert.equal(findLogoCrop(data,w,h),null);
  }
  assert.equal(findLogoCrop(data.subarray(1),side,side),null);
  assert.equal(findLogoCrop(new Uint8ClampedArray(data.length),side,side),null);
});
