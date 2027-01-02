import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import {traceLogo} from "../src/lib/identity-engine/production-trace";

function mask(width:number,height:number,alpha:(x:number,y:number)=>number){
  const data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)data[4*(y*width+x)+3]=alpha(x,y);
  return {width,height,data};
}

test("reconstructs straight sides without a slant, preserving the source and the crop",()=>{
  const input=mask(40,20,(x,y)=>x<32&&y>=4?255:0);
  const saved=input.data.slice();
  const result=traceLogo(input);
  assert.deepEqual(result,{width:40,height:20,paths:["M 0 4 L 32 4 L 32 20 L 0 20 Z"]});
  assert.deepEqual(input.data,saved);
  assert.deepEqual(traceLogo(input),result);
});

test("keeps counters, islands, detached accents and tiny details through SVG rendering",async()=>{
  const input=mask(120,96,(x,y)=>{
    const radius=Math.hypot(x-48,y-48);
    const coverage=Math.max(Math.min(38.5-radius,radius-18.5),8.5-radius);
    return (x>=104&&x<=108&&y>=10&&y<=15)||(x===113&&y===64)?255:Math.max(0,Math.min(255,coverage*255));
  });
  const {width,height,paths}=traceLogo(input);
  assert.equal(paths.length,1);
  assert.equal(paths[0].match(/M/g)?.length,5);
  assert.equal(paths[0].match(/Z/g)?.length,5);
  assert.match(paths[0],/Q/);
  assert.match(paths[0],/^[MLQZ0-9. ]+$/);
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+
    '"><path fill-rule="evenodd" d="'+paths[0]+'"/></svg>';
  const data=await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer();
  const alpha=(x:number,y:number)=>data[4*(y*width+x)+3];
  assert.equal(alpha(20,48),255);
  assert.equal(alpha(35,48),0);
  assert.equal(alpha(48,48),255);
  assert.equal(alpha(106,12),255);
  assert.ok(alpha(113,64)>0);
  let error=0,ink=0;
  for(let i=3;i<data.length;i+=4){
    error+=Math.abs(data[i]-input.data[i]);
    ink+=input.data[i];
  }
  assert.ok(error/ink<.05);
});

test("retains the two edges of a detached single-pixel hairline",()=>{
  for(const vertical of [false,true]){
    const {paths}=traceLogo(mask(80,20,(x,y)=>(vertical?x===30:y===10)?255:0));
    const coords=paths[0].match(/[0-9.]+/g)!.map(Number);
    const cross=coords.filter((_,i)=>i%2===(vertical?0:1));
    assert.equal(Math.max(...cross)-Math.min(...cross),1);
    assert.ok(cross.filter(v=>v===Math.max(...cross)).length>=2);
    assert.ok(cross.filter(v=>v===Math.min(...cross)).length>=2);
  }
});

test("diagonal contact does not merge disjoint ink outlines",()=>{
  const {paths}=traceLogo(mask(12,12,(x,y)=>(x<6)===(y<6)?255:0));
  assert.equal(paths[0].match(/M/g)?.length,2);
  assert.equal(paths[0].match(/Z/g)?.length,2);
});

test("invalid sheets, missing contrast and excessive noise stop reconstruction",()=>{
  for(const opacity of [0,100,255]){
    assert.throws(()=>traceLogo(mask(64,64,()=>opacity)),/missing_logo_outline/);
  }
  const valid=mask(16,16,x=>x<8?255:0);
  for(const width of [0,1,1.5,20,2049,NaN]){
    assert.throws(()=>traceLogo({...valid,width}),/invalid_logo_mask/);
  }
  assert.throws(()=>traceLogo(mask(64,64,(x,y)=>(x+y)%2?255:0)),/logo_outline_too_complex/);
});
