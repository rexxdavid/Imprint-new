import test from "node:test";
import assert from "node:assert/strict";
import {bufferedMic,makeRecordedGate,makeSpeechOnset,makeVoiceGate} from "../components/ava-audio";

function replay(seconds:number,sample:(t:number)=>number) {
  let gate=makeVoiceGate(),stream=false;
  const onset=makeSpeechOnset();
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
    if(onset(Math.sqrt(power/240),bytes))stream=true;
    if(gate.frame(Math.sqrt(power/240),bytes.length,bytes)){
      stops.push((i+1)/100);
      gate=makeVoiceGate();
    }
    assert.deepEqual(bytes,original);
  }
  return {stops,open:gate.detected,stream};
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
    assert.deepEqual(replay(3,t=>t<2?source(t):0),{stops:[],open:false,stream:false});
  }
});
test("stream and recorded turns reject late hum and recover after a tap",()=>{
  const hum=(t:number)=>.015*Math.sin(2*Math.PI*60*t);
  const tap=(t:number)=>t>=.6&&t<.64 ? .25*Math.sin(2*Math.PI*221*t):0;
  assert.deepEqual(replay(3,t=>t>.5?hum(t):0),{stops:[],open:false,stream:false});
  for(const noise of [hum,tap]){
    const observed=replay(4,t=>noise(t)+(t>=1&&t<2.1?tone(t):0));
    assert.equal(observed.stream,true);
    assert.equal(observed.open,false);
    assert.equal(observed.stops.length,1);
  }
  assert.equal(replay(2,t=>t>.45&&t<.69?tone(t):0).stops.length,1);
});

test("buffer fallback preserves timing, silences playback and stops at the sample limit",()=>{
  for(const rate of [44100,48000,96000]){
    let stopped=false;
    const node={onaudioprocess:null as unknown as (event:AudioProcessingEvent)=>void,disconnect(){stopped=true;}};
    const context={sampleRate:rate,currentTime:0,createScriptProcessor:()=>node};
    const mic=bufferedMic(context as unknown as AudioContext,24000);
    const times:number[]=[];
    mic.listen(frame=>{
      times.push(frame.capturedAt);
      assert.equal(frame.bytes.length,480);
      assert.equal(new DataView(frame.bytes.buffer).getInt16(0,true),8192);
      assert.equal(frame.rms,.25);
    },()=>assert.fail("unexpected recorder error"));
    const input=new Float32Array(2048).fill(.25),out=new Float32Array(2048);
    for(let i=0;i<rate+2048;i+=2048){
      context.currentTime=(i+2048)/rate;
      out.fill(1);
      node.onaudioprocess({playbackTime:(i+4096)/rate,inputBuffer:{getChannelData:()=>input},outputBuffer:{getChannelData:()=>out}} as unknown as AudioProcessingEvent);
      assert.ok(out.every(v=>v===0));
    }
    assert.equal(times.length,100);
    times.forEach((t,i)=>assert.ok(Math.abs(t-i/100)<1e-6));
    mic.close();
    assert.ok(stopped);
    assert.equal(node.onaudioprocess,null);
  }
});

test("recorded speech waits through short hesitations, including quiet speech above room hum",()=>{
  for(const gain of [.125,1])for(const length of [.7,2,7]){
    const gate=makeRecordedGate(),end=length+.5;
    const pause=length===2 ? .8 : 1.5;
    let stop=0;
    for(let i=0;i<(end+pause+3)*100;i++){
      const pcm=new Uint8Array(480),view=new DataView(pcm.buffer);
      let power=0;
      for(let j=0;j<240;j++){
        const t=i/100+j/24000;
        const voice=(t>=.5&&t<end)||(t>=end+pause&&t<end+pause+.7);
        const sample=.001*Math.sin(2*Math.PI*60*t)+(voice?gain*3*tone(t):0);
        power+=sample*sample;
        view.setInt16(j*2,Math.round(sample*32767),true);
      }
      if(gate.frame(Math.sqrt(power/240),480,pcm)){
        stop=(i+1)/100;
        break;
      }
    }
    assert.ok(stop>=end+pause+.7+.95,JSON.stringify({gain,length,stop}));
    assert.ok(stop<=end+pause+.7+1.8);
    assert.ok(stop-gate.trimBytes/48000>=end+pause+.7);
  }
});
