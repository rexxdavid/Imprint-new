// Run with JSDOM_MODULE=/path/to/jsdom node --import tsx --test scripts/ileri/voice-ui.cjs
// As in dom.cjs, this exercises React events, not browser rendering. The clock,
// saved state, speech device and microphone transport are deterministic doubles.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { boot, mountAva, wait, until } = require("./ava-dom.cjs");
const { AVA_CLOSING_LINE, FINAL_ANSWER_GRACE_MS } = require("../../src/lib/ava-voice-policy.ts");
const { initialMemory } = require("../../src/lib/ava-supervisor.ts");

before(boot);

async function mount(t, name, streamExercise) {
  const { w, get } = mountAva(t);
  const hardEnd = Date.now() + 1000;
  const memory = initialMemory();
  memory.turns = [{ id:1, mode:"voice", focus:"offer", question:"What do you sell?", assessment:[],
    answer:name === "Ìlérí" ? "Ìlérí makes body oil and balm." : "Dawnfold sells coffee." }];
  memory.question = "Who is this for?";
  memory.focus = "audience";
  const state = {
    revision: 2, mode:"voice", semantic:true, audio:true, voiceAvailable:true, liveInterview:true, streamExercise,
    expiresAt: new Date(hardEnd - 120000), hardEndsAt: new Date(hardEnd), finalAnswerUntil: new Date(hardEnd + FINAL_ANSWER_GRACE_MS),
    memory, receipts: [{ mode:"voice", outcome:"complete" }], spoken:{}, busy:false,
  };
  const finish = () => {
    memory.done = true;
    memory.question = "";
    memory.dna = { approved:false, facts:[], plans:[], assumptions:[], unresolved:[], research:[], proposals:[] };
    state.finalAnswerUntil = null;
  };
  const speakAnswer = (outcome, done, delivered = true) => {
    state.revision++;
    memory.turns.push({ id:memory.turns.length + 1, mode:"voice", focus:memory.focus, assessment:[],
      question:memory.question, answer:"People shopping on their way to work." });
    state.receipts.push({ mode:"voice", outcome });
    memory.question = "How do they buy it?";
    if (done) finish();
    if (delivered) w.voice.onEvent({ type:"done", state:structuredClone(state) });
  };
  const writes = [], lines = [];
  let now = hardEnd - 1000;
  w.Date.now = () => now;
  const advance = async ms => { now = hardEnd + ms; w.tick(); await wait(); };
  const interval = w.setInterval;
  w.setInterval = (f, ms) => ms === 1000 ? (w.tick=f,-1) : interval(f,ms);
  w.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  w.speechSynthesis = {
    getVoices:() => [{ lang:"en", localService:false },{ lang:"en-GB", localService:true }],
    speak:u => { assert.equal(u.voice.localService,true); lines.push(u.text); w.spoken=u; },
    cancel:() => { w.spoken=null; },
  };
  w.fetch = async (url, options) => {
    assert.equal(url, "/api/sessions/current/ava");
    if (options.method !== "GET") {
      const { action } = JSON.parse(options.body);
      writes.push(action);
      assert.equal(action, "finish");
      finish();
      state.revision++;
    }
    return Response.json({state});
  };
  w.renderAva(1);
  await until(() => get("mic"));
  get("mic").click();
  await until(() => get("stop"));
  return { w, get, lines, writes, advance, speakAnswer };
}

for (const [name, stream] of [["Ìlérí", true], ["Dawnfold", false]]) {
  test(name + " protects active speech past the deadline and drains the closing before review", async t => {
    const { w, get, lines, writes, advance, speakAnswer } = await mount(t, name, stream);
    if (stream) await advance(2000);
    w.voice.onAnswerStarted();
    await advance(FINAL_ANSWER_GRACE_MS + 5000);
    assert.equal(w.stops, 0);
    assert.equal(get("review").disabled, true);
    get("review").click();
    w.voice.onPhase("thinking");
    await wait();
    w.voice.onPhase("speaking");
    w.voice.onEvent({ type:"text", delta:AVA_CLOSING_LINE });
    speakAnswer("complete", true);
    await until(() => get("closing-line"));
    assert.equal(get("closing-line").textContent, AVA_CLOSING_LINE);
    assert.equal(get("closing"), null);
    assert.deepEqual(writes, []);
    w.voice.onPhase("idle");
    await until(() => get("closing"));
    assert.match(get("closing").textContent, /People shopping on their way to work/);
    assert.equal(w.starts.length, 1);
    assert.deepEqual(lines, []);
  });

  test(name + " can finish between spoken answers without pausing first", async t => {
    const { w, get, lines, writes } = await mount(t, name, stream);
    assert.equal(get("review").disabled, false);
    get("review").click();
    await until(() => get("closing-line"));
    assert.equal(get("closing"), null);
    assert.deepEqual(lines, [AVA_CLOSING_LINE]);
    assert.deepEqual(writes, ["finish"]);
    assert.equal(w.stops, 1);
    w.spoken.onend();
    await until(() => get("closing"));
    assert.equal(w.starts.length, 1);
  });

  test(name + " keeps a saved question audible after rejected audio and avoids automatic retries", async t => {
    const { w, get, lines, writes, speakAnswer } = await mount(t, name, stream);
    w.voice.onPhase("thinking");
    speakAnswer("speech_drift", false);
    w.voice.onPhase("idle");
    await until(() => w.spoken);
    assert.deepEqual(lines, ["How do they buy it?"]);
    assert.equal(get("voice-problem"), null);
    w.spoken.onend();
    await until(() => w.starts.length === 2);
    assert.equal(w.starts.at(-1).revision, 3);
    w.voice.onPhase("thinking");
    speakAnswer("audio_interrupted", true);
    w.voice.onPhase("idle");
    await until(() => lines.length === 2);
    assert.equal(lines[1], AVA_CLOSING_LINE);
    w.spoken.onend();
    await until(() => get("closing"));
    w.renderAva(2);
    await wait();
    await until(() => get("closing"));
    assert.equal(w.starts.length, 2);
    assert.equal(lines.length, 2);
    assert.deepEqual(writes, []);
  });

  test(name + " stops silent listening after the last question and never resubmits an answer", async t => {
    const { w, get, lines, writes, advance } = await mount(t, name, stream);
    await advance(1000);
    assert.deepEqual(writes, []);
    await advance(FINAL_ANSWER_GRACE_MS + 500);
    await until(() => w.spoken);
    assert.deepEqual(lines, [AVA_CLOSING_LINE]);
    assert.deepEqual(writes, ["finish"]);
    w.spoken.onend();
    await until(() => get("closing"));
    assert.equal(w.stops, 1);
    assert.equal(w.starts.length, 1);
  });

  test(name + " checks the saved turn before announcing a lost response", async t => {
    const { w, get, lines, writes, speakAnswer } = await mount(t, name, stream);
    w.voice.onPhase("thinking");
    speakAnswer("audio_interrupted", true, false);
    w.voice.onPhase("idle");
    w.voice.onError("Unconfirmed transport error");
    await until(() => get("closing-line"));
    assert.doesNotMatch(w.document.body.textContent, /Unconfirmed transport error/);
    assert.deepEqual(lines, [AVA_CLOSING_LINE]);
    w.spoken.onend();
    await until(() => get("closing"));
    assert.match(get("closing").textContent, /People shopping on their way to work/);
    assert.deepEqual(writes, []);
    assert.equal(w.starts.length, 1);
  });

  test(name + " surfaces a real failed capture and clears it on successful resumption", async t => {
    const { w, get, lines, writes } = await mount(t, name, stream);
    w.voice.onPhase("idle");
    w.voice.onError("Please check your microphone.");
    await until(() => w.document.body.textContent.includes("Please check your microphone."));
    get("mic").click();
    await until(() => get("stop"));
    assert.doesNotMatch(w.document.body.textContent, /Please check your microphone/);
    assert.equal(w.starts.length, 2);
    assert.deepEqual(lines, []);
    assert.deepEqual(writes, []);
  });

  test(name + " shows the saved question without a false alert if only cloud voices are available", async t => {
    const { w, get, lines, writes, speakAnswer } = await mount(t, name, stream);
    w.speechSynthesis.getVoices = () => [{ localService:false, lang:"en" }];
    w.voice.onPhase("thinking");
    speakAnswer("audio_interrupted", false);
    w.voice.onPhase("idle");
    await until(() => get("mic"));
    assert.match(get("question").textContent, /How do they buy it/);
    assert.equal(get("voice-problem"), null);
    assert.doesNotMatch(w.document.body.textContent, /interrupted|differed from|voice paused/i);
    w.renderAva(2);
    await wait();
    await until(() => get("mic"));
    assert.match(get("question").textContent, /How do they buy it/);
    assert.equal(get("voice-problem"), null);
    assert.equal(w.starts.length, 1);
    assert.deepEqual(lines, []);
    assert.deepEqual(writes, []);
  });
}
