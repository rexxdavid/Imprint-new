import assert from "node:assert/strict";
import test from "node:test";
import {productionLayouts} from "../src/lib/identity-engine/production-layouts";
import {proofSvg} from "../src/lib/identity-engine/production-formats";

const logo={width:300,height:72,paths:["M0 0L300 0Q300 72 210 72L0 72Z M8 8V20H20V8Z"]};
const mark={width:100,height:80,paths:["M0 0H100V80H0Z M10 10 90 10 90 70 10 70Z","M35 24C35 70 65 70 65 24Z"]};
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<.0001);
test("no additional symbol means no invented lockups",()=>{
  assert.deepEqual(productionLayouts(logo),[]);
});

test("horizontal and stacked variants preserve both drawings, counters and placement",()=>{
  const saved=structuredClone({logo,mark});
  const layouts=productionLayouts(logo,mark);
  assert.deepEqual(layouts.map(v=>v.id),["horizontal","stacked"]);
  assert.deepEqual({logo,mark},saved);
  for(const layout of layouts){
    const {logo:l,mark:m,shape}=layout;
    assert.equal(shape.paths.length,3);
    assert.equal(shape.paths[0].match(/M/g)?.length,2);
    assert.equal(shape.paths[2].match(/M/g)?.length,2);
    assert.match(shape.paths[1],/C/);
    assert.match(shape.paths[2],/Q/);
    assert.doesNotMatch(shape.paths.join(""),/[HV]/);
    const first=shape.paths[0].match(/[0-9.]+/g)!.map(Number);
    close(first[0],m.x);close(first[1],m.y);
    close(first[2],m.x+mark.width*m.scale);close(first[5],m.y+mark.height*m.scale);
    const last=shape.paths[2].match(/[0-9.]+/g)!.map(Number);
    close(last[0],l.x);close(last[1],l.y);close(last[2],l.x+logo.width*l.scale);
    if(layout.id==="stacked"){
      assert.ok(m.y+mark.height*m.scale<l.y);
      close(m.x+mark.width*m.scale/2,l.x+logo.width*l.scale/2);
    }else{
      assert.ok(m.x+mark.width*m.scale<l.x);
      close(m.y+mark.height*m.scale/2,l.y+logo.height*l.scale/2);
    }
    assert.equal(proofSvg(shape,"#123456").match(/fill-rule="evenodd"/g)?.length,3);
  }
});

test("composite boards scale uniformly to export bounds and reject unsafe input",()=>{
  const huge={width:4096,height:4096,paths:["M0 0H4096V4096H0Z"]};
  for(const {shape,logo:l} of productionLayouts(huge,mark)){
    assert.equal(Math.max(shape.width,shape.height),4096);
    assert.ok(l.scale>0&&l.scale<1);
    assert.ok(l.x+4096*l.scale<=shape.width+1e-8);
    assert.ok(l.y+4096*l.scale<=shape.height+1e-8);
  }
  assert.throws(()=>productionLayouts(logo,{...mark,paths:["M0 0H110V8Z"]}));
  assert.throws(()=>productionLayouts({...logo,paths:['M0 0L30 15Z"/><image href="']},mark));
});
