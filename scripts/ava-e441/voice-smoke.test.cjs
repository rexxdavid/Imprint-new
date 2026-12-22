'use strict';
// Run the exact production adapter against deterministic, in-memory transports.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const { runInNewContext } = require('node:vm');
const read = path => readFileSync(__dirname + '/' + path, 'utf8');
const strip = name => stripTypeScriptTypes(read('../../src/lib/' + name + '.ts')
  .replace(/^import \{ approvedClientRuntime, avaProviderKey \} from "\.\/ava-runtime";/m, '')).replace(/^export /gm, '');
const source = [read('voice-smoke.mjs'), read('samples448.mjs'), read('grade448.mjs'), strip('ava-runtime'), strip('ava-realtime')].join('\n');
const fixture = read('morrow.b64').trim();
const key = 'synthetic-only-credential-do-not-print';
const db = 'postgres://fixture:example@imprint-qa-db:5432/imprint_qa';
const env = {
  NODE_ENV: 'production', DATABASE_URL: db, DATABASE_URL_UNPOOLED: db, IMPRINT_REQUIRE_DATABASE: '1',
  IMPRINT_ENABLE_CLIENT_AI: '1', IMPRINT_REALTIME_SEMANTIC: '1', IMPRINT_SEMANTIC_PROVIDER_CLEARED: '1',
  IMPRINT_ENABLE_FOLLOWUP: '1', IMPRINT_OPENROUTER_MODELS: 'openai/gpt-6.2-sol',
  IMPRINT_OPENROUTER_RETENTION: 'approved_safety_retention', IMPRINT_OPENROUTER_API_KEY: key,
};
async function simulate(opts = {}) {
  let output = '', reads = 0, sockets = 0, responses = 0, asr = 0, committed = 0;
  const pcm = [], sent = [];
  const fakeProcess = {
    env: { ...env, ...opts.env }, getuid: () => 1000, platform: 'linux', cwd: () => '/app',
    argv: ['node', '-'], versions: { node: '22.20.0' }, once() {}, ...opts.runtime,
    stdout: { write(line, cb) { output += line; cb(); } },
    getBuiltinModule(name) {
      assert.ok(['node:zlib','node:crypto'].includes(name));
      return require(name);
    },
  };
  const fetch = async (url, init) => {
    assert.equal(init.headers.Authorization, 'Bearer ' + key);
    assert.equal(init.redirect, 'error');
    if (url === 'https://openrouter.ai/api/v1/key') {
      ++reads;
      assert.equal(init.method, 'GET');
      return Response.json({ data: { limit: 5, usage: 1, limit_remaining: 4, limit_reset: null, ...opts.meter } });
    }
    if (url === 'https://openrouter.ai/api/v1/audio/transcriptions/models') {
      assert.equal(init.method,'GET');
      return Response.json({data:opts.list ?? [{id:'microsoft/mai-transcribe-2.5',endpoints:[{provider_slug:'azure',provider_name:'Azure'}]}]});
    }
    if (url === 'https://openrouter.ai/api/v1/models/microsoft/mai-transcribe-2.5/endpoints') {
      assert.equal(init.method,'GET');
      return Response.json({data:{id:'microsoft/mai-transcribe-2.5',endpoints:opts.endpoints ?? [{tag:'azure',provider_name:'Azure'}]}});
    }
    assert.equal(url, 'https://openrouter.ai/api/v1/audio/transcriptions');
    ++asr;
    const body = JSON.parse(init.body);
    if (opts.context) assert.deepEqual(body.keyterms,["Morrow Skin","Parcel Relay","Abeokuta","Abuja","Benin City","Calabar","Enugu","Ibadan","Ilorin","Jos","Kaduna","Kano","Lagos","Port Harcourt","Uyo","Warri"]);
    else assert.equal(body.keyterms,undefined);
    assert.deepEqual(body.provider, { data_collection:'deny' });
    assert.equal(body.model, 'microsoft/mai-transcribe-2.5');
    if (opts.trial && asr <= (opts.compare ? 12 : 6)) {
      assert.equal(sockets,0);
      assert.deepEqual(Object.keys(body).sort(),opts.context?['input_audio','keyterms','model','provider']:['input_audio','model','provider']);
      const line = ["Morrow Skin has not launched yet.","We want three shops in five years. We have none today.","Parcel Relay charges forty-five thousand naira a month in Ibadan.","We start in Lagos. Ilorin is only a possibility.","I would rather not discuss the founder's background.","Keep the name, refine the logo and replace the packaging."][(asr-1)%6];
      return Response.json({text:opts.badPrice && asr===3 ? line.replace('forty-five','fifty-five') : line,
        usage:{seconds:4,cost:.00011}});
    }
    assert.deepEqual(Buffer.from(body.input_audio.data, 'base64').subarray(44), Buffer.concat(pcm));
    if (opts.denied) return Response.json({error:{message:'No endpoints match your data policy PRIVATE '+key}},{status:404});
    return Response.json({ provider: 'Azure', text: opts.text ?? 'Morrow skin is a prelaunch skin care brand in Lagos.',
      usage: { seconds: 4, cost: 0.0003 }, id: key });
  };
  class WebSocket {
    constructor(url, init) {
      ++sockets;
      const target = new URL(url);
      assert.equal(target.origin + target.pathname, 'wss://openrouter.ai/api/alpha/realtime');
      assert.deepEqual(JSON.parse(target.searchParams.get('provider')), { only: ['azure'], order: ['azure'], allow_fallbacks: false });
      assert.equal(init.headers.Authorization, 'Bearer ' + key);
      queueMicrotask(() => this.emit('session.created', { session: { model: 'gpt-realtime-2.1' },
        provider: opts.provider === undefined ? 'Azure' : opts.provider }));
    }
    emit(type, fields) { this.onmessage({ data: JSON.stringify({ type, ...fields }) }); }
    close() {}
    send(raw) {
      const event = JSON.parse(raw);
      sent.push(event.type);
      if (event.type === 'session.update') {
        assert.equal(event.session.audio.output.voice, 'marin');
        assert.equal(event.session.max_output_tokens,384);
        assert.deepEqual(event.session.output_modalities, ['audio']);
        this.emit('session.updated', { session: { model: 'gpt-realtime-2.1', ...event.session, ...opts.session } });
      } else if (event.type === 'input_audio_buffer.append') pcm.push(Buffer.from(event.audio, 'base64'));
      else if (event.type === 'input_audio_buffer.commit') {
        ++committed;
        this.emit('input_audio_buffer.committed', { item_id: key });
      } else {
        assert.equal(event.type, 'response.create');
        ++responses;
        assert.deepEqual(Object.keys(event.response).sort(), ['instructions']);
        if (opts.error) return this.emit('error', { error: opts.error });
        const line = JSON.parse(event.response.instructions.split('\n').at(-1));
        assert.equal(line, 'Who do you hope will reach for Morrow Skin first?');
        assert.ok(!event.response.input && !raw.includes(key));
        this.emit('response.created', { response: { id: key } });
        this.emit('response.output_audio.delta', { response_id: key,
          delta: Buffer.alloc(16000, opts.silent ? 0 : 9).toString('base64') });
        this.emit('response.output_audio_transcript.done', { response_id: key, transcript: opts.reply ?? line });
        this.emit('response.done', { response: { id: key, status: 'completed',
          usage: { input_tokens: 40, output_tokens: 55, cost: opts.cost ?? .004 } } });
      }
    }
  }
  await runInNewContext('(async()=>{\n' + source + '\nawait runSyntheticVoice(' + (opts.catalogueOnly === true) + ',' + (opts.trial === true) + ',' + (opts.compare === true) + ',' + (opts.context === true) + ');\n})()', {
    process: fakeProcess, fetch, WebSocket,
    nigeriaFixtures: () => Array.from({length:6},(_,i) => read('nigeria'+(i+1)+'.b64').trim()),
    phraseFixtures: () => Array.from({length:6},(_,i) => i===0 && opts.badHash ? 'bad' : read('phrase'+(i+1)+'.b64').trim()),
    syntheticFixture: () => opts.fixture ?? fixture,
    AbortSignal, AbortController, Uint8Array, Buffer, URL, setTimeout, clearTimeout, queueMicrotask,
  });
  assert.ok(output && !output.includes(key) && !output.includes(db) && !output.includes('PRIVATE'));
  const report = JSON.parse(output);
  assert.equal(fakeProcess.exitCode, ['voice_turn_verified','catalogues_verified'].includes(report.status) ? 0 : 2);
  assert.ok(reads<=(opts.trial?2:1) && asr<=(opts.trial?(opts.compare?13:7):1) && [sockets,responses,committed].every(count => count <= 1));
  return { report, reads, sockets, asr, responses, sent, committed };
}

test('one native Azure-routed reply uses the identical original PCM for Microsoft transcription', async () => {
  const { report, reads, sockets, responses, asr, committed } = await simulate();
  assert.equal(report.status, 'voice_turn_verified', report.reason);
  assert.deepEqual([reads, sockets, asr, committed, responses], [1, 1, 1, 1, 1]);
  assert.equal(report.inputBytes, 174216);
  assert.equal(report.upstreamProvider, 'Azure');
  assert.equal(report.transcriptionProvider, 'Azure');
  assert.ok(report.transcriptMatches && report.replyMatches && !report.playbackTested && !report.microphoneTested);
  assert.equal(report.usage.inputTokens, 40);
  assert.ok(report.usage.estimatedUsd <= .06);
});
test('misbound environments, explicit overrides and any substituted fixture fail before a key read', async () => {
  for (const bad of [{ fixture: fixture.slice(1) }, { runtime: { getuid: () => 0 } },
    { runtime: { argv: ['node', '-', 'option'] } }, { env: { NODE_OPTIONS: '--require=mock' } },
    { env: { GITHUB_ACTIONS: 'true' } }, { env: { IMPRINT_DATABASE_URL: 'postgres://client' } },
    { env: { IMPRINT_AVA_QA: '1', DATABASE_URL: 'postgresql://client/client' } },
    { env: { IMPRINT_OPENROUTER_RETENTION: 'none' } }, { env: { IMPRINT_ENABLE_CLIENT_AI: '0' } }]) {
    const result = await simulate(bad);
    assert.equal(result.reads, 0);
    assert.equal(result.report.status, 'blocked');
  }
});
test('resetting, unbounded, inconsistent and depleted key limits prevent the connection', async () => {
  for (const meter of [{ limit: null }, { limit: 6 }, { limit_reset: 'daily' }, { limit_reset: undefined },
    { usage: 2 }, { limit_remaining: .99 }, { is_management_key: true }]) {
    const result = await simulate({ meter });
    assert.equal(result.sockets, 0);
    assert.equal(result.reads, 1);
  }
});
test('unexpected transcript or provider cannot trigger a spoken response', async () => {
  for (const bad of [{ text: 'Morrow Skin is a pre-launch skincare brand in Lagos. PRIVATE' },
    { text: 'Morrow Skin makes shoes.' }, { provider: 'OpenAI' }]) {
    const result = await simulate(bad);
    assert.equal(result.responses, 0);
    assert.equal(result.report.status, 'blocked');
  }
});
test('silence, drift, or excessive cost cannot pass and no arbitrary output is disclosed', async () => {
  for (const bad of [{ silent: true }, { reply: 'PRIVATE' }, { cost: .061 }]) {
    const result = await simulate(bad);
    assert.equal(result.responses, 1);
    assert.equal(result.report.status, 'blocked');
  }
  const unknown = await simulate({ provider: null });
  assert.equal(unknown.report.upstreamProvider, null);
});

test('unexpected transcription host stops before transfer and a policy failure reveals only a reason',async()=>{
  const wrong = await simulate({endpoints:[{provider_name:'Other',tag:'other'}]});
  assert.equal(wrong.sockets,0);
  assert.equal(wrong.report.reason,'transcription_catalog_mismatch');
  const refused = await simulate({denied:true});
  assert.equal(refused.responses,0);
  assert.equal(refused.report.reason,'realtime_transcription_http_404_privacy');
});

test('read-only transcription diagnosis distinguishes a filtered host from a missing listing without media', async () => {
  for (const options of [{}, {endpoints:[]}, {list:[]}, {list:[{id:'microsoft/mai-transcribe-2.5',endpoints:[{provider_slug:'other',provider_name:'Other'}]}]}]) {
    const {report,reads,sockets,asr,responses} = await simulate({...options,catalogueOnly:true});
    assert.deepEqual([reads,sockets,asr,responses,report.turnAttempts,report.transfersAuthorized],[1,0,0,0,0,0]);
    assert.equal(report.modelLookup.endpointCount,options.endpoints ? 0 : 1);
    assert.equal(report.transcriptionList.idMatches,options.list?.length ?? 1);
    assert.equal(report.status,options.endpoints || options.list ? 'blocked' : 'catalogues_verified');
  }
});

test('six fixed clips use no expected-word hints and a wrong price stays failed independently from Marin',async()=>{
  for (const badPrice of [false,true]) {
    const r=await simulate({trial:true,badPrice});
    assert.equal(r.report.sampleMatches,badPrice?5:6);
    assert.equal(r.report.samples[2].checks.charge,!badPrice);
    assert.equal(r.report.status,'voice_turn_verified');
    assert.deepEqual([r.asr,r.responses,r.sockets,r.reads],[7,1,1,2]);
  }
  const bad=await simulate({trial:true,badHash:true});
  assert.equal(bad.asr,0);
  assert.equal(bad.sockets,0);
});

test('the accent comparison adds six hash-checked recordings with the same blind content test', async () => {
  const r=await simulate({trial:true,compare:true,badPrice:true});
  assert.equal(r.asr,13);
  assert.equal(r.report.sampleAttempts,12);
  assert.equal(r.report.sampleMatches,11);
  assert.equal(r.report.phraseStatus,'review_required');
  assert.equal(r.report.samples[2].match,false);
  assert.equal(r.report.samples[8].match,true);
  assert.deepEqual(r.report.samples.map(x=>x.group),[...Array(6).fill('control'),...Array(6).fill('ng')]);
  assert.equal(r.responses,1);
});

test('context comparison supplies one glossary for all clips with no price, decision, date or sentence',async()=>{
  const r=await simulate({trial:true,compare:true,context:true,badPrice:true});
  assert.equal(r.asr,13);
  assert.equal(r.report.glossary.length,16);
  assert.equal(r.report.samples[2].match,false);
  assert.equal(r.report.phraseStatus,'review_required');
  assert.equal(r.report.status,'voice_turn_verified');
});

test('single context retry uses one clip, one verified session cap and no extra spend on the comparison', async () => {
  const r=await simulate({context:true});
  assert.deepEqual([r.reads,r.asr,r.sockets,r.responses],[1,1,1,1]);
  assert.equal(r.report.status,'voice_turn_verified');
  assert.equal(r.report.samples,undefined);
  assert.ok(r.report.transcriptMatches);
});
test('request errors are classified without leaking upstream content or retrying', async () => {
  for (const trusted of [true,false]) {
    const r=await simulate({context:true,error:{
      code:trusted?'unknown_parameter':key,param:trusted?'response.instructions':'PRIVATE',message:key}});
    assert.equal(r.report.reason,'realtime_provider_error');
    assert.equal(r.responses,1);
    assert.deepEqual(r.report.issue,{phase:'request',code:trusted?'unknown_parameter':'unknown',
      field:trusted?'response.instructions':'unknown'});
  }
});

test('the session must confirm audio-only before an instructions-only reply can be requested', async () => {
  for (const output_modalities of [undefined, [], ['audio','text'], ['text'], 'audio']) {
    const r=await simulate({context:true,session:{output_modalities}});
    assert.equal(r.report.status,'blocked');
    assert.deepEqual([r.asr,r.committed,r.responses],[0,0,0]);
  }
});
