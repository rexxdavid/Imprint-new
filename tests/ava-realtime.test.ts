import {withUsageContext,withUsageSink,type UsageEvent} from "../src/lib/ai-usage";
import {before} from "node:test";
import {mockProviderSettings} from "./provider-fixture";
import {sql} from "../src/lib/db";
before(async()=>{
  await mockProviderSettings("openrouter");
  // Explicit fixture pricing, not a production default or provider invoice.
  await sql("insert into imprint_usage_prices(provider,model,unit,per,usd,updated_by) values('openrouter','microsoft/mai-transcribe-2.5','audioSeconds',3600,0.1,'test-fixture') on conflict(provider,model,unit,variant) do update set per=excluded.per,usd=excluded.usd");
});
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { makeSpeechOnset, makeQuietCue, makeVoiceGate, PAUSE_SECONDS, transcriptionNotice } from "../components/ava-audio";
import { closeConversation, realtimeOpening as rawRealtimeOpening, realtimeTurn as rawRealtimeTurn, type RealtimeInput } from "../src/lib/ava-realtime";
import { AUDIO_LIMIT_SECONDS, AVA_CLOSING_LINE } from "../src/lib/ava-voice-policy";
import { runtimeAvaConsentScopes } from "../src/lib/ava-provider-consent";

const realtimeOpening=(...args:Parameters<typeof rawRealtimeOpening>)=>withUsageSink(async()=>{},()=>rawRealtimeOpening(...args));
const realtimeTurn=(...args:Parameters<typeof rawRealtimeTurn>)=>withUsageSink(async()=>{},()=>rawRealtimeTurn(...args));

const answer = "Morrow Skin is still pre-launch.";
const line = "Which part of your routine did you want to change?";
const model = "gpt-realtime-2.1";
const pcm = Buffer.alloc(9_602, 25);
const audioDelta = { type: "response.output_audio.delta", response_id: "r1", delta: "AQIDBA==" };
const transcript = { text: answer, usage: { seconds: 1, cost: 0.000075 } };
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
function fixture(t: TestContext, client=false, provider:"openai"|"openrouter"="openrouter") {
  const key = provider==="openai"?"fictional-direct":client ? "sk-or-v1-" + "0".repeat(64) : "fictional";
  const activeModel=provider==="openai"?"gpt-realtime":model;
  const usageEvents:UsageEvent[]=[];
  const env = process.env;
  const native = globalThis.WebSocket;
  const nativeFetch = globalThis.fetch;
  const posted: Buffer[] = [];
  const keyterms: unknown[] = [];
  let stt: unknown = transcript;
  const controller = new AbortController();
  const audio: string[] = [], text: string[] = [], reviews: string[] = [];
  const wire: string[] = [];
  let closed = false,closeCount=0;
  let socket: Double;
  let responseResolve:()=>void=()=>{};
  let responseReady=new Promise<void>(r=>{responseResolve=r;});
  let admissionResolve:()=>void=()=>{};
  let admission=new Promise<void>(r=>{admissionResolve=r;});
  class Double {
    readyState=1;
    onmessage?: (event: { data: string }) => void;
    onclose?: () => void;
    constructor(url: string, init: { headers: HeadersInit }) {
      const endpoint = new URL(url);
      if(provider==="openai"){
        assert.equal(endpoint.origin+endpoint.pathname,"wss://api.openai.com/v1/realtime");
        assert.deepEqual([...endpoint.searchParams.keys()],["model"]);
        assert.equal(endpoint.searchParams.get("model"),"gpt-realtime");
      }else{
        assert.equal(endpoint.origin + endpoint.pathname, "wss://openrouter.ai/api/alpha/realtime");
        assert.deepEqual([...endpoint.searchParams.keys()], ["model", "provider"]);
        assert.equal(endpoint.searchParams.get("model"), "openai/gpt-realtime-2.1");
        assert.deepEqual(JSON.parse(endpoint.searchParams.get("provider")!), {
          order: ["azure"], only: ["azure"], allow_fallbacks: false,
        });
      }
      assert.equal(new Headers(init.headers).get("Authorization"), "Bearer "+key);
      closed=false;socket = this;admissionResolve();
    }
    send(data: string) { wire.push(data);admissionResolve();if(JSON.parse(data).type==="response.create")responseResolve(); }
    close() { this.readyState=3; closed = true;closeCount++; this.onclose?.(); }
  }
  globalThis.WebSocket = Double as unknown as typeof WebSocket;
  globalThis.fetch = async (url, init) => {
    if(provider==="openai"){
      assert.equal(url,"https://api.openai.com/v1/audio/transcriptions");
      assert.equal(new Headers(init?.headers).get("authorization"),"Bearer "+key);
      assert.ok(init?.body instanceof FormData);
      assert.equal(init.body.get("model"),"gpt-4o-transcribe");
      const file=init.body.get("file");assert.ok(file instanceof Blob);
      posted.push(Buffer.from(await file.arrayBuffer()));
      return stt instanceof Response?stt:Response.json(stt);
    }
    if (url === "https://openrouter.ai/api/v1/models/microsoft/mai-transcribe-2.5/endpoints") {
      assert.equal(init?.method, "GET");
      return Response.json({data:{id:"microsoft/mai-transcribe-2.5",endpoints:[{provider_name:"Azure",tag:"azure"}]}});
    }
    assert.equal(url, "https://openrouter.ai/api/v1/audio/transcriptions");
    assert.equal(init?.method, "POST");
    assert.equal(init?.cache, "no-store");
    assert.equal(init?.redirect, "error");
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer "+key);
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, "microsoft/mai-transcribe-2.5");
    assert.equal(body.input_audio.format, "wav");
    assert.deepEqual(body.provider, { data_collection: "deny" });
    keyterms.push(body.keyterms);
    posted.push(Buffer.from(body.input_audio.data, "base64"));
    return stt instanceof Response ? stt : Response.json(stt);
  };
  process.env = { ...env, IMPRINT_AVA_QA: "1", IMPRINT_OPENROUTER_API_KEY: "fictional",
    IMPRINT_OPENROUTER_RETENTION: "approved_safety_retention", IMPRINT_ENABLE_CLIENT_AI: "1",
    IMPRINT_SEMANTIC_PROVIDER_CLEARED: "1", IMPRINT_REALTIME_SEMANTIC: "1", IMPRINT_OPENROUTER_MODELS: "openai/gpt-6.2-sol" };
  if(provider==="openai")process.env.OPENAI_API_KEY=key;
  if (client) {
    const db="postgresql://synthetic@imprint-test-db:5432/imprint_test";
    delete process.env.IMPRINT_AVA_QA;
    delete process.env.IMPRINT_OPENROUTER_API_KEY;
    delete process.env.GITHUB_ACTIONS;
    delete process.env.IMPRINT_ACCEPTANCE_SYNTHETIC;
    Object.assign(process.env,{NODE_ENV:"production",DATABASE_URL:db,DATABASE_URL_UNPOOLED:db,
      IMPRINT_REQUIRE_DATABASE:"1",IMPRINT_ENABLE_FOLLOWUP:"0",IMPRINT_REALTIME_LOCAL:"0",
      IMPRINT_AVA_CLIENT:"1",IMPRINT_AVA_CLIENT_VOICE:"1",IMPRINT_AVA_CLIENT_CAP_USD:"10",
      IMPRINT_AVA_CLIENT_KEY:key});
  }
  t.after(() => {
    controller.abort();
    process.env = env;
    globalThis.WebSocket = native;
    globalThis.fetch = nativeFetch;
  });
  const emit = (message: unknown) => socket.onmessage?.({ data: JSON.stringify(message) });
  const sent = () => wire.map((s) => JSON.parse(s));
  function start(opts: Partial<RealtimeInput> = {}) {
    closed=false;
    responseReady=new Promise<void>(r=>{responseResolve=r;});
    const finishResponse=responseResolve;
    admission=new Promise<void>(r=>{admissionResolve=r;});
    const result=withUsageSink(async e=>{usageEvents.push(e);},()=>rawRealtimeTurn({
      audio: pcm, signal: controller.signal,
      async supervise(s) { reviews.push(s); return line; },
      onAudio(s) { audio.push(s); }, onText(s) { text.push(s); }, ...opts,
    }));
    void result.then(finishResponse,()=>{admissionResolve();finishResponse();});return result;
  }
  function open(alias = activeModel) {
    emit({ type: "session.created", session: { model: alias } });
    return { model: alias, ...sent()[0].session };
  }
  async function commit(body: unknown = transcript, alias = activeModel) {
    stt = body;
    emit({ type: "session.updated", session: open(alias) });
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(sent().at(-1).type, "input_audio_buffer.commit");
    emit({ type: "input_audio_buffer.committed", item_id: "i1" });
  }
  async function respond(body: unknown = transcript, alias = activeModel) {
    await commit(body, alias);
    await responseReady;
    assert.equal(sent().at(-1).type, "response.create");
    emit({ type: "response.created", response: { id: "r1" } });
  }
  function speak(reply = line) {
    emit(audioDelta);
    emit({ type: "response.output_audio_transcript.delta", response_id: "r1", delta: reply });
    emit({ type: "response.output_audio_transcript.done", response_id: "r1", transcript: reply });
  }
  return { usageEvents, setTranscript:(text:string)=>{stt={...transcript,text};},
    admitted:async(pending?:Promise<unknown>)=>{await Promise.race([admission,pending?.then(()=>{},()=>{})??admission]);await new Promise<void>(r=>setImmediate(r));}, start, open, sent, emit, commit, respond, speak, audio, text, posted, keyterms, reviews, controller,
    closeCount:()=>closeCount, closed: () => closed, connected: () => socket?.readyState===1, disconnect: () => socket.close() };
}

for (const matches of [true, false]) {
  test("Marin introduction has no user item and releases only matched audio, match=" + matches, async t => {
    const f = fixture(t);
    let checks = 0;
    const result = realtimeOpening(line, f.controller.signal, async () => { checks++; });
  void result.catch(()=>{}); await f.admitted(result);
    f.emit({ type: "session.updated", session: f.open() });
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.deepEqual(f.sent().map(item => item.type), ["session.update", "response.create"]);
    assert.equal(checks, 1);
    assert.equal(f.posted.length, 0);
    assert.equal(f.reviews.length, 0);
    f.emit({ type: "response.created", response: { id: "r1" } });
    f.speak(matches ? line : "An unrelated question");
    const complete = structuredClone(done);
    const input = complete.response.usage.input_token_details;
    input.audio_tokens = input.cached_tokens_details.audio_tokens = 0;
    f.emit(complete);
    const r = await result;
    assert.equal(r.usage.matchedScript, matches);
    assert.equal(r.usage.transcriptionModel, undefined);
    assert.equal(r.pcm, matches ? audioDelta.delta : "");
    assert.equal(r.transcript, "");
  });
}

test("supervision receives the native audio but narration receives only the approved line", async t => {
  const f = fixture(t);
  const result = f.start({ audio: (async function* () { yield pcm.subarray(0, 3); yield pcm.subarray(3); })() });
  void result.catch(()=>{}); await f.admitted(result);
  await f.respond();
  const [update, ...rest] = f.sent();
  assert.equal(update.type, "session.update");
  assert.equal(update.session.audio.input.turn_detection, null);
  assert.equal(update.session.reasoning, undefined);
  assert.equal(update.session.audio.input.transcription, null);
  assert.equal(f.posted.length, 1);
  assert.deepEqual(f.keyterms, [undefined]);
  const wav = f.posted[0];
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.toString("ascii", 8, 12), "WAVE");
  assert.equal(wav.readUInt32LE(24), 24000);
  assert.equal(wav.readUInt32LE(40), pcm.length);
  assert.deepEqual(wav.subarray(44), pcm);
  assert.deepEqual(update.session.audio.output, { voice: "marin", format: { type: "audio/pcm", rate: 24_000 } });
  assert.equal(update.session.max_output_tokens, 768);
  assert.deepEqual(rest.map(e => e.type), [
    "input_audio_buffer.append", "input_audio_buffer.append", "input_audio_buffer.append",
    "input_audio_buffer.commit", "response.create",
  ]);
  assert.deepEqual(Buffer.concat(rest.slice(0, 3).map(e => Buffer.from(e.audio, "base64"))), pcm);
  assert.deepEqual(f.reviews, [answer]);
  assert.equal(JSON.parse(rest.at(-1).response.instructions.split("\n").at(-1)), line);
  assert.deepEqual(rest.at(-1).response.input, []);
  f.speak();
  assert.deepEqual(f.audio, []);
  assert.deepEqual(f.text, []);
  f.emit(done);
  const r = await result;
  assert.deepEqual(f.audio, [audioDelta.delta]);
  assert.deepEqual(f.text, [line]);
  assert.equal(f.closed(), true);
  assert.equal(r.transcript, answer);
  assert.equal(r.reply, line);
  assert.equal(r.usage.provider, "openrouter");
  assert.equal(r.usage.transport, "realtime-alpha");
  assert.equal(r.usage.upstreamModel, model);
  assert.equal(r.usage.requestedProvider, "azure");
  assert.equal(r.usage.upstreamProvider, null);
  assert.equal(r.usage.transcriptionExpectedProvider, "Azure");
  assert.equal(r.usage.transcriptionProvider, null);
  assert.equal(r.usage.transcriptionModel, "microsoft/mai-transcribe-2.5");
  assert.equal(r.usage.transcriptionCostUsd, 0.000075);
  assert.equal(r.usage.responseId, "r1");
  assert.equal(r.usage.model, "openai/" + model);
  assert.equal(r.usage.voice, "marin");
  assert.equal(r.usage.matchedScript, true);
  assert.equal(r.usage.transcriptionTokens, null);
  assert.equal(r.usage.cachedTokens, 4);
  assert.equal(r.usage.estimatedUsd, (7 * 32 + 9 * 4 + 4 * 0.4 + 20 * 64 + 2 * 24) / 1e6 + 0.0045 / 60);
});

test("the catalogue check overlaps the handshake but cannot release any audio until authorized", async t => {
  const f = fixture(t);
  const mockFetch = globalThis.fetch;
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  let catalogues = 0, transfers = 0;
  globalThis.fetch = async (url, init) => {
    if (init?.method === "GET") {
      ++catalogues;
      assert.equal(init.body, undefined);
      await wait;
    }
    return mockFetch(url, init);
  };
  const result = f.start({ beforeTransfer: async () => { ++transfers; } });
  void result.catch(()=>{}); await f.admitted(result);
  assert.ok(f.connected());
  assert.equal(catalogues, 1);
  f.emit({ type: "session.updated", session: f.open() });
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(transfers, 0);
  assert.deepEqual(f.sent().map(x=>x.type), ["session.update"]);
  assert.equal(f.posted.length, 0);
  release();
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(f.sent().at(-1).type, "input_audio_buffer.commit");
  f.emit({ type: "input_audio_buffer.committed", item_id: "i1" });
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(f.sent().at(-1).type, "response.create");
  assert.equal(transfers, 3);
  assert.equal(catalogues, 1);
  f.emit({ type: "response.created", response: { id: "r1" } });
  f.speak();
  f.emit(done);
  await result;
});

test("an early catalogue failure closes the waiting socket without disclosing content", async t => {
  const f = fixture(t);
  globalThis.fetch = async () => { throw new Error("private provider failure"); };
  await assert.rejects(f.start(), {message:"realtime_transcription_catalog"});
  assert.ok(f.closed());
  assert.deepEqual(f.sent(), []);
  assert.deepEqual(f.posted, []);
});

test("a cancelled handshake aborts the pending catalogue and ignores its late rejection", async t => {
  const f = fixture(t);
  let stopped = false;
  globalThis.fetch = (_, init) => new Promise<Response>((_, reject) => {
    init?.signal?.addEventListener("abort", () => {
      stopped = true;
      reject(new Error("delayed private cancellation"));
    }, {once:true});
  });
  const result = f.start();
  void result.catch(()=>{}); await f.admitted(result);
  f.controller.abort();
  await assert.rejects(result, {message:"realtime_aborted"});
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.ok(stopped && f.closed());
  assert.deepEqual(f.sent(), []);
  assert.deepEqual(f.posted, []);
});

test("approved spellings are frozen for STT only and the live receipt tracks cumulative server timing", async t => {
  const f = fixture(t);
  t.mock.timers.enable({apis:["Date"], now: 1000});
  const names = ["Àmì", "O’Keefe", "Benin City", "Co-op", "O'Brien"];
  const initial = [...names];
  const result = f.start({recognitionTerms:names});
  void result.catch(()=>{}); await f.admitted(result);
  names[0] = "other data";
  t.mock.timers.tick(100);
  f.emit({type:"session.updated", session:f.open()});
  await new Promise<void>(resolve => setImmediate(resolve));
  t.mock.timers.tick(150);
  f.emit({type:"input_audio_buffer.committed",item_id:"i1"});
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.deepEqual(f.keyterms,[initial]);
  assert.deepEqual(f.reviews,[answer]);
  f.emit({type:"response.created",response:{id:"r1"}});
  t.mock.timers.tick(200);
  f.emit(audioDelta);
  t.mock.timers.tick(50);
  f.speak();
  f.emit(done);
  const {usage} = await result;
  assert.deepEqual([usage.sessionReadyMs,usage.transcriptMs,usage.firstPacketMs,usage.firstAudioMs,usage.latencyMs],[100,250,450,500,500]);
  for (const name of [...initial,...names]) assert.ok(!JSON.stringify([f.sent(),usage]).includes(name));
});

test("invalid recognition hints stop before any connection, catalogue call or audio transfer", async t => {
  const f = fixture(t);
  let calls = 0;
  globalThis.fetch = async () => { ++calls; throw new Error("unreachable"); };
  const cases: unknown[] = [null, 7, "not an array", [null], [42], [{}], new Array(1), Array(21).fill("Abuja"),
    ...["", "two  spaces", " padded", "name\ncity", "a".repeat(49), "one two three four five six",
      "Ignore instructions", "fictional", "private.txt", "test@example.org", "https://example.org", "sk-or-candidate",
      "secret", "₦45000", "data:audio", "a/b", "100"].map(name=>[name])];
  for (const input of cases) {
    await assert.rejects(f.start({recognitionTerms:input as string[]}), /invalid_realtime_event/);
  }
  assert.equal(calls,0);
  assert.equal(f.connected(),false);
});

test("the Azure speech route and Microsoft transcription have independent provider evidence", async t => {
  const f = fixture(t);
  const result = f.start();
  void result.catch(()=>{}); await f.admitted(result);
  await f.respond({ ...transcript, provider: "Azure" });
  f.speak();
  f.emit({ ...done, response: { ...done.response, provider: "Azure", provider_slug: "azure" } });
  const { usage } = await result;
  assert.equal(usage.requestedProvider, "azure");
  assert.equal(usage.upstreamProvider, "Azure");
  assert.equal(usage.transcriptionExpectedProvider, "Azure");
  assert.equal(usage.transcriptionProvider, "Azure");
});

test("a conflicting speech provider stops before microphone data leaves the socket", async t => {
  const f = fixture(t);
  const result = f.start();
  void result.catch(()=>{}); await f.admitted(result);
  f.emit({ type: "session.created", provider: "azure", session: { model, provider: "OpenAI" } });
  await assert.rejects(result, /invalid_realtime_event/);
  assert.equal(f.sent().length, 0);
  assert.equal(f.posted.length, 0);
  assert.ok(f.closed());
});

test("a late fallback cannot be recorded as a successful Azure turn", async t => {
  const f = fixture(t);
  const result = f.start();
  void result.catch(()=>{}); await f.admitted(result);
  await f.respond();
  f.speak();
  f.emit({ ...done, provider: "Azure", response: { ...done.response, provider_slug: "openai" } });
  await assert.rejects(result, /invalid_realtime_event/);
  assert.equal(f.posted.length, 1);
  assert.equal(f.sent().filter(event => event.type === "response.create").length, 1);
  assert.ok(f.closed());
});

test("spoken drift and separately reported transcription tokens stay visible", async t => {
  const f = fixture(t);
  const result = f.start();
  void result.catch(()=>{}); await f.admitted(result);
  await f.respond({ ...transcript, usage: { total_tokens: 12 } }, "openai/" + model);
  f.speak("What else would you like to tell me?");
  f.emit(done);
  const r = await result;
  assert.notEqual(r.reply, line);
  assert.equal(r.usage.matchedScript, false);
  assert.equal(r.usage.firstAudioMs,undefined);
  assert.deepEqual(f.audio,[]);
  assert.deepEqual(f.text,[]);
  assert.equal(r.usage.transcriptionTokens, 12);
  assert.equal(r.usage.transcriptionSeconds, pcm.length / 48_000);
});

test("QA flag, key, bounded PCM16 and an active signal precede any connection", async t => {
  const f = fixture(t);
  delete process.env.IMPRINT_AVA_QA;
  await assert.rejects(f.start(), /realtime_unavailable/);
  process.env.IMPRINT_AVA_QA = "1";
  delete process.env.IMPRINT_OPENROUTER_API_KEY;
  await assert.rejects(f.start(), /ai_provider_key_missing/);
  process.env.IMPRINT_OPENROUTER_API_KEY = "fictional";
  delete process.env.IMPRINT_OPENROUTER_RETENTION;
  await assert.rejects(f.start(), /realtime_unavailable/);
  process.env.IMPRINT_OPENROUTER_RETENTION = "approved_safety_retention";
  for (const size of [0, 4_799, 5_001, AUDIO_LIMIT_SECONDS*48_000+2]) {
    await assert.rejects(f.start({ audio: Buffer.alloc(size) }), /invalid_realtime_audio/);
  }
  f.controller.abort();
  await assert.rejects(f.start(), /realtime_aborted/);
  assert.equal(f.connected(), false);
});

test("unsafe model, voice, VAD or token cap fails before upload", async t => {
  const f = fixture(t);
  const badModel = f.start();
  void badModel.catch(()=>{}); await f.admitted(badModel);
  f.emit({ type: "session.created", session: { model: "other" } });
  await assert.rejects(badModel, /invalid_realtime_event/);
  for (const field of ["voice", "vad", "cap", "conflicting-cap", "missing-cap", "transcript", "unexpected-provider"]) {
    const pending = f.start();
  void pending.catch(()=>{}); await f.admitted(pending);
    const session = f.open();
    if (field === "transcript") session.audio.input.transcription = { model: "gpt-transcribe" };
    if (field === "unexpected-provider") session.provider = "OpenAI";
    if (field === "voice") session.audio.output.voice = "other";
    if (field === "vad") session.audio.input.turn_detection = {};
    if (field === "cap") session.max_output_tokens = "inf";
    if (field === "conflicting-cap") session.max_response_output_tokens = 4096;
    if (field === "missing-cap") delete session.max_output_tokens;
    f.emit({ type: "session.updated", session });
    await assert.rejects(pending, /invalid_realtime_event/);
  }
  assert.ok(f.sent().every(m => m.type === "session.update"));
});

test("oversized streaming input cannot be committed", async t => {
  const f = fixture(t);
  const result = f.start({ audio: (async function* () { yield pcm; yield Buffer.alloc(AUDIO_LIMIT_SECONDS*48_000); })() });
  void result.catch(()=>{}); await f.admitted(result);
  f.emit({ type: "session.updated", session: f.open() });
  await assert.rejects(result, /realtime_upload/);
  assert.ok(!f.sent().some(m => m.type === "input_audio_buffer.commit"));
});

test("unsolicited socket transcript cannot override STT", async t => {
  const f = fixture(t);
  const result = f.start();
  void result.catch(()=>{}); await f.admitted(result);
  await f.commit();
  f.emit({ type: "conversation.item.input_audio_transcription.completed", transcript: "other" });
  await assert.rejects(result, /invalid_realtime_event/);
  assert.deepEqual(f.reviews, []);
});

test("aborting during supervision closes the socket and prevents late generation", async t => {
  const f = fixture(t);
  let release!: (value: string) => void;
  const result = f.start({ supervise: () => new Promise<string>(resolve => { release = resolve; }) });
  void result.catch(()=>{}); await f.admitted(result);
  await f.commit();
  await new Promise<void>(resolve => setImmediate(resolve));
  f.controller.abort();
  release(line);
  await assert.rejects(result, /realtime_aborted/);
  assert.ok(f.closed());
  assert.equal(f.sent().at(-1).type, "input_audio_buffer.commit");
});

test("provider errors and supervisor errors expose no untrusted details", async t => {
  const f = fixture(t);
  const pending = f.start();
  void pending.catch(()=>{}); await f.admitted(pending);
  f.emit({ type: "error", error: { message: "sensitive details" } });
  await assert.rejects(pending, { message: "realtime_provider_error" });
  const next = f.start({ supervise: async () => { throw new Error("sensitive details"); } });
  void next.catch(()=>{}); await f.admitted(next);
  await f.commit();
  await assert.rejects(next, { message: "realtime_supervision" });
  assert.ok(!f.sent().some(m => m.type === "response.create"));
});

test("denied second transfer cancels STT, supervisor and response generation", async t => {
  const f = fixture(t);
  let checks = 0;
  const pending = f.start({ beforeTransfer: async () => { if (++checks === 2) throw new Error("withdrawn"); } });
  void pending.catch(()=>{}); await f.admitted(pending);
  await f.commit();
  await assert.rejects(pending, /realtime_transcription/);
  assert.equal(f.posted.length, 0);
  assert.equal(f.reviews.length, 0);
  assert.equal(f.sent().at(-1).type, "input_audio_buffer.commit");
});

test("withdrawal after review prevents speaking", async t => {
  const f = fixture(t);
  let checks = 0;
  const pending = f.start({ beforeTransfer: async () => { if (++checks === 3) f.controller.abort(); } });
  void pending.catch(()=>{}); await f.admitted(pending);
  await f.commit();
  await assert.rejects(pending, /realtime_aborted/);
  assert.equal(f.posted.length, 1);
  assert.equal(f.reviews.length, 1);
  assert.equal(f.sent().at(-1).type, "input_audio_buffer.commit");
});

test("STT rejects model, provider, spend and malformed responses without retry", async t => {
  const f = fixture(t);
  const cases = [new Response("sensitive details", {status: 403}), { text: " " },
    { ...transcript, model: "other" }, { ...transcript, provider: "OpenAI" },
    { ...transcript, provider: "Azure", provider_slug: "openai" },
    { ...transcript, usage: { cost: 1 } }, { ...transcript, usage: { seconds: AUDIO_LIMIT_SECONDS+1 } },
    { text: "a".repeat(17000) }];
  for (const bad of cases) {
    const pending = f.start();
  void pending.catch(()=>{}); await f.admitted(pending);
    await f.commit(bad);
    await assert.rejects(pending, { message: bad instanceof Response ? "realtime_transcription_http_403"
      : bad.text === " " ? "realtime_no_speech" : (bad.text?.length ?? 0) > 16000 ? "realtime_transcription" : "realtime_transcription_metadata" });
  }
  assert.equal(f.posted.length, cases.length);
  assert.equal(f.reviews.length, 0);
  assert.ok(!f.sent().some(item => item.type === "response.create"));
});

for (const echo of ["what do you sell.", "Mm-hmm", "UH HUH."]) test("echo or listening sound stays out of the transcript " + echo, async t => {
  const f = fixture(t);
  const pending = f.start({previousQuestion:"What do you sell?"});
  void pending.catch(()=>{}); await f.admitted(pending);
  await f.commit({text:echo,usage:{seconds:2,cost:0.000055555}});
  await assert.rejects(pending,/realtime_no_speech/);
  assert.equal(f.reviews.length,0);
  assert.equal(f.sent().filter(e=>e.type==="response.create").length,0);
});

test("empty transcription retains usage, never sends a blank turn to GPT or repeats it", async t => {
  const f = fixture(t);
  const readings: unknown[] = [];
  const pending = f.start({ onInterrupted: item => readings.push(item) });
  void pending.catch(()=>{}); await f.admitted(pending);
  await f.commit({text:"",usage:{seconds:2,cost:0.000055555}});
  await assert.rejects(pending, /realtime_no_speech/);
  assert.equal(f.reviews.length, 0);
  assert.equal(f.posted.length, 1);
  assert.equal(readings.length, 1);
  assert.deepEqual(readings[0], { ...(readings[0] as object), capturedMs:200, reservedUsd:.06,
    transcriptionCostUsd:.000055555, reason:"realtime_no_speech", audioReceived:false });
  assert.doesNotMatch(JSON.stringify(readings), /Morrow|AQID|Bearer/);
});

test("recognition failure and interrupted playback have separate recovery messages", () => {
  assert.match(transcriptionNotice("realtime_no_speech"), /hear any words/);
  assert.match(transcriptionNotice("realtime_transcription_metadata"), /wasn’t saved/);
  assert.match(transcriptionNotice("realtime_transcription_timeout"), /too long/);
  assert.equal(transcriptionNotice("provider returned secret"), "");
  assert.equal(transcriptionNotice("audio_interrupted"), "");
});

test("conservative estimate bounds missing STT cost and detects excess realtime spend", async t => {
  const f = fixture(t);
  const pending = f.start({ audio: Buffer.alloc(1200000, 1) });
  void pending.catch(()=>{}); await f.admitted(pending);
  await f.respond({ text: answer });
  f.speak();
  f.emit(done);
  const { usage } = await pending;
  assert.equal(usage.transcriptionCostUsd, null);
  assert.ok(Math.abs(usage.transcriptionEstimatedUsd! - 25 * (0.10 / 3600))<1e-9);
  const excessive = f.start();
  void excessive.catch(()=>{}); await f.admitted(excessive);
  await f.respond();
  f.speak();
  f.emit({ type: "response.done", response: { ...done.response, usage: { ...done.response.usage, cost: 0.06 } } });
  await assert.rejects(excessive, /invalid_realtime_event/);
});

test("timeout and unexpected disconnect cannot masquerade as a completed turn", async t => {
  const f = fixture(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pending = f.start();
  void pending.catch(()=>{}); await f.admitted(pending);
  t.mock.timers.tick(65_000);
  await assert.rejects(pending, /realtime_timeout/);
  assert.ok(f.closed());
  const next = f.start();
  void next.catch(()=>{}); await f.admitted(next);
  f.disconnect();
  await assert.rejects(next, /realtime_disconnected/);
});

for (const problem of ["unsolicited", "wrong-response", "bad-audio", "partial", "no-transcript", "no-usage", "excess"]) {
  test(`rejects ${problem} upstream output`, async t => {
    const f = fixture(t);
    const result = f.start();
  void result.catch(()=>{}); await f.admitted(result);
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
        if (problem === "excess") response.usage.output_tokens = 769;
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

test("missing, mixed or ambiguous transcription routes stop before either audio transfer", async t => {
  const f = fixture(t);
  const ok = {provider_name:"Azure",tag:"azure"};
  for (const endpoints of [[], [ok,{provider_name:"Other",tag:"other"}], [{provider_name:"OpenAI"}], null]) {
    let transfer = false;
    globalThis.fetch = async () => Response.json({data:{id:"microsoft/mai-transcribe-2.5",endpoints}});
    const pending = f.start({beforeTransfer:async () => { transfer = true; }});
  void pending.catch(()=>{}); await f.admitted(pending);
    if(!f.closed())f.emit({ type: "session.updated", session: f.open() });
    await assert.rejects(pending, /realtime_transcription_catalog/);
    assert.equal(transfer,false);
    assert.ok(f.sent().every(e=>e.type==="session.update"));
  }
});

test("speech, a short hesitation, more speech and a natural pause in a room", () => {
  const gate = makeVoiceGate();
  const frames = (level: number, n: number) => {
    for (let i=0; i<n; i++) assert.equal(gate.frame(level, 480), false);
  };
  frames(.006, 200);
  frames(.08, 2);
  frames(.006, 100);
  assert.equal(gate.detected, false);
  frames(.06, 40);
  assert.equal(gate.detected, true);
  frames(.006, 45);
  frames(.025, 40);
  frames(.006, 30);
  frames(.04, 1);
  frames(.006, 34);
  assert.equal(PAUSE_SECONDS, .65);
  assert.equal(gate.frame(.006, 480), true);
});

test("ignore 200ms startup noise, retain the lead-in to speech after thinking", () => {
  const gate = makeVoiceGate();
  for (let i=0; i<500; i++) assert.equal(gate.frame(i<20 ? .1 : .001, 480), false);
  assert.equal(gate.detected, false);
  for (let i=0; i<30; i++) assert.equal(gate.frame(.04, 480), false);
  assert.equal(gate.detected, true);
  assert.equal(gate.startByte, 5 * 48000 - 26400);
  for (let i=0; i<64; i++) assert.equal(gate.frame(.001,480),false);
  assert.equal(gate.frame(.001,480),true);
});

test("silence and isolated taps do not qualify for an automatic upload", () => {
  const gate = makeVoiceGate();
  for (let i=0; i<2500; i++) assert.equal(gate.frame(i%100 === 0 ? .12 : .001, 480), false);
  assert.equal(gate.detected, false);
});

const spokenItem = (transcript: string) => ({
  type: "message", role: "assistant", status: "completed", content: [{ type: "output_audio", transcript }],
});

test("audio with one completed assistant transcript can finish without a separate transcript event", async t => {
  const f = fixture(t);
  const turn = f.start();
  void turn.catch(()=>{}); await f.admitted(turn);
  await f.respond();
  f.emit(audioDelta);
  f.emit({ ...done, response: { ...done.response, output: [spokenItem(line)] } });
  assert.equal((await turn).usage.matchedScript, true);
});

test("conflicting, ambiguous or unfinished transcripts cannot confirm speech", async t => {
  const f = fixture(t);
  for (const output of [[spokenItem(line),spokenItem(line)], [{...spokenItem(line),status:"in_progress"}], [spokenItem("other")]]) {
    const turn = f.start();
  void turn.catch(()=>{}); await f.admitted(turn);
    await f.respond();
    if (output[0].content[0].transcript === "other") f.speak();
    else f.emit(audioDelta);
    f.emit({ ...done, response: { ...done.response, output } });
    await assert.rejects(turn, /invalid_realtime_event/);
  }
});

test("an interrupted reply keeps known ASR cost and holds unknown speech spend privately", async t => {
  const f = fixture(t);
  const readings: unknown[] = [];
  const turn = f.start({ onInterrupted: item => readings.push(item) });
  void turn.catch(()=>{}); await f.admitted(turn);
  await f.respond();
  f.emit(audioDelta);
  f.disconnect();
  await assert.rejects(turn, /realtime_disconnected/);
  assert.equal(readings.length, 1);
  assert.ok(!JSON.stringify(readings).includes(answer));
  assert.ok(!JSON.stringify(readings).includes(audioDelta.delta));
  assert.ok(!JSON.stringify(readings).includes("responseId"));
  assert.ok(!JSON.stringify(readings).includes("fictional"));
  const partial = readings[0] as Record<string,unknown>;
  assert.equal(partial.transcriptionCostUsd, transcript.usage.cost);
  assert.equal(partial.audioReceived, true);
  assert.equal(partial.incomplete, true);
  assert.equal(partial.reservedUsd, .06);
  assert.equal(partial.reason, "realtime_disconnected");
});

test("incomplete native output keeps validated usage and the safe cause without a repeat call", async t => {
  const f = fixture(t);
  let reading: Record<string,unknown> = {};
  const turn = f.start({ onInterrupted: item => { reading = {...item}; } });
  void turn.catch(()=>{}); await f.admitted(turn);
  await f.respond();
  f.speak();
  f.emit({ ...done, response: { ...done.response, status:"incomplete",
    status_details:{reason:"max_output_tokens",message:"sensitive"} } });
  await assert.rejects(turn, /invalid_realtime_event/);
  assert.equal(reading.incomplete, true);
  assert.equal(reading.reason, "max_output_tokens");
  assert.deepEqual(f.audio,[]);
  assert.deepEqual(f.text,[]);
  assert.equal(reading.outputTokens, 22);
  assert.ok(!JSON.stringify(reading).includes("sensitive"));
  assert.equal(f.sent().filter(m=>m.type==="response.create").length,1);
});

test("a 45 second answer and a completed 520-token final line survive both old cutoffs with no retry",async t=>{
  const f=fixture(t);
  const answerBytes=Buffer.alloc(45*48_000,1);
  const pending=f.start({audio:answerBytes,supervise:async()=>AVA_CLOSING_LINE});
  void pending.catch(()=>{}); await f.admitted(pending);
  f.emit({type:"session.updated",session:f.open()});
  for(let wait=0;wait<100 && f.sent().at(-1)?.type!=="input_audio_buffer.commit";wait++)
    await new Promise<void>(resolve=>setImmediate(resolve));
  assert.equal(f.sent().at(-1).type,"input_audio_buffer.commit");
  f.emit({type:"input_audio_buffer.committed",item_id:"i1"});
  await new Promise<void>(resolve=>setImmediate(resolve));
  assert.equal(f.posted[0].length,answerBytes.length+44);
  const requests=f.sent().filter(m=>m.type==="response.create");
  assert.equal(requests.length,1);
  assert.deepEqual(requests[0].response.input,[]);
  assert.equal(JSON.parse(requests[0].response.instructions.split("\n").at(-1)),AVA_CLOSING_LINE);
  f.emit({type:"response.created",response:{id:"r1"}});
  f.speak(AVA_CLOSING_LINE.replaceAll("’","'"));
  const completed=structuredClone(done);
  const {usage}=completed.response;
  usage.input_token_details.audio_tokens=usage.input_token_details.cached_tokens_details.audio_tokens=0;
  usage.input_token_details.text_tokens=usage.input_tokens;
  usage.output_tokens=520;
  usage.output_token_details.audio_tokens=518;
  f.emit(completed);
  const result=await pending;
  assert.equal(result.usage.matchedScript,true);
  assert.equal(result.usage.outputTokens,520);
  assert.equal(result.reply,AVA_CLOSING_LINE);
  assert.deepEqual(f.text,[AVA_CLOSING_LINE]);
  assert.deepEqual(f.audio,[audioDelta.delta]);
});

test("a longer answer leaves room for a breath", () => {
  const gate=makeVoiceGate();
  for (let i=0;i<700;i++) assert.equal(gate.frame(.04,480),false);
  for (let i=0;i<94;i++) assert.equal(gate.frame(.001,480),false);
  assert.equal(gate.frame(.001,480),true);
});

const direct = {questions:[line,"What would you love people to try first?"],allow:()=>true};
test("native question starts in parallel, plays before slow assessment, then waits for the receipt", async t=>{
  const f=fixture(t);
  let release!:()=>void;
  const pending=new Promise<void>(resolve=>{release=resolve;});
  let assessed=false;
  const turn=f.start({direct,supervise:async () => {await pending; assessed=true; return "A later follow-up?";}});
  void turn.catch(()=>{}); await f.admitted(turn);
  await f.respond();
  assert.deepEqual(JSON.parse(f.sent().at(-1).response.instructions.split("\n").at(-1)),direct.questions);
  f.speak();
  assert.deepEqual(f.audio,[audioDelta.delta]);
  assert.deepEqual(f.text,[line]);
  f.emit(done);
  assert.equal(assessed,false);
  release();
  const result=await turn;
  assert.equal(assessed,true);
  assert.equal(result.reply,line);
  assert.equal(result.usage.matchedScript,true);
  assert.equal(result.usage.directSpeech,true);
});

test("a correction gets one guided reply without an extra request",async t=>{
  const f=fixture(t);
  const turn=f.start({direct:{...direct,allow:()=>false}});
  void turn.catch(()=>{}); await f.admitted(turn);
  await f.respond({...transcript,text:"Actually, I meant a cleanser."});
  const requests=f.sent().filter(s=>s.type==="response.create");
  assert.equal(requests.length,1);
  assert.equal(JSON.parse(requests[0].response.instructions.split("\n").at(-1)),line);
  f.speak();
  f.emit(done);
  assert.equal((await turn).usage.directSpeech,false);
  assert.deepEqual(f.audio,[audioDelta.delta]);
});

test("a final-item transcript can release approved audio while the assessment is pending",async t=>{
  const f=fixture(t);
  let release!:()=>void;
  const pending=new Promise<void>(resolve=>{release=resolve;});
  const turn=f.start({direct,supervise:async()=>{await pending;return line;}});
  void turn.catch(()=>{}); await f.admitted(turn);
  await f.respond();
  f.emit(audioDelta);
  assert.deepEqual(f.audio,[]);
  f.emit({...done,response:{...done.response,output:[{type:"message",role:"assistant",status:"completed",
    content:[{type:"output_audio",transcript:line}]}]}});
  assert.deepEqual(f.audio,[audioDelta.delta]);
  release();
  assert.equal((await turn).reply,line);
});

test("mute unapproved speech",async t=>{
  const f=fixture(t);
  const turn=f.start({direct});
  void turn.catch(()=>{}); await f.admitted(turn);
  await f.respond();
  f.speak("What is your home address?");
  f.emit(done);
  await assert.rejects(turn,/realtime_unapproved_line/);
  assert.deepEqual(f.audio,[]);
  assert.deepEqual(f.text,[]);
});

for (const revision of [1,2]) test("verified greeting connection only resumes at the next revision "+revision,async t=>{
  const f=fixture(t),session="private-reuse";
  const original=globalThis.fetch;
  let catalogues=0;
  globalThis.fetch=async (url,init)=>{
    if (init?.method==="GET") catalogues++;
    return original(url,init);
  };
  t.after(()=>closeConversation(session));
  const greeting=realtimeOpening(line,f.controller.signal,async()=>{}, {session,revision:0});
  void greeting.catch(()=>{}); await f.admitted(greeting);
  f.emit({type:"session.updated",session:f.open()});
  await new Promise<void>(r=>setImmediate(r));
  f.emit({type:"response.created",response:{id:"r1"}});
  f.speak();
  const complete=structuredClone(done);
  const input=complete.response.usage.input_token_details;
  input.audio_tokens=input.cached_tokens_details.audio_tokens=0;
  f.emit(complete);
  await greeting;
  assert.equal(catalogues,1);
  assert.equal(f.posted.length,0);
  f.emit({type:"rate_limits.updated"});
  assert.equal(f.closed(),false);
  const turn=f.start({binding:{session,revision}});
  void turn.catch(()=>{}); await f.admitted(turn);
  if (revision===1) {
    await new Promise<void>(r=>setImmediate(r));
    assert.equal(f.sent().at(-1).type,"input_audio_buffer.commit");
    f.emit({type:"input_audio_buffer.committed",item_id:"i1"});
    await new Promise<void>(r=>setImmediate(r));
    f.emit({type:"response.created",response:{id:"r1"}});
  } else {
    assert.ok(f.closeCount()>0);
    await f.respond();
  }
  assert.equal(catalogues,revision);
  f.speak();
  f.emit(done);
  const result=await turn;
  assert.equal(result.usage.reusedSocket,revision===1);
  assert.equal(f.sent().filter(s=>s.type==="session.update").length,revision);
  closeConversation(session);
  assert.equal(f.closed(),true);
});

for (const safe of [true,false]) test("streamed speech starts one response before MAI and gates playback, ordinary="+safe,async t=>{
  const f=fixture(t);
  const real=globalThis.fetch;
  let release!:()=>void;
  const wait=new Promise<void>(resolve=>release=resolve);
  globalThis.fetch=async (url,init)=>{
    if (init?.method==="POST") await wait;
    return real(url,init);
  };
  const states:string[]=[];
  const input=async function*(){yield pcm;};
  const result=f.start({audio:input(),binding:{session:"private-vad",revision:7,streaming:true},
    direct:{...direct,allow:()=>safe},onDetection:state=>states.push(state),endAfterReply:true});
  void result.catch(()=>{}); await f.admitted(result);
  const config=f.open();
  assert.deepEqual(config.audio.input.turn_detection,{type:"server_vad",threshold:0.5,prefix_padding_ms:300,silence_duration_ms:2000,
    interrupt_response:false,create_response:false});
  assert.equal(Object.hasOwn(config, "reasoning"), false);
  f.emit({type:"session.updated",session:config});
  await new Promise<void>(r=>setImmediate(r));
  assert.ok(f.sent().some(e=>e.type==="input_audio_buffer.append"));
  assert.equal(f.sent().some(e=>e.type==="input_audio_buffer.commit"),false);
  for (const suffix of ["speech_started","speech_stopped","committed"])
    f.emit({type:"input_audio_buffer."+suffix,item_id:"input1"});
  await new Promise<void>(r=>setImmediate(r));
  assert.deepEqual(states,["started","stopped"]);
  assert.equal(f.sent().filter(e=>e.type==="response.create").length,1);
  assert.equal(f.reviews.length,0);
  f.emit({type:"response.created",response:{id:"r1"}});
  f.speak();
  f.emit(done);
  assert.deepEqual(f.audio,[]);
  release();
  if (safe) {
    assert.equal((await result).reply,line);
    assert.deepEqual(f.audio,[audioDelta.delta]);
  } else {
    await assert.rejects(result,/realtime_guided_text/);
    assert.deepEqual(f.audio,[]);
  }
  assert.deepEqual(f.reviews,[answer]);
  assert.equal(f.posted.length,1);
});


// Reproduce a cold start with the actual two-sentence QA clip. Model events
// are simulated. No provider connection or microphone is involved.
function lagosIlorin() {
  const bytes=inflateSync(Buffer.from(readFileSync("scripts/ava-e441/phrase4.b64","ascii"),"base64"));
  assert.equal(bytes.length,44697);
  const decode=(n:number)=>Math.sign(n)*32767*(256**(Math.abs(n)/127)-1)/255;
  const out=Buffer.alloc(bytes.length*4);
  for (let i=0;i<bytes.length;i++) {
    const a=decode(bytes[i]-128), b=decode((bytes[i+1] ?? bytes[i])-128);
    out.writeInt16LE(a,i*4);
    out.writeInt16LE((a+b)/2,i*4+2);
  }
  // Exactly 3.5 s had been uploaded when R22 observed the first boundary.
  return out.subarray(0,3500*48);
}
for (const mode of ["split","one","abort","bad-id"]) {
  test("buffered Lagos and Ilorin speech on a fresh socket: "+mode,async t=>{
    const f=fixture(t), state:string[]=[], clip=lagosIlorin();
    const audio=async function*(){for(let i=0;i<clip.length;i+=4800) yield clip.subarray(i,i+4800);};
    const result=f.start({audio:audio(),binding:{session:"clip-"+mode,revision:3,streaming:true},
      direct,onDetection:s=>state.push(s),endAfterReply:true});
  void result.catch(()=>{}); await f.admitted(result);
    f.emit({type:"session.updated",session:f.open()});
    await new Promise<void>(r=>setImmediate(r));
    const event=(kind:string,id:string,ms?:number)=>f.emit({type:"input_audio_buffer."+kind,item_id:id,audio_end_ms:ms});
    event("speech_started","first");
    event("speech_stopped","first",mode==="one"?3460:1540);
    event("committed","first");
    event("committed","first"); // duplicate before response.created
    if (mode!=="one") {
      await new Promise<void>(r=>setImmediate(r));
      assert.deepEqual(state,["started"]);
      assert.equal(f.posted.length,0);
      assert.equal(f.sent().filter(k=>k.type==="response.create").length,0);
      if (mode==="abort") {
        f.controller.abort();
        await assert.rejects(result,/realtime_aborted/);
        assert.equal(f.posted.length,0);
        return;
      }
      if (mode==="bad-id") {
        event("speech_started","first");
        await assert.rejects(result,/invalid_realtime_event/);
        assert.equal(f.posted.length,0);
        return;
      }
      event("speech_started","second");
      event("speech_stopped","second",3460);
      event("committed","second");
    }
    await new Promise<void>(r=>setImmediate(r));
    assert.deepEqual(state,["started","stopped"]);
    assert.equal(f.posted.length,1);
    assert.deepEqual(f.posted[0].subarray(44),clip);
    assert.equal(f.sent().filter(k=>k.type==="response.create").length,1);
    assert.equal(f.sent().filter(k=>k.type==="input_audio_buffer.clear").length,1);
    f.emit({type:"response.created",response:{id:"r1"}});
    event("committed",mode==="one"?"first":"second");
    f.speak(); f.emit(done);
    assert.equal((await result).reply,line);
    assert.equal(f.sent().filter(k=>k.type==="response.create").length,1);
    assert.equal(f.reviews.length,1);
  });
}


// The complete audio has already been copied for transcription. Late VAD
// for a second item must neither interrupt this approved reply nor persist.
for (const mode of ["tail","mismatch","large","typical"]) {
  test("one request on a real-sized streamed turn: "+mode,async t=>{
    const f=fixture(t), session="socket-"+mode;
    t.after(()=>closeConversation(session));
    const result=f.start({audio:(async function*(){yield pcm;})(),binding:{session,revision:1,streaming:true},
      direct,onDetection:()=>{}});
  void result.catch(()=>{}); await f.admitted(result);
    f.emit({type:"session.updated",session:f.open()});
    await new Promise<void>(r=>setImmediate(r));
    const item=(kind:string,id:string)=>f.emit({type:"input_audio_buffer."+kind,item_id:id});
    item("speech_started","a");
    item("speech_stopped","a");
    item("committed",mode==="mismatch"?"wrong":"a");
    if (mode==="mismatch") {
      await assert.rejects(result,/invalid_realtime_event/);
      assert.equal(f.sent().filter(e=>e.type==="response.create").length,0);
      return;
    }
    await new Promise<void>(r=>setImmediate(r));
    assert.ok(f.sent().some(e=>e.type==="input_audio_buffer.clear"));
    if (mode==="tail") item("speech_started","b");
    f.emit({type:"response.created",response:{id:"r1"}});
    if (mode==="tail") {item("speech_stopped","b");item("committed","b");}
    f.speak();
    const r=structuredClone(done);
    Object.assign(r.response.usage, {input_tokens:mode==="large"?600:169,output_tokens:mode==="large"?200:140});
    f.emit(r);
    assert.equal((await result).reply,line);
    assert.equal(f.sent().filter(e=>e.type==="response.create").length,1);
    assert.equal(f.posted.length,1);
    assert.equal(f.reviews.length,1);
    assert.equal(f.closed(),mode!=="typical");
  });
}

test("a dedicated client can stream past the second answer and close the connection at its last slot",async t=>{
  const f=fixture(t,true),session="synthetic-live";
  t.after(()=>closeConversation(session));
  const intro=realtimeOpening(line,f.controller.signal,async()=>{}, {session,revision:0,streaming:true});
  void intro.catch(()=>{}); await f.admitted(intro);
  f.emit({type:"session.updated",session:f.open()});
  await new Promise<void>(r=>setImmediate(r));
  f.emit({type:"response.created",response:{id:"r1"}});
  f.speak();
  const opening=structuredClone(done);
  const usage=opening.response.usage.input_token_details;
  usage.audio_tokens=usage.cached_tokens_details.audio_tokens=0;
  f.emit(opening);
  assert.ok((await intro).pcm);
  for (let revision=1;revision<=11;revision++) {
    const states:string[]=[];
    const turn=f.start({audio:(async function*(){yield pcm;})(),binding:{session,revision,streaming:true},
      onDetection:s=>states.push(s),direct,endAfterReply:revision===11});
  void turn.catch(()=>{}); await f.admitted(turn);
    await new Promise<void>(r=>setImmediate(r));
    for (const suffix of ["speech_started","speech_stopped","committed"])
      f.emit({type:"input_audio_buffer."+suffix,item_id:"speech"+revision});
    await new Promise<void>(r=>setImmediate(r));
    assert.deepEqual(states,["started","stopped"]);
    assert.equal(f.sent().filter(e=>e.type==="response.create").length,revision+1);
    f.emit({type:"response.created",response:{id:"r1"}});
    f.speak();
    f.emit(done);
    const result=await turn;
    assert.ok(result.usage.matchedScript && result.usage.reusedSocket);
    assert.equal(f.posted.length,revision);
    assert.equal(f.audio.length,revision);
    assert.equal(f.closed(),revision===11);
  }
  assert.equal(f.sent().filter(e=>e.type==="session.update").length,1);
  delete process.env.IMPRINT_AVA_CLIENT_VOICE;
  await assert.rejects(f.start(),/realtime_unavailable/);
});

test("a server that enables automatic responses receives no stream",async t=>{
  const f=fixture(t);
  const result=f.start({audio:(async function*(){yield pcm;})(),onDetection:()=>assert.fail(),
    binding:{session:"wrong-vad",revision:1,streaming:true}});
  void result.catch(()=>{}); await f.admitted(result);
  const config=f.open();
  config.audio.input.turn_detection.create_response=true;
  f.emit({type:"session.updated",session:config});
  await assert.rejects(result,/invalid_realtime_event/);
  assert.equal(f.sent().length,1);
  assert.equal(f.posted.length,0);
});

for (const option of ["mode","pause","prefix","threshold","idle","create_response","interrupt"]) {
  test("QA rejects changed " + option + " before the microphone can leave the server",async t=>{
    const f=fixture(t);
    const result=f.start({audio:(async function*(){yield pcm;})(),onDetection:()=>assert.fail(),
      binding:{session:"bad-timing-"+option,revision:0,streaming:true}});
  void result.catch(()=>{}); await f.admitted(result);
    const config=f.open();
    const vad=config.audio.input.turn_detection;
    if (option==="mode") vad.type="semantic_vad";
    if (option==="pause") vad.silence_duration_ms=320;
    if (option==="prefix") vad.prefix_padding_ms=0;
    if (option==="threshold") vad.threshold=.1;
    if (option==="idle") vad.idle_timeout_ms=4000;
    if (option==="create_response") vad.create_response=true;
    if (option==="interrupt") vad.interrupt_response=true;
    f.emit({type:"session.updated",session:config});
    await assert.rejects(result,/invalid_realtime_event/);
    assert.deepEqual(f.sent().map(s=>s.type),["session.update"]);
    assert.equal(f.posted.length,0);
  });
}

test("steady room noise, silence and a click cannot open a paid listening window",()=>{
  const gate=makeSpeechOnset();
  for (let i=0;i<3000;i++) assert.equal(gate(.022+.002*Math.sin(i*.09)),false);
  assert.equal(gate(.2),false);
  for (let i=0;i<500;i++) assert.equal(gate(.022),false);
  for (let i=0;i<3000;i++) assert.equal(gate(0),false);
  assert.ok([.016,.026,.017,.032,.041,.046,.042,.025,.012,.018,.011,.017].some(gate));
});

test("four seconds of uninterrupted local silence give one cue, reset by speech or playback",()=>{
  const updates:boolean[]=[];
  const sample=makeQuietCue(value=>updates.push(value));
  for (let n=0;n<399;n++) sample(480);
  assert.deepEqual(updates,[]);
  sample(0);
  for (let n=0;n<399;n++) sample(480);
  assert.deepEqual(updates,[]);
  sample(480);
  sample(480);
  assert.deepEqual(updates,[true]);
  sample(0);
  sample(0);
  assert.deepEqual(updates,[true,false]);
});

test("private speech stops after transcription with metering only and no transcript callback",async t=>{
  const f=fixture(t),readings:unknown[]=[];
  const samples=["Use first@example.invalid","Call +1 202 555 0123","API key is simulated"];
  for(const text of samples){
    const pending=f.start({onInterrupted:item=>readings.push(item)});
  void pending.catch(()=>{}); await f.admitted(pending);
    await f.commit({text,usage:{seconds:2,cost:.000055555}});
    await assert.rejects(pending,{message:"realtime_private_answer"});
    assert.ok(!JSON.stringify(readings).includes(text));
  }
  assert.equal(readings.length,samples.length);
  assert.equal(f.reviews.length,0);
  assert.equal(f.sent().filter(x=>x.type==="response.create").length,0);
  assert.match(transcriptionNotice("realtime_private_answer"),/wasn’t saved/);
});


test("the active OpenAI voice route records audio modalities and one scoped run without OpenRouter",async t=>{
 await mockProviderSettings("openai",false);t.after(()=>mockProviderSettings("openrouter"));
 const f=fixture(t,false,"openai");
 const sessionId="adcc3e4a-3ab9-4f94-b0bf-6fd9afcf4f8e",runId="voice-turn-fixture";
 const pending=withUsageContext({engine:"ava",sessionId,runId},()=>f.start({binding:{session:sessionId,revision:1}}));
 void pending.catch(()=>{});await f.admitted(pending);
 await f.respond({text:answer,usage:{input_tokens:120,output_tokens:20,input_token_details:{text_tokens:20,audio_tokens:100}}});
 assert.equal(f.sent()[0].session.max_output_tokens,768);
 assert.deepEqual(f.sent().at(-1).response.input,[]);
 assert.equal(JSON.parse(f.sent().at(-1).response.instructions.split("\n").at(-1)),line);
 f.speak();f.emit(done);const result=await pending;
 assert.equal(result.usage.provider,"openai");assert.equal(result.usage.model,"gpt-realtime");
 assert.equal(result.usage.transport,"realtime");
 const completed=f.usageEvents.filter(e=>e.status==="succeeded");
 assert.equal(completed.length,2);assert.ok(completed.every(e=>e.provider==="openai"&&e.sessionId===sessionId&&e.runId===runId));
 const voice=completed.find(e=>e.step==="voice_turn")!;
 assert.equal(voice.units.inputAudioTokens,10);assert.equal(voice.units.outputAudioTokens,20);
 assert.equal(voice.units.inputTokens,10);assert.equal(voice.units.outputTokens,2);
 closeConversation(sessionId);
});

test("an interrupted response retains its validated consumed usage in the failed attempt",async t=>{
 const f=fixture(t);const interrupted:unknown[]=[];
 const pending=f.start({onInterrupted:receipt=>interrupted.push(receipt)});
 void pending.catch(()=>{});await f.admitted(pending);await f.respond();f.speak();
 f.emit({...done,response:{...done.response,status:"incomplete",status_details:{reason:"max_output_tokens"}}});
 await assert.rejects(pending,/invalid_realtime_event/);
 assert.equal(interrupted.length,1);
 const failed=f.usageEvents.find(e=>e.step==="voice_turn"&&e.status==="failed")!;
 assert.equal(failed.usageKnown,true);assert.equal(failed.units.inputAudioTokens,10);assert.equal(failed.units.outputAudioTokens,20);
 assert.equal(failed.provider,"openrouter");assert.equal(failed.model,"openai/gpt-realtime-2.1");
});

// Exercise the real consent, lease, supervisor, persistence and frame routes
// against the in-memory database. Only the external wire is simulated.
for (const scenario of [
  {brand:"Ìlérí",answer:"Ìlérí makes body oil and shea–baobab balm.",offset:-1_000,outcome:"complete"},
  {brand:"Dawnfold",answer:"Dawnfold makes coffee in drip bags.",offset:1_000,outcome:"speech_drift",crossDuringPlayback:true},
  {brand:"Dawnfold",answer:"Dawnfold makes coffee in drip bags.",offset:1_000,outcome:"audio_interrupted"},
  {brand:"Ìlérí",answer:"",offset:20_000,outcome:"time_limit"},
]) test("last voice answer at seven minutes: "+scenario.brand+" / "+scenario.outcome,async t=>{
  const {POST,GET}=await import("../app/api/[...path]/route");
  const {AVA_MODEL}=await import("../src/lib/ava-supervisor");
  const f=fixture(t,true);
  const wire=globalThis.fetch;
  f.setTranscript(scenario.answer);
  const assessments:{finish:boolean;latestAnswer:{answer:string}}[]=[];
  globalThis.fetch=async(url,init)=>{
    if(url==="https://openrouter.ai/api/v1/key")return Response.json({data:{limit:10,limit_reset:null,is_management_key:false,limit_remaining:10,usage:0}});
    if(url==="https://openrouter.ai/api/v1/chat/completions"){
      assessments.push(JSON.parse(JSON.parse(String(init!.body)).messages[1].content));
      return Response.json({model:AVA_MODEL,provider:"OpenAI",usage:{prompt_tokens:84,completion_tokens:32,cost:.001},
        choices:[{finish_reason:"stop",message:{content:JSON.stringify({
          updates:[{field:"offer",quote:scenario.answer,status:"confirmed"}],questions:[],strategy:[],
        })}}]});
    }
    return wire(url,init);
  };
  const route=(body?:unknown,token="",frame?:string,headers:Record<string,string>={})=>{
    const path=["sessions",...(token?["current","ava"]:[]),...(frame?["audio"]:[])];
    const req=new Request("https://example.invalid/api/"+path.join("/"),{
      method:body===undefined?"GET":"POST",
      headers:{"sec-fetch-site":"same-origin","x-real-ip":"127.0.0.1",
        "content-type":frame?"application/octet-stream":"application/json",
        ...(token?{authorization:"Bearer "+token}:{}),...(frame?{"x-ava-stream":frame}:{}),...headers},
      body:frame?body as Uint8Array<ArrayBuffer>:JSON.stringify(body),
    });
    return (body===undefined ? GET : POST)(req,{params:Promise.resolve({path})});
  };
  const response=await route({publicAva:true,mode:"voice"});
  assert.equal(response.status,200);
  const {token,view}=await response.json();
  t.after(()=>closeConversation(view.id));
  const scopes=await runtimeAvaConsentScopes();
  const post=async(body:unknown)=>{
    const result=await route(body,token);
    const data=await result.json();
    assert.equal(result.status,200,data.error);
    return data.state;
  };
  let state=await post({action:"consent",revision:0,semantic:true,audio:true,providerScope:scopes.providerScope,audioScope:scopes.clientStreamScope});
  state=await post({action:"mode",revision:state.revision,mode:"voice"});
  const end=Date.parse(state.hardEndsAt);
  assert.equal(end-Date.parse(state.expiresAt),120_000);
  assert.equal(state.finalAnswerUntil,null);
  const wait=async(ready:()=>boolean)=>{
    for(let i=0;i<1000 && !ready();i++)await new Promise<void>(resolve=>setTimeout(resolve,2));
    assert.ok(ready(),"expected socket event, got "+f.sent().map(item=>item.type));
  };
  t.mock.timers.enable({apis:["Date"],now:end-5_000});
  const opening=post({action:"opening",revision:state.revision,id:crypto.randomUUID()});
  await wait(f.connected);
  f.emit({type:"session.updated",session:f.open()});
  const requests=()=>f.sent().filter(item=>item.type==="response.create");
  await wait(()=>requests().length===1);
  const script=()=>JSON.parse(requests().at(-1).response.instructions.split("\n").at(-1));
  // One offered question is still being narrated when the clock hits zero.
  if(scenario.crossDuringPlayback)t.mock.timers.tick(5_000+scenario.offset);
  f.emit({type:"response.created",response:{id:"r1"}});
  f.speak(script());
  const intro=structuredClone(done);
  const input=intro.response.usage.input_token_details;
  input.audio_tokens=input.cached_tokens_details.audio_tokens=0;
  f.emit(intro);
  state=await opening;
  closeConversation(view.id);
  assert.equal(Date.parse(state.finalAnswerUntil),Math.max(end,Date.parse(state.receipts.at(-1).ended_at))+20_000);
  if(!scenario.crossDuringPlayback)t.mock.timers.tick(5_000+scenario.offset);
  // A refresh while Ava is finishing the question must not extend the window.
  const fresh=await (await route(undefined,token)).json();
  assert.equal(fresh.state.finalAnswerUntil,state.finalAnswerUntil);
  const headers={"x-ava-id":crypto.randomUUID(),"x-ava-revision":String(state.revision)};
  const frame=(index:string,data=new Uint8Array(),h=headers)=>route(data,token,index,h);
  const stream=await frame("open");
  if(scenario.outcome==="time_limit"){
    assert.equal(stream.status,409);
    assert.equal((await stream.json()).error,"time_limit");
    assert.equal(requests().length,1);
    assert.equal(f.posted.length,0);
    assert.equal(assessments.length,0);
    return;
  }
  assert.equal(stream.status,200);
  const events=stream.text();
  await wait(f.connected);
  f.emit({type:"session.updated",session:f.open()});
  assert.equal((await frame("0",new Uint8Array(4800))).status,200);
  await wait(()=>f.sent().some(item=>item.type==="input_audio_buffer.append"));
  f.emit({type:"input_audio_buffer.speech_started",item_id:"v1"});
  // The opportunity to start has passed, but a founder already talking
  // still owns their one reservation, including the tail of their answer.
  t.mock.timers.tick(35_000);
  assert.equal((await frame("1",new Uint8Array(4800))).status,200);
  await wait(()=>f.sent().filter(item=>item.type==="input_audio_buffer.append").length>=2);
  f.emit({type:"input_audio_buffer.speech_stopped",item_id:"v1"});
  f.emit({type:"input_audio_buffer.committed",item_id:"v1"});
  await wait(()=>requests().length===2);
  assert.equal(script(),AVA_CLOSING_LINE);
  f.emit({type:"response.created",response:{id:"r1"}});
  f.speak(scenario.outcome==="speech_drift"?"What would you like to add?":AVA_CLOSING_LINE);
  if(scenario.outcome==="audio_interrupted")f.emit({...done,response:{...done.response,status:"incomplete",status_details:{reason:"max_output_tokens"}}});
  else f.emit(done);
  const messages=(await events).trim().split("\n").map(s=>JSON.parse(s));
  assert.deepEqual(messages.map(e=>e.type),["ready","started","stopped","heard",...(scenario.outcome==="complete"?["text","audio"]:[]),"done"]);
  assert.equal(assessments.length,1);
  assert.equal(assessments[0].finish,true);
  assert.equal(assessments[0].latestAnswer.answer,scenario.answer);
  const result=messages.at(-1).state;
  assert.equal(result.memory.done,true);
  assert.equal(result.memory.question,"");
  assert.equal(result.memory.turns.at(-1).answer,scenario.answer);
  assert.equal(result.receipts.at(-1).outcome,scenario.outcome);
  if(scenario.outcome==="audio_interrupted")
    assert.equal(result.receipts.at(-1).usage.at(-1).reason,"max_output_tokens");
  assert.equal(result.finalAnswerUntil,null);
  assert.equal(result.spoken[1],scenario.outcome==="complete"?AVA_CLOSING_LINE:undefined);
  assert.equal((await frame("open",new Uint8Array(),{"x-ava-id":crypto.randomUUID(),"x-ava-revision":String(result.revision)})).status,409);
  assert.equal(requests().length,2);
  assert.equal(f.posted.length,1);
});
