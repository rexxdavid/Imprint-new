'use strict';
// No child processes, inherited environment, network or production settings.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const source = readFileSync(__dirname + '/access.mjs', 'utf8');
const db = 'postgresql://fixture:example@imprint-qa-db:5432/imprint_qa';
const credential = 'fictional-credential-for-unit-tests-only';
const env = {
  NODE_ENV: 'production', DATABASE_URL: db, DATABASE_URL_UNPOOLED: db, IMPRINT_REQUIRE_DATABASE: '1',
  IMPRINT_ENABLE_CLIENT_AI: '1', IMPRINT_REALTIME_SEMANTIC: '1', IMPRINT_SEMANTIC_PROVIDER_CLEARED: '1',
  IMPRINT_ENABLE_FOLLOWUP: '1', IMPRINT_OPENROUTER_MODELS: 'openai/gpt-6.2-sol',
  IMPRINT_OPENROUTER_RETENTION: 'approved_safety_retention', IMPRINT_OPENROUTER_API_KEY: credential,
};
const model = 'openai/gpt-realtime-2.1';
const valid = { limit: 5, limit_remaining: 3, usage: 2, limit_reset: null, label: credential };

async function simulate(options = {}) {
  const gets = [], sockets = [], sent = [], closes = [], timers = [];
  let output = '', code;
  const listeners = new Map();
  const process = {
    getBuiltinModule(name) {
      assert.equal(name, 'node:diagnostics_channel');
      return { subscribe: (topic, listener) => listeners.set(topic, listener) };
    },
    env: { ...env, ...options.env }, argv: ['node', '-'], cwd: () => '/app', platform: 'linux',
    getuid: () => 1000, versions: { node: '22.20.0' }, once: () => {},
    stdout: { write(text, callback) { output += text; callback(); } },
    exit(value) { code = value; }, ...options.runtime,
  };
  const fetch = async (url, init) => {
    gets.push({ url, ...init });
    if (gets.length === 2) {
      if (options.catalogError) throw new Error(credential);
      return Response.json(options.catalog ?? { data: { id: model, endpoints: [{provider_slug:'azure'}] } },
        { status: options.catalogHttp || 200 });
    }
    if (options.networkError) throw new Error(credential);
    if (options.raw !== undefined) return new Response(options.raw);
    return Response.json({ data: { ...valid, ...options.meter } }, { status: options.status || 200 });
  };
  class Socket {
    readyState = 1;
    constructor(url, init) {
      sockets.push({ url, ...init });
      if (options.constructionError) throw new Error(credential);
      queueMicrotask(() => {
        if (options.timeout) return;
        if (options.upgradeHttp) listeners.get('undici:request:headers')({
          response: { statusCode: options.upgradeHttp, headers: { label: credential } } });
        if (options.transportCode) listeners.get('undici:request:error')({ error: { code: options.transportCode, message: credential } });
        if (options.error) return this.onerror({ message: credential });
        this.onopen();
        if (options.rawEvent) return this.onmessage({ data: options.rawEvent });
        for (const frame of (options.intro || [])) this.emit(frame);
        this.emit(options.created ?? { type: 'session.created', session: { model } });
      });
    }
    emit(frame) { this.onmessage({ data: JSON.stringify(frame) }); }
    send(data) {
      sent.push(JSON.parse(data));
      const session = { ...JSON.parse(data).session, model };
      options.modify?.(session);
      this.emit(options.updated ?? { type: 'session.updated', session });
    }
    close(value) {
      closes.push(value);
      this.readyState = 3;
      this.onclose?.({ code: options.unclean ? 1006 : value, wasClean: !options.unclean, reason: credential });
    }
  }
  // Supplying browser/network primitives explicitly ensures no real environment
  // or sockets are reachable even when modeling a successful QA runtime.
  await runInNewContext('(async()=>{\n' + source + '\n})()', {
    process, fetch, WebSocket: Socket, URL, TextDecoder,
    AbortSignal: { timeout: delay => ({ delay }) },
    setTimeout(fn, ms) { const t = { fn, ms }; timers.push(t); return t; },
    clearTimeout(t) { t.cleared = true; },
  });
  if (options.timeout) timers.find(t => t.ms === 16000).fn();
  assert.ok(output && !output.includes(credential) && !output.includes(db) && !output.includes('Bearer'));
  const report = JSON.parse(output);
  assert.equal(code, ['session_verified','catalog_verified'].includes(report.status) ? 0 : 2);
  assert.ok(gets.length <= 2 && sockets.length <= 1 && sent.length <= 1);
  assert.equal(report.keyReads, Math.min(gets.length, 1));
  assert.equal(report.connections, sockets.length);
  assert.equal(report.updates, sent.length);
  return { report, gets, sockets, sent, closes };
}

test('exactly one meter read, one model lookup, one authenticated scoped socket and one settings-only event', async () => {
  const { report, gets, sockets, sent, closes } = await simulate();
  assert.equal(report.status, 'session_verified');
  assert.ok(report.keyGuardVerified && report.sessionCreated && report.settingsVerified && report.cleanClose);
  assert.ok(!report.contentSent && !report.transcriptionTested && !report.playbackTested &&
    !report.accountBalanceVerified && !report.actualCostVerified);
  assert.equal(gets[0].url, 'https://openrouter.ai/api/v1/key');
  assert.equal(gets[0].method, 'GET');
  assert.equal(gets[0].redirect, 'error');
  assert.equal(gets[0].signal.delay, 8000);
  const url = new URL(sockets[0].url);
  assert.equal(url.origin + url.pathname, 'wss://openrouter.ai/api/alpha/realtime');
  assert.deepEqual([...url.searchParams.keys()], ['model', 'provider']);
  assert.equal(url.searchParams.get('model'), model);
  assert.deepEqual(JSON.parse(url.searchParams.get('provider')),
    { only: ['azure'], order: ['azure'], allow_fallbacks: false });
  assert.equal(gets[1].url, 'https://openrouter.ai/api/alpha/realtime/models/' + model);
  assert.equal(gets[1].redirect, 'error');
  assert.equal(report.catalogHttp, 200);
  assert.ok(report.listed && report.azureListed && !report.openaiListed && report.opened);
  for (const req of [...gets, sockets[0]]) {
    assert.ok(!req.url.includes(credential) && !req.body);
    assert.equal(req.headers.Authorization, 'Bearer ' + credential);
  }
  const format = { type: 'audio/pcm', rate: 24000 };
  assert.deepEqual(sent, [{ type: 'session.update', session: {
    type: 'realtime', output_modalities: ['audio'], max_output_tokens: 384,
    audio: { input: { format, turn_detection: null, transcription: null }, output: { format, voice: 'marin' } },
  } }]);
  assert.deepEqual(closes, [1000]);
});

test('client, local, invalid QA, fixture and unsafe runtime bindings stop before the meter', async () => {
  for (const key of Object.keys(env)) {
    const { gets, report } = await simulate({ env: { [key]: '' } });
    assert.equal(gets.length, 0);
    assert.equal(report.reason, 'qa_only');
  }
  for (const bad of [
    { IMPRINT_DATABASE_URL: 'postgresql://other/client' }, { DATABASE_URL_UNPOOLED: db + '?sslmode=disable' },
    { DATABASE_URL: db.replace('imprint-qa-db', 'imprint-test-db') }, { DATABASE_URL: db.replace('5432', '3456') },
    { IMPRINT_AVA_QA: '0' }, { IMPRINT_REALTIME_LOCAL: '1' }, { NODE_TLS_REJECT_UNAUTHORIZED: '0' },
    { GITHUB_ACTIONS: 'true' }, { IMPRINT_ACCEPTANCE_SYNTHETIC: '1' }, { NODE_OPTIONS: '--require=mock' },
    { NODE_USE_ENV_PROXY: '1' }, { NODE_DEBUG: 'http' },
  ]) assert.equal((await simulate({ env: bad })).gets.length, 0);
  for (const runtime of [{ getuid: () => 0 }, { cwd: () => '/tmp' }, { argv: ['node', '-', 'option'] },
    { platform: 'darwin' }, { versions: { node: '20.0.0' } }]) {
    assert.equal((await simulate({ runtime })).gets.length, 0);
  }
});

test('unfunded, inconsistent, resetting and unlimited keys stop before the socket', async () => {
  for (const meter of [
    { limit: null }, { limit: 5.01 }, { limit: '5' }, { limit_reset: 'daily' }, { limit_reset: undefined },
    { limit_remaining: 0 }, { limit_remaining: .99 }, { limit_remaining: 6 }, { usage: -1 }, { usage: 4 },
    { usage: null }, { disabled: true }, { is_management_key: true }, { is_free_tier: true },
  ]) {
    const result = await simulate({ meter });
    assert.equal(result.sockets.length, 0);
    assert.equal(result.report.status, 'blocked');
  }
  const edge = await simulate({ meter: { limit: 1, usage: 0, limit_remaining: 1 } });
  assert.equal(edge.report.status, 'session_verified');
});

test('failed, oversized and malformed meter responses never open a socket', async () => {
  for (const options of [{ status: 401 }, { status: 429 }, { networkError: true }, { raw: credential },
    { raw: ' '.repeat(17000) + JSON.stringify({ data: valid }) }]) {
    const result = await simulate(options);
    assert.ok(result.gets.length === 1 && !result.sockets.length);
  }
});

test('wrong provider, model, event order, malformed frames, timeouts and decline messages fail closed', async () => {
  for (const options of [
    { created: { type: 'session.updated', session: { model } } },
    { created: { type: 'session.created', session: { model: 'openai/realtime-mini' } } },
    { created: { type: 'session.created', session: { model, provider: 'other' } } },
    { created: { type:'session.created', provider_slug:'openai',session:{model,provider:'azure'} } },
    { updated: { type: 'session.created', session: { model } } },
    { updated: { type: 'error', error: { code: credential, message: credential } } },
    { rawEvent: credential }, { rawEvent: 'x'.repeat(65537) }, { timeout: true }, { error: true },
    { constructionError: true }, { unclean: true },
  ]) {
    const result = await simulate(options);
    assert.equal(result.report.status, 'blocked');
    if (!options.constructionError) assert.equal(result.closes.length, 1);
  }
});

test('a stable exact model or dated echo is accepted only with matching audio settings', async () => {
  const dated = 'gpt-realtime-2.1-2026-12-01';
  const good = await simulate({
    created: { type: 'session.created', session: { model: dated, provider: 'azure' } }, modify: s => { s.model = dated; },
  });
  assert.equal(good.report.status, 'session_verified');
  for (const modify of [
    s => { s.model = dated; }, s => { s.audio.input.transcription = { model: 'other' }; },
    s => { s.audio.input.turn_detection = {}; }, s => { s.audio.output.voice = 'other'; },
    s => { s.audio.output.format.rate = 16000; }, s => { s.audio.input.format.type = 'audio/opus'; },
    s => { s.max_output_tokens = 4096; }, s => { s.output_modalities = ['text']; },
  ]) assert.equal((await simulate({ modify })).report.status, 'blocked');
});

test('catalog refusal and missing Azure route stop without connecting or printing upstream data', async () => {
  for (const [options, reason] of [
    [{catalogHttp:403,catalog:{error:{message:'Realtime is not enabled ' + credential}}},'catalog_access_restricted'],
    [{catalogHttp:403,catalog:{message:'region ' + credential}},'catalog_region_restriction'],
    [{catalogHttp:403,catalog:{message:'required preset ' + credential}},'catalog_preset_required'],
    [{catalogHttp:403,catalog:{message:'guardrail ' + credential}},'catalog_policy_restriction'],
    [{catalogHttp:404,catalog:{message:credential}},'catalog_http_404'],
    [{catalogError:true},'catalog_unavailable'],
    [{catalog:{data:{id:'wrong-model'}}},'catalog_model_missing'],
    [{catalog:{data:{id:model,endpoints:[{provider_slug:'openai'}]}}},'catalog_azure_unavailable'],
    [{catalog:{data:credential.repeat(2000)}},'catalog_oversize'],
  ]) {
    const { report, sockets } = await simulate(options);
    assert.equal(report.reason,reason);
    assert.equal(sockets.length,0);
  }
});

test('HTTP rejection and transport failure are separable without emitting secret errors or headers', async () => {
  for (const n of [400,401,402,403,404,429,502,504]) {
    const { report } = await simulate({ error:true,upgradeHttp:n,transportCode:credential });
    assert.equal(report.reason, 'upgrade_http_' + n);
    assert.ok(!report.opened && !report.settingsVerified && !report.contentSent);
    assert.equal(report.transportCode,null);
  }
  const { report } = await simulate({ error:true, transportCode:'ECONNRESET' });
  assert.equal(report.transportCode,'ECONNRESET');
  assert.equal(report.upgradeHttp,null);
});

test('catalog-only never upgrades, distinguishes no route, variant, Azure and missing metadata', async () => {
  for (const [endpoints, reason, variant, azure] of [
    [[], 'catalog_no_routes', false, false],
    [[{provider_slug:'openai/fast'}], 'catalog_azure_unavailable', true, false],
    [[{provider_slug:'azure'},{provider_slug:credential}], undefined, false, true],
    [[{provider_slug:'openai'}], 'catalog_azure_unavailable', false, false],
    [[{}], 'catalog_routes_unknown', undefined, undefined],
  ]) {
    const {report,sockets} = await simulate({runtime:{argv:['node','-','--catalog-only']},catalog:{data:{id:model,endpoints}}});
    assert.equal(report.scope, 'Catalog only');
    assert.equal(report.reason, reason);
    assert.equal(report.openaiVariant, variant);
    assert.equal(report.azureListed, azure);
    assert.equal(report.connections,0);
    assert.equal(sockets.length,0);
    assert.equal(report.sessionCreated,false);
    assert.equal(report.settingsVerified,false);
  }
});

test('model mismatch exposes only safe classification, no deployment name or key', async () => {
  for (const [name,expected] of [[credential,'unrecognized'],['gpt-realtime-2.1-mini','gpt-realtime-2.1-mini'],
    [credential+'-gpt-realtime-2-1','deployment_contains_2_1'],[null,'missing']]) {
    const {report,sent} = await simulate({created:{type:'session.created',session:{model:name,type:'realtime'}}});
    assert.equal(report.phase,'session.created');
    assert.equal(report.modelEcho,expected);
    assert.equal(report.reason,'model_mismatch');
    assert.equal(sent.length,0);
  }
});

test('an informational relay frame cannot substitute for or invalidate the required handshake', async () => {
  const first = { type:'relay.connected', metadata:credential };
  const ok = await simulate({intro:[first]});
  assert.equal(ok.report.status,'session_verified');
  assert.equal(ok.report.introFrames,1);
  assert.equal(ok.report.updates,1);
  for (const intro of [[{...first,provider:'openai'}],[{...first,model:'unknown'}],
    [{type:'response.created'}], [first,first,first,first]]) {
    const result = await simulate({intro});
    assert.equal(result.report.status,'blocked');
    assert.equal(result.report.updates,0);
  }
});

test('Azure output cap must be present, exactly 384 and consistent under every disclosed name', async () => {
  for (const [primary,alternate,verified] of [
    ['384',undefined,true],[undefined,384,true],[384,'384',true],
    [384,'inf',false],[undefined,undefined,false],['inf',384,false],[null,384,false],[4096,384,false],
    ['384 ',undefined,false],[credential,undefined,false],
  ]) {
    const {report} = await simulate({modify:s=>{s.max_output_tokens=primary;s.max_response_output_tokens=alternate;}});
    assert.equal(report.settingsVerified,verified);
  }
});
