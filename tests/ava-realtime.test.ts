import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { realtimeTurn, type RealtimeInput } from "../src/lib/ava-realtime";

const answer = "Morrow Skin is still pre-launch.";
const line = "Which part of your routine did you want to change?";
const model = "gpt-realtime-2.1";
const pcm = Buffer.alloc(9_602, 25);
const audioDelta = { type: "response.output_audio.delta", response_id: "r1", delta: "AQIDBA==" };
const transcript = {
  type: "conversation.item.input_audio_transcription.completed",
  item_id: "i1", transcript: answer, usage: { type: "duration", seconds: 1 },
};
const done = {
  type: "response.done", response: {
    id: "r1", status: "completed", usage: {
      input_tokens: 20, output_tokens: 22,
      input_token_details: { text_tokens: 10, audio_tokens: 10, cached_tokens: 4,
        cached_tokens_details: { text_tokens: 1, audio_tokens: 3 } },
      output_token_details: { text_tokens: 2, audio_tokens: 20 },
    },
  },
};

// Replace the transport before giving the adapter even a fictional key.
function fixture(t: TestContext) {
  const env = process.env;
  const native = globalThis.WebSocket;
  const controller = new AbortController();
  const audio: string[] = [], text: string[] = [], reviews: string[] = [];
  const wire: string[] = [];
  let closed = false;
  let socket: Double;
  class Double {
    onmessage?: (event: { data: string }) => void;
    onclose?: () => void;
    constructor(url: string, init: { headers: HeadersInit }) {
      assert.equal(url, "wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1");
      assert.equal(new Headers(init.headers).get("Authorization"), "Bearer fictional");
      socket = this;
    }
    send(data: string) { wire.push(data); }
    close() { closed = true; this.onclose?.(); }
  }
  globalThis.WebSocket = Double as unknown as typeof WebSocket;
  process.env = { ...env, IMPRINT_AVA_QA: "1", IMPRINT_OPENAI_API_KEY: "fictional" };
  t.after(() => {
    controller.abort();
    process.env = env;
    globalThis.WebSocket = native;
  });
  const emit = (message: unknown) => socket.onmessage?.({ data: JSON.stringify(message) });
  const sent = () => wire.map((s) => JSON.parse(s));
  function start(opts: Partial<RealtimeInput> = {}) {
    return realtimeTurn({
      audio: pcm, signal: controller.signal,
      async supervise(s) { reviews.push(s); return line; },
      onAudio(s) { audio.push(s); }, onText(s) { text.push(s); }, ...opts,
    });
  }
  function open() {
    emit({ type: "session.created", session: { model } });
    return { model, ...sent()[0].session };
  }
  async function commit() {
    emit({ type: "session.updated", session: open() });
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(sent().at(-1).type, "input_audio_buffer.commit");
    emit({ type: "input_audio_buffer.committed", item_id: "i1" });
  }
  async function respond(event: unknown = transcript) {
    await commit();
    emit(event);
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(sent().at(-1).type, "response.create");
    emit({ type: "response.created", response: { id: "r1" } });
  }
  function speak(reply = line) {
    emit(audioDelta);
    emit({ type: "response.output_audio_transcript.delta", response_id: "r1", delta: reply });
    emit({ type: "response.output_audio_transcript.done", response_id: "r1", transcript: reply });
  }
  return { start, open, sent, emit, commit, respond, speak, audio, text, reviews, controller,
    closed: () => closed, connected: () => !!socket, disconnect: () => socket.close() };
}

test("native audio remains in the supervised turn, with a measured Marin response", async t => {
  const f = fixture(t);
  const result = f.start({ audio: (async function* () { yield pcm.subarray(0, 3); yield pcm.subarray(3); })() });
  await f.respond();
  const [update, ...rest] = f.sent();
  assert.equal(update.type, "session.update");
  assert.equal(update.session.audio.input.turn_detection, null);
  assert.equal(update.session.audio.input.transcription.model, "gpt-transcribe");
  assert.deepEqual(update.session.audio.output, { voice: "marin", format: { type: "audio/pcm", rate: 24_000 } });
  assert.equal(update.session.max_output_tokens, 384);
  assert.deepEqual(rest.map(e => e.type), [
    "input_audio_buffer.append", "input_audio_buffer.append", "input_audio_buffer.append",
    "input_audio_buffer.commit", "response.create",
  ]);
  assert.deepEqual(Buffer.concat(rest.slice(0, 3).map(e => Buffer.from(e.audio, "base64"))), pcm);
  assert.deepEqual(f.reviews, [answer]);
  assert.equal(JSON.parse(rest.at(-1).response.instructions.split("\n").at(-1)), line);
  assert.equal(rest.at(-1).response.input, undefined);
  f.speak();
  assert.deepEqual(f.audio, [audioDelta.delta]);
  assert.deepEqual(f.text, [line]);
  f.emit(done);
  const r = await result;
  assert.equal(f.closed(), true);
  assert.equal(r.transcript, answer);
  assert.equal(r.reply, line);
  assert.equal(r.usage.provider, "openai");
  assert.equal(r.usage.responseId, "r1");
  assert.equal(r.usage.model, model);
  assert.equal(r.usage.voice, "marin");
  assert.equal(r.usage.matchedScript, true);
  assert.equal(r.usage.transcriptionTokens, null);
  assert.equal(r.usage.cachedTokens, 4);
  assert.equal(r.usage.estimatedUsd, (7 * 32 + 9 * 4 + 4 * 0.4 + 20 * 64 + 2 * 24) / 1e6 + 0.0045 / 60);
});

test("spoken drift and separately reported transcription tokens stay visible", async t => {
  const f = fixture(t);
  const result = f.start();
  await f.respond({ ...transcript, usage: { type: "tokens", total_tokens: 12 } });
  f.speak("What else would you like to tell me?");
  f.emit(done);
  const r = await result;
  assert.notEqual(r.reply, line);
  assert.equal(r.usage.matchedScript, false);
  assert.equal(r.usage.transcriptionTokens, 12);
  assert.equal(r.usage.transcriptionSeconds, pcm.length / 48_000);
});

test("QA flag, key, bounded PCM16 and an active signal precede any connection", async t => {
  const f = fixture(t);
  delete process.env.IMPRINT_AVA_QA;
  await assert.rejects(f.start(), /realtime_unavailable/);
  process.env.IMPRINT_AVA_QA = "1";
  delete process.env.IMPRINT_OPENAI_API_KEY;
  await assert.rejects(f.start(), /realtime_unavailable/);
  process.env.IMPRINT_OPENAI_API_KEY = "fictional";
  for (const size of [0, 4_799, 5_001, 1_200_002]) {
    await assert.rejects(f.start({ audio: Buffer.alloc(size) }), /invalid_realtime_audio/);
  }
  f.controller.abort();
  await assert.rejects(f.start(), /realtime_aborted/);
  assert.equal(f.connected(), false);
});

test("unsafe model, voice, VAD or token cap fails before upload", async t => {
  const f = fixture(t);
  const badModel = f.start();
  f.emit({ type: "session.created", session: { model: "other" } });
  await assert.rejects(badModel, /invalid_realtime_event/);
  for (const field of ["voice", "vad", "cap"]) {
    const pending = f.start();
    const session = f.open();
    if (field === "voice") session.audio.output.voice = "other";
    if (field === "vad") session.audio.input.turn_detection = {};
    if (field === "cap") session.max_output_tokens = "inf";
    f.emit({ type: "session.updated", session });
    await assert.rejects(pending, /invalid_realtime_event/);
  }
  assert.ok(f.sent().every(m => m.type === "session.update"));
});

test("oversized streaming input cannot be committed", async t => {
  const f = fixture(t);
  const result = f.start({ audio: (async function* () { yield pcm; yield Buffer.alloc(1_200_000); })() });
  f.emit({ type: "session.updated", session: f.open() });
  await assert.rejects(result, /invalid_realtime_event/);
  assert.ok(!f.sent().some(m => m.type === "input_audio_buffer.commit"));
});

test("transcription must match this committed item", async t => {
  const f = fixture(t);
  const result = f.start();
  await f.commit();
  f.emit({ ...transcript, item_id: "another" });
  await assert.rejects(result, /invalid_realtime_event/);
  assert.deepEqual(f.reviews, []);
});

test("aborting during supervision closes the socket and prevents late generation", async t => {
  const f = fixture(t);
  let release!: (value: string) => void;
  const result = f.start({ supervise: () => new Promise<string>(resolve => { release = resolve; }) });
  await f.commit();
  f.emit(transcript);
  f.controller.abort();
  release(line);
  await assert.rejects(result, /realtime_aborted/);
  assert.ok(f.closed());
  assert.equal(f.sent().at(-1).type, "input_audio_buffer.commit");
});

test("provider errors and supervisor errors expose no untrusted details", async t => {
  const f = fixture(t);
  const pending = f.start();
  f.emit({ type: "error", error: { message: "sensitive details" } });
  await assert.rejects(pending, { message: "realtime_provider_error" });
  const next = f.start({ supervise: async () => { throw new Error("sensitive details"); } });
  await f.commit();
  f.emit(transcript);
  await assert.rejects(next, { message: "realtime_supervision" });
  assert.ok(!f.sent().some(m => m.type === "response.create"));
});

test("timeout and unexpected disconnect cannot masquerade as a completed turn", async t => {
  const f = fixture(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pending = f.start();
  t.mock.timers.tick(65_000);
  await assert.rejects(pending, /realtime_timeout/);
  assert.ok(f.closed());
  const next = f.start();
  f.disconnect();
  await assert.rejects(next, /realtime_disconnected/);
});

for (const problem of ["unsolicited", "wrong-response", "bad-audio", "partial", "no-transcript", "no-usage", "excess"]) {
  test(`rejects ${problem} upstream output`, async t => {
    const f = fixture(t);
    const result = f.start();
    if (problem === "unsolicited") f.emit(audioDelta);
    else {
      await f.respond();
      if (problem === "wrong-response") f.emit({ ...audioDelta, response_id: "another" });
      else if (problem === "bad-audio") f.emit({ ...audioDelta, delta: "AQ==" });
      else {
        if (problem === "no-transcript") f.emit(audioDelta);
        else f.speak();
        const response = structuredClone(done.response);
        if (problem === "partial") response.status = "incomplete";
        if (problem === "excess") response.usage.output_tokens = 385;
        f.emit({ type: "response.done", response: { ...response, usage: problem === "no-usage" ? null : response.usage } });
      }
    }
    await assert.rejects(result, /invalid_realtime_event/);
    if (["unsolicited", "wrong-response", "bad-audio"].includes(problem)) assert.deepEqual(f.audio, []);
  });
}

test("Node's native handshake uses only the authorization header for credentials", async t => {
  const Native = globalThis.WebSocket;
  const f = fixture(t);
  let captured = "";
  const dispatcher = {
    // Stop inside Undici before DNS, TLS or any external connection.
    dispatch(opts: { headers: unknown }, handler: { onError: (error: Error) => void }) {
      captured = JSON.stringify(opts.headers);
      handler.onError(new Error("offline handshake test"));
      return false;
    },
  };
  globalThis.WebSocket = class {
    constructor(_url: string, options: object) {
      const init = { ...options, dispatcher };
      return new Native("wss://reserved.invalid/test", init as unknown as string[]);
    }
  } as unknown as typeof WebSocket;
  await assert.rejects(f.start(), /realtime_connection|realtime_disconnected/);
  assert.match(captured, /authorization/i);
  assert.match(captured, /Bearer fictional/);
  assert.doesNotMatch(captured, /sec-websocket-protocol/i);
});
