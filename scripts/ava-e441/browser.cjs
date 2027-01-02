'use strict';

// Disposable CI only. Native Chromium media capture and rendering against the
// built application. The microphone is virtual and both providers are fixtures.
const assert = require('node:assert/strict');
const { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } = require('node:fs');
const { createHash, randomUUID } = require('node:crypto');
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
const additional = 'Customers struggle to match parts to older bicycle models.';
const report = {
  scope: 'Built Next application, disposable database, Chromium virtual mic, Web Audio rendering and simulated providers',
  excluded: ['physical microphone', 'speaker hardware', 'speech recognition accuracy', 'live providers', 'live QA'],
  accounting: 'Simulated usage receipts and model estimates only. No provider charges.',
  checks: [], screenshots: [], apiStatuses: [], uploads: [], pageErrors: 0, blockedRequests: 0, passed: false,
};
let step = 'startup';
const check = (name, ok) => { assert.ok(ok, name); report.checks.push(name); };
const illustrated = line => typeof line==='string' && /^[^?？]+[?？]$/.test(line) &&
  /^[^“”]+, [^“”]+“[^”]+”/.test(line) && line.trim().split(/\s+/).length<30 && line.length<=220;

// Watch the rendered transition, without advancing the job or substituting an
// animation. The synthetic bakery is the only subject captured in this probe.
async function watchNamingReveal(page, width) {
  await page.getByTestId('naming-research').waitFor();
  const first=await page.evaluate(()=>{
    const studio=document.querySelector('[data-testid="naming-studio"]');
    const print=document.querySelector('[data-testid="naming-fingerprint"]');
    if(!print || studio?.dataset.motion!=='research')return false;
    const observed=window.e441.reveal={same:true,states:[],travel:0};
    const centre=()=>{const box=print.getBoundingClientRect();return box.left+box.width/2};
    const x=centre();
    function sample(){
      const state=studio.dataset.motion;
      if(state!==observed.states.at(-1))observed.states.push(state);
      if(state==='idle'||!studio.isConnected)return;
      if(state==='revealing'){
        observed.same &&= print.isConnected && document.querySelector('[data-testid="naming-fingerprint"]')===print;
        if(print.getBoundingClientRect().width)observed.travel=Math.max(observed.travel,Math.round(centre()-x));
      }
      requestAnimationFrame(sample);
    }
    sample();
    return print.getBoundingClientRect().width>0 && getComputedStyle(print).visibility!=='hidden';
  });
  check('The research fingerprint is visible at '+width+'px',first);
  const frames=[];
  const started=Date.now();
  // Keep a small, ordered series of viewport-only frames for the phone
  // recording. A slow screenshot can never determine a pass or fail.
  const frame=async()=>{
    const path='evidence/naming-motion-'+String(frames.length).padStart(2,'0')+'.jpg';
    await page.screenshot({path,quality:82,type:'jpeg',animations:'allow'});
    frames.push({path,elapsedMs:Date.now()-started});
  };
  if(width===390)await frame();
  await page.getByTestId('naming-review').waitFor({timeout:45000});
  if(width===390){
    while(frames.length<20 && await page.getByTestId('naming-studio').getAttribute('data-motion')==='revealing')await frame();
  }
  await page.waitForFunction(()=>window.e441.reveal.states.at(-1)==='idle');
  if(width===390){await frame();report.namingMotionFrames=frames}
  const movement=await page.evaluate(()=>window.e441.reveal);
  (report.namingReveals??=[]).push({width,...movement});
  check('One continuously mounted fingerprint moves into the illustration at '+width+'px',
    movement.same && movement.states.join(',')==='research,revealing,idle' && movement.travel>width*.08);
  const hero=page.getByTestId('naming-review').locator('svg[data-illustration="loaf"]');
  check('The bakery reveal lands on a layered, traced illustration at '+width+'px',
    await hero.isVisible() && await hero.locator('[data-layer]').count()>=3 && await hero.locator('[data-trace]').count()>0 &&
    await hero.evaluate(node=>{const box=node.getBoundingClientRect();
      return box.left>=0 && box.right<=innerWidth+1 && box.width>55 && box.height>50}));
}

// Exercise normal invitation handling. No founder context receives the admin cookie.
async function invitations(...brands) {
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
    const urls = [];
    for (const brand of brands) {
      const { link } = await (await post('links', { label: 'E441 fictional ' + brand })).json();
      assert.ok(/^[A-Za-z0-9]{8}$/.test(link.code));
      urls.push(origin + '/i/' + link.code);
    }
    return urls;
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
  const tracks = [], states = [], outputs = new Set();
  const probe = window.e441 = { requests: 0, states, timeline: [], renderedFrames: 0, peakRms: 0, outputHz: 0,
    outputStates: () => [...outputs].map(context => context.state),
    trackStates: () => tracks.map(track => track.readyState) };
  // CDP may evict a streamed, no-store response before response.text() runs.
  // Observe a second reader in Chromium without consuming or replacing the one
  // used by the application. This observer never captures cookies or headers.
  const browserFetch = window.fetch.bind(window);
  window.fetch = async (...args) => {
    if (new Headers(args[1]?.headers).has('x-ava-stream') && phase()==='speaking')
      probe.sentWhileSpeaking=true;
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
  const phase = () => document.querySelector('[data-testid="ava-sphere"]')?.dataset.state ??
    (document.querySelector('[data-testid="ava-closing"]') ? 'closed' : undefined);
  new MutationObserver(() => {
    const current = phase();
    if (current && states.at(-1) !== current) {
      states.push(current);
      probe.timeline.push({ state: current, ms: Math.round(performance.now()), frames: probe.renderedFrames, tracks: probe.trackStates() });
    }
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-state'] });
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (...args) {
    const result = connect.apply(this, args);
    const context = this.context;
    if (args[0] === context.destination) {
      outputs.add(context);
      const tap = context.createAnalyser();
      connect.call(this, tap);
      const samples = new Float32Array(tap.fftSize);
      const measure = () => {
        if (context.state === 'closed') return;
        if (context.state === 'running' && phase() === 'speaking' && (this instanceof AnalyserNode || tracks.every(t => t.readyState === 'ended'))) {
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
      type: ['audio', 'text', 'heard', 'delivered', 'done', 'error'].includes(event.type) ? event.type : 'unknown',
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
      inputAudio, outputAudio, transcriptionModel, transcriptionSeconds, transcriptionCostUsd, transcriptionTokens,
      transport, requestedProvider, upstreamProvider, transcriptionExpectedProvider, transcriptionProvider, matchedScript,
      sessionReadyMs, transcriptMs, firstAudioMs }) => ({
      provider, model, latencyMs, inputTokens, outputTokens, costUSD, voice, estimatedUsd,
      inputAudio, outputAudio, transcriptionModel, transcriptionSeconds, transcriptionCostUsd, transcriptionTokens,
      transport, requestedProvider, upstreamProvider, transcriptionExpectedProvider, transcriptionProvider, matchedScript,
      sessionReadyMs, transcriptMs, firstAudioMs,
    })),
  }));
  const usage = report.receipts.flatMap(item => item.usage);
  check('Mock supervisor accounted for voice, text and final analysis plus one Marin audio turn',
    usage.filter(item => item.provider === 'openrouter' && item.model === 'openai/gpt-6.2-sol').length === 3 &&
    usage.filter(item => item.provider === 'openrouter' && item.voice === 'marin' &&
      item.transport === 'realtime-alpha' && item.model === 'openai/gpt-realtime-2.1' &&
      item.transcriptionModel === 'microsoft/mai-transcribe-2.5').length === 1 &&
    usage.every(item => item.inputTokens > 0 && item.outputTokens > 0 && item.latencyMs >= 0));
  const voice = usage.find(item => item.transport === 'realtime-alpha' && item.transcriptionModel);
  const greeting = records.find(item => item.action === 'opening')?.state;
  const intro = greeting?.receipts[0]?.usage[0];
  check('Both modes save the example with the question, separately from the customer reply',
    memory.turns.every(t=>illustrated(t.question)) &&
    greeting?.spoken?.['0']===memory.turns[0].question &&
    answered.spoken['1']===memory.turns[1].question);
  check('One matched Marin introduction used no microphone input, transcription or participant turn',
    greeting?.memory.turns.length === 0 && greeting.receipts.length === 1 &&
    greeting.receipts[0].mode === 'opening' && greeting.receipts[0].outcome === 'complete' &&
    intro?.voice === 'marin' && intro.matchedScript && intro.inputAudio === 0 && intro.outputAudio > 0 &&
    !intro.transcriptionModel && receipts.filter(item => item.mode === 'opening').length === 1);
  check('The voice receipt separates connection, transcription, first audio and full-turn timing',
    0 <= voice.sessionReadyMs && voice.sessionReadyMs <= voice.transcriptMs &&
    voice.transcriptMs <= voice.firstAudioMs && voice.firstAudioMs <= voice.latencyMs);
  check('The simulated receipt distinguishes requested routes from Azure voice metadata and unreported transcription metadata',
    voice.requestedProvider === 'azure' && voice.upstreamProvider === 'Azure' &&
    voice.transcriptionExpectedProvider === 'Azure' && voice.transcriptionProvider === null);
  const names = report.protocol.map(event => event.type);
  check('Streaming reply included the simulated input transcript, PCM playback and one completion',
    names.filter(name=>name==='heard').length===1 && names.at(-1) === 'done' && names.filter(name => name === 'done').length === 1
    && report.protocol.some(event => event.pcmBytes > 0));
}

// E449. Exercise the real admin login, API and report UI in a new, disposable
// context. No cookie copying, report mocking, trace files or URL logging.
async function checkAdmin(browser, rich, established, assets, reference) {
  const providerLog = () => readFileSync('/tmp/e441-provider-calls.log', 'utf8');
  const before = providerLog();
  const studio = await browser.newContext({ viewport:{width:1440,height:1020},
    colorScheme:'dark', reducedMotion:'reduce', serviceWorkers:'block', extraHTTPHeaders:{'x-real-ip':'127.0.0.1'} });
  let unexpected = 0;
  try {
    await studio.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      ++unexpected;
      return route.abort();
    });
    await studio.routeWebSocket('**/*', socket => { ++unexpected; return socket.close(); });
    const screen = await studio.newPage();
    screen.setDefaultTimeout(12000);
    screen.on('pageerror', () => { ++unexpected; });
    const root = screen.getByTestId('ava-admin-report');
    const section = id => screen.getByTestId('ava-report-' + id);
    const brief = screen.locator('.studio-brief');
    const groups = brief.locator('[data-discovery-section]');
    const briefFits = () => brief.evaluate(el =>
      document.documentElement.scrollWidth <= innerWidth + 2 &&
      [el, ...el.querySelectorAll('[data-discovery-section]')].every(node => {
        const box = node.getBoundingClientRect();
        return box.left >= -2 && box.right <= innerWidth + 2 && node.scrollWidth <= node.clientWidth + 2;
      }));
    const selector = screen.getByLabel('Search interviews', {exact:true});
    const fits = () => root.evaluate(el => document.documentElement.scrollWidth <= innerWidth + 2 &&
      el.getBoundingClientRect().right <= innerWidth + 2 && el.getBoundingClientRect().left >= -2);
    const safe = text => !text.includes(env.IMPRINT_ADMIN_KEY) &&
      !/e441-fixture-only|imprint_(?:admin|resume)=|Bearer |postgres(?:ql)?:\/\/|sk-(?:or-v1|proj)-|iVBORw0KGgo/.test(text);
    const capture = async name => {
      const visible = await screen.locator('body').innerText();
      assert.ok(!await screen.locator('input[type=password]').count() && safe(visible) &&
        !/E441 fictional|@example\.invalid|\/i\/[A-Za-z0-9]{8}\b/i.test(visible) &&
        await root.getByRole('heading',{name:'Harbour Oats',exact:true}).isVisible());
      await root.evaluate(el => {
        if (innerWidth < 600) el.scrollIntoView({block:'start',behavior:'instant'});
        else window.scrollTo(0, 0);
      });
      const path = 'evidence/browser-' + name + '.png';
      await screen.screenshot({path,animations:'disabled'});
      report.screenshots.push(path);
    };
    const back = async () => {
      await screen.getByRole('button',{name:'All interviews',exact:true}).click();
      await selector.waitFor();
    };
    const tab = async (name,id) => {
      step = 'studio section ' + id;
      await screen.getByRole('button',{name:new RegExp('^' + name + '(?:\\b|$)','i')}).first().click();
      await section(id).waitFor();
      return section(id).textContent();
    };
    const open = async (brand, mixed = false) => {
      step = 'studio list ' + brand;
      await selector.fill('E441 fictional ' + brand);
      let row = screen.getByTestId('ava-session-row').filter({hasText:/Draft ready/i});
      if (mixed) row = row.filter({hasText:/Voice and text/i});
      await row.waitFor();
      check(brand + ' displays a finished Ava draft in the interview list',
        await row.count() === 1 && !/not started/i.test(await row.innerText()));
      const briefScore = await row.getByTestId('ava-brief-score').textContent();
      step = 'open studio report ' + brand;
      const [detail] = await Promise.all([
        screen.waitForResponse(res => new URL(res.url()).origin === origin &&
          /^\/api\/admin\/sessions\/[a-f0-9-]{36}$/.test(new URL(res.url()).pathname)),
        row.getByRole('button',{name:/^Open /}).click(),
      ]);
      assert.ok(detail.ok() && detail.headers()['cache-control']?.includes('no-store'));
      const raw = await detail.text();
      assert.ok(safe(raw));
      const data = JSON.parse(raw);
      assert.ok(data.session.linkLabel === 'E441 fictional ' + brand &&
        data.record.ava_consultation.memory.dna.approved === false);
      await root.waitFor();
      const detailScore = await root.getByTestId('ava-brief-score').innerText();
      check(brand + ' has the same evidence-based score in the list and detail', /^\d{1,3}\/100$/.test(detailScore) &&
        briefScore.endsWith('· ' + detailScore) && (brand !== 'Harbour Oats' || detailScore === '100/100') &&
        (await root.getByTestId('ava-readiness').textContent()).includes('How the score works'));
      await section('dna').waitFor();
      return detail.url();
    };
    step = 'sign in to disposable studio';
    await screen.goto(origin + '/admin', {waitUntil:'domcontentloaded'});
    const password = screen.getByLabel('Studio key');
    await password.waitFor();
    assert.equal(new URL(screen.url()).origin,origin);
    const [list] = await Promise.all([
      screen.waitForResponse(res => res.url() === origin + '/api/admin/sessions' && res.ok()),
      (async () => {
        await password.fill(env.IMPRINT_ADMIN_KEY);
        await screen.getByRole('button',{name:/Enter studio/i}).click();
      })(),
    ]);
    const listing = await list.text();
    check('Studio listing omits answers and private asset notes',
      safe(listing) && [speech,typed,rich.answer,established.answer,additional,assets[0].note].every(s=>!listing.includes(s)));
    const richUrl = await open('Harbour Oats');
    step = 'anonymous report and export isolation';
    for (const suffix of ['', '/export?format=json', '/export?format=txt']) {
      const denied = await fetch(richUrl + suffix,{redirect:'error',signal:AbortSignal.timeout(8000)});
      assert.ok(denied.status === 401 && !(await denied.text()).includes(rich.answer));
    }
    report.checks.push('Unauthenticated requests cannot read reports or either export');
    step = 'authorized consultant exports';
    const exportsMatch = await screen.evaluate(async ({url,question,answer,proposal}) => {
      const read = format => fetch(url + '/export?format=' + format,{cache:'no-store',redirect:'error'});
      const [human,machine] = await Promise.all([read('txt'),read('json')]);
      if (![human,machine].every(response => response.ok && response.headers.get('cache-control')?.includes('no-store'))) return false;
      const text = await human.text();
      const record = (await machine.json()).ava_consultation;
      return text.includes('Brand DNA') && text.includes(question) && text.includes(answer) && text.includes(proposal) &&
        record.memory.turns.length === 1 && record.memory.turns[0].question === question &&
        record.memory.turns[0].answer === answer && !record.memory.dna.approved &&
        record.memory.dna.proposals.some(row => row.proposal === proposal) && record.receipts.length === 1;
    }, {url:richUrl,question:rich.question,answer:rich.answer,proposal:rich.proposals[0].proposal});
    check('The text handoff and machine export retain matching questions, quoted evidence and draft direction',exportsMatch);
    step = 'inspect one-answer strategy';
    const dna = await section('dna').textContent();
    check('The default Studio report shows the saved strategic direction for a one-answer interview',
      rich.proposals.some(p=>dna.includes(p.proposal)) && await fits());
    step = 'inspect the saved discovery breakdown';
    await brief.waitFor();
    const summary = await brief.textContent();
    check('Opening a completed interview shows the key takeaways and discovery coverage',
      /key takeaways/i.test(summary) && /discovery coverage/i.test(summary));
    const categories = await groups.allTextContents();
    check('Studio separates the findings into five distinct discovery sections',
      categories.length === 5 && new Set(categories).size === 5 && categories.every(text => text.trim()));
    const coverageRows = await groups.evaluateAll(nodes=>nodes.map(node=>({
      label:node.querySelector('h3').textContent, count:node.querySelector('strong').textContent,
      value:node.querySelector('[role=meter]')?.getAttribute('aria-valuenow')
    })));
    check('The Studio scorecard matches all five topic counts and excludes inapplicable sections',
      /interview scorecard/i.test(summary) && coverageRows.every(({label,count,value},i)=>{
        if (!label.includes(['Brand foundations','Audience & positioning','Market & growth','Brand character','Naming direction'][i])) return false;
        const hit=count.match(/(\d+) of (\d+) topics (\d+)%/);
        return hit ? Number(value)===Math.round(100*Number(hit[1])/Number(hit[2])) && value===hit[3]
          : count==='Outside scope' && value==null;
      }));
    check('A section quotes saved founder evidence from the selected interview',
      rich.proposals.some(p=>p.evidence.some(({quote}) =>
        quote.length && rich.answer.includes(quote) && categories.some(text => text.includes(quote.slice(0,32))))));
    check('Desktop interview sections fit without horizontal overflow', await briefFits());
    await capture('admin');
    await screen.setViewportSize({width:390,height:844});
    check('The Studio Brand DNA report fits a mobile viewport',await fits() && await briefFits());
    await capture('admin-mobile');
    await screen.setViewportSize({width:320,height:568});
    check('All five discovery sections fit the narrowest phone layout',await fits() && await briefFits());
    const refined = await tab('Refined Brand DNA','refined');
    check('Refined DNA keeps the original, cites founder evidence and fits a narrow phone',
      refined.includes('Original 100/100') && refined.includes('Where the score comes from') &&
      await root.getByTestId('ava-refined-score').innerText()==='100/100' &&
      await section('refined').getByRole('button',{name:'View answer 1',exact:true}).count()>0 && await fits());
    await section('refined').getByRole('button',{name:'View answer 1',exact:true}).first().click();
    await section('turn-1').waitFor();
    check('A refined suggestion links back to the untouched interview',
      (await section('turn-1').textContent()).includes(rich.answer) && await section('turn-1').getAttribute('data-selected')==='true');
    await tab('Brand DNA','dna');
    step = 'follow a discovery section to the selected answer';
    await brief.getByRole('button',{name:/^View answer 1\b/i}).first().click();
    await section('turn-1').waitFor();
    check('A discovery citation opens its original answer in the transcript',
      (await section('turn-1').textContent()).includes(rich.answer) &&
      await section('turn-1').getAttribute('data-selected') === 'true' && await fits());
    await tab('Brand DNA','dna');
    await screen.setViewportSize({width:390,height:844});
    const evidence = await tab('Evidence','evidence');
    check('Studio evidence shows a direct founder quotation',
      rich.proposals.some(p=>p.evidence.some(e=>evidence.includes(e.quote))));
    step = 'navigate from an evidence quote to its original answer';
    await section('evidence').getByRole('button',{name:/View answer 1\b/i}).first().click();
    await section('turn-1').waitFor();
    const first = await section('turn-1').textContent();
    check('Mobile evidence navigation highlights the full question and exact answer',
      await section('turn-1').getAttribute('data-selected') === 'true' &&
      first.includes(rich.question) && first.includes(rich.answer) && await fits());
    await tab('Brand DNA','dna');
    await screen.setViewportSize({width:1440,height:1020});
    await back();
    await open('Morrow',true);
    check('Switching interviews replaces the previous founder’s findings',
      await groups.count() === 5 && !/Harbour Oats|ferry commuters/.test(await brief.textContent()));
    const transcript = await tab('Transcript','transcript');
    check('The Studio transcript contains the original audio transcript and typed continuation in order',
      transcript.includes(speech) && transcript.indexOf(speech) < transcript.indexOf(typed) &&
      (await section('turn-1').textContent()).includes(speech) && (await section('turn-2').textContent()).includes(typed));
    check('Studio keeps the confirmed spelling beside the original voice answer',
      (await section('turn-1').textContent()).includes('Morow Skin') && transcript.includes(speech));
    const activity = await tab('Activity','activity');
    check('The Studio report distinguishes simulated usage and shows token evidence',
      /token/i.test(activity) && /simulat/i.test(await root.textContent()));
    await back();
    const tidewheelURL=await open('Tidewheel');
    step = 'review additional answers in Studio and exports';
    for (const [name,id] of [['Brand DNA','dna'],['Transcript','transcript'],['Evidence','evidence']]) {
      await tab(name,id);
      const notes=section('topup');
      check(name+' labels the new detail separately for review',
        (await notes.textContent()).includes(established.extraQuestion) &&
        (await notes.textContent()).includes('For review') && await notes.locator('blockquote').count()===1 &&
        await notes.locator('blockquote').textContent()===additional);
    }
    const handedOff=await screen.evaluate(async ({url,question,answer})=>{
      const read=format=>fetch(url+'/export?format='+format,{cache:'no-store',redirect:'error'});
      const [text,json]=await Promise.all([read('txt'),read('json')]);
      if (!text.ok || !json.ok) return false;
      const copy=await text.text(), record=(await json.json()).ava_consultation;
      const [note]=record.memory.topUp;
      return copy.includes('AFTER THE INTERVIEW · FOUNDER NOTES') && copy.includes(question) &&
        copy.split(answer).length===2 && record.memory.topUp.length===1 &&
        note.field==='need' && note.question===question && note.answer===answer &&
        record.memory.turns.length===1 && !JSON.stringify(record.memory.dna).includes(answer);
    },{url:tidewheelURL,question:established.extraQuestion,answer:additional});
    check('Both consultant exports preserve the note separately from the original draft',handedOff);
    const materials = await tab('Materials','materials');
    check('Studio preserves asset notes, instructions, provisional observations and the reference preference',
      assets.every(x=>materials.includes(x.note) && materials.toLowerCase().includes(x.disposition)) &&
      materials.includes(reference.admire) && materials.includes(reference.avoid) &&
      materials.includes(established.observations[0]) && /unreadable|couldn.t|failed|unable|unavailable/i.test(materials));
    await back();
    const bakeryURL=await open('Ferry Corner');
    await tab('Refined Brand DNA','refined');
    step='verify the read-only Studio naming review and independent spend totals';
    const [naming]=await Promise.all([
      screen.waitForResponse(res=>res.url()===bakeryURL+'/naming'&&res.request().method()==='GET'),
      screen.getByTestId('ava-admin-naming').click(),
    ]);
    assert.ok(naming.ok()&&naming.headers()['cache-control']?.includes('no-store'));
    const review=await naming.json();
    const cost=review.costs?.[0];
    const invoice=await screen.getByTestId('naming-costs').innerText();
    check('Studio separates model and search receipts without double counting search inference',
      review.costs?.length===1&&cost.status==='complete'&&cost.models===4&&cost.queries===52&&
      cost.unverified===0&&cost.reservedCents===196&&
      Math.abs(cost.modelUSD-.012)<1e-9&&Math.abs(cost.searchUSD-.416)<1e-9&&
      invoice.includes('$0.01200')&&invoice.includes('$0.41600')&&!/unverified/i.test(invoice));
    await screen.getByTestId('naming-idea-0').waitFor();
    check('The admin can inspect the bakery review without editing choices or starting research',
      safe(JSON.stringify(review))&&review.canGenerate===false&&review.rounds.open.ideas[0].name==='Quay Crumb'&&
      !await screen.locator('[data-testid="naming-start"],[data-testid="naming-save-0"],[data-testid="naming-choose-0"]').count()&&
      providerLog()===before);
    await screen.getByTestId('naming-close').click();
    if (JSON.parse(listing).sessions.some(s=>s.linkLabel === 'E441 control only')) {
      step = 'legacy interview remains available';
      await back();
      await selector.fill('E441 control only');
      await screen.locator('.studio-table').getByRole('button',{name:/^Open /}).click();
      await screen.getByRole('heading',{name:'Discovery details'}).waitFor();
      check('The original interview still opens in its existing view', !await root.count());
      check('A legacy interview never inherits the previous Ava evidence',
        !/Harbour Oats|ferry commuters|Tidewheel/.test(await screen.locator('body').innerText()));
    }
    step = 'studio logout';
    await screen.getByRole('button',{name:'Sign out',exact:true}).first().click();
    await password.waitFor();
    const status = await screen.evaluate(async url => (await fetch(url,{cache:'no-store'})).status,richUrl);
    check('Logging out clears report access without making any new provider calls',
      status === 401 && !await root.count() && !unexpected && providerLog() === before);
  } finally {
    await studio.close();
  }
}

(async () => {
  const temp = mkdtempSync(join(tmpdir(), 'ava-e441-'));
  let browser, page;
  try {
    mkdirSync('evidence', { recursive: true });
    step = 'create disposable invitation';
    const [url] = await invitations('Morrow');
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
    // The demo shows the example as supporting copy beneath the main question.
    // Check both visible parts and the full accessible prompt against the transcript.
    const currentPrompt = async () => {
      const heading=ui('question');
      const visible=await heading.innerText();
      const prompt=await heading.getAttribute('aria-label') || visible;
      if (visible!==prompt) {
        assert.ok(visible && prompt.includes(visible.replace(/[?？]$/u,'')), 'visible question should match the prompt');
        const sample=prompt.match(/“([^”]+)”[^“”]*[?？]$/u)?.[1];
        if(sample) assert.ok((await ui('question-context').innerText()).includes(sample),'show the example under the heading');
      }
      return prompt;
    };
    const freshIntake = async () => {
      // Each isolated browser context has its own first-visit animation. Wait
      // for a settled entry, including when a tab already saw the opening.
      const start = page.locator('[data-intro-phase="ready"] [data-testid="intro-start"]');
      await ui('intake').or(start).first().waitFor();
      if (await start.isVisible()) await start.click();
      await ui('intake').waitFor();
      check('A new interview starts with a local brand folder before Ava', await ui('intake').getByRole('heading', { name: 'What do you already have?' }).isVisible()
        && await ui('intake').locator('.asset').count() === 5 && !await ui('consultation').count() && await noCapture());
      await ui('intake').getByRole('button', {name:'Start from scratch', exact:true}).click();
      await ui('start').waitFor();
    };
    const phase = value => page.locator('[data-testid="ava-sphere"][data-state="' + value + '"]').waitFor();
    const mode = value => page.locator('[data-testid="ava-consultation"][data-mode="' + value + '"]').waitFor();
    const publicScreens = report.publicScreens = [];
    const inspectScreen = async name => {
      const text = await page.locator('body').innerText();
      assert.ok(text.trim() && !/\b(?:QA|fictional|testing|test (?:only|mode|environment|brand)|20\s*(?:minutes?|mins?))\b/i.test(text),
        'Unexpected internal label or outdated timing on ' + name);
      publicScreens.push(name);
    };
    const screenshot = async (name, fullPage = false) => {
      await inspectScreen(name);
      const path = 'evidence/browser-' + name + '.png';
      await page.screenshot({ path, fullPage });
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
        const mode = el.querySelector('[data-testid="ava-status"]');
        const orb = el.querySelector('[data-testid="ava-sphere"]');
        const surface = orb && getComputedStyle(orb.parentElement, '::before');
        return [style.colorScheme, style.backgroundColor, style.color, style.backgroundImage,
          surface?.backgroundColor, el.scrollWidth <= innerWidth + 2,
          mode && getComputedStyle(mode).color,
          mode && orb && mode.getBoundingClientRect().top - orb.getBoundingClientRect().bottom];
      });
      check(name + ' uses IMPRINT white and ink even under OS dark mode',
        palette[0] === 'light' && palette[1] === 'rgb(255, 252, 246)' && palette[2] === 'rgb(32, 36, 29)' &&
        palette[3] === 'none' && palette[5] && (!selected || (palette[4] === 'rgb(222, 246, 126)' &&
          palette[6] === 'rgb(96, 99, 88)' && palette[7] >= -1)));
    };
    const persisted = text => page.waitForFunction(sentence =>
      document.querySelector('[data-testid="ava-transcript"]')?.textContent.includes(sentence), text);

    step = 'start a fictional written interview via invitation';
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    const openingVeil = page.locator('.imprint-intro-veil');
    await openingVeil.waitFor({ state: 'visible' });
    const enter = page.getByTestId('intro-start');
    check('The first visit shows Ava and the fingerprint while Start stays inert',
      await openingVeil.locator('.imOrbit canvas').isVisible() &&
      await openingVeil.locator('.finger .trace').count() === 9 &&
      await enter.evaluate(el => !!el.closest('[inert]')) && !await ui('start').count() && await noCapture());
    await page.locator('[data-intro-phase="dissolving"]').waitFor();
    await page.locator('[data-intro-phase="ready"]').waitFor();
    check('The wordmark docks without starting an interview or using audio',
      !await openingVeil.count() && !await ui('consultation').count() && await noCapture() &&
      !await enter.evaluate(el => !!el.closest('[inert]')) && !report.apiStatuses.length);
    await enter.click();
    const folder = ui('intake');
    await folder.getByRole('button', {name:'Add Brand name'}).click();
    await folder.getByPlaceholder('Your brand name').fill('Àmì');
    await folder.getByRole('button', {name:'Save name'}).click();
    await folder.getByRole('button', {name:'Review details'}).click();
    check('The local draft preserves accents without claiming an invitation or starting audio',
      await folder.getByRole('button', {name:'Edit Brand name'}).innerText().then(text=>text.includes('Àmì'))
        && !report.apiStatuses.length && await noCapture());
    await folder.getByRole('button', {name:'Edit Brand name'}).click();
    await folder.getByRole('button', {name:'Remove', exact:true}).click();
    await freshIntake();
    check('Welcome sets a five-minute target',
      /About 5 minutes/i.test(await ui('time-hint').innerText()));
    check('Fresh invitations show two optional contact fields and a single Start action',
      (await ui('start').innerText()).includes('Start with Ava') && await ui('name').isVisible() && await ui('email').isVisible()
      && !/question slots|Write with Ava|Speak with Ava/.test(await page.locator('main').innerText()));
    check('The Ava welcome is light, legible and free of overlays once the animation finishes',
      await ui('welcome').evaluate(el => {
        const style = getComputedStyle(el);
        const button = el.querySelector('button');
        return style.backgroundColor === 'rgb(255, 252, 246)' && style.color === 'rgb(32, 36, 29)' &&
          getComputedStyle(button).backgroundColor === 'rgb(222, 246, 126)' &&
          button.checkVisibility({ opacityProperty: true }) && !document.querySelector('.imprint-intro-veil');
      }));
    await screenshot('entry');
    const viewports=[[320,568],[360,740],[390,844],[430,932],[540,720],[640,360],[812,375],[768,1024],
      [820,1180],[1024,768],[1280,720],[1440,900],[1920,1080],[2560,1440]];
    const measure=async (stage,target)=>{
      const readings=[];
      for (const [width,height] of viewports) {
        await page.setViewportSize({width,height});
        const layout=await page.evaluate(({stage,target})=>{
          const root=document.querySelector('[data-testid="ava-'+stage+'"]');
          const sphere=root.querySelector('[data-testid="ava-sphere"]').getBoundingClientRect();
          const action=root.querySelector('[data-testid="ava-'+target+'"]').getBoundingClientRect();
          const title=root.querySelector('h1').getBoundingClientRect();
          const fits=[...root.querySelectorAll('h1,button,input,textarea,summary,canvas')].every(el=>{
            const b=el.getBoundingClientRect();
            return !b.width || (b.left>=-1 && b.right<=innerWidth+1);
          });
          return {width:innerWidth,height:innerHeight,overflow:document.documentElement.scrollWidth-innerWidth,
            fits,orb:Math.round(sphere.width),top:Math.round(sphere.top),actionBottom:Math.round(action.bottom),
            actionHeight:action.height,title:Math.round(title.width),center:Math.round(sphere.left+sphere.width/2)};
        },{stage,target});
        readings.push(layout);
      }
      (report.responsive??={})[stage]=readings;
      await page.setViewportSize({width:1365,height:900});
      check(stage+' controls and sphere fit at 14 sizes, including landscape phones and wide screens',
        readings.every(x=>x.fits && x.overflow<=1 && x.orb>=98 && x.actionHeight>=44 && x.title>100));
      if (stage==='consultation') check('The current question stays centered below Ava and the voice action is in reach',
        readings.every(x=>x.height<=510 || Math.abs(x.center-x.width/2)<=2 && x.actionBottom<=x.height));
    };
    await measure('welcome','start');
    await ui('name').fill('Sample Founder');
    await ui('email').fill('missing-domain@');
    await click('start');
    check('Invalid email leaves the invitation unclaimed and microphone off',
      !await ui('email').evaluate(el=>el.validity.valid) && !report.apiStatuses.length && await noCapture());
    await ui('email').fill('sample@example.invalid');
    const sessionRequest = page.waitForRequest(req=>new URL(req.url()).pathname==='/api/sessions' && req.method()==='POST');
    await click('start');
    const submitted=(await sessionRequest).postDataJSON();
    check('Preview contacts stay local and QA retains the isolated synthetic identity',
      submitted.name==='Fictional Founder' && submitted.email!=='sample@example.invalid' && submitted.email.endsWith('@example.invalid'));
    await open();

    step = 'semantic consent';
    await ui('semantic-consent').waitFor();
    await theme('Consent', false);
    await screenshot('consent');
    const privacyCopy = await ui('consultation').innerText();
    check('Privacy and provider disclosures remain visible with the opt-in',
      /OpenRouter/.test(privacyCopy) && /retain|retention/i.test(privacyCopy) &&
      /agree|consent/i.test(privacyCopy) && await ui('save-consent').isDisabled());
    check('Semantic permission starts unchecked and does not record', !await ui('semantic-consent').isChecked() && await noCapture());
    check('One privacy checkbox, no voice opt-in by default and no early preparation',
      await ui('consultation').getByRole('checkbox').count() === 1 && !await ui('audio-consent').count()
        && await ui('prepare').isDisabled() && await noCapture());
    for (const [width,height] of [[320,568],[375,667],[390,844],[430,932],[768,1024]]) {
      await page.setViewportSize({ width,height });
      const [orb,button,header] = await Promise.all(['sphere','save-consent','header'].map(id => ui(id).boundingBox()));
      (report.responsive.consent??=[]).push({width,height,orbWidth:orb.width,orbTop:orb.y,headerBottom:header.y+header.height,buttonBottom:button.y+button.height,docWidth:await page.evaluate(()=>document.documentElement.scrollWidth)});
      check('Centered sphere and reachable consent at ' + width,
        Math.abs(orb.x + orb.width / 2 - width / 2) < 3 && orb.width >= Math.min(width * .5,height * .28) &&
        orb.y >= header.y + header.height - 1 && button.y + button.height <= height &&
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      check('Name, role and status form three centered lines below Ava at ' + width,
        await ui('status').evaluate(badge => {
          const [name,role,state] = [...badge.parentElement.children].map(el => el.getBoundingClientRect());
          return name.height > 0 && role.height > 0 && state.height > 0 &&
            name.bottom <= role.top && role.bottom <= state.top &&
            [name,role,state].every(r => Math.abs(r.left + r.width/2 - innerWidth/2) < 3);
        }));
      if (width === 390) await screenshot('mobile-consent');
    }
    const disclosure = page.getByText('Privacy details', { exact:true });
    await disclosure.click();
    check('Privacy details are available before consent and do not grant permissions',
      (await ui('consultation').innerText()).includes('MAI-Transcribe 2.5') &&
      !await ui('semantic-consent').isChecked() && await noCapture());
    await disclosure.click();
    await page.setViewportSize({ width:1365, height:900 });
    await ui('semantic-consent').check();
    const [textGrant] = await Promise.all([
      page.waitForRequest(req => req.url() === origin + sessionPath && req.method() === 'POST'),
      click('save-consent'),
    ]);
    check('The single checkbox only grants analysis', textGrant.postDataJSON().semantic === true &&
      textGrant.postDataJSON().audio === false && !textGrant.postDataJSON().audioScope && await noCapture());
    await ui('mode-voice').waitFor();
    await phase('idle');
    step = 'inline answer choice';
    check('Voice leads one conversation and typing is an inline action',
      !await ui('answer').count() && !await page.getByRole('group',{name:'How to answer'}).count() &&
      await ui('mode-voice').innerText() === 'Speak with Ava' && await ui('mode-write').innerText() === 'Type instead');
    await measure('consultation','mode-voice');
    await screenshot('conversation');
    await page.setViewportSize({width:390,height:844});
    await screenshot('conversation-mobile');
    await page.setViewportSize({width:1365,height:900});
    const originalQuestion = await ui('question').innerText();
    await click('mode-write');
    await ui('answer').fill('Unsent draft');
    check('Typing needs no microphone permission and preserves the first question',
      await ui('question').innerText() === originalQuestion && await noCapture());
    await click('fill');
    const suggestion=await ui('answer').inputValue();
    check('Fill with Ava adds an editable example without posting it',
      !!suggestion && suggestion!=='Unsent draft' && await ui('send').isDisabled() && await noCapture());
    await click('reword');
    check('Asking another way keeps the example and the draft',
      (await ui('question').innerText())!==originalQuestion && await ui('answer').inputValue()===suggestion);
    await click('reword');
    await click('undo-fill');
    check('Undo restores the exact typed draft', await ui('answer').inputValue()==='Unsent draft' && await ui('send').isEnabled());
    step = 'audio consent';
    await click('mode-voice');
    await ui('audio-consent').waitFor();
    await inspectScreen('audio-consent');
    check('Audio permission is separate and opt-in', await ui('audio-consent').innerText() === 'Enable voice' &&
      !await ui('preflight').count() && !await ui('mic').count() && await noCapture());
    const audioDisclosure = await ui('consultation').innerText();
    check('Before opt-in, the audio permission names Microsoft Azure, OpenAI and OpenRouter',
      ['Microsoft Azure','OpenAI','OpenRouter','MAI-Transcribe 2.5'].every(name => audioDisclosure.includes(name)) &&
      /transcri/i.test(audioDisclosure) && /voice|speech/i.test(audioDisclosure) && await noCapture());
    const [voiceGrant] = await Promise.all([
      page.waitForRequest(req => req.url() === origin + sessionPath && req.method() === 'POST'),
      click('audio-consent'),
    ]);
    const grant = voiceGrant.postDataJSON();
    check('The browser grants only the versioned Azure audio scope before recording',
      grant.action === 'consent' && grant.semantic === true && grant.audio === true &&
      grant.audioScope === 'openrouter-azure-mai-v2' && await noCapture());
    await mode('voice');
    await ui('mic').waitFor();
    check('Granting consent does not start the microphone', await noCapture() && report.uploads.length === 0);
    step = 'spoken introduction before listening';
    check('A single start replaces the extra follow-up setting',
      await ui('mic').innerText() === 'Start conversation' && !await ui('hands-free').count());
    await click('mic');
    await phase('speaking');
    const before = await page.evaluate(() => window.e441.requests);
    await released(before);
    check('Ava speaks first with the permission check closed and no uploaded audio',
      before === 1 && report.uploads.length === 0 && /Ava/i.test(await ui('question').innerText()));
    step = 'cancel first recording';
    await phase('listening');
    check('Native input track is live while listening', await page.evaluate(() => window.e441.trackStates().includes('live')));
    check('A conversation needs no Send control while the microphone is live',
      !await ui('send-voice').count() && !await ui('send').count() &&
      !await page.getByRole('button',{name:/^send answer$/i}).count() &&
      await ui('stop').isEnabled() && await ui('mode-write').isEnabled());
    await screenshot('listening');
    await click('stop');
    await released(before + 1);
    await phase('idle');
    check('Cancel ends the track without uploading', report.uploads.length === 0);

    step = 'opt in to spelling context for one voice session';
    await click('spelling-toggle');
    await ui('spelling').fill('Morrow Skin, Ilorin');
    check('Entering spellings grants no permission and sends no audio',
      !await ui('spelling-optin').isChecked() && !report.uploads.length);
    await ui('spelling-optin').check();
    await ui('spelling').fill('Morrow Skin, Lagos');
    check('Editing the selected spelling terms resets permission',!await ui('spelling-optin').isChecked());
    await ui('spelling').fill('Morrow Skin, Ilorin');
    await ui('spelling-optin').check();
    await click('spelling-toggle');
    let permittedSpelling = false, leakedSpelling = false;
    page.on('request',req => {
      const header = req.headers()['x-ava-terms'];
      if (!header) return;
      if (req.url() !== origin + audioPath || req.method() !== 'POST' || permittedSpelling) leakedSpelling = true;
      else permittedSpelling = header === encodeURIComponent(JSON.stringify({
        scope:'openrouter-mai-names-v1',names:['Morrow Skin','Ilorin'],
      }));
    });
    step = 'capture and play a complete voice turn';
    const opening = await ui('question').innerText();
    await click('mic');
    await phase('listening');
    const captureStart = Date.now();
    await released(before + 2); // No send click. The real silent tail must end the recording.
    report.captureMs = Date.now() - captureStart;
    check('A pause ended the turn automatically before the time limit', report.captureMs >= 2000 && report.captureMs < 5500);
    await phase('speaking');
    await screenshot('speaking');
    await theme('Speaking', true);
    // The mic can re-open before a locator ever samples the idle transition.
    // Stop during the next listening interval and require zero further uploads.
    await phase('listening');
    await click('stop');
    await released(before + 3);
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
    check('The typed draft survives a switch to voice without becoming an answer',
      await ui('answer').inputValue() === 'Unsent draft');
    await ui('answer').fill(typed);
    check('Only typing requires Continue', await ui('send').isEnabled() &&
      /^Continue(?:\s*→)?$/.test(await ui('send').innerText()) && !await ui('send-voice').count());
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
    check('Text continuation did not reactivate audio', await page.evaluate(() => window.e441.requests) === before + 3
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
    await ui('revoke-voice').waitFor();
    check('Audio permission was recovered with a separate withdrawal control',
      await ui('semantic-consent').isChecked() && await ui('revoke-voice').isEnabled());
    const [withdrawal] = await Promise.all([
      page.waitForRequest(req => req.url() === origin + sessionPath && req.method() === 'POST'),
      click('revoke-voice'),
    ]);
    check('Audio can be withdrawn independently of analysis', withdrawal.postDataJSON().semantic === true &&
      withdrawal.postDataJSON().audio === false && !withdrawal.postDataJSON().audioScope);
    await ui('save-consent').waitFor({ state: 'hidden' });
    await mode('write');
    await click('mode-voice');
    await ui('audio-consent').waitFor();
    check('Voice is gated again after withdrawal and reload did not resume capture',
      await ui('audio-consent').innerText() === 'Enable voice' && !await ui('preflight').count() &&
      !await ui('mic').count() && await noCapture() && report.uploads.length === 1);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    step = 'finish and inspect Brand DNA';
    await click('review');
    await click('finish');
    await ui('closing').waitFor();
    step = 'verify the post-interview journey for an existing brand';
    const closingCopy = await ui('closing').innerText();
    check('An undecided founder sees future identity steps without a composer, microphone or automatic naming stage',
      closingCopy.includes('Your brand starts here.') && closingCopy.includes('Logo, typography and colour') && !await ui('open-naming').count() &&
      /coming\s+soon/i.test(closingCopy) && !await ui('answer').count() && !await ui('mic').count() &&
      !await ui('sphere').count() && !await ui('closing').locator('a').count());
    step = 'confirm an uncertain voice spelling';
    const nameFields = ui('name-check').locator('input');
    check('Spelling check is optional, bounded and leaves transcript access open on mobile',
      await nameFields.count() >= 1 && await nameFields.count() <= 5 && await ui('download-transcript').isEnabled() &&
      await ui('save-names').innerText() === 'Skip spelling check' && await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
    await screenshot('closing-mobile');
    const spellingLog = () => readFileSync('/tmp/e441-provider-calls.log','utf8');
    const beforeSpelling = spellingLog();
    await nameFields.first().fill('Morow Skin');
    await click('save-names');
    await ui('names-saved').waitFor();
    check('Founder spelling stays separate from the original answer with no microphone or provider call',
      (await ui('names-saved').innerText()).includes('Morow Skin') && (await ui('transcript').textContent()).includes(speech) &&
      await noCapture() && spellingLog() === beforeSpelling);
    step = 'optional naming entry for an interview where Ava did not ask about naming';
    const morrowNaming = replies.find(r=>r?.action==='finish').state.memory.coverage.find(c=>c.field==='naming');
    check('Mentioning Morrow Skin left the naming decision open',
      morrowNaming.status==='missing' && !morrowNaming.evidence.length && await ui('request-naming').isEnabled());
    const requestsAfterFinish = [];
    const observeEntry = req=>{
      if (new URL(req.url()).pathname.startsWith('/api/')) requestsAfterFinish.push(req.method());
    };
    page.on('request',observeEntry);
    const [optionalPreview] = await Promise.all([
      page.waitForResponse(res=>res.url()===origin+sessionPath+'/naming'&&res.request().method()==='GET'),
      click('request-naming'),
    ]);
    const preview = await optionalPreview.json();
    await page.getByTestId('naming-start').waitFor();
    const namingSurface = await page.getByTestId('naming-studio').evaluate(node => ({
      tag: node.tagName, dialog: node.tagName === 'DIALOG' || !!node.closest('dialog'),
      cream: getComputedStyle(node).backgroundColor, font: getComputedStyle(node).fontFamily,
    }));
    check('Optional entry opens a brief without DNA approval or permission to contact providers',
      optionalPreview.ok() && preview.canGenerate && !preview.progress && !Object.keys(preview.rounds).length &&
      !await page.getByTestId('naming-approval').isChecked() && !await page.getByTestId('naming-consent').isChecked() &&
      await page.getByTestId('naming-start').isDisabled());
    check('Naming continues the discovery page with the same logo, Privacy and Exit controls',
      await ui('header').isVisible() && await ui('privacy').isVisible() && await ui('exit').isVisible() &&
      await page.locator('.imprint-brand-lockup .wordmark').innerText() === 'imprint.' &&
      !namingSurface.dialog && namingSurface.tag === 'SECTION' &&
      !/Georgia|Times New Roman/i.test(namingSurface.font) &&
      await page.getByTestId('naming-journey').textContent().then(text =>
        ['Discovery','Refined Brand DNA','Naming','Finalist','Coming soon'].every(part => (text||'').includes(part))) &&
      await page.getByTestId('naming-evidence').count() === 1 &&
      await page.getByTestId('naming-fill-all').isVisible());
    await page.getByTestId('naming-close').click();
    await page.getByTestId('naming-studio').waitFor({state:'detached'});
    page.off('request',observeEntry);
    check('Closing the optional brief leaves discovery unchanged without a write, microphone or provider call',
      requestsAfterFinish.length===1 && requestsAfterFinish[0]==='GET' && spellingLog()===beforeSpelling &&
      await noCapture() && await ui('request-naming').isVisible() && !await ui('open-naming').count() &&
      (await ui('transcript').textContent()).includes(speech));
    step = 'download the participant transcript';
    const downloadBefore = observed;
    const [transcriptFile] = await Promise.all([page.waitForEvent('download'),click('download-transcript')]);
    const copy = readFileSync(await transcriptFile.path(),'utf8');
    check('Local transcript download preserves both answers once in order and excludes private metadata',
      transcriptFile.suggestedFilename() === 'IMPRINT-Conversation-with-Ava.txt' &&
      copy.split(speech).length === 2 && copy.split(typed).length === 2 && copy.indexOf(speech) < copy.indexOf(typed) &&
      !/e441-fixture-only|Brand DNA|Bearer |IMPRINT_ADMIN|https?:|openrouter|[a-f0-9]{64}/i.test(copy) &&
      copy.includes('Morow Skin') && observed === downloadBefore && await noCapture());
    await transcriptFile.delete();
    await click('show-dna');
    await ui('dna').waitFor();
    const dna = await ui('dna').textContent();
    check('Finished analysis exposes coverage, strategic proposals and unresolved information',
      dna.includes('2 of 15 discovery areas') && dna.includes('if you need a new name') && dna.includes('Strategic proposals') && dna.includes('Open questions'));
    const sources = await ui('dna').locator('blockquote').evaluateAll(quotes => quotes.map(quote => ({
      turn: Number(quote.querySelector('small')?.textContent.slice(1)),
      text: quote.textContent.match(/^“(.+)”/)?.[1],
    })));
    check('Every Brand DNA citation is verbatim and both modes provide evidence',
      [1, 2].every(turn => sources.some(item => item.turn === turn)) && sources.every(item =>
        !!item.text && [speech, typed][item.turn - 1]?.includes(item.text)));
    await theme('Mobile Brand DNA', false);
    await screenshot('mobile-dna');
    for (const [width,height] of [[390,844],[1365,720]]) {
      await page.setViewportSize({width,height});
      await page.evaluate(() => window.scrollTo(0,document.documentElement.scrollHeight));
      await page.waitForFunction(() => window.scrollY > 40);
      check('Exit stays visible and unobstructed on scroll at ' + width, await ui('exit').evaluate(button => {
        const r = button.getBoundingClientRect();
        const bar = button.closest('[data-testid="ava-header"]');
        return bar && Math.abs(bar.getBoundingClientRect().top) < 2 &&
          r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth &&
          button.contains(document.elementFromPoint(r.x + r.width/2,r.y + r.height/2));
      }));
    }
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
    check('Only the opted-in voice request received spelling context', permittedSpelling && !leakedSpelling);
    // Separate invitation and storage. A new gesture starts the conversation.
    step = 'start a voice conversation';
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
      if (req.headers()['x-ava-terms']) ++hands.errors;
    });
    page.on('response', res => {
      if (new URL(res.url()).pathname.startsWith('/api/') && !res.ok()) ++hands.errors;
    });
    const [handsURL, establishedURL, richURL, followURL, autoURL, onceURL, streamURL, detourURL] = await invitations(
      'Morrow', 'Tidewheel', 'Harbour Oats', 'microphone resume ' + randomUUID(),
      'microphone ' + randomUUID(), 'microphone resume once ' + randomUUID(), 'microphone stream ' + randomUUID(), 'Ferry Corner');
    await page.goto(handsURL, { waitUntil: 'domcontentloaded' });
    await page.locator('.imOrbit canvas[width]').waitFor();
    assert.equal(await page.locator('#introRoot .introHead button, .imprint-intro-veil button').count(), 0);
    await page.keyboard.press('Escape');
    await page.getByTestId('intro-start').click();
    await freshIntake();
    check('Skipping the opening leaves one visible Start action and no microphone request',
      await ui('start').isVisible() && !await page.locator('.imprint-intro-veil').count() && await noCapture());
    await click('start');
    await open();
    await ui('semantic-consent').check();
    await click('save-consent');
    await click('mode-voice');
    await click('audio-consent');
    await ui('mic').waitFor();
    await inspectScreen('conversation');
    check('Automatic listening starts only on a deliberate start',
      await ui('consultation').getAttribute('data-hands-free') === 'false' && await noCapture() && hands.uploads === 0);
    step = 'conversation automatic next turn';
    await click('mic');
    await phase('speaking');
    const preflight = await page.evaluate(() => window.e441.requests);
    await released(preflight);
    check('Ava introduces herself before the first answer', preflight === 1 && hands.uploads === 0);
    await phase('listening');
    const greetingFrames = await page.evaluate(() => window.e441.renderedFrames);
    await phase('speaking');
    await phase('listening');
    await click('stop');
    check('The greeting and follow-up each rendered through one unlocked audio context',
      greetingFrames > 1 && await page.evaluate(n => window.e441.renderedFrames > n + 1 &&
        window.e441.outputStates().length === 1, greetingFrames));
    await page.waitForFunction(() => window.e441.outputStates().every(state => state === 'closed'));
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
      && await ui('consultation').getAttribute('data-hands-free') === 'false' && !await ui('hands-free').count());
    step = 'recover the same saved question after connection loss';
    const savedRevision = await ui('consultation').getAttribute('data-revision');
    const savedPrompt = await ui('question').innerText();
    let outage = true, recoveryWrites = 0;
    const disconnect = route => {
      if (route.request().method() !== 'GET') ++recoveryWrites;
      return outage ? route.abort('connectionfailed') : route.continue();
    };
    await page.route(origin + sessionPath, disconnect);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await open();
    await ui('reconnect').waitFor();
    check('A disconnected restore offers a working retry without capture', await noCapture() && await ui('reconnect').isEnabled());
    await click('reconnect');
    await page.waitForFunction(() => document.querySelector('[data-testid="ava-reconnect"]')?.disabled === false);
    outage = false;
    await click('reconnect');
    await persisted(speech);
    await ui('connection').waitFor({state:'hidden'});
    check('Reconnect restores exactly the same question and revision without speech or writes',
      !recoveryWrites && await ui('question').innerText() === savedPrompt &&
      await ui('consultation').getAttribute('data-revision') === savedRevision && await noCapture());
    await page.unroute(origin + sessionPath, disconnect);
    step = 'hands-free reload';
    await ui('mic').waitFor();
    await page.waitForTimeout(1500);
    check('Reload restores the saved voice answer without hands-free permission or fresh capture',
      await noCapture() && hands.uploads === 1 && !hands.errors &&
      await ui('consultation').getAttribute('data-hands-free') === 'false');
    step = 'exit and resume without an old status form';
    await click('exit');
    await ui('start').waitFor();
    check('Exit does not replay the introduction', !await page.locator('.imprint-intro-veil').count());
    check('Exit preserves one resume path without collecting contact details again',
      (await ui('start').innerText()).includes('Resume with Ava') && !await ui('name').count() && !await ui('email').count());
    await click('start');
    await open();
    await persisted(speech);
    check('Explicit resume retains transcript without recording', await noCapture() && !await page.locator('.client-assets').count());
    await second.close();

    step = 'two remaining answers without replaying a greeting';
    const continuation = await browser.newContext({serviceWorkers:'block',extraHTTPHeaders:{'x-real-ip':'127.0.0.1'}});
    await continuation.grantPermissions(['microphone'], {origin});
    await continuation.route('**/*', route => new URL(route.request().url()).origin === origin ?
      route.continue() : route.abort());
    await continuation.addInitScript(observeMedia);
    page = await continuation.newPage();
    page.setDefaultTimeout(15000);
    let greetingCount = 0, continuationUploads = 0;
    await page.exposeFunction('observeAva', () => {});
    page.on('request', request => {
      if (request.method() !== 'POST') return;
      if (request.url() === origin + sessionPath && request.postDataJSON().action === 'opening') greetingCount++;
      if (request.url() === origin + audioPath) continuationUploads++;
    });
    await page.goto(followURL, {waitUntil:'domcontentloaded'});
    await freshIntake();
    await click('start');
    await ui('semantic-consent').check();
    check('The continuation cannot request paid visual reviews', !await ui('prepare').count());
    await click('save-consent');
    await click('mode-voice');
    await click('audio-consent');
    await ui('mic').waitFor();
    check('The continuation waits for explicit microphone permission without replaying the opening',
      await ui('mic').innerText() === 'Start listening' && await noCapture() && !greetingCount);
    await click('mic');
    await phase('listening');
    await phase('speaking');
    await phase('listening');
    const nextPrompt = await ui('question').innerText();
    await click('mode-write');
    await released(2);
    await ui('answer').waitFor();
    check('Type instead releases the active mic and keeps the same follow-up',
      await ui('question').innerText() === nextPrompt && continuationUploads === 1);
    await ui('answer').fill(typed);
    await click('send');
    await persisted(speech);
    await persisted(typed);
    await ui('answer').waitFor({state:'hidden'});
    check('Two responses close the exercise without an extra greeting, summary or microphone',
      !greetingCount && continuationUploads === 1 && !await ui('review').count() &&
      !await ui('mic').count() && !await ui('mode-write').count() && !await ui('mode-voice').count());
    // Recreate the two-saved-answers interruption on a read-only restore. No new upstream call.
    step = 'interrupted second voice reply';
    const fallback = 'What would you like people to notice first?';
    await page.route(origin + sessionPath, async route => {
      if (route.request().method() !== 'GET') return route.abort();
      const response = await route.fetch();
      const json = await response.json();
      const saved = json.state;
      saved.mode = 'voice';
      saved.memory.question = fallback;
      saved.memory.turns.at(-1).mode = 'voice';
      Object.assign(saved.receipts.at(-1), {mode:'voice', outcome:'audio_interrupted'});
      await route.fulfill({response,json});
    });
    await page.reload({waitUntil:'domcontentloaded'});
    await ui('voice-problem').waitFor();
    check('Interrupted audio keeps the saved prompt without a success claim, retry or recording',
      (await ui('saved-reply').innerText()).includes(fallback) && await ui('status').textContent() === 'Voice paused' &&
      !/check complete|both voice answers/i.test(await ui('consultation').innerText()) &&
      await noCapture() && !await ui('mic').count() && continuationUploads === 1);
    await continuation.close();

    for (const [address, turns] of [[autoURL,2],[onceURL,1]]) {
      const greeting = turns === 2 ? 1 : 0, requests = turns + greeting;
      step = 'automatic conversation with ' + turns + ' spoken answers';
      // Each of these additional disposable participants has its own loopback identity.
      const testVisitor = '127.0.0.' + (turns + 1);
      const automatic = await browser.newContext({serviceWorkers:'block',extraHTTPHeaders:{'x-real-ip':testVisitor}});
      await automatic.grantPermissions(['microphone'],{origin});
      await automatic.route('**/*', route => new URL(route.request().url()).origin === origin ?
        route.continue() : route.abort());
      await automatic.addInitScript(observeMedia);
      // Delay only delivery of the real first completion to this synthetic browser.
      // The next utterance must already be captured locally, with no upload until
      // the previous receipt arrives. No simulated responses or server writes here.
      if (greeting) await automatic.addInitScript(()=>{
        window.addEventListener('DOMContentLoaded',()=>{
          const send=window.fetch.bind(window);
          let first=true;
          window.fetch=async(...args)=>{
            const request=String(args[0]);
            const isVoice=request.endsWith('/ava/audio');
            if (isVoice && !first && !window.heldComplete) window.earlyUpload=true;
            const response=await send(...args);
            if (!first || !isVoice || !response.ok) return response;
            first=false;
            let partial='';
            const encoder=new TextEncoder(),decoder=new TextDecoder();
            const body=response.body.pipeThrough(new TransformStream({
              async transform(bytes,controller) {
                const lines=(partial+decoder.decode(bytes,{stream:true})).split('\n');
                partial=lines.pop();
                for (const line of lines) {
                  if (!line) continue;
                  if (JSON.parse(line).type==='done') {
                    await new Promise(resolve=>setTimeout(resolve,2200));
                    window.earlyCapture=window.e441.requests===3 && window.e441.trackStates().includes('live');
                    window.heldComplete=true;
                  }
                  controller.enqueue(encoder.encode(line+'\n'));
                }
              }
            }));
            return new Response(body,{headers:response.headers,status:response.status});
          };
        },{once:true});
      });
      page = await automatic.newPage();
      page.setDefaultTimeout(15000);
      await page.exposeFunction('observeAva', () => {});
      let uploads = 0, intros = 0;
      page.on('request', req => {
        if (req.method() !== 'POST') return;
        if (req.url() === origin + audioPath) uploads++;
        if (req.url() === origin + sessionPath && req.postDataJSON().action === 'opening') intros++;
      });
      await page.goto(address,{waitUntil:'domcontentloaded'});
      await freshIntake();
      await click('start');
      await ui('semantic-consent').check();
      const [grantRequest] = await Promise.all([
        page.waitForRequest(req => req.url() === origin + sessionPath && req.method() === 'POST'),
        click('save-consent')
      ]);
      await click('mode-voice');
      await click('audio-consent');
      await click('mic');
      // Poll the recorded transitions, since idle between replies may be shorter
      // than the browser locator's retry interval. Verify each separate playback.
      await page.waitForFunction(n => window.e441.requests === n &&
        window.e441.outputStates().join() === 'closed' && window.e441.states.at(-1) === 'closed', requests, {timeout:40000});
      await released(requests);
      const rawTimeline = await page.evaluate(() => window.e441.timeline);
      if (greeting) check('The next answer starts locally during a slow save and waits for the receipt before upload',
        await page.evaluate(()=>window.earlyCapture===true && window.heldComplete===true && !window.earlyUpload));
      const timeline=rawTimeline;
      check('The sphere never shows idle with a live microphone',
        timeline.every(m=>m.state!=='idle'||!m.tracks.includes('live')));
      const intervals = timeline.filter(m => m.state === 'listening');
      assert.equal(intervals.length, turns);
      if (greeting) check('Introduction renders before listening and the mic is released during speech',
        intervals[0].frames > 1 && timeline.slice(0,timeline.indexOf(intervals[0]))
          .some(m => m.state === 'speaking' && m.tracks.every(t => t === 'ended')));
      for (let i=0; i<turns; i++) {
        const clip = timeline.slice(timeline.indexOf(intervals[i]),
          i+1 < turns ? timeline.indexOf(intervals[i+1]) : timeline.length);
        const ended=i+1===turns;
        if (ended) assert.equal(clip.at(-1).state,'closed');
        const response=ended || clip.at(-1).state==='idle'?clip.slice(0,-1):clip;
        assert.match(response.map(m => m.state).join(','), /^listening,thinking,speaking(?:,thinking,speaking)*(?:,thinking)?$/);
        // A direct transition has no idle frame. Read the rendered count at
        // the start of the next listening interval, after the audio drained.
        const drained=ended?clip.at(-1):intervals[i+1];
        assert.ok(drained.frames > clip[0].frames + 1);
        assert.ok(clip.slice(1).every(m => m.tracks.every(state => state === 'ended')));
      }
      (report.automatic ??= []).push({turns,timeline:rawTimeline});
      await page.waitForTimeout(750);
      check(turns + ' automatic voice reply count verified after one Start and no other clicks',
        intros === greeting && uploads === turns && !await ui('mic').count() && !await ui('voice-problem').count() &&
        !await ui('stop').count() && !await ui('mode-write').count() &&
        await page.evaluate(n => window.e441.requests === n, requests));
      check('Auto-ended exercise opens the download page with the microphone off for ' + turns + ' answers',
        await ui('download-transcript').isEnabled() && await ui('closing').isVisible() && !await ui('sphere').count());
      const h = {origin,'sec-fetch-site':'same-origin','x-real-ip':testVisitor};
      const auth = await grantRequest.headerValue('authorization');
      if (auth) h.authorization = auth;
      const api = origin + sessionPath;
      const read = await page.request.get(api,{headers:h,maxRedirects:0});
      const {state} = await read.json();
      check(turns + ' matching completed voice receipts and no extra conversation attempts',
        state.receipts.length === requests && state.memory.turns.length === turns &&
        state.receipts.every((r,i) => r.mode === (greeting && !i ? 'opening' : 'voice') && r.outcome === 'complete'));
      if (greeting) {
        const replies = state.receipts.slice(1).map(r=>r.usage.find(u=>u.voice==='marin'));
        check('Greeting and both replies share an authenticated audio connection with a fresh receipt per turn',
          replies.every(r=>r?.reusedSocket && r.matchedScript && r.sessionReadyMs===0));
        check('The native voice model can choose an approved next question from audio before the full review',
          replies[0].directSpeech && Number.isFinite(replies[0].firstPacketMs) &&
          replies[0].firstPacketMs<=replies[0].firstAudioMs);
      }
      const extra = await page.request.post(api,{headers:h,maxRedirects:0,data:{
        action:'answer',revision:state.revision,id:randomUUID(),text:'No extra request is authorized.'
      }});
      check('Server stops a further answer after ' + turns + ' allocated voice turns',
        extra.status() === 429 && (await extra.json()).error === 'spend_limit');
      await automatic.close();
    }

    {
    step='continuous QA streaming on one virtual microphone';
    const live=await browser.newContext({serviceWorkers:'block',extraHTTPHeaders:{'x-real-ip':'127.0.0.8'}});
    await live.grantPermissions(['microphone'],{origin});
    await live.route('**/*',route=>new URL(route.request().url()).origin===origin ? route.continue():route.abort());
    await live.addInitScript(observeMedia);
    page=await live.newPage();
    page.setDefaultTimeout(14000);
    let answers=0, overlap=false, failures=0, spelled=0;
    const namesHeader=encodeURIComponent(JSON.stringify({scope:'openrouter-mai-names-v1',names:['Morrow Skin','Ilorin']}));
    const packets=[[],[]];
    await page.exposeFunction('observeAva',(_path,_action,body)=>{
      if (body.includes('e441-fixture-only')) failures++;
    });
    page.on('pageerror',()=>failures++);
    page.on('request',r=>{
      if (r.url()!==origin+audioPath) return;
      const frame=r.headers()['x-ava-stream'];
      const terms=r.headers()['x-ava-terms'];
      if (frame==='open' && terms===namesHeader) spelled++;
      else if (terms) failures++;
      if (frame==='open') answers++;
      else if (answers && packets[answers-1]) packets[answers-1].push(Number(frame));
      else failures++;
    });
    await page.goto(streamURL,{waitUntil:'domcontentloaded'});
    await freshIntake();
    await click('start');
    await ui('semantic-consent').check();
    const [grant]=await Promise.all([
      page.waitForRequest(r=>r.url()===origin+sessionPath && r.method()==='POST'),click('save-consent')]);
    const headers={origin,'sec-fetch-site':'same-origin','x-real-ip':'127.0.0.8'};
    const bearer=await grant.headerValue('authorization');
    if (bearer) headers.authorization=bearer;
    const stateAt=async()=> (await (await page.request.get(origin+sessionPath,{headers})).json()).state;
    await ui('mode-voice').waitFor();
    const consented=await stateAt();
    assert.ok(consented.streamExercise && consented.semantic && !consented.audio);
    const old=await page.request.post(origin+sessionPath,{headers,data:{revision:consented.revision,action:'consent',
      semantic:true,audio:true,audioScope:'openrouter-azure-mai-v2'}});
    report.streamPrecheck={status:old.status(),revision:consented.revision};
    const wrongScope=await page.request.post(origin+sessionPath,{headers,data:{revision:consented.revision,action:'consent',
      semantic:true,audio:true,audioScope:'openrouter-azure-mai-continuous-client-v2'}});
    const previousGrant=await page.request.post(origin+sessionPath,{headers,data:{revision:consented.revision,action:'consent',
      semantic:true,audio:true,audioScope:'openrouter-azure-mai-continuous-qa-v1'}});
    check('A previous grant without interruption permission cannot start this microphone',
      previousGrant.status()===403 && !await page.evaluate(()=>window.e441.requests));
    check('Client streaming permission cannot transfer to a QA microphone exercise',
      wrongScope.status()===403 && (await stateAt()).revision===consented.revision && !await page.evaluate(()=>window.e441.requests));
    check('A previous turn-only audio grant cannot enable continuous capture',old.status()===403 && !await page.evaluate(()=>window.e441.requests));
    await click('mode-voice');
    const terms=await page.locator('#voice-terms').innerText();
    check('The stream discloses interruptions, audio transfer and an explicit control before access',
      await ui('audio-consent').innerText()==='Enable continuous voice' && /while Ava speaks/i.test(terms) &&
      /interrupt/i.test(terms) && /pauses/i.test(terms) && /background/i.test(terms) && await noCapture());
    const [voiceGrant]=await Promise.all([
      page.waitForRequest(r=>r.url()===origin+sessionPath && r.method()==='POST'),click('audio-consent')]);
    check('This browser explicitly grants the revised continuous QA scope',
      voiceGrant.postDataJSON().audioScope==='openrouter-azure-mai-continuous-qa-v2');
    await click('spelling-toggle');
    await ui('spelling').fill('Morrow Skin, Ilorin');
    await ui('spelling-optin').check();
    await click('spelling-toggle');
    await page.evaluate(require('./barge-in.cjs').installOverlap);
    await click('mic');
    step='continuous microphone rejects simulated playback echo';
    await phase('speaking');
    await phase('listening');
    check('A modulated copy of the greeting does not interrupt playback or open a stream',
      !answers && await page.evaluate(()=>window.overlap.echo && !window.overlap.cutGreeting && !window.overlap.opens));
    // Let Chromium's original virtual microphone supply the first real input.
    await page.evaluate(()=>window.overlap.allowNative());
    step='spoken interruption while the first receipt is in transit';
    await page.waitForFunction(()=>window.overlap.utteranceEnded && !!window.overlap.release);
    await phase('listening');
    check('Speaking over the reply silences its queued output while the next answer remains local',
      answers===1 && await page.evaluate(()=>window.overlap.cuts>0 && !window.overlap.late &&
        window.overlap.opens===1 && window.e441.trackStates().join()==='live'));
    await page.evaluate(()=>window.overlap.release());
    step='resume automatically with the verified revision and saved interruption';
    try { await ui('closing').waitFor({timeout:27000}); } catch {
      const state=await stateAt();
      report.streamFailure={answers,failures,counts:packets.map(p=>p.length),results:state.receipts.map(r=>r.outcome)};
      throw new Error('stream');
    }
    const checkStream=await stateAt();
    const sample=await page.evaluate(()=>({requests:window.e441.requests,states:window.e441.states,
      tracks:window.e441.trackStates(),timeline:window.e441.timeline,frames:window.e441.renderedFrames}));
    report.stream={packets:packets.map(p=>p.length),sample,results:checkStream.receipts.map(r=>r.outcome)};
    overlap=sample.timeline.some(event=>event.state==='speaking' && event.tracks.includes('live'));
    check('One microphone remains live through playback, then closes with no third answer',
      sample.requests===1 && overlap && sample.tracks.join()==='ended' && sample.frames>2 && !failures && answers===2);
    check('The next stream opens once on the saved revision without another click',
      await page.evaluate(()=>window.overlap.opens===2 && window.overlap.reusedSavedRevision &&
        !window.overlap.early && !window.overlap.late));
    const clarification=checkStream.memory.turns[1];
    check('The spoken greeting, follow-up and rephrase include examples in the approved audio scripts',
      [0,1,2].every(i=>illustrated(checkStream.spoken[i]) &&
        checkStream.spoken[i]===(checkStream.memory.turns[i]?.question ?? checkStream.memory.question)));
    check('Both parts of the interrupted utterance reached transcription and Ava rephrased the same topic once',
      checkStream.memory.turns[0]?.answer===speech && clarification?.answer==='Can you rephrase the question?' &&
      !clarification.assessment.length && checkStream.memory.focus===clarification.focus &&
      checkStream.memory.question.endsWith('?') && checkStream.memory.question!==clarification.question &&
      checkStream.receipts.at(-1).usage.length===1 && checkStream.receipts.at(-1).usage[0].voice==='marin');
    check('No stream opens or microphone uploads occur while Ava is still speaking',
      !await page.evaluate(()=>window.e441.sentWhileSpeaking) && answers===2);
    const audible=sample.timeline.filter(e=>e.state==='speaking');
    check('Each streamed question rendered a distinct interval of non-silent Web Audio',
      audible.length===3 && audible.every((event,i)=>(audible[i+1]?.frames ?? sample.frames)>event.frames+1));
    check('Each stream opening carries opted-in spellings once and no PCM frame repeats them',spelled===2 && failures===0);
    check('Both answers arrived as ordered short frames within one reservation each',
      packets.every(group=>group.length>=4 && group.every((number,i)=>number===i)) &&
      checkStream.receipts.length===3 && checkStream.memory.turns.length===2 && checkStream.receipts.every(r=>r.outcome==='complete'));
    check('Provider turn detection and matched voice receipts cover both answers',
      checkStream.receipts.slice(1).every(r=>r.usage.some(u=>u.voice==='marin' && u.matchedScript &&
        u.speechStoppedMs>0 && u.responseRequestedMs>=u.speechStoppedMs)));
    report.stream={packets:packets.map(p=>p.length),sample};
    await live.close();
    }

    // A separate isolated invitation covers successful, unrequested and
    // unreadable visual review paths before the first interview question.
    step = 'established brand invitation';
    const established = report.established = { errors: 0, attachments: 0, reviews: 0, unreadable: 0, outbound: 0 };
    const markers = () => readFileSync('/tmp/e441-provider-calls.log', 'utf8');
    const beforeFiles = markers().length;
    const calls = () => markers().slice(beforeFiles).trim().split('\n').filter(Boolean);
    const third = await browser.newContext({ viewport: { width: 1365, height: 1050 },
      serviceWorkers: 'block', extraHTTPHeaders: { 'x-real-ip': '127.0.0.1' } });
    await third.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === origin && !url.href.includes('layouts.example.invalid')) return route.continue();
      ++established.outbound;
      return route.abort();
    });
    await third.routeWebSocket('**/*', socket => { ++established.outbound; return socket.close(); });
    await third.addInitScript(observeMedia);
    await third.addInitScript(() => {
      // Catch a question briefly mounted and then hidden during a transition.
      window.earlyQuestion = false;
      const selector = '[data-testid="ava-question"], [data-testid="ava-answer"], [data-testid="ava-mic"]';
      new MutationObserver(records => {
        for (const change of records) for (const node of change.addedNodes) {
          if (node instanceof Element && (node.matches(selector) || node.querySelector(selector))) window.earlyQuestion = true;
        }
      }).observe(document, { subtree:true, childList:true });
    });
    page = await third.newPage();
    page.setDefaultTimeout(15000);
    await page.exposeFunction('observeAva', (path, action, body) => {
      if (!body || body.includes(env.IMPRINT_ADMIN_KEY) || body.includes('e441-fixture-only')) ++established.errors;
    });
    page.on('pageerror', () => { ++established.errors; });
    page.on('response', response => {
      const path = new URL(response.url()).pathname;
      if (path === sessionPath + '/review' && response.status() === 502) ++established.unreadable;
      else if (path.startsWith('/api/') && !response.ok()) ++established.errors;
      if (path === sessionPath + '/material') ++established.attachments;
      if (path === sessionPath + '/review') ++established.reviews;
    });
    await page.goto(establishedURL, { waitUntil: 'domcontentloaded' });
    await freshIntake();
    await click('start');
    await open();
    await ui('semantic-consent').check();
    const [preparation] = await Promise.all([
      page.waitForRequest(req => req.url() === origin + sessionPath && req.method() === 'POST'),
      click('prepare'),
    ]);
    await ui('stage').waitFor();
    await inspectScreen('materials-editor');
    const beforeInterview = () => page.evaluate(() => !window.earlyQuestion &&
      !window.e441.requests && !window.e441.states.some(state => ['listening','speaking'].includes(state)));
    check('Preparation opens before the interview, microphone and first provider request',
      await beforeInterview() && !calls().length);
    step = 'add established business, reference and asset decisions';
    const business = 'Tidewheel Cycles repairs bicycles and sells replacement parts in Lagos.';
    const keep = 'The brass bell above the door is familiar.';
    const change = 'The green cartons are hard to read.';
    const reference = { url:'https://layouts.example.invalid/catalogue',
      admire:'The spacing makes parts easy to compare.', avoid:'Avoid long blocks of grey copy.' };
    await ui('stage').selectOption('established');
    await ui('business').fill(business);
    await ui('keep').fill(keep);
    await ui('change').fill(change);
    await click('add-reference');
    await ui('reference-url-0').fill(reference.url);
    await ui('admire-0').fill(reference.admire);
    await ui('avoid-0').fill(reference.avoid);
    const sharp = require('sharp');
    const logo = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">' +
      '<rect width="64" height="64" fill="ivory"/><g stroke="indigo" stroke-width="4" fill="none">' +
      '<circle cx="17" cy="32" r="12"/><circle cx="47" cy="32" r="12"/></g></svg>')).png().toBuffer();
    const carton = await sharp({create:{width:96,height:64,channels:3,background:'#356658'}}).png().toBuffer();
    const blank = await sharp({create:{width:80,height:80,channels:3,background:'#ededed'}}).png().toBuffer();
    const assets = [
      {kind:'logo',disposition:'keep',note:'Preserve the twin wheel symbol.',buffer:logo},
      {kind:'packaging',disposition:'refine',note:'Give the carton labels more space.',buffer:carton},
      {kind:'photography',disposition:'replace',note:'Replace our old shop photos with workshop portraits.',buffer:blank},
    ];
    for (const [index, asset] of assets.entries()) {
      await click('add-asset');
      await ui('kind-' + index).selectOption(asset.kind);
      await ui('disposition-' + index).selectOption(asset.disposition);
      await ui('note-' + index).fill(asset.note);
      await ui('file-' + index).setInputFiles({name:'tidewheel-private-' + index + '.png',
        mimeType:'image/png',buffer:asset.buffer});
    }
    const [submission] = await Promise.all([
      page.waitForRequest(req => req.url() === origin + sessionPath && req.method() === 'POST'),
      click('save-materials'),
    ]);
    await ui('save-materials').waitFor({state:'hidden'});
    await ui('review-consent-0').waitFor();
    const api = origin + sessionPath;
    // Reuse only this fictional session's authorization for negative probes.
    // The fixed loopback endpoint never redirects, logs or exports the value.
    const headers = {origin,'sec-fetch-site':'same-origin','x-real-ip':'127.0.0.1'};
    const authorization = await submission.headerValue('authorization');
    if (authorization) headers.authorization = authorization;
    const snapshot = async () => {
      const response = await page.request.get(api, {headers,maxRedirects:0});
      assert.equal(response.status(),200);
      const body = await response.text();
      assert.ok(!/tidewheel-private|iVBORw0KGgo|e441-fixture-only/.test(body) && !body.includes(env.IMPRINT_ADMIN_KEY));
      return JSON.parse(body).state;
    };
    const probe = async (revision, granted) => {
      const data = {revision,index:0,...(granted && {reviewConsent:'openrouter-file-v1'})};
      const response = await page.request.post(api + '/review',{headers,data,maxRedirects:0});
      const {error} = await response.json();
      return granted ? response.status() === 409 && error === 'review_attempted'
        : response.status() === 403 && error === 'file_consent_required';
    };
    const saved = await snapshot();
    assert.deepEqual(saved.memory.materials, {
      stage:'established',business,keep,change,references:[reference],assets:[],
      uploads:assets.map(({buffer,...note}) => ({...note,bytes:buffer.length,type:'image/png'})),
    });
    const details = ui('saved-materials');
    const visible = await details.innerText();
    check('Established brand notes, three asset decisions and a reference were saved without inference',
      established.attachments === 3 && !saved.receipts.length && !calls().length &&
      [business,keep,change,reference.admire,reference.avoid,'Keep','Refine','Replace',...assets.map(x=>x.note)].every(value=>visible.includes(value))
      && await details.locator('a').getAttribute('href') === reference.url);
    established.preparedOpening = saved.memory.question;
    check('The pending audience question stays hidden while the founder prepares their materials',
      illustrated(established.preparedOpening) && established.preparedOpening.includes('Who should benefit most from this refresh, ') &&
      saved.memory.focus === 'audience' && await beforeInterview());
    step = 'verify per-file consent, actual visual payload and provisional opening';
    check('File reviews default to off and an unconsented API review is denied before inference',
      !await ui('review-consent-0').isChecked() && !await ui('review-consent-1').isChecked() &&
      await ui('review-file-0').isDisabled() && await ui('review-file-1').isDisabled() &&
      !await ui('review-consent-2').isChecked() && await ui('review-file-2').isDisabled() &&
      await probe(saved.revision,false) && !calls().length);
    await ui('review-consent-0').check();
    await click('review-file-0');
    await ui('observations-0').waitFor();
    const reviewed = await snapshot();
    const logoMarker = 'review-' + createHash('sha256').update(logo).digest('hex');
    const result = reviewed.memory.materials.uploads[0].review;
    check('Only the selected logo reached simulated visual review, byte for byte, with no packaging or website',
      calls().length === 1 && calls()[0] === logoMarker && established.reviews === 1 &&
      reviewed.receipts.length === 1 && reviewed.receipts[0].mode === 'file:0' &&
      reviewed.receipts[0].usage[0].scope === 'openrouter-file-v1' && reviewed.receipts[0].usage[0].index === 0 &&
      !reviewed.memory.materials.uploads[1].review && !await ui('review-consent-1').isChecked());
    const interpretation = await ui('observations-0').innerText();
    established.observations = result.observations;
    check('The founder can review provisional observations before answering and cannot repeat the same file request',
      result.observations[0] === 'Two indigo rings sit side by side on a pale background.' &&
      interpretation.includes(result.observations[0]) && /provisional|to confirm/i.test(interpretation) &&
      !interpretation.includes(result.question) && await beforeInterview() &&
      result.question.includes('paired rings') && await probe(reviewed.revision,true) && calls().length === 1);
    step = 'separate opt-in for an unreadable image';
    await ui('review-consent-2').check();
    await click('review-file-2');
    await ui('review-failed-2').waitFor();
    const prepared = await snapshot();
    const failed = prepared.memory.materials.uploads[2];
    const blankMarker = 'review-' + createHash('sha256').update(blank).digest('hex');
    assert.deepEqual(calls(),[logoMarker,blankMarker]);
    check('Unreadable photography retains the founder’s replacement decision and note without inventing observations',
      established.unreadable === 1 && established.reviews === 2 && prepared.receipts[1].mode === 'file:2' &&
      prepared.receipts[1].outcome === 'asset_unreadable' && failed.reviewFailed && !failed.review &&
      failed.disposition === 'replace' && failed.note === assets[2].note &&
      (await details.innerText()).includes(failed.note) && !await ui('observations-2').count() && await beforeInterview());
    step = 'recover established materials and review';
    await page.reload({waitUntil:'domcontentloaded'});
    await open();
    await ui('observations-0').waitFor();
    const recovered = await snapshot();
    assert.deepEqual(recovered.memory.materials, prepared.memory.materials);
    assert.deepEqual(recovered.receipts, prepared.receipts);
    check('Preparing files and restoring a reviewed session consumes no interview time',
      preparation.postDataJSON().action === 'consent' && preparation.postDataJSON().prepare === true &&
      [saved,reviewed,prepared,recovered].every(s => s.expiresAt === null && s.hardEndsAt === null));
    await ui('start-conversation').waitFor();
    check('Reload restored preparation with all three decisions and no automatic retry, question or microphone',
      recovered.revision === prepared.revision && calls().length === 2 && await beforeInterview() &&
      await ui('review-failed-2').isVisible() && !await ui('review-consent-1').isChecked());
    await page.evaluate(() => window.scrollTo(0,0));
    await screenshot('preparation', true);
    const startTime = Date.now();
    const [begin] = await Promise.all([
      page.waitForRequest(req => req.url() === api && req.method() === 'POST'),
      click('start-conversation'),
    ]);
    established.question = await currentPrompt();
    const started = await snapshot();
    const expires = Date.parse(started.expiresAt);
    const extension = Date.parse(started.hardEndsAt) - expires;
    established.timing = { observedStartMs:startTime, expiresAt:started.expiresAt, hardEndsAt:started.hardEndsAt };
    check('Starting opens a five-minute interview with at most two extra minutes for missing core information',
      begin.postDataJSON().action === 'begin' && begin.postDataJSON().revision === recovered.revision &&
      expires >= startTime + 299000 && expires <= Date.now() + 301000 && extension > 0 && extension <= 120000 &&
      started.memory.coverage.some(row => row.field === 'audience' && row.status === 'missing'));
    check('The explicit start reveals the approved logo question with no review of the packaging or microphone activity',
      established.question.includes(result.question.slice(0,-1)+", ") && calls().length === 2 && await noCapture() &&
      !await ui('review-consent-1').isVisible());
    await page.evaluate(() => window.scrollTo(0,0));
    await screenshot('established', true);
    step = 'continue from visual question and finish with grounded strategy';
    established.answer = 'Our paired rings let bicycle commuters recognise our replacement parts before work.';
    await click('mode-write');
    await ui('answer').fill(established.answer);
    await click('send');
    await persisted(established.answer);
    established.followUp = await currentPrompt();
    check('The original review prompt and customer follow-up both show an example',
      illustrated(established.question) && illustrated(established.followUp) &&
      established.followUp.startsWith('What still slows these commuters down when choosing parts before work, '));
    await click('review');
    await click('finish');
    await click('show-dna');
    await ui('dna').waitFor();
    await inspectScreen('established-dna');
    const final = await snapshot();
    const {dna:brief,turns} = final.memory;
    assert.deepEqual(calls(),[logoMarker,blankMarker,'notes-answer','notes-finish']);
    established.receipts = final.receipts.map(({mode,outcome,usage}) => ({mode,outcome,
      usage:usage.map(({provider,model,inputTokens,outputTokens,latencyMs,costUSD}) =>
        ({provider,model,inputTokens,outputTokens,latencyMs,costUSD})),
    }));
    check('Both supervisor requests contained only approved descriptions and provisional text, without URLs, filenames or binaries',
      established.receipts.length === 4 && established.receipts.every(item =>
        item.outcome === (item.mode === 'file:2' ? 'asset_unreadable' : 'complete') &&
        item.usage.length === 1 && item.usage[0].model === 'openai/gpt-6.2-sol' && item.usage[0].inputTokens > 0) &&
      turns.length === 1 && turns[0].question === established.question && turns[0].answer === established.answer);
    const [mark,packaging,photo] = brief.assetDecisions;
    check('Brand DNA separates the provisional logo, unreviewed packaging and failed photography review',
      mark.kind === 'logo' && mark.disposition === 'keep' && mark.reviewStatus === 'provisional' &&
      packaging.kind === 'packaging' && packaging.disposition === 'refine' && packaging.reviewStatus === 'not_reviewed' &&
      photo.kind === 'photography' && photo.disposition === 'replace' && photo.reviewStatus === 'failed' &&
      photo.note === assets[2].note && (await details.innerText()).includes(photo.action) &&
      !JSON.stringify(brief).includes('layouts.example.invalid') &&
      (await details.innerText()).includes(mark.action) && (await details.innerText()).includes(packaging.action));
    established.assetDecisions = brief.assetDecisions;
    established.proposals = brief.proposals;
    check('The draft cites the founder’s answer and keeps the unverified observation out of confirmed facts',
      !brief.approved && brief.proposals.length > 0 && brief.proposals.every(p=>p.evidence.length &&
        p.evidence.every(e=>e.quote && established.answer.includes(e.quote))) &&
      brief.facts.every(f=>f.evidence.every(e=>e.quote && established.answer.includes(e.quote))) &&
      (await ui('dna').innerText()).includes('clearer carton labels'));
    step = 'optional questions after finishing with gaps';
    const beforeNotes = markers();
    const fields=ui('topup-answer');
    await ui('topup').waitFor();
    const gaps=final.topUp;
    const inputs=await fields.evaluateAll(items=>items.map(el=>({
      field:el.dataset.field, limit:el.maxLength, required:el.required, value:el.value,
      question:el.labels[0].querySelector('span').textContent, example:el.labels[0].querySelector('small')?.textContent,
    })));
    check('An early finish offers at most seven distinct, unanswered topics with examples and no required fields',
      final.memory.done && gaps.length>0 && gaps.length<=7 && gaps.length===inputs.length &&
      new Set(gaps.map(g=>g.field)).size===gaps.length && await ui('save-topup').isDisabled() &&
      gaps.every(({field,question},i)=>{
        const control=inputs[i];
        return final.memory.coverage.some(c=>c.field===field && c.status==='missing') &&
          illustrated(question) && !turns.some(t=>t.question===question) &&
          control.field===field && control.limit===480 && !control.required && !control.value &&
          control.question.endsWith('?') && /“[^”]+”/.test(control.example);
      }));
    established.extraQuestion=gaps.find(q=>q.field==='need').question;
    await screenshot('optional-questions',true);
    await click('skip-topup');
    await ui('reopen-topup').waitFor();
    check('Leaving the draft as is is reversible without a write',
      !await ui('topup').count() && (await snapshot()).revision===final.revision && await ui('download-transcript').isEnabled());
    await click('reopen-topup');
    const note=ui('topup').locator('textarea[data-field="need"]');
    await note.fill(additional);
    const [savedNote]=await Promise.all([
      page.waitForResponse(r=>r.url()===api && r.request().method()==='POST' && r.request().postDataJSON().action==='topup'),
      click('save-topup'),
    ]);
    assert.equal(savedNote.status(),200);
    const submittedNote=savedNote.request().postDataJSON();
    assert.deepEqual(submittedNote.answers,[{field:'need',answer:additional}]);
    assert.equal(submittedNote.revision,final.revision);
    await ui('topup-saved').waitFor();
    await page.reload({waitUntil:'domcontentloaded'});
    await ui('topup-saved').waitFor();
    const annotated=await snapshot();
    check('One typed answer survives refresh and missing fields stay editable without reopening the interview',
      annotated.topUpSaved && annotated.topUp.length>0 && await ui('topup').count()===1 &&
      annotated.memory.done && !await ui('question').count() && !await ui('mic').count() &&
      (await ui('topup-notes').textContent()).includes(additional) &&
      (await ui('transcript').textContent()).includes(established.answer));
    assert.deepEqual(annotated.memory.topUp,[{field:'need',question:established.extraQuestion,answer:additional,reviewed:true}]);
    for (const key of ['turns','dna','coverage','usage']) assert.deepEqual(annotated.memory[key],final.memory[key]);
    assert.deepEqual(annotated.receipts,final.receipts);
    const repeat=await page.request.post(api,{headers,data:{...submittedNote,revision:annotated.revision},maxRedirects:0});
    check('A saved note cannot be submitted twice or cause a new inference',
      repeat.status()===400 && (await repeat.json()).error==='invalid_topup' &&
      (await snapshot()).revision===annotated.revision && markers()===beforeNotes);
    const [annotatedFile]=await Promise.all([page.waitForEvent('download'),click('download-transcript')]);
    const annotatedText=readFileSync(await annotatedFile.path(),'utf8');
    check('The participant transcript keeps the original answer and marks the extra answer for review',
      annotatedText.includes('Additional answers for consultant review') && annotatedText.includes(established.extraQuestion) &&
      annotatedText.split(established.answer).length===2 && annotatedText.split(additional).length===2 &&
      annotatedText.indexOf(established.answer)<annotatedText.indexOf(additional) && markers()===beforeNotes);
    await annotatedFile.delete();
    check('No external requests, site navigation, microphone activity or browser errors in the established session',
      !established.errors && !established.outbound && third.pages().length === 1 &&
      new URL(page.url()).origin === origin && await noCapture());
    await third.close();

    step = 'one complete answer without a filler question or manual finish';
    const rich = report.rich = {errors:0};
    const fourth = await browser.newContext({serviceWorkers:'block',extraHTTPHeaders:{'x-real-ip':'127.0.0.1'}});
    await fourth.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      ++rich.errors;
      return route.abort();
    });
    await fourth.routeWebSocket('**/*', socket => { ++rich.errors; return socket.close(); });
    await fourth.addInitScript(observeMedia);
    page = await fourth.newPage();
    page.setDefaultTimeout(15000);
    const richReplies = [];
    await page.exposeFunction('observeAva', (path,action,body) => {
      try { richReplies.push(readReply(body,path,action)); }
      catch { ++rich.errors; }
    });
    page.on('pageerror', () => { ++rich.errors; });
    page.on('response', response => {
      if (new URL(response.url()).pathname.startsWith('/api/') && !response.ok()) ++rich.errors;
    });
    await page.goto(richURL, {waitUntil:'domcontentloaded'});
    await freshIntake();
    await click('start');
    await ui('semantic-consent').check();
    const consentTime = Date.now();
    await click('save-consent');
    rich.question = await currentPrompt();
    rich.answer = 'Harbour Oats is our breakfast stall in Bristol. We make oat bowls for ferry commuters who miss breakfast before early sailings. A separate fruit pot keeps the oats warm. Each bowl costs four pounds. Customers order at the pier kiosk. Our voice is warm and uncomplicated, like breakfast at home. ' +
      'I worked in a port cafe. I started after seeing drivers leave hungry. The alternative is a vending machine. We serve only this quay. Fresh food matters more than speed. Customers should feel cared for. Our long-term goal is a stall at every local pier. We are keeping the name Harbour Oats.';
    await click('mode-write');
    await ui('answer').fill(rich.answer);
    const richBefore = markers().length;
    await click('send');
    await ui('closing').waitFor();
    check('A clear typed interview skips the spelling check', !await ui('name-check').count() && !await ui('names-saved').count());
    await screenshot('rich');
    await click('show-dna');
    await ui('dna').waitFor();
    const direct = richReplies.find(row => row.action === 'consent')?.state;
    const complete = richReplies.find(row => row.action === 'answer')?.state;
    check('Keeping Harbour Oats explicitly closes both naming entry points',
      complete.memory.coverage.some(c=>c.field==='naming'&&c.evidence.some(e=>e.quote.includes('keeping the name Harbour Oats'))) &&
      !await ui('open-naming').count() && !await ui('request-naming').count() && !await page.getByTestId('naming-studio').count());
    check('A fully covered interview has no additional form or prompts',
      !complete.topUp?.length && !await ui('topup').count() && !await ui('reopen-topup').count());
    check('With the important gaps closed, no extension remains and the original deadline is unchanged',
      complete.expiresAt === direct.expiresAt && complete.hardEndsAt === complete.expiresAt);
    check('A single rich answer can address every relevant area, including the decision to keep the name',
      Date.parse(direct.expiresAt) >= consentTime + 299000 && Date.parse(direct.expiresAt) <= Date.now() + 301000 &&
      illustrated(rich.question) && complete.memory.done && complete.memory.turns.length === 1 &&
      complete.memory.turns[0].answer === rich.answer && complete.memory.coverage.length===22 &&
      complete.memory.coverage.every(r=>r.area>15 ? r.status==='not_applicable' :
        r.evidence.some(e=>e.turn===1 && rich.answer.includes(e.quote))) &&
      complete.memory.dna.approved === false && complete.memory.dna.facts.length >= 9 &&
      complete.memory.dna.proposals.some(p => p.fields.includes('personality') &&
        p.evidence.some(e => e.quote === 'Our voice is warm and uncomplicated, like breakfast at home.')) &&
      complete.memory.dna.proposals.every(p =>
        p.evidence.length && p.evidence.every(e => e.turn === 1 && rich.answer.includes(e.quote))));
    check('The supervisor suppressed the simulated filler question without an extra summary call or microphone request',
      !rich.errors && await noCapture() && !await ui('question').count() &&
      !(await ui('consultation').innerText()).includes('What about your values?') &&
      !richReplies.some(row => row.action === 'finish') && complete.receipts.length === 1 &&
      complete.receipts[0].mode === 'write' && complete.receipts[0].outcome === 'complete' &&
      markers().slice(richBefore) === 'rich-answer\n');
    rich.assessment = complete.memory.turns[0].assessment;
    rich.proposals = complete.memory.dna.proposals;
    check('Inspected consultation screens omit internal labels and the superseded twenty-minute estimate',
      publicScreens.length >= 12);
    await fourth.close();
    // Isolated CI interview. Retain all navigation and unrelated speech in the
    // transcript without treating them as brand evidence or retrying the model.
    step='start a new business that needs a name';
    const detour=await browser.newContext({serviceWorkers:'block',extraHTTPHeaders:{'x-real-ip':'127.0.0.9'}});
    let unexpected=0;
    await detour.route('**/*',route=>{
      if (new URL(route.request().url()).origin===origin) return route.continue();
      unexpected++;
      return route.abort();
    });
    await detour.routeWebSocket('**/*',socket=>{ unexpected++; return socket.close(); });
    await detour.addInitScript(observeMedia);
    page=await detour.newPage();
    page.setDefaultTimeout(15000);
    await page.exposeFunction('observeAva',()=>{});
    page.on('pageerror',()=>unexpected++);
    await page.goto(detourURL,{waitUntil:'domcontentloaded'});
    await freshIntake();
    await click('start');
    const scratch=ui('starting-from-scratch');
    await scratch.waitFor();
    const beforeNav=markers().length;
    check('Starting from scratch is optional and starts off', !await scratch.isChecked());
    await scratch.check();
    check('Choosing help with naming grants no permissions',
      await scratch.isChecked() && !await ui('semantic-consent').isChecked() &&
      await ui('save-consent').isDisabled() && await noCapture());
    await ui('semantic-consent').check();
    const [scratchGrant]=await Promise.all([
      page.waitForResponse(r=>r.url()===origin+sessionPath && r.request().method()==='POST' &&
        r.request().postDataJSON().action==='consent'),click('save-consent')]);
    assert.equal(scratchGrant.status(),200);
    const {state:scratchStart}=await scratchGrant.json();
    check('The initial consent saves the naming preference without generating evidence or a model call',
      scratchGrant.request().postDataJSON().startingFromScratch===true &&
      scratchStart.semantic && !scratchStart.audio && scratchStart.memory.startingFromScratch===true &&
      !scratchStart.memory.turns.length && !scratchStart.receipts.length &&
      scratchStart.memory.coverage.every(c=>!c.evidence.length) && markers().length===beforeNav);
    step='rephrase, change topic and recover after an unrelated answer';
    const original=await currentPrompt();
    const submit=async answer=>{
      if(!await ui('answer').isVisible()) await click('mode-write');
      await ui('answer').fill(answer);
      const [response]=await Promise.all([
        page.waitForResponse(r=>r.url()===origin+sessionPath && r.request().method()==='POST' &&
          r.request().postDataJSON().action==='answer'),click('send')]);
      assert.equal(response.status(),200);
      const {state}=await response.json();
      assert.equal(state.memory.startingFromScratch,true);
      await persisted(answer);
      assert.equal(await currentPrompt(),state.memory.question);
      return state;
    };
    const simpler=await submit('Can you rephrase the question?');
    const changed=await submit('I don’t understand.');
    check('Ava simplifies the question once and moves on when the founder still needs help',
      simpler.memory.question!==original && simpler.memory.focus==='brand' &&
      [original,simpler.memory.question,changed.memory.question].every(illustrated) &&
      simpler.memory.question.startsWith('What does your business do, ') && changed.memory.focus==='offer' &&
      changed.memory.question!==simpler.memory.question && changed.receipts.length===2 &&
      changed.receipts.every(r=>r.outcome==='complete' && r.usage.length===0) && markers().length===beforeNav);
    const tangent=await submit('The football match starts at six.');
    check('An unrelated answer stays in the transcript without changing evidence or ending discovery',
      !tangent.memory.done && tangent.memory.focus!==changed.memory.focus &&
      tangent.memory.turns.length===3 && tangent.memory.turns.every(t=>!t.assessment.length) &&
      tangent.memory.coverage.every(row=>!row.evidence.length) && tangent.memory.question.endsWith('?'));
    const recoveredAnswer=await submit('Our first customers are ferry commuters in Bristol.');
    const recoveredAudience=recoveredAnswer.memory.coverage.find(row=>row.field==='audience');
    check('Ava keeps the next supported customer detail and asks one useful follow-up',
      !recoveredAnswer.memory.done && recoveredAnswer.memory.turns.length===4 &&
      recoveredAnswer.receipts.length===4 && recoveredAnswer.receipts.every(r=>r.outcome==='complete') &&
      recoveredAudience.status==='confirmed' && recoveredAudience.evidence.length===1 &&
      recoveredAudience.evidence[0].quote==='ferry commuters in Bristol' && recoveredAudience.evidence[0].turn===4 &&
      recoveredAnswer.memory.question!==tangent.memory.question && !unexpected && await noCapture() &&
      markers().slice(beforeNav)==='detour\nreturned\n');
    step='restore the naming preference and original conversation';
    const [scratchReload]=await Promise.all([
      page.waitForResponse(r=>r.url()===origin+sessionPath && r.request().method()==='GET'),
      page.reload({waitUntil:'domcontentloaded'})]);
    assert.equal(scratchReload.status(),200);
    const {state:scratchResume}=await scratchReload.json();
    await persisted(recoveredAnswer.memory.turns[3].answer);
    assert.deepEqual(scratchResume.memory,recoveredAnswer.memory);
    assert.deepEqual(scratchResume.receipts,recoveredAnswer.receipts);
    check('The selected naming path survives four answers and reload without new calls or lost evidence',
      scratchResume.memory.startingFromScratch===true && scratchResume.revision===recoveredAnswer.revision &&
      scratchResume.expiresAt===scratchStart.expiresAt && await currentPrompt()===recoveredAnswer.memory.question &&
      !unexpected && await noCapture() && markers().slice(beforeNav)==='detour\nreturned\n');
    step='finish a fictional bakery and launch naming from the original interview';
    await submit('We run a bakery by the ferry pier. We sell fresh bread each morning.');
    await click('review');
    await click('finish');
    await ui('closing').waitFor();
    const beforeNames=markers().length;
    const names=id=>page.getByTestId('naming-'+id);
    const namingURL=origin+sessionPath+'/naming';
    const namePost=action=>page.waitForResponse(res=>res.url()===namingURL &&
      res.request().method()==='POST' && res.request().postDataJSON()?.action===action);
    const launch=async()=> {
      const [res]=await Promise.all([page.waitForResponse(r=>r.url()===namingURL&&r.request().method()==='GET'),click('open-naming')]);
      assert.equal(res.status(),200);
      return await res.json();
    };
    step='read the post-discovery naming brief';
    const named=await launch();
    await names('mode-open').click();
    check('Only selected Refined DNA appears in an opt-in, post-interview naming brief',
      named.evidence.some(e=>e.includes('bakery'))&&!named.evidence.some(e=>e.includes('football match'))&&
      !await names('consent').isChecked()&&await names('start').isDisabled()&&markers().length===beforeNames);
    check('The naming brief stays inside the discovery chrome on desktop and mobile',
      await ui('header').isVisible() && await ui('privacy').isVisible() && await ui('exit').isVisible() &&
      await names('studio').evaluate(node => node.tagName === 'SECTION' && !node.closest('dialog')));
    await page.setViewportSize({width:1366,height:820});
    check('Desktop naming brief stays within the viewport',
      await names('studio').evaluate(node => node.scrollWidth <= node.clientWidth + 2));
    await page.setViewportSize({width:390,height:844});
    check('Mobile naming brief stays within the viewport',
      await names('studio').evaluate(node => node.scrollWidth <= node.clientWidth + 2) &&
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
    await page.screenshot({path:'evidence/naming-brief-mobile.png'});
    await page.setViewportSize({width:1366,height:820});
    await page.screenshot({path:'evidence/naming-brief-desktop.png'});
    step='fill missing naming fields from the saved interview without a provider call';
    await names('businessModel').fill('Keep this business model');
    await names('approval').check();
    await names('consent').check();
    check('Fill with AI leaves an existing client answer unchanged',
      await names('fill-businessModel').isDisabled() && await names('businessModel').inputValue() === 'Keep this business model');
    await names('businessModel').fill('');
    const beforeFill=markers().length;
    await names('fill-all').click();
    check('Fill all missing fields uses selected Brand DNA and clears both research approvals',
      /bakery/i.test(await names('businessModel').inputValue()) && /bakery/i.test(await names('subcategory').inputValue()) &&
      !await names('approval').isChecked() && !await names('consent').isChecked() &&
      markers().length===beforeFill && markers().length===beforeNames);
    await names('undo-fill').click();
    check('Undo restores the brief after Fill all missing fields',
      await names('businessModel').inputValue() === '' && !await names('approval').isChecked());
    const businessIndex=named.fields.findIndex(field=>field==='brand'||field==='offer');
    if (businessIndex>=0) {
      const boxes=page.getByTestId('naming-evidence').locator('input[type=checkbox]');
      for (let i=0;i<named.fields.length;i++) if (named.fields[i]==='brand'||named.fields[i]==='offer') {
        if (await boxes.nth(i).isChecked()) await boxes.nth(i).uncheck();
      }
      await names('businessModel').fill('');
      check('Deselected business evidence is not used by Fill with AI',
        await names('fill-businessModel').isDisabled());
      check('Fill with AI does not invent a business model after that evidence is removed',
        await names('businessModel').inputValue() === '' && markers().length===beforeNames);
      for (let i=0;i<named.fields.length;i++) if ((named.fields[i]==='brand'||named.fields[i]==='offer') && !await boxes.nth(i).isChecked())
        await boxes.nth(i).check();
    }
    step='check the naming scope, language, DNA approval and public search consent';
    const fillScope=async()=>{
      for(const [field,text] of Object.entries({subcategory:'Bakery',market:'Bristol',
        businessModel:'Walk up sales at a pier kiosk',price:'Budget',job:'Quick breakfast'}))
        await names(field).fill(text);
      for(const [field,text] of Object.entries({audience:'Ferry commuters',
        channels:'Tickets and orders at the pier kiosk',character:'Warm and friendly'}))
        if(await names(field).isVisible())await names(field).fill(text);
    };
    await names('mode-cultural').click();
    await fillScope();
    await names('approval').check();
    await names('consent').check();
    check('Cultural naming needs an explicit language',await names('start').isDisabled());
    await names('language').fill('Yorùbá');
    check('A language edit clears both approvals',
      !await names('approval').isChecked()&&!await names('consent').isChecked());
    await names('mode-open').click();
    await fillScope();
    await names('approval').check();
    check('Approving the brief alone cannot start public research',
      !await names('consent').isChecked()&&await names('start').isDisabled());
    await names('consent').check();
    check('No provider is contacted before explicit start',
      await names('start').isEnabled()&&markers().length===beforeNames);
    step='generate fictional collections through the real engine and simulated providers';
    const seenNames=[];
    page.on('response',r=>{if(r.url()===namingURL)seenNames.push(r.status())});
    await page.setViewportSize({width:390,height:844});
    await page.emulateMedia({reducedMotion:'no-preference'});
    const [namingStart]=await Promise.all([namePost('start'),names('start').click()]);
    const postedNaming=namingStart.request().postDataJSON();
    assert.ok(namingStart.ok()&&postedNaming.approval===true&&postedNaming.consent===true&&postedNaming.mode==='open'&&!postedNaming.language);
    step='open the screened bakery collection';
    await watchNamingReveal(page,390);
    const expectedCalls='naming-search\n'.repeat(4)+'naming-generator\n'+'naming-search\n'.repeat(48)+
      'naming-director\nnaming-writer\nnaming-writer\n';
    check('Market and cross-industry study, candidate screening, blind review and two story batches run in order',
      markers().slice(beforeNames)===expectedCalls);
    check('Review begins with the bakery scenario and a collection of five',
      (await names('review').innerText()).includes('the bag?')&&
      await page.locator('[data-testid^="naming-idea-"]').count()===5);
    step='resume the synthetic bakery from its saved in-progress response at desktop width';
    await names('close').click();
    await names('studio').waitFor({state:'detached'});
    await page.setViewportSize({width:1366,height:820});
    const progress=await namingStart.json();
    assert.ok(progress.progress && !progress.rounds.open);
    // Only replay the first read. The next normal poll must resolve the
    // actual completed round in the disposable database, without a restart.
    await page.route(namingURL,route=>{
      assert.equal(route.request().method(),'GET');
      return route.fulfill({status:200,json:progress});
    },{times:1});
    await launch();
    await watchNamingReveal(page,1366);
    check('Restoring a pending round preserves the original provider count',markers().slice(beforeNames)===expectedCalls);
    await page.screenshot({path:'evidence/naming-reveal-desktop.png'});
    const reviewChange=async button=>{
      const [response]=await Promise.all([namePost('review'),button.click()]);
      assert.equal(response.status(),200);
      return (await response.json()).rounds.open;
    };
    step='switch collections and pass on one name with a reason';
    const collectionButton=label=>names('review').locator('button[aria-label="'+label+' collection"]');
    await collectionButton('Next').click();
    await names('idea-5').getByRole('button').first().click();
    const declineReason='Too close to the name of the pier.';
    await names('reason-5').fill(declineReason);
    const declined=await reviewChange(names('reject-5'));
    await names('idea-5').waitFor({state:'detached'});
    check('A pass records the reason and hides the name without generating more',
      declined.rejected.includes(5)&&declined.reasons[5]===declineReason&&
      await page.locator('[data-testid^="naming-idea-"]').count()===4&&markers().slice(beforeNames)===expectedCalls);
    await collectionButton('Previous').click();
    step='responsive review, rating, shortlist and one finalist';
    await names('idea-0').getByRole('button').first().click();
    await names('choose-0').waitFor();
    step='read the independent critique and open the preliminary screening details';
    const critic=names('critic-0');
    await critic.waitFor();
    await critic.locator('summary').click();
    const rubric=await critic.innerText();
    check('The card shows all five independent tests, a first impression and the tradeoff',
      ['9.2','No-explanation test','Everyday conversation','Competitive environment','Brand application',
        'Creative extensibility','A quick breakfast on the go.','Check spelling with commuters.']
        .every(label=>rubric.includes(label)));
    const screening=names('screening-0');
    await screening.locator('summary').click();
    const screeningText=await screening.innerText();
    check('Preliminary screening shows the source, local meaning check and all four unknown registry results',
      /preliminary/i.test(screeningText)&&/local meaning/i.test(screeningText)&&
      ['com','ng','com.ng','co'].every(suffix=>screeningText.includes('quaycrumb.'+suffix+' · Unknown'))&&
      await screening.locator('a[href="https://example.com/Fleet-Almanac"]').count()===1);
    step='check an expanded review across screen sizes';
    for (const width of [320,375,390,430,768,1024,1366,1440,1920]) {
      await page.setViewportSize({width,height:820});
      check('Expanded naming cards stay within '+width+'px',
        await names('studio').evaluate(d=>d.scrollWidth<=d.clientWidth+2 && d.getBoundingClientRect().width<=innerWidth+2));
    }
    await page.setViewportSize({width:390,height:844});
    await page.screenshot({path:'evidence/naming-mobile.png'});
    step='save a name without applying a default rating';
    const [namesSaved]=await Promise.all([namePost('review'),names('save-0').click()]);
    const savedView=await namesSaved.json();
    assert.equal(namesSaved.status(),200);
    assert.deepEqual(savedView.rounds.open.saved,[0]);
    assert.deepEqual(savedView.rounds.open.ratings,{});
    const firstIdea=savedView.rounds.open.ideas[0];
    assert.deepEqual(firstIdea.critic.scores,[10,9,9,9,9]);
    assert.equal(firstIdea.critic.mean,9.2);
    check('Client review omits Studio billing and keeps the director score separate from founder ratings',
      !savedView.costs&&!await names('costs').count()&&firstIdea.name==='Quay Crumb');
    step='save a rating and feedback, then clear the rating without losing the reason';
    const namingFeedback='Easy to ask for before the ferry leaves.';
    const ratingButton=label=>names('idea-0').getByRole('button',{name:label,exact:true});
    const rated=await reviewChange(ratingButton('9 out of 10'));
    assert.deepEqual(rated.ratings,{0:9});
    await names('reason-0').fill(namingFeedback);
    const commented=await reviewChange(names('comment-0'));
    assert.equal(commented.reasons[0],namingFeedback);
    const cleared=await reviewChange(ratingButton('Clear'));
    check('Clearing a rating preserves the shortlist and feedback',
      Object.keys(cleared.ratings).length===0&&cleared.saved[0]===0&&cleared.reasons[0]===namingFeedback);
    step='choose and confirm the bakery name';
    await names('choose-0').click();
    const [chosen]=await Promise.all([namePost('confirm'),names('confirm').click()]);
    await names('complete').waitFor();
    const doneCopy=await names('complete').innerText();
    check('Congratulations report the confirmed name and only future stages are marked coming soon',
      chosen.status()===200&&doneCopy.includes('Congratulations')&&doneCopy.includes('Quay Crumb')&&
      ['Logo','Typography','Colour'].every(t=>doneCopy.includes(t))&&(doneCopy.match(/coming soon/ig)||[]).length===3);
    await page.screenshot({path:'evidence/naming-finalist.png'});
    await names('close').click();
    step='reload a confirmed finalist without regenerating names';
    await page.reload({waitUntil:'domcontentloaded'});
    const restoredNames=await launch();
    await names('complete').waitFor();
    const reopenedRound=restoredNames.rounds.open;
    check('Only the ten surviving names return with the confirmed finalist, without new calls',
      restoredNames.finalist?.index===0&&reopenedRound.ideas.length===10&&
      reopenedRound.ideas.every(i=>!['Gate Seven','Sleepy Sun','Undated'].includes(i.name))&&
      restoredNames.finalist.mode==='open'&&markers().slice(beforeNames)===expectedCalls);
    check('The cleared rating and feedback survive reload',
      Object.keys(reopenedRound.ratings).length===0&&reopenedRound.reasons[0]===namingFeedback);
    await names('reopen').click();
    await names('review').waitFor();
    check('Reopen preserves the shortlist and first conversation',await names('save-0').getAttribute('aria-pressed')==='true'&&
      seenNames.every(status=>status===200||status===202)&&!unexpected&&await noCapture());
    await collectionButton('Next').click();
    await names('idea-6').waitFor();
    check('Names passed on stay hidden after reloading and reopening',
      !await names('idea-5').count()&&reopenedRound.reasons[5]===declineReason&&markers().slice(beforeNames)===expectedCalls);
    await names('close').click();
    await persisted('Our first customers are ferry commuters in Bristol.');
    await detour.close();
    // The admin can now inspect the completed bakery round in a fresh context.
    await checkAdmin(browser,rich,established,assets,reference);
    report.passed = true;
  } catch (error) {
    // Never include exception text, request headers, invitation URL or the browser trace.
    report.failure = { step, type: error.name, source: error.stack?.match(/browser\.cjs:\d+:\d+/)?.[0] };
    if (page && !page.isClosed()) {
      report.diagnostic = await page.evaluate(() => ({
        controls: [...document.querySelectorAll('[data-testid^="ava-"],[data-testid^="naming-"]')].map(el => el.dataset.testid)
          .filter(value => /^(?:ava|naming)-[a-z0-9-]+$/.test(value)), states: window.e441?.states, tracks: window.e441?.trackStates(),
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
