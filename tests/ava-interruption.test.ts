import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { AvaAudio, ConversationAudio, type AudioPhase } from "../components/ava-audio";
import { AUDIO_LIMIT_SECONDS, AVA_CLOSING_LINE } from "../src/lib/ava-voice-policy";

const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
const rate=24000;
type Signal=(time:number)=>number;
const sine=(hz:number,t:number)=>Math.sin(2*Math.PI*hz*t);
const ava:Signal=t=>(.3+.14*sine(4,t))*sine(660,t);
const user:Signal=t=>(.28+.16*sine(5,t))*sine(t<.12 ? 365 : 480,t);
const silence=()=>0;
function pcm(signal:Signal,ms:number,offset=0) {
  const bytes=Buffer.alloc(ms*48);
  for (let i=0;i<ms*24;i++) bytes.writeInt16LE(Math.round(signal(offset+i/rate)*32767),i*2);
  return bytes;
}
const spoken=pcm(ava,1300).toString("base64");

// An isolated worklet, output clock and NDJSON endpoint. No native microphone,
// network, audio device, credentials or application storage are used.
function rig(t:TestContext,clientStream=true,recorded=false) {
  const restore:(()=>void)[]=[];
  function replace(name:string,value:unknown) {
    const original=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});
    restore.push(()=>{ if (original) Object.defineProperty(globalThis,name,original); else Reflect.deleteProperty(globalThis,name); });
  }
  let acquisitions=0,stops=0,cut=0,now=0,cleaned=false;
  const recordedBodies:Buffer[]=[],cutoffs:boolean[]=[],hesitations:boolean[]=[];
  let fireLimit:(()=>void)|undefined;
  const phases:AudioPhase[]=[],errors:string[]=[],revisions:number[]=[],opens:number[]=[],packets:Buffer[][]=[];
  const track=Object.assign(new EventTarget(),{readyState:"live",stop(){stops++;this.readyState="ended";}});
  const mic={getTracks:()=>[track],getAudioTracks:()=>[track]};
  const sources:{at:number;node:Source}[]=[];
  let receive!:(message:{data:{bytes:Uint8Array;rms:number;capturedAt:number}})=>void;
  class Link {
    connect<T>(node:T){return node;}
    disconnect(){}
  }
  class Source extends Link {
    onended:(()=>void)|null=null;
    start(at:number){sources.push({at,node:this});}
    stop(){cut++;}
  }
  class Context extends EventTarget {
    get currentTime(){return now;}
    state="running";
    sampleRate=rate;
    audioWorklet={addModule:async()=>{}};
    createMediaStreamSource(){return new Link();}
    createAnalyser(){return Object.assign(new Link(),{fftSize:32});}
    createBuffer(_c:number,n:number,hz:number){return {duration:n/hz,getChannelData:()=>new Float32Array(n)};}
    createBufferSource(){return new Source();}
    async resume(){}
    async close(){this.state="closed";}
  }
  class Worklet extends Link {
    port={set onmessage(fn:typeof receive){receive=fn;},close(){}};
  }
  const page=Object.assign(new EventTarget(),{hidden:false});
  replace("navigator",{mediaDevices:{getUserMedia:async()=>{acquisitions++;return mic;}}});
  replace("AudioContext",Context);
  replace("AudioWorkletNode",Worklet);
  let wall=0;
  let paced:(()=>void)|undefined;
  replace("performance",{now:()=>wall});
  replace("window",Object.assign(new EventTarget(),{isSecureContext:true,AudioContext:Context,
    setTimeout(fn:()=>void,ms:number){if(ms===100){paced=fn;return 1;}if(ms===AUDIO_LIMIT_SECONDS*1000)fireLimit=fn;return 2;},
    clearTimeout(id:number){if(id===1)paced=undefined;},
  }));
  replace("document",page);
  replace("requestAnimationFrame",()=>1);
  replace("cancelAnimationFrame",()=>{});
  let controller!:ReadableStreamDefaultController<Uint8Array>;
  function emit(event:unknown){controller.enqueue(new TextEncoder().encode(JSON.stringify(event)+"\n"));}
  replace("fetch",async(url:string,init:RequestInit)=>{
    assert.ok(!cleaned);
    assert.ok(!init.signal?.aborted);
    if (url==="/api/sessions/current/ava") return Response.json({pcm:spoken,state:{revision:1}});
    assert.equal(url,"/api/sessions/current/ava/audio");
    const headers=new Headers(init.headers),seq=headers.get("x-ava-stream");
    if(recorded){
      assert.equal(seq,null);
      recordedBodies.push(Buffer.from(init.body as Uint8Array));
      return new Response([{type:"audio",data:spoken},{type:"done",state:{revision:1}}]
        .map(event=>JSON.stringify(event)+"\n").join(""));
    }
    if (seq==="open") {
      opens.push(Number(headers.get("x-ava-revision")));
      packets.push([]);
      return new Response(new ReadableStream<Uint8Array>({start(c){controller=c;emit({type:"ready"});}}));
    }
    assert.equal(Number(seq),packets.at(-1)!.length);
    const body=Buffer.from(init.body as Uint8Array);
    assert.ok(body.length>=960 && body.length<=48000 && body.length%480===0);
    packets.at(-1)!.push(body);
    return Response.json({listening:true});
  });
  let starts=0;
  const app=new AvaAudio<{revision:number;done?:boolean}>({
    onAnswerStarted:()=>{starts++;},
    onPhase:p=>phases.push(p),onLevel(){},onError:e=>errors.push(e),
    onCutoff:streamed=>cutoffs.push(streamed),onHesitation:value=>hesitations.push(value),
    onEvent:event=>{if(event.type==="done") revisions.push(event.state.revision);},
  },new ConversationAudio());
  const pending=recorded ? app.start({consent:true,revision:0}) : app.start({consent:true,revision:0,greeting:true,clientStream,
    stream:state=>{const s=state as {revision:number;done?:boolean};return s.done ? null : s.revision;}});
  const stop=()=>{app.cancel();cleaned=true;};
  t.after(()=>{stop();for (const undo of restore) undo();});
  function feed(signal:Signal,ms:number,stale=0) {
    for (let i=0;i<ms;i+=10) {
      const bytes=pcm(signal,10,i/1000);
      let power=0;
      for (let k=0;k<bytes.length;k+=2) power+=(bytes.readInt16LE(k)/32768)**2;
      const capturedAt=now-stale;
      now+=.01;
      receive({data:{bytes,rms:Math.sqrt(power/240),capturedAt}});
      assert.ok(bytes.every(b=>b===0));
    }
  }
  function reply(){
    emit({type:"started"}); emit({type:"stopped"});
    emit({type:"audio",data:spoken});
  }
  function saved(revision:number,done=false,outcome="complete") {
    emit({type:"done",state:{revision,done,receipts:[{mode:"voice",outcome}]}});
    controller.close();
  }
  return {app,pending,feed,emit,saved,reply,stop,page,sources,opens,revisions,packets,errors,phases,
    recordedBodies,cutoffs,hesitations,fireLimit:()=>fireLimit?.(),
    advance(ms:number){wall+=ms;const send=paced;paced=undefined;send?.();},
    startPlayback(){ now=sources.at(-1)!.at; },
    finishPlayback(){ now=sources.at(-1)!.at+1.3;sources.at(-1)!.node.onended?.(); },
    starts:()=>starts,counts:()=>({cut,acquisitions,stops})};
}

test("a long interruption drains within the per-stream burst budget and retains ending silence",async t=>{
  const r=rig(t);
  await tick();
  r.startPlayback();
  r.feed(user,600);
  await tick();
  r.reply();
  await tick();
  r.startPlayback();
  r.feed(user,22600);
  r.feed(silence,2600);
  await tick();
  assert.deepEqual(r.opens,[1]);
  r.saved(2);
  await tick();
  assert.deepEqual(r.opens,[1,2]);
  const sent=()=>r.packets[1].reduce((n,b)=>n+b.length,0);
  assert.equal(sent(),6500*48);
  for(let elapsed=1000;elapsed<=19000;elapsed+=1000) {
    r.advance(1000);
    await tick();
    assert.ok(sent()<=(elapsed+6500)*48);
  }
  assert.deepEqual(Buffer.concat(r.packets[1]),Buffer.concat([pcm(user,22600),pcm(silence,2600)]));
  assert.deepEqual(r.errors,[]);
});

test("a 32-second recorded answer keeps the final phrase and reports speech onset just once",async t=>{
  const r=rig(t,false,true);
  await r.pending;
  r.feed(silence,500);
  assert.equal(r.starts(),0);
  r.feed(user,32_000);
  assert.deepEqual(r.cutoffs,[]);
  assert.equal(r.starts(),1);
  r.feed(user,500);
  r.feed(silence,2000);
  await tick();
  assert.equal(r.starts(),1);
  assert.equal(r.recordedBodies.length,1);
  assert.ok(r.recordedBodies[0].length>32_000*48);
  assert.ok(r.recordedBodies[0].includes(pcm(user,500)));
  assert.deepEqual(r.errors,[]);
});

test("closing speech drains without another recording or an accidental interruption",async t=>{
  const r=rig(t);
  await tick();
  r.finishPlayback();
  r.feed(silence,500);
  r.feed(user,650);
  await tick();
  assert.equal(r.starts(),1);
  r.emit({type:"started"});
  r.emit({type:"stopped"});
  r.emit({type:"text",delta:AVA_CLOSING_LINE});
  r.emit({type:"audio",data:spoken});
  await tick();
  r.startPlayback();
  r.feed(user,700);
  r.saved(2,true);
  await tick();
  assert.equal(r.starts(),1);
  assert.equal(r.counts().cut,0);
  assert.equal(r.counts().stops,1);
  r.finishPlayback();
  await r.pending;
  assert.deepEqual(r.opens,[1]);
  assert.deepEqual(r.errors,[]);
  assert.deepEqual(r.revisions,[1,2]);
});

for(const outcome of ["speech_drift","audio_interrupted"])test("a withheld reply still publishes the saved state once for device playback: "+outcome,async t=>{
  const r=rig(t);
  await tick();
  r.startPlayback();
  r.feed(user,600);
  await tick();
  r.emit({type:"started"});
  r.emit({type:"stopped"});
  r.saved(2,false,outcome);
  await r.pending;
  assert.deepEqual(r.errors,[]);
  assert.equal(r.starts(),1);
  assert.deepEqual(r.opens,[1]);
  assert.equal(r.counts().stops,1);
  assert.deepEqual(r.revisions,[1,2]);
});

test("speaking over the greeting silences it, keeps one microphone and preserves the first syllable",async t=>{
  const r=rig(t);
  await tick();
  r.startPlayback();
  r.feed(user,700);
  await tick();
  assert.deepEqual(r.counts(),{cut:1,acquisitions:1,stops:0});
  assert.deepEqual(r.opens,[1]);
  assert.equal(r.phases.at(-1),"listening");
  assert.deepEqual(Buffer.concat(r.packets[0]),pcm(user,700));
  assert.deepEqual(r.errors,[]);
});

test("echo, fan, a click and stale speech cannot open a new stream",async t=>{
  const r=rig(t);
  await tick();
  r.startPlayback();
  r.feed(t=>t<.11 ? 0 : -.45*ava(t-.11),500);
  r.feed(t=>.035*sine(230,t)+(t>.14 && t<.16 ? .25*sine(440,t) : 0),400);
  r.feed(user,300,.25);
  await tick();
  assert.deepEqual(r.opens,[]);
  assert.deepEqual(r.counts(),{cut:0,acquisitions:1,stops:0});
  r.finishPlayback();
  r.feed(silence,550);
  r.feed(user,500);
  await tick();
  assert.deepEqual(r.opens,[1]);
  assert.deepEqual(r.errors,[]);
});

for(const speak of [false,true]){
  test("room noise, a click across two bands and speaker leakage, near speech="+speak,async t=>{
    const r=rig(t);
    let seed=4490;
    await tick();
    r.startPlayback();
    r.feed(time=>{
      seed=seed*16807%2147483647;
      const room=.025*(seed/1073741823.5-1);
      const click=time>=.111 && time<.131 ? .2*sine(450,time) : 0;
      const echo=time<.45 ? 0 : .12*ava(time-.14);
      return room+click+echo+(speak && time>=.5 ? user(time-.5) : 0);
    },1200);
    await tick();
    assert.equal(r.counts().cut,Number(speak));
    assert.equal(r.opens.length,Number(speak));
    assert.deepEqual(r.errors,[]);
  });
}

for (const client of [true,false]) {
  test("an interruption waits for the previous save and drops later playback packets, client="+client,async t=>{
    const r=rig(t,client);
    await tick();
    r.finishPlayback();
    r.feed(silence,700);
    r.feed(user,400);
    await tick();
    r.reply();
    await tick();
    r.startPlayback();
    const late=r.sources.at(-1)!.node.onended;
    r.feed(user,700);
    r.feed(silence,2200);
    r.emit({type:"audio",data:spoken});
    if (client) r.emit({type:"delivered",revision:2});
    late?.();
    await tick();
    assert.deepEqual(r.opens,[1]);
    assert.equal(r.sources.length,2);
    assert.equal(r.phases.at(-1),"listening");
    assert.deepEqual(r.counts(),{cut:1,acquisitions:1,stops:0});
    r.saved(2);
    await tick();
    assert.deepEqual(r.opens,[1,2]);
    assert.deepEqual(Buffer.concat(r.packets[1]),Buffer.concat([pcm(user,700),pcm(silence,2200)]));
    assert.deepEqual(r.revisions,[1,2]);
    r.reply();
    r.saved(3);
    await tick();
    r.startPlayback();
    r.feed(user,600);
    await tick();
    if (client) assert.deepEqual(r.opens,[1,2,3]);
    else {
      assert.deepEqual(r.opens,[1,2]);
      assert.equal(r.counts().stops,1);
      r.finishPlayback();
      await r.pending;
    }
    assert.deepEqual(r.errors,[]);
  });
}

for (const end of ["pause","hidden","terminal","stale"]) {
  test("pending interruption cannot cross "+end,async t=>{
    const r=rig(t);
    await tick();
    r.startPlayback();
    r.feed(user,600);
    await tick();
    r.reply();
    await tick();
    r.startPlayback();
    r.feed(user,600);
    if (end==="pause") r.stop();
    if (end==="hidden") {
      r.page.hidden=true;
      r.page.dispatchEvent(new Event("visibilitychange"));
    }
    r.saved(end==="stale" ? 3 : 2,end==="terminal");
    await r.pending;
    assert.deepEqual(r.opens,[1]);
    assert.equal(r.counts().stops,1);
    assert.equal(r.errors.length,end==="stale" ? 1 : 0);
  });
}

for(const gain of [1,.125]) test("recorded speech interrupts a synthetic reply at gain "+gain,async t=>{
  const r=rig(t);
  const compressed=readFileSync("scripts/ava-e441/phrase4.b64","ascii");
  const samples=inflateSync(Buffer.from(compressed,"base64"));
  const clip:Signal=time=>{
    const n=samples[Math.round(time*12000)]-128;
    return gain*Math.sign(n)*(256**(Math.abs(n)/127)-1)/255;
  };
  await tick();
  r.startPlayback();
  r.feed(clip,1200);
  await tick();
  assert.equal(r.counts().cut,1);
  assert.deepEqual(r.opens,[1]);
  assert.deepEqual(r.errors,[]);
});

test("recorded hesitation is reversible and one acknowledged reply keeps both phrases",async t=>{
  const r=rig(t,false,true);
  await r.pending;
  r.feed(silence,450);
  r.feed(user,800);
  r.feed(silence,800);
  assert.equal(r.recordedBodies.length,0);
  assert.equal(r.hesitations.at(-1),true);
  r.feed(user,700);
  assert.equal(r.hesitations.at(-1),false);
  r.feed(silence,1500);
  await tick();
  r.fireLimit(); // A timer already queued before the worklet stopped.
  r.feed(user,200);
  await tick();
  assert.equal(r.recordedBodies.length,1);
  assert.deepEqual(r.revisions,[1]);
  assert.deepEqual(r.cutoffs,[]);
  assert.deepEqual(r.errors,[]);
  assert.equal(r.counts().stops,1);
  assert.ok(r.recordedBodies[0].includes(Buffer.concat([pcm(user,800),pcm(silence,800),pcm(user,700)])));
});

for(const timerFirst of [true,false])test("a recorded cutoff never submits a partial answer, timer first="+timerFirst,async t=>{
  const r=rig(t,false,true);
  await r.pending;
  r.feed(silence,500);
  r.feed(user,AUDIO_LIMIT_SECONDS*1000-510);
  if(timerFirst)r.fireLimit();
  r.feed(user,10);
  r.fireLimit();
  r.feed(silence,1300);
  await tick();
  assert.deepEqual(r.cutoffs,[false]);
  assert.equal(r.recordedBodies.length,0);
  assert.equal(r.counts().stops,1);
  assert.deepEqual(r.revisions,[]);
  assert.equal(r.phases.at(-1),"idle");
});

test("a continuous cutoff closes the microphone and never purchases another window",async t=>{
  const r=rig(t);
  await tick();
  r.startPlayback();
  r.feed(user,800);
  await tick();
  r.feed(user,AUDIO_LIMIT_SECONDS*1000);
  await tick();
  r.feed(user,400);
  assert.deepEqual(r.cutoffs,[true]);
  assert.equal(r.counts().stops,1);
  assert.deepEqual(r.opens,[1]);
  assert.deepEqual(r.revisions,[1]);
  assert.equal(r.phases.at(-1),"idle");
});

test("an overlong interruption waits for the prior receipt without dispatching the interrupted answer",async t=>{
  const r=rig(t);
  await tick();
  r.startPlayback();
  r.feed(user,600);
  await tick();
  r.reply();
  await tick();
  r.startPlayback();
  r.feed(user,AUDIO_LIMIT_SECONDS*1000+200);
  assert.equal(r.counts().stops,1);
  assert.deepEqual(r.opens,[1]);
  assert.deepEqual(r.cutoffs,[]);
  r.saved(2);
  await r.pending;
  assert.deepEqual(r.cutoffs,[true]);
  assert.deepEqual(r.revisions,[1,2]);
  assert.deepEqual(r.opens,[1]);
  assert.equal(r.counts().stops,1);
});
