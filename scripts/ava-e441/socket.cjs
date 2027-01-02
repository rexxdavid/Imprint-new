'use strict';

// Preload only inside the disposable browser acceptance job. There is no
// network fallback, and no real input audio is saved or transcribed.
const { randomUUID } = require('node:crypto');
const env = process.env;
if (env.GITHUB_ACTIONS !== 'true' || env.IMPRINT_ACCEPTANCE_SYNTHETIC !== '1' ||
    env.IMPRINT_OPENROUTER_API_KEY !== 'e441-fixture-only') {
  throw new Error('Synthetic socket requires the isolated acceptance fixture');
}

const model = 'gpt-realtime-2.1';
const routing = encodeURIComponent(JSON.stringify({ only: ['azure'], order: ['azure'], allow_fallbacks: false }));
const frame = Buffer.alloc(4800); // 100 ms, 24 kHz signed PCM16 mono
for (let i = 0; i < 2400; ++i) {
  frame.writeInt16LE(Math.round(7600 * Math.sin(2 * Math.PI * 660 * i / 24000)), i * 2);
}
const tone = frame.toString('base64');

globalThis.WebSocket = class SyntheticSocket {
  phase = 'connecting';
  get readyState() { return this.phase==='closed'?3:this.phase==='connecting'?0:1; }
  bytes = 0;
  timer = null;

  constructor(url, options) {
    if (String(url) !== 'wss://openrouter.ai/api/alpha/realtime?model=' + encodeURIComponent('openai/' + model) + '&provider=' + routing ||
        options?.headers?.Authorization !== 'Bearer e441-fixture-only') {
      throw new Error('Unexpected WebSocket request in acceptance test');
    }
    require('node:fs').appendFileSync('/tmp/e441-provider-calls.log','socket\n');
    queueMicrotask(() => {
      if (this.phase !== 'connecting') return;
      this.phase = 'configure';
      this.emit('session.created', { provider: 'Azure', session: { model } });
    });
  }

  emit(type, fields) {
    if (this.phase !== 'closed') this.onmessage?.({ data: JSON.stringify({ type, ...fields }) });
  }

  send(data) {
    const event = JSON.parse(data);
    if (this.phase === 'configure' && event.type === 'session.update') {
      const { audio, output_modalities, max_output_tokens } = event.session;
      const pcm = fmt => fmt?.type === 'audio/pcm' && fmt.rate === 24000;
      const vad=audio.input.turn_detection;
      this.streaming=vad?.type==='server_vad' && vad.silence_duration_ms===2000 &&
        vad.threshold===0.5 && vad.prefix_padding_ms===300 && !vad.idle_timeout_ms && !Object.hasOwn(event.session,'reasoning') &&
        vad.create_response===false && vad.interrupt_response===false;
      if ((!this.streaming && vad!==null) || audio.input.transcription !== null ||
          !pcm(audio.input.format) || !pcm(audio.output.format) || audio.output.voice !== 'marin' ||
          output_modalities?.[0] !== 'audio' || max_output_tokens !== 768) {
        throw new Error('Invalid acceptance session configuration');
      }
      this.phase = 'upload';
      this.emit('session.updated', { session: { ...event.session, model } });
      return;
    }
    if (this.phase === 'upload' && event.type === 'input_audio_buffer.append') {
      const pcm = Buffer.from(event.audio, 'base64');
      this.bytes += pcm.length;
      if (!pcm.length || pcm.length % 2 || this.bytes > 60 * 48000 || pcm.toString('base64') !== event.audio) {
        throw new Error('Invalid acceptance audio frame');
      }
      if (this.streaming && this.bytes===38400) {
        this.item_id='vad-'+randomUUID();
        this.emit('input_audio_buffer.speech_started',{item_id:this.item_id});
      }
      if (this.streaming && this.bytes===134400) {
        this.phase='supervise';
        this.emit('input_audio_buffer.speech_stopped',{item_id:this.item_id});
        this.emit('input_audio_buffer.committed',{item_id:this.item_id});
      }
      return;
    }
    if (this.streaming && event.type==='input_audio_buffer.clear') return this.emit('input_audio_buffer.cleared',{});
    if (!this.streaming && this.phase === 'upload' && event.type === 'input_audio_buffer.commit' && this.bytes >= 4800) {
      const item_id = 'fixture-' + randomUUID();
      this.phase = 'supervise';
      this.emit('input_audio_buffer.committed', { item_id });
      return;
    }
    const intro = this.phase === 'upload' && !this.bytes;
    if ((intro || this.phase === 'supervise') && event.type === 'response.create') {
      const proposal = JSON.parse(event.response.instructions.split('\n').at(-1));
      const line = Array.isArray(proposal) ? proposal[0] : proposal;
      const direct = Array.isArray(proposal);
      const expected = direct ? 'instructions' : 'input,instructions';
      if (typeof line !== 'string' || !line.trim() || Object.keys(event.response).sort().join() !== expected ||
          (!direct && (!Array.isArray(event.response.input) || event.response.input.length))) {
        throw new Error('Expected the approved narration or the isolated QA question list');
      }
      this.phase = 'responding';
      const id = 'fixture-' + randomUUID();
      this.emit('response.created', { response: { id } });
      this.emit('response.output_audio_transcript.delta', { response_id: id, delta: line });
      let chunks = 0;
      const play = () => {
        if (this.phase !== 'responding') return;
        this.emit('response.output_audio.delta', { response_id: id, delta: tone });
        if (++chunks < 13) {
          this.timer = setTimeout(play, 25);
          return;
        }
        this.emit('response.output_audio_transcript.done', { response_id: id, transcript: line });
        this.phase='upload';
        this.bytes=0;
        // Simulated accounting fields exercise the parser only.
        this.emit('response.done', { response: { id, status: 'completed', usage: {
          input_tokens: 20, output_tokens: 22,
          input_token_details: { text_tokens: direct ? 10 : 20, audio_tokens: direct ? 10 : 0, cached_tokens: 0 },
          output_token_details: { text_tokens: 2, audio_tokens: 20 },
        } } });
      };
      play();
      return;
    }
    throw new Error('Unexpected acceptance WebSocket event');
  }

  close() {
    if (this.phase === 'closed') return;
    this.phase = 'closed';
    clearTimeout(this.timer);
    this.onclose?.();
  }
};
