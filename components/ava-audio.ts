"use client";

export type AudioPhase = "idle" | "listening" | "thinking" | "speaking";
export type AudioEvent<State> =
  | { type: "text"; delta: string }
  | { type: "heard"; transcript: string }
  | { type: "done"; state: State };

type Hooks<State> = {
  onPhase: (phase: AudioPhase) => void;
  onLevel: (level: number) => void;
  onEvent: (event: AudioEvent<State>) => void;
  onError: (message: string) => void;
};
type Options = { consent: boolean; greeting?: boolean; revision: number; token?: string | null; spelling?: string };
const RATE = 24000;
export const AUDIO_LIMIT_SECONDS = 25;
const INPUT_BYTES = AUDIO_LIMIT_SECONDS * RATE * 2;
const QUIET_BYTES = 2.5 * RATE * 2;

function createTurn(options: Options) {
  const context = new AudioContext();
  return {
    options: { ...options }, context, abort: new AbortController(),
    mic: undefined as MediaStream | undefined,
    recorder: undefined as AudioWorkletNode | undefined,
    source: undefined as MediaStreamAudioSourceNode | undefined,
    input: new Uint8Array(INPUT_BYTES), length: 0, peak: 0,
    output: context.createAnalyser(), samples: 0, next: 0,
    scheduled: new Set<AudioBufferSourceNode>(),
    drained: undefined as (() => void) | undefined,
    phase: "idle" as AudioPhase, timeout: 0, frame: 0,
  };
}
type Turn = ReturnType<typeof createTurn>;

function releaseMic(turn: Turn) {
  turn.mic?.getTracks().forEach(track => track.stop());
  turn.source?.disconnect();
  turn.recorder?.port.close();
  turn.recorder?.disconnect();
  turn.mic = turn.source = turn.recorder = undefined;
}

// One gesture starts a conversation. The caller gates each subsequent turn. Input is finite for HTTP/1.1 QA
// proxies. Output starts as soon as the first PCM packet arrives.
export class AvaAudio<State = unknown> {
  private readonly hooks: Hooks<State>;
  private turn?: Turn;

  constructor(hooks: Hooks<State>) {
    this.hooks = hooks;
  }

  private phase(turn: Turn, next: AudioPhase) {
    if (this.turn !== turn || turn.phase === next) return;
    turn.phase = next;
    this.hooks.onLevel(0);
    this.hooks.onPhase(next);
  }

  cancel() {
    const turn = this.turn;
    if (!turn) return;
    this.turn = undefined; // Late permissions, network events and timers must be inert.
    turn.abort.abort();
    window.clearTimeout(turn.timeout);
    cancelAnimationFrame(turn.frame);
    releaseMic(turn);
    turn.input.fill(0);
    for (const node of turn.scheduled) {
      node.onended = null;
      node.stop();
      node.disconnect();
    }
    turn.scheduled.clear();
    turn.drained?.();
    turn.output.disconnect();
    void turn.context.close().catch(() => {});
    this.hooks.onLevel(0);
    this.hooks.onPhase("idle");
  }

  private fail(turn: Turn, message: string) {
    if (turn !== this.turn) return;
    this.cancel();
    this.hooks.onError(message);
  }

  async start(options: Options): Promise<void> {
    if (this.turn) return;
    if (options.consent !== true) return this.hooks.onError("Please consent to audio before starting the microphone.");
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.AudioContext || document.hidden) {
      return this.hooks.onError("Voice needs a supported browser on a secure page. You can continue in text.");
    }
    let turn: Turn;
    try {
      turn = createTurn(options);
    } catch {
      return this.hooks.onError("This browser couldn't start audio. You can continue in text.");
    }
    this.turn = turn;
    const { context, abort } = turn;
    const signal = abort.signal;
    window.addEventListener("pagehide", () => this.cancel(), { signal });
    document.addEventListener("visibilitychange", () => { if (document.hidden) this.cancel(); }, { signal });
    const unavailable = () => this.fail(turn, "The microphone is unavailable. Check permissions or continue in text.");
    turn.timeout = window.setTimeout(unavailable, 45_000);
    try {
      await Promise.all([context.resume(), context.audioWorklet.addModule("/ava-processor.js")]);
      if (signal.aborted) return;
      const request = navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: false }, video: false,
      }).then(stream => {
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
      turn.source = context.createMediaStreamSource(mic);
      const recorder = turn.recorder = new AudioWorkletNode(context, "ava-recorder", {
        channelCount: 1, channelCountMode: "explicit", processorOptions: { samples: INPUT_BYTES / 2 },
      });
      recorder.onprocessorerror = unavailable;
      let voiced = 0, quiet = 0;
      recorder.port.onmessage = ({ data }) => {
        if (this.turn !== turn || turn.phase !== "listening") return;
        turn.input.set(data.bytes, turn.length);
        turn.length += data.bytes.length;
        turn.peak = Math.max(turn.peak, data.rms);
        this.hooks.onLevel(Math.min(1, data.rms * 6));
        // An energy gate, not speech recognition. Ignore isolated clicks and
        // leave the manual send button available in noisier surroundings.
        if (data.rms >= .01) voiced += data.bytes.length;
        quiet = data.rms < .005 ? quiet + data.bytes.length : 0;
        if (voiced >= .12 * RATE * 2 && quiet >= QUIET_BYTES) {
          turn.length -= quiet - .4 * RATE * 2;
          void this.send();
        } else if (turn.length === INPUT_BYTES) void this.send();
      };
      turn.source.connect(recorder).connect(context.destination);
      window.clearTimeout(turn.timeout);
      turn.timeout = window.setTimeout(() => { if (this.turn === turn) void this.send(); }, AUDIO_LIMIT_SECONDS * 1000);
      this.phase(turn, "listening");
    } catch {
      unavailable();
    }
  }

  async send(): Promise<void> {
    const turn = this.turn;
    if (!turn || turn.phase !== "listening") return;
    window.clearTimeout(turn.timeout);
    releaseMic(turn);
    if (turn.length < RATE / 2 || turn.peak < .002) {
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
          "x-ava-id": crypto.randomUUID(), "x-ava-revision": String(revision),
          ...(turn.options.spelling ? { "x-ava-terms": turn.options.spelling } : {}),
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: turn.input.slice(0, turn.length), signal: turn.abort.signal,
      });
      turn.input.fill(0);
      if (this.turn !== turn) return;
      if (!response.ok || !response.body) throw new Error();
      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8", { fatal: true });
      turn.output.connect(turn.context.destination);
      let pending = "", complete = false;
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
          if (event.type === "audio" && typeof event.data === "string") this.play(turn, event.data);
          else if (event.type === "text" && typeof event.delta === "string") this.hooks.onEvent(event);
          else if (event.type === "heard" && typeof event.transcript === "string") this.hooks.onEvent(event);
          else if (event.type === "done" && event.state && typeof event.state === "object") {
            complete = true;
            this.hooks.onEvent(event);
          } else throw new Error(); // Includes provider errors. Never surface raw upstream messages.
        }
        if (done) break;
      }
      if (!complete || !turn.samples) throw new Error();
      if (turn.scheduled.size) await new Promise<void>(resolve => { turn.drained = resolve; });
      if (this.turn === turn) this.cancel();
    } catch {
      this.fail(turn, "Voice was interrupted. Check your saved conversation before trying again.");
    }
  }

  private play(turn: Turn, encoded: string) {
    const bytes = atob(encoded);
    if (!bytes.length || bytes.length % 2 || (turn.samples += bytes.length / 2) > RATE * 60) throw new Error();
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
    const start = Math.max(turn.next, context.currentTime);
    turn.next = start + buffer.duration;
    node.onended = () => {
      node.disconnect();
      scheduled.delete(node);
      if (scheduled.size || this.turn !== turn) return;
      cancelAnimationFrame(turn.frame);
      if (turn.drained) turn.drained();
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
        this.hooks.onLevel(Math.min(1, Math.sqrt(sum / levels.length) * 6));
      } else this.phase(turn, "thinking");
      turn.frame = requestAnimationFrame(meter);
    };
    meter();
  }
}
