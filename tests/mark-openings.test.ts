import assert from "node:assert/strict";
import test from "node:test";
import {isolateOpenings} from "../src/lib/identity-engine/mark-openings";
import {traceParts} from "../src/lib/identity-engine/mark-trace";

test("trace real counters in order, refusing an open gap",()=>{
  function sample(radius:number,open=false){
    const data=new Uint8ClampedArray(64*64*4).fill(255);
    for(let y=5;y<59;y++)for(let x=4;x<60;x++){
      if(Math.abs(x-32)<radius*(1-y/155)&&y>12&&(y<52||open))continue;
      const k=4*(64*y+x);
      data.fill(0,k,k+3);
    }
    return isolateOpenings({data,width:64,height:64});
  }
  assert.equal(sample(10,true),null);
  const a=sample(10),b=sample(20);
  assert.ok(a&&b);
  assert.ok(a.data.filter(x=>x===0).length<b.data.filter(x=>x===0).length);
  assert.equal(traceParts([a,b])?.paths.length,2);
});
