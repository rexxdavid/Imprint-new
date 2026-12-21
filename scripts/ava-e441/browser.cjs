'use strict';

// Disposable CI only. Native Chromium media capture and rendering against the
// built application. The microphone is virtual and both providers are fixtures.
const assert = require('node:assert/strict');
const { mkdirSync, mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const env = process.env;
assert.equal(env.GITHUB_ACTIONS, 'true');
assert.equal(env.IMPRINT_ACCEPTANCE_SYNTHETIC, '1');
assert.ok(env.IMPRINT_ADMIN_KEY);
const { chromium } = require(env.PLAYWRIGHT_MODULE);
const origin = 'http://127.0.0.1:3000';
const sessionPath = '/api/sessions/current/ava';
const audioPath = sessionPath + '/audio';
const speech = 'Morrow Skin is a pre-launch skincare brand in Lagos.';
const typed = 'Our first customers are busy professionals in Lagos who want a simpler routine.';
const report = {
  scope: 'Built Next application, disposable database, Chromium virtual mic, Web Audio rendering and simulated providers',
  excluded: ['physical microphone', 'speaker hardware', 'speech recognition accuracy', 'live providers', 'live QA'],
  accounting: 'Simulated usage receipts and model estimates only. No provider charges.',
  checks: [], screenshots: [], apiStatuses: [], uploads: [], pageErrors: 0, blockedRequests: 0, passed: false,
};
let step = 'startup';
const check = (name, ok) => { assert.ok(ok, name); report.checks.push(name); };

// Exercise normal invitation handling. Keep the admin cookie out of Chromium.
async function invitation() {
  const headers = { 'content-type': 'application/json', origin, 'sec-fetch-site': 'same-origin', 'x-real-ip': '127.0.0.1' };
  const post = async (path, body) => {
    const response = await fetch(origin + '/api/admin/' + path, {
      method: 'POST', headers, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(12000),
    });
    assert.equal(response.status, 200);
    return response;
  };
  const login = await post('login', { key: env.IMPRINT_ADMIN_KEY });
  headers.cookie = login.headers.get('set-cookie')?.split(';')[0];
  assert.ok(headers.cookie?.startsWith('imprint_admin='));
  try {
    const { link } = await (await post('links', { label: 'E441 fictional Morrow' })).json();
    assert.ok(/^[A-Za-z0-9]{8}$/.test(link.code));
    return origin + '/i/' + link.code;
  } finally {
    await post('logout', {});
  }
}

// An amplitude-modulated 400 Hz tone followed by four seconds of silence loops through Chromium's
// file-backed input device. No microphone samples or audio files in artifacts.
function writeTone(path) {
  const rate = 48000, toneSamples = rate * 1.7, size = (toneSamples + 4 * rate) * 2;
  const wav = Buffer.alloc(44 + size);
  wav.write('RIFF'); wav.writeUInt32LE(size + 36, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36);
  wav.writeUInt32LE(size, 40);
  for (let i = 0; i < toneSamples; ++i) {
    const phase = 2 * Math.PI * i / rate;
    wav.writeInt16LE(Math.round((9000 + 4000 * Math.sin(5 * phase)) * Math.sin(400 * phase)), 44 + i * 2);
  }
  writeFileSync(path, wav);
}

// Observe, don't replace, the browser devices, processing nodes or output.
// Tap only signals that the application's own graph connects to its destination.
function observeMedia() {
  const tracks = [], states = [];
  const probe = window.e441 = { requests: 0, states, timeline: [], renderedFrames: 0, peakRms: 0, outputHz: 0,
    trackStates: () => tracks.map(track => track.readyState) };
  // CDP may evict a streamed, no-store response before response.text() runs.
  // Observe a second reader in Chromium without consuming or replacing the one
  // used by the application. The harness never captures cookies or headers.
  const browserFetch = window.fetch.bind(window);
  window.fetch = async (...args) => {
    const response = await browserFetch(...args);
    const path = new URL(response.url).pathname;
    if (path === '/api/sessions/current/ava' || path === '/api/sessions/current/ava/audio') {
      const action = path.endsWith('/audio') ? 'audio' :
        args[1]?.body ? JSON.parse(args[1].body).action : 'restore';
      response.clone().text().then(body => window.observeAva(path,action,body))
        .catch(() => window.observeAva(path,action,''));
    }
    return response;
  };
  const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async constraints => {
    ++probe.requests;
    const stream = await capture(constraints);
    tracks.push(...stream.getAudioTracks());
    return stream;
  };
  const phase = () => document.querySelector('[data-testid="ava-sphere"]')?.dataset.state;
  new MutationObserver(() => {
    const current = phase();
    if (current && states.at(-1) !== current) {
      states.push(current);
      probe.timeline.push({ state: current, ms: Math.round(performance.now()), tracks: probe.trackStates() });
    }
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-state'] });
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (...args) {
    const result = connect.apply(this, args);
    const context = this.context;
    if (args[0] === context.destination) {
      const tap = context.createAnalyser();
      connect.call(this, tap);
      const samples = new Float32Array(tap.fftSize);
      const measure = () => {
        if (context.state === 'closed') return;
        if (context.state === 'running' && phase() === 'speaking' && tracks.every(t => t.readyState === 'ended')) {
          tap.getFloatTimeDomainData(samples);
          const rms = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
          if (rms > probe.peakRms) {
            let crossings = 0;
            for (let i = 1; i < samples.length; ++i) {
              if (samples[i - 1] <= 0 && samples[i] > 0) ++crossings;
            }
            probe.outputHz = Math.round(crossings * context.sampleRate / samples.length);
            probe.peakRms = rms;
          }
          if (rms > .001) probe.renderedFrames++;
        }
        requestAnimationFrame(measure);
      };
      requestAnimationFrame(measure);
    }
    return result;
  };
}

function inspectUpload(req) {
  const pcm = req.postDataBuffer();
  const summary = { pcm: req.headers()['content-type'] === 'application/octet-stream',
    bytes: pcm?.length || 0, rms: 0, hz: 0 };
  if (pcm?.length && !(pcm.length % 2)) {
    // Estimate pitch only in active 50 ms windows, excluding silence padding.
    const pitches = [];
    let power = 0;
    for (let start = 0; start + 2400 <= pcm.length; start += 2400) {
      let framePower = 0, crossings = 0, last = 0;
      for (let i = start; i < start + 2400; i += 2) {
        const sample = pcm.readInt16LE(i) / 32768;
        framePower += sample * sample;
        if (sample > 0 && last <= 0) ++crossings;
        last = sample;
      }
      power += framePower;
      if (Math.sqrt(framePower / 1200) > .01) pitches.push(crossings * 20);
    }
    summary.rms = Math.sqrt(power / (pcm.length / 2));
    summary.hz = pitches.sort((a, b) => a - b)[Math.floor(pitches.length / 2)] ?? 0;
  }
  report.uploads.push(summary);
}

// Keep only fictional evidence and metrics. No response IDs, transport
// headers, cookies, raw provider bodies or encoded audio leave the process.
function readReply(body, path, action) {
  if (body.includes('e441-fixture-only') || body.includes(env.IMPRINT_ADMIN_KEY)) throw new Error();
  if (path === audioPath) {
    const events = body.trim().split('\n').map(line => JSON.parse(line));
    report.protocol = events.map(event => ({
      type: ['audio', 'text', 'heard', 'done', 'error'].includes(event.type) ? event.type : 'unknown',
      ...(event.type === 'audio' && { pcmBytes: Buffer.byteLength(event.data, 'base64') }),
    }));
    return { action: 'audio', state: events.at(-1).state };
  }
  if (path === sessionPath) {
    return { action, state: JSON.parse(body).state };
  }
  return {};
}

function verifyReceipts(records) {
  const answered = records.find(item => item.action === 'answer').state;
  const restored = records.find(item => item.action === 'restore' && item.state.revision === answered.revision).state;
  assert.deepEqual(restored.memory, answered.memory);
  assert.deepEqual(restored.receipts, answered.receipts);
  report.checks.push('Reload preserved evidence and receipts without duplicate inference');
  const { memory, receipts } = records.find(item => item.action === 'finish').state;
  check('Both turns remain ordered in the saved fictional brief',
    memory.done && memory.dna?.approved === false && memory.turns.length === 2 &&
    memory.turns[0].mode === 'voice' && memory.turns[0].answer === speech &&
    memory.turns[1].mode === 'write' && memory.turns[1].answer === typed);
  report.turns = memory.turns.map(({ mode, question, answer, assessment }) => ({ mode, question, answer, assessment }));
  report.dna = memory.dna;
  report.receipts = receipts.map(({ revision, mode, outcome, usage, started_at, ended_at }) => ({
    revision, mode, outcome, started_at, ended_at,
    usage: usage.map(({ provider, model, latencyMs, inputTokens, outputTokens, costUSD, voice, estimatedUsd,
      inputAudio, outputAudio, transcriptionModel, transcriptionSeconds, transcriptionCostUsd, transcriptionTokens, transport, upstreamProvider, matchedScript }) => ({
      provider, model, latencyMs, inputTokens, outputTokens, costUSD, voice, estimatedUsd,
      inputAudio, outputAudio, transcriptionModel, transcriptionSeconds, transcriptionCostUsd, transcriptionTokens, transport, upstreamProvider, matchedScript,
    })),
  }));
  const usage = report.receipts.flatMap(item => item.usage);
  check('Mock supervisor accounted for voice, text and final analysis plus one Marin audio turn',
    usage.filter(item => item.provider === 'openrouter' && item.model === 'openai/gpt-6.2-sol').length === 3 &&
    usage.filter(item => item.provider === 'openrouter' && item.voice === 'marin' &&
      item.transport === 'realtime-alpha' && item.model === 'openai/gpt-realtime-2.1' &&
      item.transcriptionModel === 'openai/gpt-transcribe').length === 1 &&
    usage.every(item => item.inputTokens > 0 && item.outputTokens > 0 && item.latencyMs >= 0));
  const names = report.protocol.map(event => event.type);
  check('Streaming reply included the simulated input transcript, PCM playback and one completion',
    names.includes('heard') && names.at(-1) === 'done' && names.filter(name => name === 'done').length === 1
    && report.protocol.some(event => event.pcmBytes > 0));
}

(async () => {
  const temp = mkdtempSync(join(tmpdir(), 'ava-e441-'));
  let browser, page;
  try {
    mkdirSync('evidence', { recursive: true });
    step = 'create disposable invitation';
    const url = await invitation();
    const file = join(temp, 'virtual.wav');
    writeTone(file);
    step = 'start Chromium';
    browser = await chromium.launch({ headless: true, args: [
      '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
      '--use-file-for-fake-audio-capture=' + file,
    ] });
    report.chromium = browser.version();
    const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1365, height: 900 },
      serviceWorkers: 'block', extraHTTPHeaders: { 'x-real-ip': '127.0.0.1' } });
    await context.grantPermissions(['microphone'], { origin });
    await context.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      ++report.blockedRequests;
      return route.abort();
    });
    await context.routeWebSocket('**/*', socket => { ++report.blockedRequests; return socket.close(); });
    await context.addInitScript(observeMedia);
    page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', () => { ++report.pageErrors; });
    page.on('request', req => {
      if (new URL(req.url()).pathname === audioPath && req.method() === 'POST') inspectUpload(req);
    });
    const replies = [];
    let observed = 0;
    await page.exposeFunction('observeAva', (path, action, body) => {
      try { replies.push(readReply(body, path, action)); }
      catch { replies.push(null); }
    });
    page.on('response', response => {
      const path = new URL(response.url()).pathname;
      if (path.startsWith('/api/')) {
        report.apiStatuses.push(response.status());
        if (path === sessionPath || path === audioPath) observed++;
      }
    });

    const ui = id => page.getByTestId('ava-' + id);
    const click = id => ui(id).click();
    const phase = value => page.locator('[data-testid="ava-sphere"][data-state="' + value + '"]').waitFor();
    const mode = value => page.locator('[data-testid="ava-consultation"][data-mode="' + value + '"]').waitFor();
    const screenshot = async name => {
      const path = 'evidence/browser-' + name + '.png';
      await page.screenshot({ path });
      report.screenshots.push(path);
    };
    const noCapture = () => page.evaluate(() => window.e441.requests === 0);
    const released = count => page.waitForFunction(expected => {
      const tracks = window.e441.trackStates();
      return tracks.length === expected && tracks.every(status => status === 'ended');
    }, count);
    const open = () => ui('consultation').waitFor();
    const theme = async (name, selected) => {
      const palette = await ui('consultation').evaluate(el => {
        const style = getComputedStyle(el);
        const mode = el.querySelector('button[aria-pressed=true]');
        return [style.colorScheme, style.backgroundColor, style.color, style.backgroundImage,
          mode && getComputedStyle(mode).backgroundColor, el.scrollWidth <= innerWidth + 2];
      });
      check(name + ' uses IMPRINT white and ink even under OS dark mode',
        palette[0] === 'light' && palette[1] === 'rgb(255, 254, 250)' && palette[2] === 'rgb(34, 36, 30)' &&
        palette[3] === 'none' && palette[5] && (!selected || palette[4] === 'rgb(214, 243, 106)'));
    };
    const persisted = text => page.waitForFunction(sentence =>
      document.querySelector('[data-testid="ava-transcript"]')?.textContent.includes(sentence), text);

    step = 'start a fictional written interview via invitation';
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await ui('start').waitFor();
    check('Fictional invitation has a single entry and no identity fields or questionnaire counts',
      (await ui('start').innerText()).includes('Start with Ava') && !await page.locator('input').count()
      && !/question slots|Write with Ava|Speak with Ava/.test(await page.locator('main').innerText()));
    check('First landing is light and legible without a legacy welcome overlay',
      await ui('welcome').evaluate(el => {
        const style = getComputedStyle(el);
        const button = el.querySelector('button');
        return style.backgroundColor === 'rgb(255, 254, 250)' && style.color === 'rgb(34, 36, 30)' &&
          getComputedStyle(button).backgroundColor === 'rgb(214, 243, 106)' &&
          button.checkVisibility({ opacityProperty: true }) && !document.querySelector('.imprint-intro-veil');
      }));
    await screenshot('entry');
    await click('start');
    await open();

    step = 'semantic consent';
    await ui('semantic-consent').waitFor();
    await theme('Consent', false);
    await screenshot('consent');
    check('Semantic permission starts unchecked and does not record', !await ui('semantic-consent').isChecked() && await noCapture());
    await ui('semantic-consent').check();
    await click('save-consent');
    await ui('mode-voice').waitFor();
    await phase('idle');
    step = 'audio consent';
    await click('mode-voice');
    await ui('audio-consent').waitFor();
    check('Audio permission is separate and opt-in', !await ui('audio-consent').isChecked() && await noCapture());
    await ui('audio-consent').check();
    await click('save-consent');
    await mode('voice');
    await ui('preflight').waitFor();
    check('Granting consent does not start the microphone', await noCapture() && report.uploads.length === 0);
    step = 'microphone permission check';
    await click('preflight');
    await ui('mic').waitFor();
    const before = await page.evaluate(() => window.e441.requests);
    await released(before);
    check('Permission check leaves no track active and sends no audio', before <= 1 && report.uploads.length === 0);

    step = 'cancel first recording';
    await click('mic');
    await phase('listening');
    check('Native input track is live while listening', await page.evaluate(() => window.e441.trackStates().includes('live')));
    await screenshot('listening');
    await click('stop');
    await released(before + 1);
    await phase('idle');
    check('Cancel ends the track without uploading', report.uploads.length === 0);

    step = 'capture and play a complete voice turn';
    const opening = await ui('question').innerText();
    await click('mic');
    await phase('listening');
    const captureStart = Date.now();
    await released(before + 2); // No send click. The real silent tail must end the recording.
    report.captureMs = Date.now() - captureStart;
    check('A pause ended the turn automatically before the time limit', report.captureMs >= 2300 && report.captureMs < 15000);
    await phase('speaking');
    await screenshot('speaking');
    await theme('Speaking', true);
    await phase('idle');
    await persisted(speech);
    report.media = await page.evaluate(() => {
      const { requests, states, timeline, peakRms, outputHz, renderedFrames, trackStates } = window.e441;
      return { requests, states, timeline, peakRms, outputHz, renderedFrames, tracks: trackStates() };
    });
    const input = report.uploads[0];
    check('Only one PCM16 upload contains the 400 Hz virtual input resampled to 24 kHz',
      report.uploads.length === 1 && input.pcm && input.bytes >= 12000 && input.bytes <= 1200000
      && input.rms > .002 && Math.abs(input.hz - 400) < 60);
    check('Listening, thinking, speaking and idle occurred in order',
      /listening,thinking,speaking(?:,thinking,speaking)*(?:,thinking)?,idle/.test(report.media.states.join(',')));
    check('The distinct 660 Hz reply reached Web Audio while speaking after microphone release',
      report.media.renderedFrames > 1 && report.media.peakRms > .001 && Math.abs(report.media.outputHz - 660) < 55);
    check('The saved turn led to a new follow-up', !!opening && opening !== await ui('question').innerText());
    check('Particle canvas rendered pixels', await ui('sphere').evaluate(canvas => {
      const { width, height } = canvas;
      return width > 0 && height > 0 && canvas.getContext('2d').getImageData(0, 0, width, height).data
        .some((value, index) => index % 4 === 3 && value > 0);
    }));

    step = 'switch to text and continue the same conversation';
    await click('mode-write');
    await mode('write');
    await ui('answer').fill(typed);
    await click('send');
    await persisted(typed);
    await persisted(speech);
    await phase('idle');
    const question = await ui('question').innerText();
    const revision = await ui('consultation').getAttribute('data-revision');
    const summary = ui('transcript').locator('summary');
    if (!await ui('transcript').evaluate(el => el.open)) await summary.click();
    await theme('Text', true);
    await screenshot('mixed-transcript');
    check('Text continuation did not reactivate audio', await page.evaluate(() => window.e441.requests) === before + 2
      && report.uploads.length === 1);

    step = 'restore server transcript after reload';
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await open();
    await persisted(speech);
    await persisted(typed);
    await phase('idle');
    const transcript = await ui('transcript').textContent();
    check('Reload recovered the same revision, both answers in order exactly once and current prompt',
      revision && revision === await ui('consultation').getAttribute('data-revision')
      && transcript.split(speech).length === 2 && transcript.split(typed).length === 2
      && transcript.indexOf(speech) < transcript.indexOf(typed) && question === await ui('question').innerText());
    check('Mobile layout fits without horizontal scrolling',
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
    await theme('Mobile recovery', true);
    await screenshot('mobile-recovered');

    step = 'withdraw audio consent';
    await click('privacy');
    check('Audio permission was recovered', await ui('audio-consent').isChecked());
    await ui('audio-consent').uncheck();
    await click('save-consent');
    await ui('save-consent').waitFor({ state: 'hidden' });
    await mode('write');
    await click('mode-voice');
    await ui('audio-consent').waitFor();
    check('Voice is gated again after withdrawal and reload did not resume capture',
      !await ui('audio-consent').isChecked() && await noCapture() && report.uploads.length === 1);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    step = 'finish and inspect Brand DNA';
    await click('review');
    await click('finish');
    await ui('dna').waitFor();
    const dna = await ui('dna').textContent();
    check('Finished analysis exposes coverage, strategic proposals and unresolved information',
      dna.includes('of 20 discovery areas') && dna.includes('Strategic proposals') && dna.includes('Open questions'));
    const sources = await ui('dna').locator('blockquote').evaluateAll(quotes => quotes.map(quote => ({
      turn: Number(quote.querySelector('small')?.textContent.slice(1)),
      text: quote.textContent.match(/^“(.+)”/)?.[1],
    })));
    check('Every Brand DNA citation is verbatim and both modes provide evidence',
      [1, 2].every(turn => sources.some(item => item.turn === turn)) && sources.every(item =>
        !!item.text && [speech, typed][item.turn - 1]?.includes(item.text)));
    await theme('Mobile Brand DNA', false);
    await screenshot('mobile-dna');
    step = 'verify protocol, fiction-only evidence and synthetic receipts';
    assert.ok(observed > 0 && observed === replies.length, 'Every Ava API response must be inspected');
    const records = replies;
    check('API replies are readable and omit server credentials', records.every(Boolean));
    verifyReceipts(records);
    check('No interview content or large audio payloads in Web Storage', await page.evaluate(([a, b]) =>
      [localStorage, sessionStorage].every(store => Object.values(store)
        .every(value => value.length < 4096 && !value.includes(a) && !value.includes(b))), [speech, typed]));
    check('Same-origin traffic, clean API statuses and no unhandled page exceptions',
      !report.blockedRequests && !report.pageErrors && report.apiStatuses.length > 0
      && report.apiStatuses.every(status => status >= 200 && status < 300));
    // Separate invitation and browser storage. Hands-free is optional and
    // starts only after a fresh preflight, explicit opt-in and user gesture.
    step = 'hands-free opt-in';
    await context.close();
    const hands = report.handsFree = { uploads: 0, errors: 0 };
    const second = await browser.newContext({ serviceWorkers: 'block', extraHTTPHeaders: { 'x-real-ip': '127.0.0.1' } });
    await second.grantPermissions(['microphone'], { origin });
    await second.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      ++hands.errors;
      return route.abort();
    });
    await second.routeWebSocket('**/*', socket => { ++hands.errors; return socket.close(); });
    await second.addInitScript(observeMedia);
    page = await second.newPage();
    page.setDefaultTimeout(15000);
    await page.exposeFunction('observeAva', (path, action, body) => {
      if (!body || body.includes(env.IMPRINT_ADMIN_KEY) || body.includes('e441-fixture-only')) ++hands.errors;
    });
    page.on('pageerror', () => { ++hands.errors; });
    page.on('request', req => {
      if (new URL(req.url()).pathname === audioPath && req.method() === 'POST') ++hands.uploads;
    });
    page.on('response', res => {
      if (new URL(res.url()).pathname.startsWith('/api/') && !res.ok()) ++hands.errors;
    });
    await page.goto(await invitation(), { waitUntil: 'domcontentloaded' });
    await click('start');
    await open();
    await ui('semantic-consent').check();
    await ui('audio-consent').check();
    await click('save-consent');
    await click('mode-voice');
    await click('preflight');
    await ui('hands-free').waitFor();
    const preflight = await page.evaluate(() => window.e441.requests);
    await released(preflight);
    check('Hands-free starts unchecked after preflight', !await ui('hands-free').isChecked() && hands.uploads === 0);
    await ui('hands-free').check();
    check('Opting in still requires the first microphone gesture',
      await ui('consultation').getAttribute('data-hands-free') === 'true' &&
      await page.evaluate(() => window.e441.requests) === preflight);
    step = 'hands-free automatic next turn';
    await click('mic');
    await phase('listening');
    await phase('speaking');
    await phase('listening');
    await click('pause');
    await released(preflight + 2);
    await phase('idle');
    await ui('mic').waitFor();
    await persisted(speech);
    await page.waitForTimeout(1500); // Beyond the automatic restart delay.
    hands.media = await page.evaluate(() => {
      const { requests, timeline, renderedFrames, trackStates } = window.e441;
      return { requests, timeline, renderedFrames, tracks: trackStates() };
    });
    const phases = hands.media.timeline.map(item => item.state).join(',');
    check('Hands-free waited for playback to finish before reopening the microphone',
      /listening,thinking,speaking(?:,thinking,speaking)*(?:,thinking)?,idle,listening,idle/.test(phases)
      && hands.media.renderedFrames > 1 && hands.uploads === 1);
    check('Pause cancels the second capture, clears opt-in and prevents a second upload',
      hands.media.requests === preflight + 2 && hands.media.tracks.every(state => state === 'ended')
      && await ui('consultation').getAttribute('data-hands-free') === 'false' && !await ui('hands-free').isChecked());
    step = 'hands-free reload';
    await page.reload({ waitUntil: 'domcontentloaded' });
    await open();
    await persisted(speech);
    await ui('preflight').waitFor();
    await page.waitForTimeout(1500);
    check('Reload restores the saved voice answer without hands-free permission or fresh capture',
      await noCapture() && hands.uploads === 1 && !hands.errors &&
      await ui('consultation').getAttribute('data-hands-free') === 'false');
    step = 'exit and resume without an old status form';
    await click('exit');
    await ui('start').waitFor();
    check('Exit preserves one resume path', (await ui('start').innerText()).includes('Resume with Ava'));
    await click('start');
    await open();
    await persisted(speech);
    check('Explicit resume retains transcript without recording', await noCapture() && !await page.locator('.client-assets').count());
    report.passed = true;
  } catch (error) {
    // Never include exception text, request headers, invitation URL or the browser trace.
    report.failure = { step, type: error.name, source: error.stack?.match(/browser\.cjs:\d+:\d+/)?.[0] };
    if (page && !page.isClosed()) {
      report.diagnostic = await page.evaluate(() => ({
        controls: [...document.querySelectorAll('[data-testid^="ava-"]')].map(el => el.dataset.testid)
          .filter(value => /^ava-[a-z-]+$/.test(value)), states: window.e441?.states, tracks: window.e441?.trackStates(),
      })).catch(() => null);
    }
    process.exitCode = 1;
  } finally {
    await browser?.close();
    rmSync(temp, { force: true, recursive: true });
    writeFileSync('evidence/browser.json', JSON.stringify(report, null, 2) + '\n');
    console.log('E441 Chromium', JSON.stringify(report));
  }
})();
