'use strict';

// Preload only inside the disposable browser acceptance job. There is no
// network fallback, and no real input audio is saved or transcribed.
const { randomUUID } = require('node:crypto');
const env = process.env;
if (env.GITHUB_ACTIONS !== 'true' || env.IMPRINT_ACCEPTANCE_SYNTHETIC !== '1' ||
    env.IMPRINT_OPENAI_API_KEY !== 'e441-fixture-only') {
  throw new Error('Synthetic socket requires the isolated acceptance fixture');
}

const model = 'gpt-realtime-2.1';
const transcript = 'Morrow Skin is a pre-launch skincare brand in Lagos.';
const frame = Buffer.alloc(4800); // 100 ms, 24 kHz signed PCM16 mono
for (let i = 0; i < 2400; ++i) {
  frame.writeInt16LE(Math.round(7600 * Math.sin(2 * Math.PI * 660 * i / 24000)), i * 2);
}
const tone = frame.toString('base64');

globalThis.WebSocket = class SyntheticSocket {
  phase = 'connecting';
  bytes = 0;
  timer = null;

  constructor(url, options) {
    if (String(url) !== 'wss://api.openai.com/v1/realtime?model=' + model ||
        options?.headers?.Authorization !== 'Bearer e441-fixture-only') {
      throw new Error('Unexpected WebSocket request in acceptance test');
    }
    require('node:fs').appendFileSync('/tmp/e441-provider-calls.log','socket\n');
    queueMicrotask(() => {
      if (this.phase !== 'connecting') return;
      this.phase = 'configure';
      this.emit('session.created', { session: { model } });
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
      if (audio.input.turn_detection !== null || audio.input.transcription.model !== 'gpt-transcribe' ||
          !pcm(audio.input.format) || !pcm(audio.output.format) || audio.output.voice !== 'marin' ||
          output_modalities?.[0] !== 'audio' || max_output_tokens !== 384) {
        throw new Error('Invalid acceptance session configuration');
      }
      this.phase = 'upload';
      this.emit('session.updated', { session: { ...event.session, model } });
      return;
    }
    if (this.phase === 'upload' && event.type === 'input_audio_buffer.append') {
      const pcm = Buffer.from(event.audio, 'base64');
      this.bytes += pcm.length;
      if (!pcm.length || pcm.length % 2 || this.bytes > 1200000 || pcm.toString('base64') !== event.audio) {
        throw new Error('Invalid acceptance audio frame');
      }
      return;
    }
    if (this.phase === 'upload' && event.type === 'input_audio_buffer.commit' && this.bytes >= 4800) {
      const item_id = 'fixture-' + randomUUID();
      this.phase = 'transcribing';
      this.emit('input_audio_buffer.committed', { item_id });
      this.timer = setTimeout(() => {
        this.phase = 'supervise';
        this.emit('conversation.item.input_audio_transcription.completed', {
          item_id, transcript, usage: { type: 'duration', seconds: this.bytes / 48000 },
        });
      }, 300);
      return;
    }
    if (this.phase === 'supervise' && event.type === 'response.create') {
      const line = JSON.parse(event.response.instructions.split('\n').at(-1));
      if (typeof line !== 'string' || !line.trim() || event.response.input !== undefined) {
        throw new Error('Expected a supervised reply to the existing audio item');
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
        // Simulated accounting fields exercise the parser only.
        this.emit('response.done', { response: { id, status: 'completed', usage: {
          input_tokens: 20, output_tokens: 22,
          input_token_details: { text_tokens: 10, audio_tokens: 10, cached_tokens: 0 },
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
