'use strict';

// Installed only in the synthetic Chromium exercise. The real mic, worklet,
// consent, VAD simulator and database still handle both answers. Add a known
// echo and a distinguishable second utterance at the real recorder input.
function installOverlap() {
  const test = window.overlap = { opens:0, cuts:0, late:0, early:false };
  const create = AudioContext.prototype.createMediaStreamSource;
  let mic, input;
  AudioContext.prototype.createMediaStreamSource = function(stream) {
    const source = create.call(this,stream);
    [mic]=stream.getAudioTracks();
    mic.enabled=false;
    test.allowNative=()=>{ mic.enabled=true; };
    const connect=source.connect.bind(source);
    source.connect=(destination,...args)=>{
      input=destination;
      return connect(destination,...args);
    };
    return source;
  };

  // Use the same audio clock as playback, independent of Playwright polling.
  const start=AudioBufferSourceNode.prototype.start;
  const stop=AudioBufferSourceNode.prototype.stop;
  AudioBufferSourceNode.prototype.stop=function(...args) {
    if (test.opens===1) test.cuts++;
    else if (!test.opens) test.cutGreeting=true;
    return stop.apply(this,args);
  };
  AudioBufferSourceNode.prototype.start=function(at,...args) {
    const result=start.call(this,at,...args);
    if (!input || this.context!==input.context || test.opens>1) return result;
    if (test.cuts) test.late++;
    const echo=!test.opens;
    if (echo ? test.echo : test.injected) return result;
    if (echo) test.echo=true;
    else test.injected=true;
    const rate=this.context.sampleRate;
    const cue=this.context.createBufferSource();
    cue.buffer=this.context.createBuffer(1,Math.round(.70*rate),rate);
    const samples=cue.buffer.getChannelData(0);
    for (let i=0;i<samples.length;i++) {
      const seconds=i/rate;
      const hz=echo ? 660 : seconds<.12 ? 365 : 480;
      samples[i]=(.28+.16*Math.sin(2*Math.PI*5*seconds))*Math.sin(2*Math.PI*hz*seconds);
    }
    cue.connect(input);
    cue.onended=()=>{ cue.disconnect(); if (!echo) test.utteranceEnded=true; };
    start.call(cue,at+.20);
    return result;
  };

  // Delay only the browser's receipt of the first real "done" event.
  // No extra reservation or answer upload is allowed before its release.
  const send=window.fetch.bind(window);
  window.fetch=async(...args)=>{
    const headers=new Headers(args[1]?.headers);
    if (headers.get('x-ava-stream')!=='open') return send(...args);
    if (++test.opens>1) {
      if (!test.released) test.early=true;
      test.reusedSavedRevision=Number(headers.get('x-ava-revision'))===test.saved;
      return send(...args);
    }
    const response=await send(...args);
    const encoder=new TextEncoder(),decoder=new TextDecoder();
    let partial='';
    const body=response.body.pipeThrough(new TransformStream({
      async transform(bytes,controller) {
        const lines=(partial+decoder.decode(bytes,{stream:true})).split('\n');
        partial=lines.pop();
        for (const line of lines) {
          const event=JSON.parse(line);
          if (event.type==='stopped') mic.enabled=false;
          if (event.type==='done') {
            test.saved=event.state.revision;
            await new Promise(resolve=>{ test.release=()=>{ test.released=true; resolve(); }; });
          }
          controller.enqueue(encoder.encode(line+'\n'));
        }
      },
      flush(controller) {
        const tail=partial+decoder.decode();
        if (tail) controller.enqueue(encoder.encode(tail));
      }
    }));
    return new Response(body,{headers:response.headers,status:response.status});
  };
}

// The simulated transcriber recognises the cue only if both the first
// syllable and the body survived the browser buffer and the server relay.
// No microphone samples, raw payloads or request identifiers are logged.
function isInterruptedSample(wav) {
  const at=(hz,start,end)=>{
    for (let sample=start;sample+960<=end && 44+2*(sample+960)<=wav.length;sample+=480) {
      let x=0,y=0;
      for(let i=0;i<960;i++) {
        const v=wav.readInt16LE(44+2*(sample+i))/32768;
        const phase=2*Math.PI*hz*i/24000;
        x+=v*Math.cos(phase);
        y+=v*Math.sin(phase);
      }
      if (2*Math.hypot(x,y)/960>.09) return true;
    }
    return false;
  };
  return at(365,0,4800) && at(480,5400,14400);
}

module.exports={installOverlap,isInterruptedSample};
