import test from "node:test";
import assert from "node:assert/strict";
import {makeVoiceGate} from "../components/ava-audio";

function replay(seconds:number,sample:(t:number)=>number) {
  let gate=makeVoiceGate();
  const stops:number[]=[];
  for(let i=0;i<seconds*100;i++){
    const bytes=new Uint8Array(480),view=new DataView(bytes.buffer);
    let power=0;
    for(let j=0;j<240;j++){
      const v=sample(i/100+j/24000);
      power+=v*v;
      view.setInt16(2*j,Math.round(v*32767),true);
    }
    const original=bytes.slice();
    if(gate.frame(Math.sqrt(power/240),bytes.length,bytes)){
      stops.push((i+1)/100);
      gate=makeVoiceGate();
    }
    assert.deepEqual(bytes,original);
  }
  return {stops,open:gate.detected};
}
const tone=(t:number)=>Math.sin(2*Math.PI*220*t)*(.035+.022*Math.sin(35*t));
test("variable speech levels, a breath and a separate answer keep original PCM intact",()=>{
  for(const gain of [.36,1,2.8]){
    const result=replay(5,t=>gain*((t>.45&&t<1.15)||(t>1.55&&t<2.12)||(t>3&&t<4)?tone(t):0));
    assert.equal(result.open,false);
    assert.equal(result.stops.length,2);
    assert.ok(result.stops[0]>2.5&&result.stops[0]<3);
    assert.ok(result.stops[1]>4.45);
  }
});
test("hum, a short click and steady background noise never open a turn",()=>{
  let seed=43;
  for(const source of [(t:number)=>.04*Math.sin(2*Math.PI*60*t),
    (t:number)=>t>.25&&t<.3?.3:0,()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/2**32-.5)*.04]){
    assert.deepEqual(replay(3,t=>t<2?source(t):0),{stops:[],open:false});
  }
});
