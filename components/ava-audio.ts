"use client";

import { AUDIO_LIMIT_SECONDS, AVA_CLOSING_LINE } from "../src/lib/ava-voice-policy";
export { AUDIO_LIMIT_SECONDS };

export type AudioPhase = "idle" | "listening" | "thinking" | "speaking";
export type AudioEvent<State> =
  | { type: "text"; delta: string }
  | { type: "heard"; transcript: string }
  | { type: "done"; state: State };

type Hooks<State> = {
  onPhase: (phase: AudioPhase) => void;
  onAnswerStarted?: () => void;
  onWindow?: (remaining:number)=>void;
  onPlaybackBlocked?: (blocked:boolean)=>void;
  onQuiet?: (quiet:boolean)=>void;
  onHesitation?: (waiting:boolean)=>void;
  onCutoff?: (streamed:boolean)=>void;
  onLevel: (level: number) => void;
  onEvent: (event: AudioEvent<State>) => void;
  onError: (message: string) => void;
};
type Options = { consent: boolean; clientStream?: boolean; stream?:(state:unknown)=>number|null; greeting?: boolean; revision: number; token?: string | null; spelling?: string };
const RATE = 24000;
const INPUT_BYTES = AUDIO_LIMIT_SECONDS * RATE * 2;
export const PAUSE_SECONDS = 0.65;
const BYTES_PER_SECOND = RATE * 2;
const QUIET_BYTES = PAUSE_SECONDS * BYTES_PER_SECOND;

// Only an acknowledged, saved voice assessment can finish without PCM.
// The UI can read the approved line using the device's voice after release.
function savedWithoutPlayback(state:unknown) {
  const receipts=(state as {receipts?:{mode:string;outcome:string}[]}|null)?.receipts;
  const last=Array.isArray(receipts) ? receipts.at(-1) : null;
  return last?.mode==="voice" && (last.outcome==="speech_drift" || last.outcome==="audio_interrupted");
}

// Local cue only. Silence never sends an answer or requests speech.
// Playback, a pending save and speech each reset the quiet interval.
export function makeQuietCue(show:(value:boolean)=>void) {
  let bytes=0, visible=false;
  return (quietBytes:number)=>{
    bytes=quietBytes>0 ? bytes+quietBytes : 0;
    const next=bytes>=4*BYTES_PER_SECOND;
    if (next!==visible) { visible=next; show(next); }
  };
}

// The worklet emits 10 ms of PCM per frame. Track a local noise estimate and
// a slowly falling speech level so ordinary room noise needn't be silence.
// Analyse the 24 kHz worklet packets without changing the submitted PCM.
// A second-order 80 Hz high-pass limits rumble. Follow peaks causally,
// so the threshold tracks the speaker without amplifying a silent room.
function speechLevels(){
  const w=2*Math.PI*80/RATE, cos=Math.cos(w), alpha=Math.sin(w)/Math.SQRT2;
  const b=(1+cos)/(2*(1+alpha)), a1=-2*cos/(1+alpha), a2=(1-alpha)/(1+alpha);
  let x1=0,x2=0,y1=0,y2=0,reference=0;
  let power=0,frames=0;
  const bands:number[]=[];
  let baseline=0,burst=0;
  return (pcm:Uint8Array,rms:number)=>{
    const view=new DataView(pcm.buffer,pcm.byteOffset,pcm.byteLength);
    let energy=0;
    for(let i=0;i+1<view.byteLength;i+=2){
      const x=view.getInt16(i,true)/32768;
      const y=b*(x-2*x1+x2)-a1*y1-a2*y2;
      x2=x1;x1=x;y2=y1;y1=y;energy+=y*y;
    }
    const raw=Math.sqrt(energy/Math.max(1,pcm.byteLength/2));
    // A single loud tap must not lower sensitivity for the next syllable.
    if(raw>Math.max(.04,reference*3))burst++;else burst=0;
    reference=Math.max(burst>0&&burst<7?reference:raw,reference*.998);
    const scale=Math.min(4,Math.max(.25,.03/Math.max(.0001,reference)));
    const level=raw*scale;
    // Look for a changing envelope across active bands. Count neither
    // silence nor the first partial band of a steady noise as modulation.
    power+=raw*raw;
    if(++frames===4){
      bands.push(Math.sqrt(power/4));power=frames=0;
      if(bands.length>14)bands.shift();
    }
    const active=bands.filter(v=>v>=Math.max(.001,reference*.1)).sort((a,b)=>a-b);
    // Learn sustained background independently of speech, including a fan
    // above the ordinary speech threshold. Never learn a single loud block.
    if(bands.length>=8){
      const room=bands.slice(-8).sort((a,b)=>a-b);
      if(room[6]<room[1]*1.18+.0001)baseline=room[3];
    }
    const varied=active.length>=4&&active.at(-2)!>active[1]*1.28;
    return {level:raw<baseline*1.32?0:level,varied:varied&&raw>=.52*rms&&raw>baseline*1.4};
  };
}
export function makeVoiceGate() {
  const measure=speechLevels();
  let floor = .002, peak = 0, onset = 0, quiet = 0, resumed = 0, speaking = false;
  let elapsed = 0, start = 0;
  return {
    get detected() { return speaking; },
    get startByte() { return start; },
    get quietBytes() { return quiet; },
    frame(rms: number, bytes: number, pcm?:Uint8Array) {
      elapsed += bytes;
      const input=Number.isFinite(rms)?Math.max(0,rms):0;
      const {level,varied}=pcm?.length?measure(pcm,input):{level:input,varied:true};
      const threshold = Math.max(.008, floor * 2.4);
      if (!speaking) {
        // A device opening, breath or brief room noise is not an answer.
        // Allow gaps between syllables. Retain the lead-in, including softer consonants.
        if (level >= threshold) {
          if (!onset) start = Math.max(0, elapsed - bytes - .55 * BYTES_PER_SECOND);
          onset += bytes;
        }
        else {
          floor += (level - floor) * (level < floor ? .12 : .025);
          onset = Math.max(0, onset - bytes * .5);
        }
        // A little more evidence is needed during the first half-second of mic startup.
        const startup=Math.max(0, Math.min(1,(.65-elapsed/BYTES_PER_SECOND)/.15));
        const minimum=pcm?.length ? .20+.12*startup : elapsed<=.5*BYTES_PER_SECOND ? .32 : .22;
        if (!varied || onset < minimum*BYTES_PER_SECOND) return false;
        speaking = true;
      }
      peak = Math.max(peak * .997, level);
      const quietLevel = Math.max(.004, Math.min(.025, Math.max(floor * 1.7, peak * .1)));
      if (level < quietLevel) {
        quiet += bytes;
        resumed = 0;
      } else {
        // A click during a pause should neither start nor extend a turn.
        resumed += bytes;
        if (resumed >= .04 * BYTES_PER_SECOND) quiet = 0;
      }
      // Leave room for a breath during a longer answer.
      const pause = elapsed - start > 6 * BYTES_PER_SECOND ? .95 * BYTES_PER_SECOND : QUIET_BYTES;
      return quiet >= pause && resumed === 0;
    },
  };
}

// A short fragment may just be the start of an answer. Longer explanations
// also need room to think. Keep a one-second gap between distinct phrases
// of ordinary length. Decide from speech time before the pause, so waiting
// itself never turns a short utterance into a longer one.
// The streaming path has its own server-side end-of-speech detector.
export function makeRecordedGate() {
  const gate=makeVoiceGate();
  let waiting=false, elapsed=0, confirmed=0;
  return {
    get detected(){return gate.detected;},
    get startByte(){return gate.startByte;},
    get waiting(){return waiting;},
    get trimBytes(){return Math.max(0,gate.quietBytes-.35*BYTES_PER_SECOND);},
    frame(rms:number,bytes:number,pcm:Uint8Array){
      elapsed+=bytes;
      waiting=gate.frame(rms,bytes,pcm);
      if(!confirmed && gate.detected)confirmed=elapsed;
      if(!waiting)return false;
      const spoken=(elapsed-gate.quietBytes-confirmed)/BYTES_PER_SECOND;
      // Extend the hold by up to 700 ms. Taper it between one and 1.3 s
      // of confirmed speech, then restore it gradually from three to five.
      const grace=Math.min(1,Math.max(0,(1.3-spoken)/.3,(spoken-3)/2));
      return gate.quietBytes>=Math.round((1+.7*grace)*BYTES_PER_SECOND);
    },
  };
}

// Gate only the start of a stream. The server owns end-of-speech. Compare
// successive 40 ms bands so a steady fan or a single click cannot buy a turn.
export function makeSpeechOnset() {
  const measure=speechLevels();
  const levels:number[]=[];
  let power=0, frames=0;
  function detect(rms:number):boolean;
  function detect(rms:number,pcm:Uint8Array):boolean;
  function detect(rms:number,pcm?:Uint8Array){
    const frame=pcm?.length?measure(pcm,rms):null;
    if(frame)rms=frame.level;
    power+=Number.isFinite(rms) ? rms*rms : 0;
    if (++frames<4) return false;
    levels.push(Math.sqrt(power/frames));
    if (levels.length>10) levels.shift();
    power=frames=0;
    if (levels.length<4) return false;
    const ordered=[...levels].sort((a,b)=>a-b);
    const floor=ordered[Math.floor((ordered.length-1)*.2)];
    // Require two speech bands and some change in energy across the window.
    const threshold=Math.max(.008,floor*1.55);
    return (!frame||frame.varied)&&levels[levels.length-1]>=threshold && levels[levels.length-2]>=threshold;
  }
  return detect;
}

// Continuous voice only. Compare 40 ms of microphone input with the PCM we
// actually scheduled. Hardware echo cancellation is still requested. Search
// across device delay and room reflections, including polarity reversals.
// Downsampling to 6 kHz keeps the local comparison off the audio render thread.
const CHECK_RATE = RATE / 4, BAND = CHECK_RATE * .04, BAND_BYTES = BAND * 8;
class Interruption {
  private output: { start: number; data: Float32Array }[] = [];
  private reference = new Float32Array(BAND + CHECK_RATE * .36);
  private near = new Float32Array(BAND);
  private speech = new Uint8Array(8 * BAND_BYTES);
  private levels: number[] = [];
  private offset = 0;
  private last = -Infinity;
  private first = Infinity;
  cut = false;

  add(start: number, pcm: Float32Array) {
    this.first = Math.min(this.first, start);
    const data = new Float32Array(Math.ceil(pcm.length / 4));
    for (let i=0; i<pcm.length; i++) data[i >> 2] += pcm[i] / 4;
    this.output.push({start:Math.round(start * CHECK_RATE),data});
  }

  private echo(start: number, power: number) {
    const ref=this.reference, near=this.near;
    const earliest=Math.round(start * CHECK_RATE) - (ref.length - BAND);
    while (this.output.length && this.output[0].start + this.output[0].data.length <= earliest) this.output.shift();
    ref.fill(0);
    for (const chunk of this.output) {
      const at=chunk.start-earliest;
      if (at >= ref.length) break;
      ref.set(chunk.data.subarray(Math.max(0,-at),ref.length-at),Math.max(0,at));
    }
    let energy=0;
    for (let i=0;i<BAND;i++) energy+=ref[i]*ref[i];
    for (let i=0;;i++) {
      if (energy > .00001) {
        let dot=0;
        for (let k=0;k<BAND;k++) dot+=near[k]*ref[i+k];
        if (dot*dot > .34*power*energy) return true;
      }
      if (i+BAND===ref.length) return false;
      energy+=ref[i+BAND]*ref[i+BAND]-ref[i]*ref[i];
    }
  }

  clear() {
    this.output=[];
    this.reference.fill(0);
    this.near.fill(0);
    this.reset();
  }

  private reset() {
    this.speech.fill(0);
    this.levels=[];
    this.offset=0;
  }

  frame(bytes: Uint8Array, at: number, now: number, delay: number, noise: number) {
    if (this.cut || bytes.length!==480 || !(at>=this.first && at>this.last && at<=now && now-at<.18)) return;
    if (at-this.last>.025) this.reset();
    this.last=at;
    if (this.offset===this.speech.length) {
      this.speech.copyWithin(0,BAND_BYTES);
      this.offset-=BAND_BYTES;
      this.levels.shift();
    }
    this.speech.set(bytes,this.offset);
    this.offset+=bytes.length;
    if (this.offset%BAND_BYTES) return;
    const pcm=new DataView(this.speech.buffer,this.offset-BAND_BYTES,BAND_BYTES);
    let power=0;
    for (let k=0;k<BAND;k++) {
      let sum=0;
      for (let j=0;j<8;j+=2) sum+=pcm.getInt16(k*8+j,true);
      const sample=this.near[k]=sum/131072;
      power+=sample*sample;
    }
    const level=Math.sqrt(power/BAND);
    const voiced=level>=Math.max(.006,noise*1.65);
    // Device latency is an estimate. Include up to 100 ms of earlier returns.
    if (level>.002 && this.echo(at-.03-Math.max(0,delay-.1),power)) {
      this.reset(); // Never forward a recognized echo in the lead-in.
      return;
    }
    if (!voiced && !this.levels.length) { this.reset(); return; }
    this.levels.push(voiced ? level : 0);
    const strong=this.levels.filter(Boolean).sort((a,b)=>a-b);
    // Five active bands in 320 ms with changing syllable energy. Require
    // three elevated bands so a click across a band boundary cannot qualify.
    if (!voiced || strong.length<5 || strong[strong.length-3]<1.28*strong[1]) return;
    this.cut=true;
    const lead=this.speech.slice(0,this.offset);
    this.clear();
    return lead;
  }
}

// Never display upstream strings or imply a transcript exists when recognition failed.
export function transcriptionNotice(code: unknown) {
  if (code === "realtime_private_answer") return "This answer wasn’t saved. Try again without contact details, passwords or keys.";
  if (code === "realtime_no_speech") return "I couldn’t hear any words. This answer wasn’t saved.";
  if (code === "realtime_transcription_timeout") return "Transcription took too long. This answer wasn’t saved.";
  if (code === "realtime_transcription" || code === "realtime_transcription_metadata" ||
      code === "realtime_transcription_catalog" || code === "realtime_transcription_invalid") {
    return "I couldn’t get a usable transcript. This answer wasn’t saved.";
  }
  return "";
}

// Reuse the audio output unlocked by the Start gesture. Microphone tracks,
// input bytes, abort handlers and playback nodes remain private to each turn.
export class ConversationAudio {
  private context?: AudioContext;
  private module?: Promise<void>;
  private active = false;
  private ended = false;
  // A short, strictly local lead-in bridges a slow evidence write. It never
  // sends data. Only a fresh matching receipt can adopt it for the next turn.
  private lead?: { revision:number; turn:Turn; ready:Promise<void>; frames:{bytes:Uint8Array;rms:number}[]; began:number };
  private clearLead() {
    const entry=this.lead;
    this.lead=undefined;
    if (!entry) return;
    window.clearTimeout(entry.turn.timeout);
    releaseMic(entry.turn);
    entry.frames.splice(0).forEach(frame=>frame.bytes.fill(0));
  }
  prime(revision:number, listening:(level:number)=>void, stopped:()=>void) {
    if (this.ended || this.lead || !this.context || document.hidden) return;
    const context=this.context;
    const turn=createTurn({revision,consent:true},context);
    const entry:NonNullable<ConversationAudio["lead"]>={turn,revision,frames:[],ready:Promise.resolve(),began:0};
    this.lead=entry;
    const failed=()=>{ if(this.lead===entry) {this.clearLead(); stopped();} };
    turn.timeout=window.setTimeout(failed,8000);
    entry.ready=navigator.mediaDevices.getUserMedia(micOptions).then(stream=>{
      turn.mic=stream;
      if (this.lead!==entry || document.hidden || this.ended) {releaseMic(turn); return;}
      entry.began=performance.now();
      turn.source=context.createMediaStreamSource(stream);
      const node=turn.recorder=makeRecorder(context);
      node.listen(data=>{
        if (this.lead!==entry) return;
        if (entry.frames.length>=800) return failed();
        entry.frames.push(data);
        listening(data.rms);
      },failed);
      connectMic(turn.source,node.node,context);
    }).catch(failed);
  }
  async adopt(turn:Turn) {
    const entry=this.lead;
    if (!entry) return;
    if (entry.revision!==turn.options.revision || turn.options.greeting) {this.clearLead();return;}
    await entry.ready;
    if (this.lead!==entry || this.ended || document.hidden || turn.abort.signal.aborted || !entry.turn.mic) return;
    this.lead=undefined;
    window.clearTimeout(entry.turn.timeout);
    turn.mic=entry.turn.mic;
    turn.source=entry.turn.source;
    turn.recorder=entry.turn.recorder;
    return entry;
  }
  acquire() {
    if (this.ended || this.active) throw new Error("audio_session_closed");
    const context = this.context ??= new AudioContext();
    this.active = true;
    return context;
  }
  async ready(context: AudioContext) {
    if (this.module) {
      if (context.state!=="running") await context.resume();
      return context.state==="running";
    }
    this.module = prepareRecorder(context);
    await Promise.all([context.resume(), this.module]);
    return context.state === "running";
  }
  release() {
    this.active = false;
    if (this.ended) this.close();
  }
  close() {
    this.ended = true;
    this.clearLead();
    // A server limit may be reached before the last spoken reply drains.
    if (this.active) return;
    void this.context?.close().catch(() => {});
    this.context = undefined;
    this.module = undefined;
  }
}

const micOptions = {
  audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: false }, video: false,
};
function connectMic(source:MediaStreamAudioSourceNode, recorder:AudioNode, context:AudioContext) {
  if (context.sampleRate<=RATE) {
    source.connect(recorder).connect(context.destination);
    return;
  }
  const filter=context.createBiquadFilter();
  filter.type="lowpass";
  filter.frequency.value=10500;
  filter.Q.value=-3;
  source.connect(filter).connect(recorder).connect(context.destination);
}

type MicPacket={bytes:Uint8Array;rms:number;capturedAt:number};
type CaptureNode={
  node:AudioNode;
  listen(receive:(packet:MicPacket)=>void,failed:()=>void):void;
  close():void;
};
const bufferContexts=new WeakSet<AudioContext>();
async function prepareRecorder(context:AudioContext){
  try {
    if(typeof AudioWorkletNode==="undefined")throw Error("missing audio processor");
    await context.audioWorklet.addModule("/ava-processor.js?v=26");
  } catch(error) {
    if(!context.createScriptProcessor)throw error;
    bufferContexts.add(context);
  }
}

// Match ava-processor.js at fractional sample rates too. Never echo the input
// into playback. Only use this path when the preferred processor cannot start.
export function bufferedMic(context:AudioContext,samples:number):CaptureNode {
  const node=context.createScriptProcessor(2048,1,1);
  const rate=context.sampleRate;
  let sum=0,weight=0,offset=0,energy=0,closed=false;
  let packet=new DataView(new ArrayBuffer(480));
  return {
    node,
    listen(receive,failed){
      node.onaudioprocess=event=>{
        event.outputBuffer.getChannelData(0).fill(0);
        if(closed||!samples)return;
        try {
          const mono=event.inputBuffer.getChannelData(0);
          const duration=mono.length/rate;
          // Input precedes the output slot. A delayed callback must never
          // move old speech into a newly opened listening window.
          const start=Math.min(context.currentTime-duration,event.playbackTime-2*duration);
          for(let i=0;i<mono.length;i++){
            let left=RATE;
            while(left>0){
              const part=Math.min(left,rate-weight);
              sum+=mono[i]*part;
              weight+=part;
              left-=part;
              if(weight<rate)continue;
              const value=sum/rate;
              weight=sum=0;
              energy+=value*value;
              packet.setInt16(offset,Math.max(-32768,Math.min(32767,Math.round(value*32768))),true);
              offset+=2;
              samples--;
              if(offset===480||!samples){
                const bytes=new Uint8Array(packet.buffer,0,offset);
                const rms=Math.sqrt(energy/(offset/2));
                const capturedAt=start+(i+1-left/RATE)/rate-offset/BYTES_PER_SECOND;
                packet=new DataView(new ArrayBuffer(480));
                offset=energy=0;
                receive({bytes,rms,capturedAt});
                if(closed||!samples)return;
              }
            }
          }
        } catch {failed();}
      };
    },
    close(){
      closed=true;
      node.onaudioprocess=null;
      new Uint8Array(packet.buffer).fill(0);
      offset=energy=weight=sum=0;
      node.disconnect();
    },
  };
}

function makeRecorder(context:AudioContext,samples=INPUT_BYTES/2):CaptureNode {
  if(!bufferContexts.has(context)){
    try{
      const node=new AudioWorkletNode(context,"ava-recorder",{
        channelCount:1,channelCountMode:"explicit",processorOptions:{samples},
      });
      return {
        node,
        listen(receive,failed){
          node.onprocessorerror=failed;
          node.port.onmessage=({data})=>receive(data);
        },
        close(){
          // An already queued packet can arrive during the last playback.
          // Wipe it without retaining a reference to the finished turn.
          node.port.onmessage=({data})=>data.bytes.fill(0);
          node.onprocessorerror=null;
          node.port.close();
          node.disconnect();
        },
      };
    }catch(error){
      if(!context.createScriptProcessor)throw error;
      bufferContexts.add(context);
    }
  }
  return bufferedMic(context,samples);
}

function createTurn(options: Options, context: AudioContext) {
  return {
    options: { ...options }, context, abort: new AbortController(),
    mic: undefined as MediaStream | undefined,
    recorder: undefined as CaptureNode | undefined,
    source: undefined as MediaStreamAudioSourceNode | undefined,
    input: new Uint8Array(INPUT_BYTES), length: 0, gate: makeRecordedGate(),
    output: context.createAnalyser(), samples: 0, next: 0, lastSpeech:0,
    scheduled: new Set<AudioBufferSourceNode>(), delivered:false, complete:false,
    drained: undefined as (() => void) | undefined,
    phase: "idle" as AudioPhase, timeout: 0, frame: 0,
  };
}
type Turn = ReturnType<typeof createTurn>;

function releaseMic(turn: Turn) {
  turn.mic?.getTracks().forEach(track => track.stop());
  turn.source?.disconnect();
  turn.recorder?.close();
  turn.mic = turn.source = turn.recorder = undefined;
}

// One gesture starts a conversation. The caller gates each subsequent turn. Input is finite for HTTP/1.1 QA
// proxies. Output starts as soon as the first PCM packet arrives.
export class AvaAudio<State = unknown> {
  private readonly hooks: Hooks<State>;
  private turn?: Turn;

  constructor(hooks: Hooks<State>, private readonly playback: ConversationAudio) {
    this.hooks = hooks;
  }

  private phase(turn: Turn, next: AudioPhase) {
    if (this.turn !== turn || turn.phase === next) return;
    turn.phase = next;
    this.hooks.onLevel(0);
    this.hooks.onPhase(next);
  }

  resumePlayback() {
    const turn=this.turn;
    if (!turn || document.hidden || turn.abort.signal.aborted) return;
    void turn.context.resume().then(()=>{
      if (this.turn===turn) this.hooks.onPlaybackBlocked?.(turn.context.state!=="running");
    },()=>{ if (this.turn===turn) this.hooks.onPlaybackBlocked?.(true); });
  }

  // Silence only the current playback. Keep the stream, consent, previous
  // assessment and the single microphone graph intact when someone cuts in.
  private stopOutput(turn: Turn) {
    cancelAnimationFrame(turn.frame);
    for (const node of turn.scheduled) {
      node.onended = null;
      node.stop();
      node.disconnect();
    }
    turn.scheduled.clear();
    turn.next=0;
    turn.lastSpeech=0;
    turn.drained?.();
  }

  cancel() {
    const turn = this.turn;
    if (!turn) return;
    this.turn = undefined; // Late permissions, network events and timers must be inert.
    turn.abort.abort();
    this.hooks.onPlaybackBlocked?.(false);
    window.clearTimeout(turn.timeout);
    releaseMic(turn);
    turn.input.fill(0);
    this.stopOutput(turn);
    turn.output.disconnect();
    this.playback.release();
    this.hooks.onLevel(0);
    this.hooks.onPhase("idle");
  }

  private fail(turn: Turn, message: string) {
    if (turn !== this.turn) return;
    this.cancel();
    this.hooks.onError(message);
  }

  private cutoff(turn: Turn) {
    if(this.turn!==turn)return;
    const streamed=!!turn.options.stream;
    this.cancel();
    if(this.hooks.onCutoff)this.hooks.onCutoff(streamed);
    else this.hooks.onError(streamed
      ? "Voice paused at the limit. Check the saved conversation before continuing."
      : "I stopped at the voice limit. This answer wasn’t sent. Try a shorter answer or type it.");
  }

  async start(options: Options): Promise<void> {
    if (this.turn) return;
    if (options.consent !== true) return this.hooks.onError("Please consent to audio before starting the microphone.");
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.AudioContext || document.hidden) {
      return this.hooks.onError("Voice needs a supported browser on a secure page. You can continue in text.");
    }
    let turn: Turn;
    try {
      turn = createTurn(options, this.playback.acquire());
    } catch {
      this.playback.release();
      return this.hooks.onError("This browser couldn't start audio. You can continue in text.");
    }
    this.turn = turn;
    const { context, abort } = turn;
    const signal = abort.signal;
    window.addEventListener("pagehide", () => this.cancel(), { signal });
    document.addEventListener("visibilitychange", () => { if (document.hidden) this.cancel(); }, { signal });
    const unavailable = () => this.fail(turn, "The microphone is unavailable. Check permissions or continue in text.");
    const interrupted = () => this.fail(turn, "Audio paused. Resume the conversation to reconnect your sound.");
    turn.timeout = window.setTimeout(interrupted, 8000);
    try {
      const playing = await this.playback.ready(context);
      if (signal.aborted) return;
      if (!playing) return interrupted();
      context.addEventListener("statechange", () => {
        if (context.state==="closed") return interrupted();
        // A device switch can suspend the same playback graph briefly.
        // Never reacquire the microphone or submit the question again.
        if (this.turn===turn) this.hooks.onPlaybackBlocked?.(context.state!=="running");
      }, { signal });
      window.clearTimeout(turn.timeout);
      turn.timeout = window.setTimeout(unavailable, 45_000);
      const lead=await this.playback.adopt(turn);
      if (signal.aborted || document.hidden) return this.cancel();
      const request = turn.mic ? Promise.resolve(turn.mic) : navigator.mediaDevices.getUserMedia(micOptions).then(stream => {
        if (signal.aborted) stream.getTracks().forEach(track => track.stop());
        else turn.mic = stream;
        return stream;
      });
      // Cancelling a permission prompt cannot dismiss the browser dialog.
      const mic = await Promise.race([request, new Promise<void>(resolve => {
        signal.addEventListener("abort", () => resolve(), { once: true });
      })]);
      if (!mic || signal.aborted) return;
      if (!mic.getAudioTracks().some(track => track.readyState === "live")) return unavailable();
      if (options.stream) return await this.continuous(turn,unavailable);
      if (options.greeting) {
        // Permission is local only. No capture graph exists during the introduction.
        releaseMic(turn);
        window.clearTimeout(turn.timeout);
        this.phase(turn, "thinking");
        const failed = () => this.fail(turn, "I couldn’t play the introduction. Check your conversation before continuing.");
        turn.timeout = window.setTimeout(failed, 100_000);
        try {
          const { token, revision } = options;
          const response = await fetch("/api/sessions/current/ava", {
            method: "POST", mode: "same-origin", credentials: "same-origin", redirect: "error", cache: "no-store",
            headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
            body: JSON.stringify({ action: "opening", revision, id: crypto.randomUUID() }), signal,
          });
          if (!response.ok) return failed();
          const { state, pcm } = await response.json();
          if (this.turn !== turn || signal.aborted) return;
          if (!state || typeof pcm !== "string" || pcm.length > 1_600_000 || document.hidden) return failed();
          turn.output.connect(context.destination);
          this.play(turn, pcm);
          this.hooks.onEvent({ type: "done", state });
          if (turn.scheduled.size) await new Promise<void>(resolve => { turn.drained = resolve; });
          if (this.turn === turn) this.cancel();
        } catch { failed(); }
        return;
      }
      mic.getAudioTracks().forEach(track => track.addEventListener("ended", unavailable, { signal }));
      turn.source ??= context.createMediaStreamSource(mic);
      const recorder = turn.recorder ??= makeRecorder(context);
      const capture = (data:{bytes:Uint8Array;rms:number}) => {
        if (this.turn !== turn || turn.phase !== "listening") {data.bytes.fill(0);return;}
        if(turn.length+data.bytes.length>INPUT_BYTES){data.bytes.fill(0);return this.cutoff(turn);}
        turn.input.set(data.bytes, turn.length);
        turn.length += data.bytes.length;
        this.hooks.onLevel(Math.min(1, data.rms * 6));
        const waiting=turn.gate.waiting, heard=turn.gate.detected;
        const complete=turn.gate.frame(data.rms,data.bytes.length,data.bytes);
        if (!heard && turn.gate.detected) this.hooks.onAnswerStarted?.();
        data.bytes.fill(0);
        if(waiting!==turn.gate.waiting)this.hooks.onHesitation?.(turn.gate.waiting);
        if(complete){
          // Trim only measured quiet, preserving the final consonants.
          turn.length-=turn.gate.trimBytes;
          void this.finishAnswer(turn);
        }else if(turn.length===INPUT_BYTES)this.atRecordedLimit(turn);
      };
      recorder.listen(capture,unavailable);
      if (!lead) connectMic(turn.source,recorder.node,context);
      window.clearTimeout(turn.timeout);
      const remaining=Math.max(0,AUDIO_LIMIT_SECONDS * 1000 - (lead ? performance.now()-lead.began : 0));
      turn.timeout = window.setTimeout(() => this.atRecordedLimit(turn),remaining);
      this.phase(turn, "listening");
      this.hooks.onWindow?.(remaining);
      for (const frame of lead?.frames ?? []) { capture(frame); frame.bytes.fill(0); }
    } catch(error) {
      if (signal.aborted) return;
      if(error instanceof DOMException){
        if(error.name==="NotAllowedError")return this.fail(turn,"Microphone access was denied. Allow the microphone in your browser and device settings, or continue in text.");
        if(error.name==="NotFoundError")return this.fail(turn,"No microphone was found. Select an input device or continue in text.");
        if(error.name==="NotReadableError")return this.fail(turn,"The microphone is busy or unavailable. Close other recording apps or continue in text.");
      }
      unavailable();
    }
  }

  // One microphone and playback graph for explicitly consented streaming. Audio
  // captured across a pending save is local until the next signed-in lease.
  private async continuous(turn:Turn, unavailable:()=>void) {
    const {context,abort,options}=turn;
    const signal=abort.signal;
    const valid=()=>this.turn===turn && !signal.aborted && !document.hidden;
    const url="/api/sessions/current/ava";
    const common:RequestInit={method:"POST",mode:"same-origin",credentials:"same-origin",redirect:"error",cache:"no-store",signal};
    const auth:Record<string,string>=options.token ? {Authorization:"Bearer "+options.token} : {};
    let revision:number|null=options.revision;
    let accepting=false, lastVoice=0, heardVoice=false, after=0, captured=0;
    let trailingSilence=0, savingPrevious=false, cutoffPending=false;
    let onset=makeSpeechOnset(), noise=.002, wake:(()=>void)|undefined;
    const mic=turn.mic!;
    mic.getAudioTracks().forEach(track=>track.addEventListener("ended",unavailable,{signal}));
    turn.source=context.createMediaStreamSource(mic);
    // The private exercise still stops after two listening windows.
    const maxWindows=options.clientStream ? Infinity : 2;
    const recorder=turn.recorder=makeRecorder(context,options.clientStream ? Number.MAX_SAFE_INTEGER : RATE*180);
    turn.output.connect(context.destination);
    const fail=()=>this.fail(turn,"Voice paused. Check the saved conversation before continuing.");
    const deadline=(ms:number)=>{
      window.clearTimeout(turn.timeout);
      turn.timeout=window.setTimeout(fail,ms);
    };
    let flush=()=>{};
    let pacing:number | undefined;
    const stopPacing=()=>{
      window.clearTimeout(pacing);
      pacing=undefined;
    };
    signal.addEventListener("abort",stopPacing,{once:true});
    let interrupt:Interruption | undefined=options.greeting ? new Interruption() : undefined;
    const outputDelay=()=>Math.max(0,(context.baseLatency||0)+(context.outputLatency||0));
    const discard=()=>{
      interrupt?.clear();
      interrupt=undefined;
    };
    signal.addEventListener("abort",discard,{once:true});
    const quiet=makeQuietCue(v=>this.hooks.onQuiet?.(v));
    const listen=()=>{
      if (accepting || !valid()) return;
      after=turn.next ? turn.next+outputDelay()+.18 : context.currentTime;
      accepting=true;
      heardVoice=false;
      captured=0;
      trailingSilence=0;
      lastVoice=0;
      onset=makeSpeechOnset();
      this.hooks.onWindow?.(Infinity);
    };
    recorder.listen(data=>{
      const bytes:Uint8Array=data.bytes;
      // Use capture time, not delivery time. Queued playback frames can be
      // delivered to the page long after the output graph has drained.
      if (!valid() || cutoffPending || context.state!=="running") {
        bytes.fill(0);
        return;
      }
      if (!accepting || turn.scheduled.size || !(data.capturedAt>=after)) {
        const lead=interrupt?.frame(bytes,data.capturedAt,context.currentTime,outputDelay(),noise);
        bytes.fill(0);
        if (lead) {
          this.stopOutput(turn);
          accepting=heardVoice=true;
          after=data.capturedAt+.005;
          lastVoice=performance.now();
          turn.input.set(lead);
          captured=turn.length=lead.length;
          trailingSilence=0;
          lead.fill(0);
          quiet(0);
          this.phase(turn,"listening");
          this.hooks.onAnswerStarted?.();
          this.hooks.onWindow?.((INPUT_BYTES-turn.length)/48);
          // Before "done", wake is unset and flush is inert. Only the outer
          // loop with the next saved revision can open a new network stream.
          wake?.();
        }
        return;
      }
      if (interrupt && !interrupt.cut) discard();
      if (heardVoice && captured+bytes.length>INPUT_BYTES) {
        // Count the local lead-in, queued audio and packets already sent as
        // one bounded utterance. Wait for the provider's end-of-speech event.
        bytes.fill(0);
        return;
      }
      this.phase(turn,"listening");
      this.hooks.onLevel(Math.min(1,data.rms*6));
      // Keep only a half-second of pre-roll locally. A silent room never
      // opens a network lease or runs down the transport's packet allowance.
      if (!heardVoice && turn.length+bytes.length>BYTES_PER_SECOND/2) {
        turn.input.copyWithin(0,bytes.length,turn.length);
        turn.length-=bytes.length;
      }
      if (turn.length+bytes.length>turn.input.length) return fail();
      turn.input.set(bytes,turn.length);
      turn.length+=bytes.length;
      if (heardVoice) captured+=bytes.length;
      const started=!heardVoice&&onset(data.rms,bytes);
      bytes.fill(0);
      if (!heardVoice && Number.isFinite(data.rms)) {
        // A loud first syllable must not set the floor for a softer correction.
        noise+=(Math.min(data.rms,noise*2+.002)-noise)*(data.rms<noise ? .18 : .015);
      }
      if (started) {
        heardVoice=true;
        captured=turn.length;
        this.hooks.onAnswerStarted?.();
        this.hooks.onWindow?.((INPUT_BYTES-turn.length)/48);
        wake?.();
      }
      quiet(heardVoice ? 0 : bytes.length);
      if (!heardVoice) return;
      if (data.rms>Math.max(.004,noise*1.7)) {
        lastVoice=performance.now();
        trailingSilence=0;
      } else trailingSilence+=bytes.length;
      if(captured===INPUT_BYTES && trailingSilence<2*BYTES_PER_SECOND){
        // Never replay a partial stream or start another one. A long
        // interruption may still be waiting for the previous receipt.
        if(!savingPrevious)return this.cutoff(turn);
        cutoffPending=true;
        this.phase(turn,"thinking");
        releaseMic(turn);
        turn.input.fill(0);
        turn.length=0;
        return;
      }
      flush();
    },unavailable);
    connectMic(turn.source,recorder.node,context);
    const saved=(state:State)=>{
      if (revision===null || !state || (state as {revision?:number}).revision!==revision+1) throw new Error();
      revision=savedWithoutPlayback(state) ? null : options.stream!(state);
      if (revision===null) {
        accepting=false;
        discard();
        turn.input.fill(0);
        turn.length=0;
      }
      this.hooks.onEvent({type:"done",state});
    };
    try {
      if (options.greeting) {
        deadline(82000);
        this.phase(turn,"thinking");
        const res=await fetch(url,{...common,headers:{...auth,"Content-Type":"application/json"},
          body:JSON.stringify({action:"opening",revision,id:crypto.randomUUID()})});
        if (!res.ok) throw new Error();
        const intro=await res.json();
        if (!valid()) return;
        if (typeof intro.pcm!=="string" || intro.pcm.length>1600000) throw new Error();
        this.play(turn,intro.pcm,interrupt);
        saved(intro.state);
      }
      for (let n=0;revision!==null && valid() && n<maxWindows;n++) {
        // A verified delivered event may already have started local capture
        // while the previous assessment settled. No transfer precedes its save.
        listen();
        window.clearTimeout(turn.timeout);
        if (!heardVoice) {
          await new Promise<void>(resolve=>{
            signal.addEventListener("abort",resolveOnAbort,{once:true});
            function resolveOnAbort(){ resolve(); }
            wake=()=>{ signal.removeEventListener("abort",resolveOnAbort); resolve(); };
          });
          wake=undefined;
        }
        if (!valid()) return;
        deadline(15000);
        const headers={...auth,"Content-Type":"application/octet-stream","x-ava-id":crypto.randomUUID(),"x-ava-revision":String(revision)};
        let ready=false,started=false,stopped=false,writing=false,sequence=0,total=0,received=false,complete=false,readyAt=0;
        const send=async()=>{
          if (!ready || stopped || writing || pacing!==undefined || !valid() || turn.length<4800) return;
          // A long interruption can accumulate before the last turn settles.
          // Keep 1.5 s of headroom below the server's 8 s burst limit, measured
          // conservatively from ready. Drain in whole 100 ms packets thereafter.
          const budget=(65+Math.floor((performance.now()-readyAt)/100))*4800-total;
          if (budget<4800) {
            pacing=window.setTimeout(()=>{pacing=undefined;void send();},100);
            return;
          }
          writing=true;
          const size=Math.min(48000,Math.floor(turn.length/4800)*4800,budget);
          total+=size;
          if (total>INPUT_BYTES) return fail();
          const bytes=turn.input.slice(0,size);
          turn.input.copyWithin(0,size,turn.length);
          turn.input.fill(0,turn.length-size,turn.length);
          turn.length-=size;
          try {
            const packet=await fetch(url+"/audio",{...common,headers:{...headers,"x-ava-stream":String(sequence++)},body:bytes});
            if (!packet.ok && !stopped) throw new Error();
            if (packet.ok && !(await packet.json()).listening) ready=false;
          } catch { if (!stopped && valid()) fail(); return; }
          finally { bytes.fill(0); writing=false; }
          if (!stopped) flush();
        };
        flush=()=>{void send();};
        const response=await fetch(url+"/audio",{...common,headers:{...headers,"x-ava-stream":"open",
          ...(options.clientStream ? {"x-ava-local":"1"} : {}),
          ...(options.spelling ? {"x-ava-terms":options.spelling} : {})}});
        if (!response.ok || !response.body) throw new Error();
        const reader=response.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});
        let pending="";
        while (valid()) {
          const {value,done}=await reader.read();
          if (!valid()) return;
          const lines=(pending+decoder.decode(value,{stream:!done})).split("\n");
          pending=lines.pop()!;
          if (pending.length>2000000) throw new Error();
          for (const line of lines) {
            if (!line || complete) throw new Error();
            const event=JSON.parse(line);
            if (event.type==="ready" && !ready && !started) {
              ready=true;
              readyAt=performance.now();
              deadline(AUDIO_LIMIT_SECONDS*1000+6000);
              flush();
            } else if (event.type==="started" && sequence>0 && !started) {
              started=true;
              quiet(0);
              this.phase(turn,"listening");
            } else if (event.type==="stopped" && started && !stopped) {
              stopped=true;
              savingPrevious=true;
              stopPacing();
              quiet(0);
              accepting=false;
              flush=()=>{};
              turn.input.fill(0);
              turn.length=0;
              turn.samples=0;
              discard();
              if (n+1<maxWindows) interrupt=new Interruption();
              deadline(72000);
              this.phase(turn,"thinking");
            } else if (event.type==="error") {
              return this.fail(turn,transcriptionNotice(event.code) || "Voice paused. Check the saved conversation before continuing.");
            } else if (!stopped) throw new Error();
            else if (event.type==="heard" || event.type==="text") {
              // The closing statement invites no further input. A sound in
              // the room must not interrupt the goodbye or start a new turn.
              if (event.type==="text" && event.delta===AVA_CLOSING_LINE) discard();
              this.hooks.onEvent(event);
            }
            else if (event.type==="audio") {
              if (!received && lastVoice) turn.lastSpeech=lastVoice;
              if (!received) lastVoice=0;
              received=true;
              this.play(turn,event.data,interrupt);
            } else if (event.type==="delivered" && received && options.clientStream &&
                revision!==null && event.revision===revision+1) {
              listen();
            } else if (event.type==="done" && (received || savedWithoutPlayback(event.state))) {
              complete=true;
              saved(event.state);
              savingPrevious=false;
              if(cutoffPending)return this.cutoff(turn);
            } else throw new Error();
          }
          if (done) break;
        }
        if (!complete || pending) throw new Error();
        if (revision===null) accepting=false;
      }
      accepting=false;
      releaseMic(turn);
      if (turn.scheduled.size) await new Promise<void>(resolve=>{turn.drained=resolve;});
      if (valid()) this.cancel();
    } catch { if (valid()) fail(); }
  }

  private atRecordedLimit(turn:Turn) {
    if(this.turn!==turn || turn.phase!=="listening")return;
    if(!turn.gate.detected)return this.fail(turn,"I couldn't hear enough audio. Please try again or continue in text.");
    // A timeout cannot commit a partial thought as an answer.
    this.cutoff(turn);
  }

  private async finishAnswer(turn:Turn): Promise<void> {
    if (this.turn!==turn || turn.phase !== "listening") return;
    window.clearTimeout(turn.timeout);
    releaseMic(turn);
    if (turn.length < RATE / 2 || !turn.gate.detected) {
      return this.fail(turn, "I couldn't hear enough audio. Please try again or continue in text.");
    }
    this.phase(turn, "thinking");
    turn.timeout = window.setTimeout(() => this.fail(turn, "Voice timed out. Refresh your session before retrying."), 120_000);
    try {
      const { revision, token } = turn.options;
      const response = await fetch("/api/sessions/current/ava/audio", {
        method: "POST", mode: "same-origin", credentials: "same-origin", redirect: "error", cache: "no-store",
        headers: {
          "Content-Type": "application/octet-stream",
          "x-ava-id": crypto.randomUUID(), "x-ava-revision": String(revision), "x-ava-local": "1",
          ...(turn.options.spelling ? { "x-ava-terms": turn.options.spelling } : {}),
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: turn.input.slice(turn.gate.startByte, turn.length), signal: turn.abort.signal,
      });
      turn.input.fill(0);
      if (this.turn !== turn) return;
      if (!response.ok || !response.body) throw new Error();
      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8", { fatal: true });
      turn.output.connect(turn.context.destination);
      let pending = "", complete = false, savedSilently=false;
      while (true) {
        const { value, done } = await reader.read();
        if (this.turn !== turn) return;
        pending += decoder.decode(value, { stream: !done });
        const lines = pending.split("\n");
        pending = done ? "" : lines.pop()!;
        if (pending.length > 4_000_000) throw new Error();
        for (const line of lines) {
          if (!line.trim()) continue;
          if (this.turn !== turn) return;
          if (complete || line.length > 4_000_000) throw new Error();
          const event = JSON.parse(line);
          if (event.type === "error") {
            const message = transcriptionNotice(event.code);
            if (message) return this.fail(turn, message);
            throw new Error();
          }
          if (event.type === "audio" && typeof event.data === "string") this.play(turn, event.data);
          else if (event.type === "text" && typeof event.delta === "string") this.hooks.onEvent(event);
          else if (event.type === "heard" && typeof event.transcript === "string") this.hooks.onEvent(event);
          else if (event.type==="delivered" && event.revision===revision+1 && turn.samples && !turn.delivered) {
            turn.delivered=true;
            if (!turn.scheduled.size) this.prime(turn);
          }
          else if (event.type === "done" && event.state && typeof event.state === "object") {
            savedSilently=savedWithoutPlayback(event.state) && event.state.revision===revision+1;
            turn.complete=complete = true;
            this.hooks.onEvent(event);
          } else throw new Error(); // Includes provider errors. Never surface raw upstream messages.
        }
        if (done) break;
      }
      if (!complete || (!turn.samples && !savedSilently)) throw new Error();
      if (turn.scheduled.size) await new Promise<void>(resolve => { turn.drained = resolve; });
      if (this.turn === turn) this.cancel();
    } catch {
      this.fail(turn, "I couldn’t confirm the voice reply. Let’s check what was saved.");
    }
  }

  private prime(turn: Turn) {
    if (this.turn!==turn || !turn.delivered || turn.complete || turn.abort.signal.aborted || document.hidden) return;
    this.playback.prime(turn.options.revision+1,rms=>{
      if (this.turn!==turn || turn.complete) return;
      this.phase(turn,"listening");
      this.hooks.onLevel(Math.min(1,rms*6));
    },()=>{
      this.hooks.onError("The last answer is taking longer to save. I paused the microphone. Please check the transcript before continuing.");
    });
  }
  private play(turn: Turn, encoded: string, interrupt?: Interruption) {
    if (turn.delivered) throw new Error("unexpected_audio");
    const bytes = atob(encoded);
    if (!bytes.length || bytes.length % 2 || (turn.samples += bytes.length / 2) > RATE * 60) throw new Error();
    if (interrupt?.cut) return; // Late audio belongs to the silenced reply.
    const { context, output, scheduled } = turn;
    const buffer = context.createBuffer(1, bytes.length / 2, RATE);
    const pcm = buffer.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) {
      const word = bytes.charCodeAt(i * 2) | (bytes.charCodeAt(i * 2 + 1) << 8);
      pcm[i] = (word >= 32768 ? word - 65536 : word) / 32768;
    }
    const node = context.createBufferSource();
    node.buffer = buffer;
    node.connect(output);
    const first = !scheduled.size;
    // Add one small cushion on the first packet and after a genuine underrun.
    // Contiguous packets retain sample-accurate scheduling.
    const now=context.currentTime;
    const start = turn.next>now ? turn.next : now+.08;
    turn.next = start + buffer.duration;
    interrupt?.add(start,pcm);
    node.onended = () => {
      if (!scheduled.delete(node)) return;
      node.disconnect();
      if (scheduled.size || this.turn !== turn) return;
      cancelAnimationFrame(turn.frame);
      if (turn.drained) turn.drained();
      else if (turn.delivered && !turn.complete) this.prime(turn);
      else this.phase(turn, "thinking");
    };
    node.start(start);
    scheduled.add(node);
    if (!first) return;
    const levels = new Float32Array(output.fftSize);
    const meter = () => {
      if (this.turn !== turn || !scheduled.size) return;
      if (context.state === "running" && context.currentTime >= start) {
        this.phase(turn, "speaking");
        output.getFloatTimeDomainData(levels);
        let sum = 0;
        for (const level of levels) sum += level * level;
        if (turn.lastSpeech && Math.sqrt(sum/levels.length)>.001) {
          // Browser estimate only. A render callback cannot prove speaker output.
          performance.measure("Ava • voice activity to render",{start:turn.lastSpeech,end:performance.now()});
          turn.lastSpeech=0;
        }
        this.hooks.onLevel(Math.min(1, Math.sqrt(sum / levels.length) * 6));
      } else this.phase(turn, "thinking");
      turn.frame = requestAnimationFrame(meter);
    };
    meter();
  }
}
