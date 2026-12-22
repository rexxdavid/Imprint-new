'use strict';

// CI-only contract checks against the actual Next API and disposable Postgres.
// Only seed unrelated assessment rows or advance limits on this run's sessions.
const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { setTimeout: wait } = require('node:timers/promises');
const { Client } = require('pg');
const env = process.env;
const database = 'postgresql://ava:synthetic@127.0.0.1:5432/ava_qa';
const fixture = 'e441-fixture-only';
assert.ok(env.GITHUB_ACTIONS === 'true' && env.IMPRINT_ACCEPTANCE_SYNTHETIC === '1' &&
  env.IMPRINT_AVA_QA === '1' && env.IMPRINT_ADMIN_KEY &&
  env.IMPRINT_OPENROUTER_API_KEY === fixture &&
  env.DATABASE_URL === database && env.DATABASE_URL_UNPOOLED === database &&
  !env.IMPRINT_DATABASE_URL && !env.IMPRINT_DATABASE_URL_UNPOOLED, 'Disposable E441 fixture required');

const db = new Client({ connectionString: database, ssl: false, connectionTimeoutMillis: 5000 });
const origin = 'http://127.0.0.1:3000';
const current = '/api/sessions/current';
const ava = current + '/ava';
const speech = 'Morrow Skin is a pre-launch skincare brand in Lagos.';
const assessmentMarker = 'E450-assessment-' + randomUUID();
const report = {
  scope: 'E441 disposable CI, real HTTP and database, synthetic providers only',
  sessions: 0, statuses: {}, batches: [], checks: [], passed: false,
};
let step = 'initialization';
const check = (label, ok) => { assert.ok(ok, label); report.checks.push(label); };

// Independent of application receipts. Both local provider stubs append one
// marker on invocation, including errors and interrupted requests.
function markers() {
  try {
    return readFileSync('/tmp/e441-provider-calls.log', 'utf8').split('\n').filter(Boolean).length;
  } catch (error) {
    if (error.code === 'ENOENT') return 0;
    throw error;
  }
}
async function batch(label, expected, run) {
  step = label;
  const before = markers();
  await run();
  const observed = markers() - before;
  report.batches.push({ label, expected, observed });
  assert.equal(observed, expected);
}

async function http(path, { token, body, method, headers = {} } = {}) {
  const binary = Buffer.isBuffer(body);
  const response = await fetch(origin + path, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers: {
      origin, 'sec-fetch-site': 'same-origin', 'x-real-ip': '127.0.0.1',
      ...(token && { authorization: 'Bearer ' + token }),
      ...(body !== undefined && { 'content-type': binary ? 'application/octet-stream' : 'application/json' }),
      ...headers,
    },
    body: binary ? body : JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(12000),
  });
  const status = response.status;
  report.statuses[status] = (report.statuses[status] || 0) + 1;
  const raw = await response.text();
  assert.ok(!raw.includes(env.IMPRINT_ADMIN_KEY) && !raw.includes(fixture) && !raw.includes(assessmentMarker));
  if (path.startsWith(ava)) {
    assert.ok(!token || !raw.includes(token));
    assert.ok(response.headers.get('cache-control')?.includes('no-store'));
  }
  return { status, data: JSON.parse(raw), cookie: response.headers.get('set-cookie')?.split(';')[0] };
}
function expect(result, status = 200, error) {
  assert.equal(result.status, status);
  if (error) assert.equal(result.data.error, error);
  return result.data;
}
async function invite() {
  const login = await http('/api/admin/login', { body: { key: env.IMPRINT_ADMIN_KEY } });
  expect(login);
  assert.ok(login.cookie?.startsWith('imprint_admin='));
  const headers = { cookie: login.cookie };
  const links = [];
  const liveCode = 'ava1' + randomUUID().replaceAll('-', '');
  await db.query('insert into links(id,code,label) values($1,$2,$3)',[randomUUID(),liveCode,'E441 fictional consent']);
  try {
    const blocked = await http('/api/sessions', { headers:{'x-real-ip':'192.0.2.151'}, body:{linkCode:liveCode,mode:'write'} });
    assert.equal(blocked.status,409);
    const saved = await db.query('select claimed_at from links where code=$1',[liveCode]);
    assert.equal(saved.rows[0].claimed_at,null);
  } finally {
    await db.query('delete from links where code=$1 and claimed_at is null',[liveCode]);
  }
  try {
    for (const label of ['E441 control only', 'E441 fictional consent', 'E441 fictional concurrency', 'E441 fictional recovery']) {
      const { link } = expect(await http('/api/admin/links', { headers, body: { label } }));
      assert.ok(link.label === label && /^[a-zA-Z0-9]{8}$/.test(link.code));
      links.push(link);
    }
  } finally {
    expect(await http('/api/admin/logout', { headers, body: {} }));
  }
  return links;
}
async function create(link) {
  const name = 'Fictional Morrow Skin';
  const email = 'morrow-' + randomUUID() + '@example.invalid';
  const { token, view } = expect(await http('/api/sessions', {
    body: { name, email, mode: 'write', linkCode: link.code },
  }));
  assert.ok(view.respondentName === name && view.respondentEmail === email && view.linkLabel === link.label &&
    view.phase === 'status' && !view.semanticConsent && /^[a-f0-9]{64}$/.test(token));
  const identity = [view.id, createHash('sha256').update(token).digest('hex'), email, name, link.id, link.label];
  const own = 's.id=$1 and s.resume_token_hash=$2 and s.respondent_email=$3 and s.respondent_name=$4 and l.id=$5 and l.label=$6';
  // Reuse the same group numbers as Ava under a legacy SHA-256 evidence key.
  // A broad read would expose the marker or count an extra receipt. A broad
  // withdrawal update would cancel the decoy and fail the snapshot comparison.
  const key = createHash('sha256').update('assessment:' + view.id).digest('hex');
  const seeded = await db.query(`
    insert into discovery_assessment_groups as g(session_id,evidence_key,group_no,payload)
    select s.id,$7::text,n,jsonb_build_object('memory',$8::text,'usage',$8::text,'outcome','reserved','mode','write')
    from sessions s join links l on l.id=s.link_id cross join generate_series(1,2) as slots(n)
    where ${own} returning group_no,to_jsonb(g) as snapshot`, [...identity, key, assessmentMarker]);
  assert.equal(seeded.rowCount, 2);
  const unchanged = async () => {
    const saved = await db.query(`
      select group_no,to_jsonb(g) as snapshot from discovery_assessment_groups g
      where session_id=$1 and evidence_key=$2 order by group_no`, [view.id, key]);
    assert.deepEqual(saved.rows, seeded.rows.slice().sort((a,b) => a.group_no - b.group_no));
  };
  const audit = async () => {
    await unchanged();
    const result = await db.query(`
      select (a.payload->>'attempts')::int as attempts, (a.payload->>'voice_attempts')::int as voice_attempts,
             (a.payload->>'lease') is null as released, (a.payload->>'consent_revision')::int as consent_revision,
             s.semantic_consent_revision, jsonb_array_length(a.payload->'audit') as audit_events,
             (select count(*)::int from discovery_assessment_groups where session_id=s.id
                and group_no=2 and evidence_key like 'ava:v1:receipt:%') as receipts
      from sessions s join links l on l.id=s.link_id left join discovery_assessment_groups a
        on a.session_id=s.id and a.evidence_key='ava:v1:state' and a.group_no=1
      where ${own}`, identity);
    assert.equal(result.rowCount, 1);
    return result.rows[0];
  };
  const fixtureLimit = async kind => {
    const assignment = {
      audio: "jsonb_build_object('attempts',12,'voice_attempts',12)", text: "jsonb_build_object('attempts',20)",
      expiry: "jsonb_build_object('expires_at',now()-interval '121 seconds')",
      extension: "jsonb_build_object('expires_at',now()-interval '30 seconds')",
    }[kind];
    assert.ok(assignment && link.label.startsWith('E441 fictional '));
    const result = await db.query(`
      update discovery_assessment_groups a set payload=a.payload || ${assignment}
      from sessions s join links l on l.id=s.link_id
      where a.session_id=s.id and a.evidence_key='ava:v1:state' and a.group_no=1
        and (a.payload->>'lease') is null and ${own}`, identity);
    assert.equal(result.rowCount, 1);
  };
  const raw = (body, headers) => http(ava, { token, body, headers });
  const post = async (body, status, error) => expect(await raw(body), status, error).state;
  const consent = (revision, semantic, audio) => post({ action: 'consent', revision, semantic, audio, ...(audio ? { audioScope: 'openrouter-azure-mai-v2' } : {}) });
  const mode = (revision, mode) => post({ action: 'mode', revision, mode });
  const legacy = async consent => {
    const { view } = expect(await http(current + '/semantic-consent', { token, body: { consent } }));
    assert.equal(view.semanticConsent, consent);
  };
  const audio = async (revision, status, error, bytes = 12000, headers = {}) =>
    expect(await http(ava + '/audio', { token, body: Buffer.alloc(bytes), headers: {
      'x-ava-id': randomUUID(), 'x-ava-revision': String(revision), ...headers,
    } }), status, error);
  assert.equal((await audit()).attempts, null);
  ++report.sessions;
  const exported = async () => expect(await http(current + '/export', {token}));
  const legacyWrites = async () => {
    const load = async () => expect(await http(current, { token })).view;
    const before = await load();
    const writes = [
      ['', 'PATCH', { name: 'Fictional Alternate', email: 'alternate@example.invalid', mode: 'voice' }],
      ['/status', 'POST', { status: { startingFromScratch: true }, continue: false }],
      ['/status', 'POST', { status: { startingFromScratch: true }, continue: true }],
      ['/files', 'POST', { kind: 'asset', assetKey: 'logo', filename: 'morrow.png', mime: 'image/png',
        data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=' }],
      ['/answers', 'POST', { questionId: 1, subKey: '', source: 'typed', text: speech, submissionId: randomUUID() }],
    ];
    for (const [suffix, method, body] of writes) {
      expect(await http(current + suffix, { token, method, body }), 409, 'ava_exclusive');
    }
    assert.deepEqual(await load(), before);
    assert.ok(before.avaAvailable && before.phase === 'status' && !before.history.length && !before.files.length);
  };
  const removeDuringWork = async () => {
    // Restrict the destructive check to this invocation's consent fixture.
    // audit() matches all six identity attributes, including the resume hash.
    assert.equal(link.label, 'E441 fictional consent');
    const active = await audit();
    assert.ok(!active.released && active.receipts === 1);
    assert.equal(expect(await http(current, { token, method: 'DELETE' })).ok, true);
  };
  const verifyDeleted = async () => {
    expect(await raw(), 404, 'unavailable');
    expect(await http(current + '/export', { token }), 404);
    const { rows } = await db.query(`
      select (select count(*) from sessions where id=$1)
           + (select count(*) from discovery_assessment_groups where session_id=$1)
           + (select count(*) from answers where session_id=$1)
           + (select count(*) from files where session_id=$1) as remaining`, [view.id]);
    assert.equal(Number(rows[0].remaining), 0);
  };
  return { audit, unchanged, fixtureLimit, exported, raw, post, state: () => post(), consent, mode, legacy, audio,
    legacyWrites, removeDuringWork, verifyDeleted };
}
const answer = (revision, text = speech, id = randomUUID()) => ({ action: 'answer', revision, text, id });
const finish = revision => ({ action: 'finish', revision, text: '', id: randomUUID() });

(async () => {
  mkdirSync('evidence', { recursive: true });
  try {
    await db.connect();
    const [outside, permissions, parallel, failures] = await invite();
    await batch('Authentication, origin and fictional invitation isolation', 0, async () => {
      expect(await http(ava), 401);
      const control = await create(outside);
      expect(await control.raw(), 404, 'unavailable');
      expect(await control.raw({ action: 'consent', semantic: true, audio: true, revision: 0 }), 404, 'unavailable');
      check('No consultation attached to the non-enrolled fictional control', (await control.audit()).attempts === null);
    });
    const gate = await create(permissions);
    await batch('Fresh fictional invitation cannot enter two interview paths', 0, async () => {
      await gate.legacyWrites();
      check('No legacy write can divert the invitation before Ava consent', (await gate.audit()).attempts === null);
    });
    await batch('Separate consent, validation and epoch invalidation', 0, async () => {
      const state = await gate.state();
      assert.ok(!state.semantic && !state.audio && !state.busy && state.revision === 0);
      expect(await gate.raw(answer(0), { 'sec-fetch-site': 'cross-site' }), 403);
      await gate.post(answer(0), 403, 'consent_required');
      await gate.audio(0, 403, 'audio_consent_required');
      for (const audioScope of [undefined, 'old-direct-audio', 'openrouter-realtime-v1']) {
        await gate.post({ action: 'consent', revision: 0, semantic: true, audio: true, audioScope }, 403, 'audio_consent_required');
      }
      check('Prior direct audio consent cannot authorize OpenRouter audio', !(await gate.state()).audio);
      await gate.post({ action: 'consent', revision: 0, semantic: false, audio: true }, 400, 'invalid_consent');
      await gate.post({ action: 'consent', revision: 0, semantic: 'yes', audio: false }, 400, 'invalid_consent');
      await gate.post(answer('0'), 400, 'revision');
      await gate.post(answer(0, 'x'.repeat(1201)), 400, 'invalid_answer');
      await gate.post(answer(0, 'x'.repeat(8300)), 413, 'too_large');
      await gate.post(answer(0, speech, 'bad-id'), 400, 'request_id');
      expect(await gate.raw(answer(0), { 'content-type': 'text/plain' }), 415, 'format');
      const text = await gate.consent(0, true, false);
      await gate.post(finish(text.revision), 400, 'answer_required');
      await gate.post({ action: 'mode', mode: 'voice', revision: text.revision }, 403, 'audio_consent_required');
      await gate.audio(text.revision, 403, 'audio_consent_required');
      await gate.post({ action: 'consent', revision: 0, semantic: true, audio: true, audioScope: 'openrouter-azure-mai-v2' }, 409, 'stale_revision');
      const both = await gate.consent(text.revision, true, true);
      const voice = await gate.mode(both.revision, 'voice');
      await gate.post(answer(voice.revision), 409, 'switch_mode');
      await gate.audio(text.revision, 409, 'stale_revision');
      await gate.audio(voice.revision, 400, 'audio_length', 11998);
      await gate.audio(voice.revision, 400, 'audio_length', 12001);
      await gate.audio(voice.revision, 415, 'format', 12000, { 'content-type': 'audio/webm' });
      await gate.audio(voice.revision, 400, 'revision', 12000, { 'x-ava-revision': '-1' });
      const withdrawn = await gate.consent(voice.revision, true, false);
      check('Withdrawing audio preserves text permission and switches to writing',
        withdrawn.semantic && !withdrawn.audio && withdrawn.mode === 'write');
      await gate.audio(withdrawn.revision, 403, 'audio_consent_required');
      const renewed = await gate.consent(withdrawn.revision, true, true);
      await gate.legacy(false);
      const revoked = await gate.state();
      assert.ok(revoked.revision > renewed.revision && !revoked.semantic && !revoked.audio);
      const grant = revision => ({ action: 'consent', revision, semantic: true, audio: true, audioScope: 'openrouter-azure-mai-v2' });
      await gate.post(grant(renewed.revision), 409, 'stale_revision');
      await gate.legacy(true);
      const stale = await gate.state();
      await gate.post(grant(revoked.revision), 409, 'stale_revision');
      await gate.post(grant(renewed.revision), 409, 'stale_revision');
      check('Both legacy changes invalidate stale grants from previously open screens',
        stale.revision > revoked.revision && (await gate.state()).revision === stale.revision);
      const snapshot = await gate.audit();
      check('Legacy revoke and regrant do not reactivate earlier Ava permissions',
        !stale.semantic && !stale.audio && snapshot.consent_revision !== snapshot.semantic_consent_revision);
      await gate.post(answer(renewed.revision), 403, 'consent_required');
      await gate.audio(renewed.revision, 403, 'audio_consent_required');
      check('Denied submissions consume no attempts or receipts',
        snapshot.attempts === 0 && snapshot.receipts === 0 && snapshot.audit_events === 4);
    });
    await batch('Voice attempt ceiling', 0, async () => {
      const fresh = await gate.state();
      const renewed = await gate.consent(fresh.revision, true, true);
      check('Only a fresh grant restores semantic and audio consent',
        renewed.semantic && renewed.audio && renewed.revision > fresh.revision);
      const voice = await gate.mode(renewed.revision, 'voice');
      await gate.fixtureLimit('audio');
      await gate.audio(voice.revision, 429, 'spend_limit');
      const saved = await gate.audit();
      check('Rejected audio did not open a lease or consume an additional slot',
        saved.released && saved.voice_attempts === 12 && saved.attempts === 12 && saved.receipts === 0);
    });

    const race = await create(parallel);
    const ready = await race.consent(0, true, false);
    const bodies = [answer(ready.revision), answer(ready.revision)];
    let accepted;
    await batch('Concurrent answers', 1, async () => {
      const replies = await Promise.all(bodies.map(body => race.raw(body)));
      const winner = replies.findIndex(reply => reply.status === 200);
      assert.ok(winner !== -1);
      expect(replies[1 - winner], 409, 'busy');
      accepted = bodies[winner];
      const saved = await race.state();
      check('One accepted request, one saved turn and one completed receipt',
        saved.memory.turns.length === 1 && saved.memory.turns[0].answer === speech &&
        saved.receipts.length === 1 && saved.receipts[0].outcome === 'complete' && !saved.busy);
    });
    await batch('Legacy profile, status, asset and answer isolation', 0, async () => {
      const before = await race.state();
      await race.legacyWrites();
      const restored = await race.state();
      assert.deepEqual(restored, before);
      const { record, text } = await race.exported();
      assert.deepEqual(record.ava_consultation.memory, restored.memory);
      assert.deepEqual(record.ava_consultation.receipts, restored.receipts);
      check('Blocked legacy writes preserve the original session, exact Ava evidence and active export',
        text.includes(speech) && !restored.memory.done && restored.memory.turns.length === 1);
    });
    await batch('Stale revision, duplicate request and summary reservation', 0, async () => {
      const { revision } = await race.state();
      await race.post(accepted, 409, 'stale_revision');
      await race.post({ ...accepted, revision }, 409, 'duplicate');
      await race.post({ ...accepted, id: accepted.id.toUpperCase(), revision }, 409, 'duplicate');
      await race.post({ ...finish(revision), text: 'Another answer' }, 400, 'finish_separately');
      await race.fixtureLimit('text');
      await race.post(answer(revision), 429, 'spend_limit');
      const snapshot = await race.audit();
      check('The final slot is unavailable to further questions', snapshot.receipts === 1 && snapshot.attempts === 20);
    });
    await batch('Use the reserved final slot', 1, async () => {
      const final = await race.post(finish((await race.state()).revision));
      check('Final draft retains one evidence turn and requires human approval',
        final.memory.done && final.memory.dna?.approved === false && final.memory.turns.length === 1 &&
        final.receipts.length === 2 && (await race.audit()).attempts === 21);
    });
    await batch('Existing interview export', 0, async () => {
      const current = await race.state();
      await race.legacyWrites();
      assert.deepEqual(await race.state(), current);
      const {record,text} = await race.exported();
      assert.deepEqual(record.ava_consultation.memory,current.memory);
      assert.deepEqual(record.ava_consultation.receipts,current.receipts);
      check('Consultant handoff retains exact fictional evidence, receipt and unapproved draft',
        text.includes(speech) && record.ava_consultation.memory.dna.approved === false);
    });
    await batch('Closed consultation', 0, async () => {
      const { revision } = await race.state();
      await race.post(answer(revision), 409, 'session_closed');
      await race.post(finish(revision), 409, 'session_closed');
    });

    const recovery = await create(failures);
    let active, originalEnd;
    await batch('A deferred interview starts once after material preparation', 0, async () => {
      const setup = await recovery.post({action:'consent', semantic:true, audio:false, prepare:true, revision:0});
      check('Preparing a brand carries no deadline',setup.expiresAt === null && setup.hardEndsAt === null);
      await recovery.post(answer(setup.revision),409,'session_not_started');
      const before = Date.now();
      active = await recovery.post({action:'begin',revision:setup.revision});
      originalEnd = active.expiresAt;
      const stop = Date.parse(originalEnd);
      check('Clock is five minutes with a bounded two-minute allowance',
        stop >= before + 299000 && stop <= Date.now() + 301000 && Date.parse(active.hardEndsAt) === stop + 120000);
      await recovery.post({action:'begin',revision:setup.revision},409,'stale_revision');
      const again = await recovery.post({action:'begin',revision:active.revision});
      check('Beginning again cannot reset or extend the timer',
        again.revision === active.revision && again.expiresAt === originalEnd);
    });
    await batch('Unavailable and mismatched simulated providers', 2, async () => {
      await recovery.post(answer(active.revision, 'Fixture simulate outage.'), 502, 'provider_http_503');
      active = await recovery.state();
      await recovery.post(answer(active.revision, 'Fixture simulate fallback.'), 502, 'provider_mismatch');
      active = await recovery.state();
      const audit = await recovery.audit();
      check('Both failed calls count, no fallback evidence or local answer was accepted',
        audit.released && audit.attempts === 2 && !active.memory.turns.length && active.receipts.length === 2 &&
        active.receipts[0].outcome === 'provider_http_503' && active.receipts[1].outcome === 'provider_mismatch');
    });
    await batch('Withdrawal during a provider request', 1, async () => {
      const before = markers();
      const inFlight = recovery.raw(answer(active.revision));
      const end = Date.now() + 3000;
      while (markers() === before && Date.now() < end) await wait(10);
      assert.equal(markers(), before + 1);
      await recovery.consent(active.revision, false, false);
      const result = await inFlight;
      check('The late provider result cannot commit after withdrawal',
        (result.status === 403 && result.data.error === 'consent_changed') ||
        (result.status === 502 && result.data.error === 'cancelled'));
      active = await recovery.state();
      check('Withdrawal released the lease and left the transcript unchanged',
        !active.busy && !active.semantic && !active.memory.turns.length && active.receipts.at(-1).outcome === 'cancelled');
    });
    await batch('Submission after revocation', 0, async () => {
      await recovery.post(answer(active.revision), 403, 'consent_required');
      await recovery.unchanged();
    });
    await batch('Fresh consent and retry', 1, async () => {
      active = await recovery.consent(active.revision, true, false);
      check('Withdrawal and fresh consent preserve the original deadline', active.expiresAt === originalEnd);
      await recovery.fixtureLimit('extension');
      active = await recovery.post(answer(active.revision));
      check('During extra time a useful initial answer survives',Date.parse(active.expiresAt) < Date.now() &&
        Date.parse(active.hardEndsAt) > Date.now());
      check('A fresh authorized answer succeeds once', active.memory.turns.length === 1 && active.memory.turns[0].answer === speech);
    });
    await batch('Expiry beyond the grace period', 0, async () => {
      await recovery.fixtureLimit('expiry');
      await recovery.post(answer(active.revision), 409, 'time_limit');
    });
    await batch('Finish after expiry', 1, async () => {
      const final = await recovery.post(finish(active.revision));
      check('Expired interviews can still produce an unapproved draft', final.memory.done && final.memory.dna?.approved === false);
    });
    await batch('Participant deletion while a provider request is pending', 1, async () => {
      const raceBefore = await race.state(), recoveryBefore = await recovery.state();
      const ready = await gate.mode((await gate.state()).revision, 'write');
      const before = markers();
      const inFlight = gate.raw(answer(ready.revision));
      const end = Date.now() + 3000;
      while (markers() === before && Date.now() < end) await wait(10);
      assert.equal(markers(), before + 1);
      await gate.removeDuringWork();
      const result = await inFlight;
      check('A deleted participant cannot receive or commit a late provider reply',
        (result.status === 404 && result.data.error === 'unavailable') ||
        (result.status === 403 && result.data.error === 'consent_changed') ||
        (result.status === 502 && result.data.error === 'cancelled'));
      await gate.verifyDeleted();
      assert.deepEqual(await race.state(), raceBefore);
      assert.deepEqual(await recovery.state(), recoveryBefore);
      assert.deepEqual((await race.exported()).record.ava_consultation.memory, raceBefore.memory);
      await race.unchanged();
      await recovery.unchanged();
      report.checks.push('Same-session legacy assessment rows stayed intact and out of Ava responses and exports');
      report.checks.push('Deletion removed the participant and consultation receipts, preserving both unrelated interviews');
    });
    report.passed = true;
  } catch (error) {
    report.failure = { step, type: error.name, source: error.stack?.match(/guards\.cjs:\d+:\d+/)?.[0] };
    if (Number.isInteger(error.actual)) report.failure.actual = error.actual;
    if (Number.isInteger(error.expected)) report.failure.expected = error.expected;
    process.exitCode = 1;
  } finally {
    await db.end().catch(() => {});
    writeFileSync('evidence/guards.json', JSON.stringify(report, null, 2) + '\n');
    console.log('E441 guards', JSON.stringify(report));
  }
})();
