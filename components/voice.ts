import { INTRO } from "../src/lib/questions";
import { STATUS_SPOKEN } from "../src/lib/status";
import { speechPieces } from "../src/lib/speech-pieces";

export { INTRO, STATUS_SPOKEN };

export type VoiceStep = { clip?: string; say?: string };

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { resultIndex: number; results: { isFinal: boolean; 0: { transcript: string } }[] }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

function recognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function inputMethod(): "webspeech" | "recorder" | "typing" {
  if (typeof window === "undefined") return "typing";
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const media = Boolean(navigator.mediaDevices?.getUserMedia);
  if (recognitionCtor() && !ios) return "webspeech";
  if (media) return "recorder";
  if (recognitionCtor()) return "webspeech";
  return "typing";
}

export function methodLabel(): string {
  const method = inputMethod();
  if (method === "webspeech") return "Live captions may use the browser speech service. If they fail, temporary local audio can be transcribed on your device.";
  if (method === "recorder") return "This browser records your answer and transcribes it on your device. It is not sent to a transcription service.";
  return "This browser can't open the microphone here. You can type every answer.";
}

let playToken = 0;
let currentAudio: HTMLAudioElement | null = null;
let cancelPlayback: (() => void) | null = null;

function stopAudio() {
  playToken += 1;
  cancelPlayback?.();
  cancelPlayback = null;
  if (currentAudio) {
    currentAudio.pause();
    currentAudio = null;
  }
  if (typeof window !== "undefined" && window.speechSynthesis) window.speechSynthesis.cancel();
}

// A clip completes only on the ended event. Pause/stall/error is not success.
function playUrl(url: string, token: number): Promise<boolean> {
  return new Promise((resolve) => {
    if (token !== playToken) return resolve(false);
    const audio = new Audio(url);
    currentAudio = audio;
    audio.preload = "auto";
    let settled = false;
    let timer: ReturnType<typeof setTimeout>;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      audio.onended = audio.onerror = audio.onpause = audio.ontimeupdate = null;
      if (!ok) audio.pause();
      if (currentAudio === audio) currentAudio = null;
      if (cancelPlayback === cancel) cancelPlayback = null;
      resolve(ok);
    };
    const cancel = () => finish(false);
    cancelPlayback = cancel;
    const arm = () => { clearTimeout(timer); timer = setTimeout(() => finish(false), 20000); };
    arm();
    audio.ontimeupdate = arm;
    audio.onended = () => finish(true);
    audio.onerror = () => finish(false);
    audio.onpause = () => { if (!audio.ended) finish(false); };
    audio.play().catch(() => finish(false));
  });
}

type KokoroVoice = { generate: (text: string, options: { voice: string }) => Promise<{ toBlob?: () => Blob; audio?: Float32Array; sampling_rate?: number }> };
let kokoroPromise: Promise<KokoroVoice> | null = null;

function loadKokoro(): Promise<KokoroVoice> {
  kokoroPromise ??= import("kokoro-js").then(async (mod) => {
    const tts = await mod.KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", { dtype: "q8", device: "wasm" });
    return tts as unknown as KokoroVoice;
  });
  return kokoroPromise;
}

function wavBlob(samples: Float32Array, rate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const write = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, samples.length * 2, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buffer], { type: "audio/wav" });
}

let voiceMode: "pending" | "heart" | "device" = "pending";
let spokeHeart = false;

function currentVoice(): "pending" | "heart" | "device" {
  return voiceMode;
}

export function preloadKokoro(): void {
  if (voiceMode === "device") return;
  void loadKokoro()
    .then(() => {
      if (voiceMode === "pending") voiceMode = "heart";
    })
    .catch(() => {
      if (voiceMode === "pending") voiceMode = "device";
    });
}

async function deviceSpeak(text: string, token: number): Promise<boolean> {
  if (!text.trim() || token !== playToken || typeof window === "undefined" || !window.speechSynthesis) return false;
  return new Promise<boolean>((resolve) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en";
    utterance.rate = 0.95;
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      utterance.onend = utterance.onerror = null;
      if (cancelPlayback === cancel) cancelPlayback = null;
      resolve(ok);
    };
    const cancel = () => finish(false);
    const timer = setTimeout(() => { finish(false); window.speechSynthesis.cancel(); }, Math.max(20000, text.length * 170));
    cancelPlayback = cancel;
    utterance.onend = () => finish(true);
    utterance.onerror = () => finish(false);
    try { window.speechSynthesis.speak(utterance); } catch { finish(false); }
  });
}

let manifestPromise: Promise<Record<string, { file: string; text?: string }>> | null = null;

function loadManifest() {
  manifestPromise ??= fetch("/voice/manifest.json", {signal: AbortSignal.timeout(10000)})
    .then((response) => (response.ok ? response.json() : { lines: {} }))
    .then((data: { lines?: Record<string, { file: string; text?: string }> }) => data.lines ?? {})
    .catch(() => { manifestPromise = null; return {}; });
  return manifestPromise;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function logPlay(kind: "clip" | "kokoro" | "device", text: string) {
  console.info("ava-play", JSON.stringify({ kind, text }));
}

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function generatedClip(text: string, voice: KokoroVoice): Promise<Blob | null> {
  const raw = await voice.generate(text, { voice: "af_heart" });
  if (typeof raw.toBlob === "function") return raw.toBlob();
  if (raw.audio) return wavBlob(raw.audio, raw.sampling_rate || 24000);
  return null;
}

async function speakUnclipped(text: string, token: number, onStatus?: (message: string) => void): Promise<boolean> {
  if (token !== playToken) return false;
  if (currentVoice() !== "device") {
    onStatus?.("Preparing Ava's voice…");
    const voice = await withTimeout(loadKokoro().catch(() => null), 15000);
    if (token !== playToken) return false;
    const blob = voice ? await withTimeout(generatedClip(text, voice).catch(() => null), 15000) : null;
    if (token !== playToken) return false;
    if (blob) {
      logPlay("kokoro", text);
      spokeHeart = true;
      voiceMode = "heart";
      const url = URL.createObjectURL(blob);
      try { if (await playUrl(url, token)) return true; } finally { URL.revokeObjectURL(url); }
    }
  }
  if (token !== playToken) return false;
  onStatus?.("Using your device's voice for this line.");
  logPlay("device", text);
  return deviceSpeak(text, token);
}

export async function playLines(lines: string[], onStatus?: (message: string) => void) {
  const spoken = lines.map((line) => line.trim()).filter(Boolean);
  if (spoken.length === 0) return;
  stopAudio();
  const token = playToken;
  const manifest = await loadManifest();
  if (token !== playToken) return;
  // Match the exact recorded text directly; crypto.subtle is unavailable on some browsers.
  const byText = new Map(Object.values(manifest).filter(entry => entry.text).map(entry => [entry.text!.trim(), entry.file]));
  const known = [...byText.keys()];
  onStatus?.("Ava is speaking…");
  for (const line of spoken) {
    for (const part of speechPieces(line, known)) {
      if (token !== playToken) return;
      const file = byText.get(part);
      let played = false;
      if (file) {
        logPlay("clip", part);
        played = await playUrl(`/voice/${file}`, token);
        if (!played && token === playToken) {
          onStatus?.("Replaying a line that was interrupted…");
          played = await playUrl(`/voice/${file}`, token);
        }
      }
      if (token !== playToken) return;
      if (!played) played = await speakUnclipped(part, token, onStatus);
      if (token !== playToken) return;
      if (!played) {
        onStatus?.("Ava's audio was interrupted. Tap Hear it again to replay, or read the question.");
        return; // Never silently jump to the next line.
      }
      onStatus?.("Ava is speaking…");
    }
  }
  if (token === playToken) onStatus?.("");
}

let quiet: Promise<void> = Promise.resolve();
let speakGen = 0;
const speakingWatchers = new Set<(value: boolean) => void>();

export function whenQuiet(): Promise<void> {
  return quiet;
}

export function watchSpeaking(cb: (value: boolean) => void) {
  speakingWatchers.add(cb);
  return () => speakingWatchers.delete(cb);
}

function setSpeaking(value: boolean) {
  for (const cb of speakingWatchers) cb(value);
}

export function stopSpeaking() {
  stopAudio();
  speakGen++;
  quiet = Promise.resolve();
  setSpeaking(false);
}

export async function playSpoken(lines: string[], onStatus?: (message: string) => void) {
  const gen = ++speakGen;
  setSpeaking(true);
  const run = playLines(lines, onStatus).then(
    () => undefined,
    () => { if (gen === speakGen) onStatus?.("Audio could not finish. Tap Hear it again, or read the question."); },
  );
  quiet = run;
  try {
    await run;
  } finally {
    if (gen === speakGen) setSpeaking(false);
  }
}

let whisperPromise: Promise<(audio: Float32Array) => Promise<{ text?: string }>> | null = null;

function loadWhisper(onStatus?: (message: string) => void): Promise<(audio: Float32Array) => Promise<{ text?: string }>> {
  whisperPromise ??= (async () => {
    onStatus?.("Downloading on-device transcription (first time only)…");
    const mod = await import("@huggingface/transformers");
    mod.env.allowLocalModels = false;
    const pipeline = (await mod.pipeline("automatic-speech-recognition", "Xenova/whisper-tiny.en", {
      dtype: "q8",
      device: "wasm",
    })) as unknown as (audio: Float32Array) => Promise<{ text?: string } | Array<{ text?: string }>>;
    return async (audio: Float32Array) => {
      const result = await pipeline(audio);
      const row = Array.isArray(result) ? result[0] : result;
      return { text: row?.text ?? "" };
    };
  })();
  return whisperPromise;
}

async function to16k(blob: Blob): Promise<Float32Array> {
  const context = new AudioContext();
  const decoded = await context.decodeAudioData(await blob.arrayBuffer());
  const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * 16000), 16000);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  const rendered = await offline.startRendering();
  await context.close();
  return rendered.getChannelData(0);
}

export type Capture = { stop: () => Promise<{ text: string; blob: Blob | null }>; cancel: () => void };

export async function startCapture(handlers: { onStatus: (message: string) => void; onText: (text: string, interim: boolean) => void; preferRecorder?: boolean }): Promise<Capture> {
  const Ctor = recognitionCtor();
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
  let stream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let mime = "";
  const chunks: Blob[] = [];
  handlers.onStatus("Allow the microphone when your browser asks. You can type instead at any time.");
  try {
    if (navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined") {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find(item => MediaRecorder.isTypeSupported(item)) ?? "";
      recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recorder.start(1000);
    }
  } catch { stream?.getTracks().forEach(track => track.stop()); stream = null; recorder = null; }
  if (!recorder && (!Ctor || handlers.preferRecorder)) throw new Error("Recording is unavailable. Try live captions or type your answer.");
  let live = "", interim = "";
  let recognition: SpeechRecognitionLike | null = null;
  let recognitionEnded = true, stopping = false, cancelled = false, captionGap = false;
  let restart: ReturnType<typeof setTimeout> | undefined;
  let endWait: (() => void) | null = null;
  const emit = () => { if (!cancelled) handlers.onText([live, interim].filter(Boolean).join(" ").trim(), Boolean(interim)); };
  const useSpeech = Boolean(Ctor) && !handlers.preferRecorder && !ios;
  const startRecognition = () => {
    if (!Ctor || stopping || cancelled) return;
    const session = new Ctor();
    recognition = session;
    recognitionEnded = false;
    session.lang = "en";
    session.continuous = true;
    session.interimResults = true;
    const committed = new Set<number>();
    let hardError = false;
    session.onresult = event => {
      if (cancelled || recognition !== session) return;
      interim = "";
      for (let i = 0; i < event.results.length; i++) {
        const piece = event.results[i][0]?.transcript ?? "";
        if (event.results[i].isFinal) {
          if (!committed.has(i)) { live = [live, piece].filter(Boolean).join(" "); committed.add(i); }
        } else interim = [interim, piece].filter(Boolean).join(" ");
      }
      emit();
      if (!stopping) handlers.onStatus("Listening. Take your time, then press Stop.");
    };
    session.onerror = event => {
      if (cancelled || stopping || recognition !== session) return;
      captionGap = true;
      hardError = ["not-allowed", "service-not-allowed", "audio-capture"].includes(event.error);
      handlers.onStatus(recorder ? "Live captions paused; your recording is continuing." : "Captions paused. Check the transcript before sending.");
    };
    session.onend = () => {
      if (recognition !== session) return;
      recognitionEnded = true;
      endWait?.();
      if (stopping || cancelled) return;
      captionGap = true;
      if (!hardError) {
        // Only onend schedules a restart; onerror must not start a competing recognizer.
        restart = setTimeout(startRecognition, 350);
      }
    };
    try { session.start(); } catch { recognitionEnded = true; captionGap = true; }
  };
  if (useSpeech || (!recorder && Ctor)) startRecognition();
  handlers.onStatus(recorder ? "Recording. Speak naturally, then press Stop." : "Listening. Speak naturally, then press Stop.");
  // Load the local model only if needed after capture; don't contend with audio/mic during playback.
  let finished: Promise<{ text: string; blob: Blob | null }> | null = null;
  const stop = () => finished ??= (async () => {
    stopping = true;
    clearTimeout(restart);
    const recognitionDone = new Promise<void>(resolve => {
      if (!recognition || recognitionEnded) return resolve();
      const timer = setTimeout(() => { captionGap = true; resolve(); }, 2500);
      endWait = () => { clearTimeout(timer); resolve(); };
      try { recognition.stop(); } catch { endWait(); }
    });
    const blob = await new Promise<Blob | null>(resolve => {
      const done = () => {
        clearTimeout(timer);
        stream?.getTracks().forEach(track => track.stop());
        resolve(chunks.length ? new Blob(chunks, {type: recorder?.mimeType || mime || "audio/webm"}) : null);
      };
      const timer = setTimeout(() => { captionGap = true; done(); }, 5000);
      if (!recorder || recorder.state === "inactive") return done();
      recorder.onstop = done;
      try { recorder.stop(); } catch { done(); }
    });
    await recognitionDone;
    try { recognition?.abort(); } catch { /* already ended */ }
    let text = [live, interim].filter(Boolean).join(" ").trim();
    // Captions can end during a pause. Transcribe the complete recording, not just the first recognised phrase.
    if (!cancelled && blob && blob.size > 200 && (!text || captionGap || handlers.preferRecorder || !useSpeech)) {
      try {
        handlers.onStatus("Transcribing the complete recording on this device…");
        const transcriber = await withTimeout(loadWhisper(handlers.onStatus), 90000);
        if (!transcriber) throw new Error("Model load timed out");
        const audio = await to16k(blob);
        const result = await withTimeout(transcriber(audio), 90000);
        const full = (result?.text ?? "").trim();
        if (!full) throw new Error("No transcription");
        text = full;
      } catch {
        if (!cancelled) handlers.onStatus("Full transcription could not finish. Check the draft for missing words, or try again.");
        return {text, blob: null};
      }
    }
    if (!cancelled) {
      if (text) handlers.onText(text, false);
      handlers.onStatus(text ? "Check your transcript, then send it when ready." : "No words captured. Please try again or type your answer.");
    }
    // Audio is transient, used only for transcription; never sent to the server.
    return {text: cancelled ? "" : text, blob: null};
  })();
  return { stop, cancel: () => {
    cancelled = true; stopping = true; clearTimeout(restart);
    try { recognition?.abort(); } catch { /* already ended */ }
    if (recorder && recorder.state !== "inactive") { try { recorder.stop(); } catch {} }
    stream?.getTracks().forEach(track => track.stop());
  }};
}
