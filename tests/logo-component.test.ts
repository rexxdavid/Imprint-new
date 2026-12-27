import test from "node:test";
import assert from "node:assert/strict";
import {componentFrame} from "../src/lib/identity-engine/logo-component";
import {traceParts} from "../src/lib/identity-engine/mark-trace";

function sheet(ink:(x:number,y:number)=>boolean,width=192,height=192){
  const data=new Uint8ClampedArray(4*width*height).fill(255);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(ink(x,y))data.set([15,15,15,255],4*(y*width+x));
  return {data,width,height};
}
const ring=(x:number,y:number)=>x*x+y*y<37*37&&x*x+y*y>17*17;
const whole={x:0,y:0,width:192,height:192};

test("icon frame finds the original ring above lettering and keeps its counter",()=>{
  const ink=(x:number,y:number)=>ring(x-96,y-68)||(x>13&&x<178&&y>119&&y<149);
  const frame=componentFrame(sheet(ink))!;
  const box=frame.suggestion!;
  assert.ok(box.y<32 && box.y+box.height>104 && box.y+box.height<=119);
  assert.equal(frame.inspect(box),"ok");
  const art=traceParts([sheet((x,y)=>ink(x+box.x,y+box.y),box.width,box.height)]);
  assert.equal(art?.paths[0].match(/M/g)?.length,2);
  assert.equal(frame.inspect(whole),"whole");
  assert.equal(frame.inspect({x:6,y:9,width:176,height:150}),"whole");
  assert.equal(frame.inspect({...box,width:35}),"cut");
  assert.equal(frame.inspect({...box,x:-1}),"bounds");
  assert.equal(frame.inspect({...box,x:4.5}),"bounds");
  assert.equal(frame.inspect({x:0,y:0,width:25,height:25}),"empty");
});

test("left and right lockups preserve the symbol independently of the name",()=>{
  for(const side of [false,true]){
    const ink=(x:number,y:number)=>ring(x-48,y-96)||(x>101&&x<178&&y>85&&y<109);
    const frame=componentFrame(sheet((x,y)=>ink(side?191-x:x,y)))!;
    const box=frame.suggestion!;
    assert.equal(frame.inspect(box),"ok");
    assert.ok(side?box.x>=91:box.x+box.width<=101);
  }
});

test("only symbol presentations may reuse all the ink, even when trimmed",()=>{
  const source=sheet((x,y)=>ring(x-96,y-96));
  const plain=componentFrame(source)!;
  assert.equal(plain.suggestion,null);
  const alone=componentFrame(source,true)!;
  assert.equal(alone.inspect(whole),"ok");
  assert.equal(plain.inspect(alone.suggestion!),"whole");
  assert.equal(componentFrame(sheet(()=>false)),null);
  assert.equal(componentFrame(sheet(()=>true)),null);
  assert.equal(componentFrame({...source,height:8192}),null);
  assert.equal(componentFrame({...source,data:new Uint8ClampedArray(3)}),null);
});

test("a raised initial can overlap the symbol vertically without crossing its frame",()=>{
  const source=sheet((x,y)=>ring(x-96,y-68)||(x>14&&x<50&&y>96&&y<152)||(x>40&&x<180&&y>114&&y<152));
  const frame=componentFrame(source)!;
  const box=frame.suggestion!;
  assert.ok(box.x>=50&&box.y<32&&box.y+box.height>=105&&box.y+box.height<=114);
  assert.equal(frame.inspect(box),"ok");
});
