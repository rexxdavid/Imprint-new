// Run with JSDOM_MODULE=/path/to/jsdom node --import tsx --test scripts/ileri/voice-ui.cjs
// As in dom.cjs, this exercises React events, not browser rendering. The clock,
// saved state, speech device and microphone transport are deterministic doubles.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { boot, mountAva, wait, until } = require("./ava-dom.cjs");
const { AVA_CLOSING_LINE, FINAL_ANSWER_GRACE_MS } = require("../../src/lib/ava-voice-policy.ts");
const { initialMemory } = require("../../src/lib/ava-supervisor.ts");

before(boot);

function newInterview(t, name, streamExercise, changes = {}) {
  const now = Date.now();
  // Include an opening selected from a founder’s notes as well as a new start.
  const notes = name === "Dawnfold" ? {
    stage:"new", business:"Dawnfold roasts coffee.", keep:"", change:"", references:[], assets:[], uploads:[],
  } : undefined;
  const state = {
    revision:1, mode:"write", semantic:true, audio:false, voiceAvailable:true, liveInterview:true, streamExercise,
    expiresAt:new Date(now + 300000), hardEndsAt:new Date(now + 420000),
    memory:initialMemory(notes), receipts:[], spoken:{}, busy:false, ...changes,
  };
  const writes = [];
  const { w, get } = mountAva(t, async (url, req) => {
    assert.equal(url, "/api/sessions/current/ava");
    if (req.method === "POST") {
      const { action, revision, mode, audio } = JSON.parse(req.body);
      assert.equal(revision, state.revision);
      writes.push(action);
      if (action === "consent") state.audio = audio;
      else if (action === "mode") state.mode = mode;
      else assert.fail(action);
      state.revision++;
    }
    return Response.json({state});
  });
  w.renderAva(1);
  function waitingForAva() {
    assert.ok(get("sphere"), "Ava’s sphere stays mounted");
    assert.ok(!get("question"), "No first question until the greeting has played");
    assert.ok(!get("question-context"), "No example before the greeting");
    assert.doesNotMatch(w.document.body.innerHTML, /What are you building|a little shop|Who do you want to reach first|someone on a lunch break/);
    assert.ok(!get("answer") && !get("send"));
    assert.doesNotMatch(w.document.body.textContent, /I’m listening/);
  }
  return { w, get, state, writes, waitingForAva };
}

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
  const firstQuestion = name === "Dawnfold" ? /Who do you want to reach first/ : /What are you building/;
  test(name + " waits for the greeting to play before showing the first voice question", async t => {
    const { w, get, state, writes, waitingForAva } = newInterview(t, name, stream);
    await until(() => get("mode-voice"));
    waitingForAva();
    get("mode-voice").click();
    await until(() => get("audio-consent"));
    waitingForAva();
    get("audio-consent").click();
    await until(() => get("mic") && !get("mic").disabled);
    assert.deepEqual(writes, ["consent","mode"]);
    assert.equal(w.starts.length, 0);
    waitingForAva();
    get("mic").click();
    await until(() => get("stop"));
    assert.equal(w.starts[0].greeting, true);
    waitingForAva();
    w.voice.onPhase("thinking");
    await wait();
    waitingForAva();
    // Both transports commit the opening immediately after scheduling its
    // audio. A saved receipt alone does not mean the founder heard Ava.
    state.revision++;
    state.receipts.push({ mode:"opening", outcome:"complete" });
    state.spoken[0] = state.memory.question;
    w.voice.onPlaybackBlocked(true);
    w.voice.onEvent({ type:"done", state:structuredClone(state) });
    await until(() => get("resume-sound"));
    waitingForAva();
    get("resume-sound").click();
    w.voice.onPhase("speaking");
    await until(() => get("sphere").dataset.state === "speaking");
    waitingForAva();
    if (stream) {
      w.voice.onPhase("thinking");
      await wait();
      waitingForAva();
      w.voice.onPhase("listening");
    } else {
      // Buffered capture opens a new turn after a fresh consent read.
      w.voice.onPhase("idle");
      await until(() => w.starts.length === 2);
      assert.equal(w.starts[1].greeting, false);
    }
    await until(() => get("sphere").dataset.state === "listening" && get("question"));
    assert.match(get("question").textContent, firstQuestion);
    assert.ok(get("question-context"));
    assert.ok(get("stop") && !get("stop").disabled);
    assert.equal(w.starts.filter(start => start.greeting).length, 1);
    assert.deepEqual(writes, ["consent","mode"]);
    const starts = w.starts.length;
    w.renderAva(2);
    await until(() => get("mic") && get("question"));
    assert.match(get("question").textContent, firstQuestion);
    assert.equal(w.starts.length, starts, "A reload never reopens the microphone or replays the greeting");
  });

  test(name + " shows the first question as soon as the founder chooses text", async t => {
    const { w, get, writes, waitingForAva } = newInterview(t, name, stream);
    await until(() => get("mode-write"));
    waitingForAva();
    get("mode-write").click();
    await until(() => get("answer") && !get("answer").disabled);
    assert.match(get("question").textContent, firstQuestion);
    assert.ok(get("send"));
    assert.equal(w.starts.length, 0);
    assert.deepEqual(writes, []);
  });

  test(name + " offers text immediately when voice is unavailable", async t => {
    const { w, get } = newInterview(t, name, stream, {voiceAvailable:false});
    await until(() => get("answer") && !get("answer").disabled);
    assert.match(get("question").textContent, firstQuestion);
    assert.equal(w.starts.length, 0);
  });

  test(name + " can switch to text after declining the microphone without a second voice attempt", async t => {
    const { w, get, waitingForAva, writes } = newInterview(t, name, stream, { mode:"voice", audio:true });
    await until(() => get("mic"));
    get("mic").click();
    await until(() => get("stop"));
    w.voice.onPhase("idle");
    w.voice.onError("Microphone access was denied.");
    await until(() => w.document.body.textContent.includes("Microphone access was denied.") && get("mode-write") && !get("mode-write").disabled);
    waitingForAva();
    get("mode-write").click();
    await until(() => get("answer") && !get("answer").disabled);
    assert.match(get("question").textContent, firstQuestion);
    assert.deepEqual(writes, ["mode"]);
    assert.equal(w.starts.length, 1);
  });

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
