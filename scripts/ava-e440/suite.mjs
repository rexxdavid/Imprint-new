// E440. Transport and metering are injected by the pinned live or disposable CI entrypoint.
// Only this fixed respondent set may create sessions. Never accept links, IDs or answers as CLI input.
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { scenarios, answerFor } from './scenarios.mjs';
import { evaluate } from './evaluate.mjs';

export const release = 'ea5d460d592e4ce2397b8c415b8bf5e5ed9a62a0';
export const model = 'openai/gpt-6.2-sol';
const matrix = [[scenarios[0], 'write'], [scenarios[0], 'voice'], [scenarios[1], 'write']];
const hash = s => createHash('sha256').update(s).digest('hex');
const now = () => new Date().toISOString();
class Stop extends Error {}
function requireThat(ok, reason) { if (!ok) throw new Stop(reason); }
function check(row, id, pass, detail) {
  row.assertions.push({ id, pass: Boolean(pass), detail });
}

// E439 exposes no generation ID or token receipt. Keep observations distinct from estimates.
// The 80 authorizations/hour and 36/session are enforced by the pinned application too.
// Per POST: up to 2 work claims plus one after a semantic follow-up, OR 4 assessment groups.
// Never retry or resend an ambiguous POST. Reserve assessment attempts even on failure.
export function budget(read, metrics) {
  let initial, highUsage, lowRemaining, halted, groups = 0;
  const start = performance.now();
  Object.assign(metrics, { maxKeyLimitUSD: 5, stopObservedUSD: 1.50, minRemainingUSD: 0.25,
    maxLiveAuthorizations: 80, maxAssessmentAttempts: 84, maxChatRequests: 164,
    maxKeyReads: 160, keyReads: 0, meterRechecks: 0, meterRecoveries: 0, reservedAssessmentAttempts: 0, tokenUsage: null, exactCostUSD: null,
    attribution: 'Key-wide usage delta may include other traffic or billing lag. No generation receipt returned by this API.' });
  // A reversed reading is ambiguous. Freeze paid work and require two successive
  // GETs consistent with the most conservative values observed in this run.
  // Invalid limits, resets, HTTP errors and spend boundaries never get retries.
  async function reading(recheck) {
    requireThat(metrics.keyReads < 160, 'key_read_cap');
    if (recheck) {
      await new Promise(resolve => setTimeout(resolve, 450));
      ++metrics.meterRechecks;
    }
    requireThat(performance.now() - start < 30 * 60_000, 'elapsed_limit');
    ++metrics.keyReads;
    let r;
    try { r = await read(); } catch { throw new Stop('meter_transport_error'); }
    if (Number.isInteger(r?.httpStatus) && r.httpStatus >= 100 && r.httpStatus <= 599)
      throw new Stop('meter_http_' + r.httpStatus);
    requireThat(r && typeof r === 'object', 'meter_invalid');
    requireThat(Number.isFinite(r.limit) && r.limit > 0 && r.limit <= 5, 'meter_unbounded');
    requireThat(r.limit_reset === null, 'meter_reset_or_missing');
    requireThat(!initial || r.limit === initial.limit, 'meter_limit_changed');
    requireThat(Number.isFinite(r.usage) && Number.isFinite(r.limit_remaining) &&
      r.usage >= 0 && r.limit_remaining >= 0 && r.limit_remaining <= r.limit, 'meter_invalid');
    initial ??= {...r};
    highUsage ??= initial.usage;
    lowRemaining ??= initial.limit_remaining;
    const reversed = r.usage < highUsage ? 'meter_usage_reversed' :
      r.limit_remaining > lowRemaining ? 'meter_remaining_increased' : null;
    highUsage = Math.max(highUsage, r.usage);
    lowRemaining = Math.min(lowRemaining, r.limit_remaining);
    metrics.keyLimitUSD = r.limit;
    metrics.observedDeltaUSD = Number((highUsage - initial.usage).toFixed(9));
    const exposure = Math.max(metrics.observedDeltaUSD, highUsage - initial.usage, initial.limit_remaining - lowRemaining);
    requireThat(lowRemaining >= 0.25 && exposure < 1.50, 'spend_stop');
    requireThat(performance.now() - start < 30 * 60_000, 'elapsed_limit');
    return reversed;
  }
  async function sample() {
    if (halted) throw halted;
    try {
      const reversal = await reading(false);
      if (reversal) {
        metrics.lastReversal = reversal;
        for (let i=0; i<2; ++i) {
          const again = await reading(true);
          if (again) throw new Stop(again);
        }
        ++metrics.meterRecoveries;
      }
      return metrics.observedDeltaUSD;
    } catch (error) {
      halted = error instanceof Stop ? error : new Stop('meter_unavailable');
      metrics.meterStop = halted.message;
      throw halted;
    }
  }
  return { sample, async before(kind, seen) {
    requireThat(performance.now() - start < 30 * 60_000, 'elapsed_limit');
    if (kind === 'assessment') {
      requireThat(groups + 4 <= 84, 'assessment_cap');
      metrics.reservedAssessmentAttempts = groups += 4;
    } else requireThat(Number.isInteger(seen) && seen >= 0 && seen + 3 <= 80, 'live_cap');
    return sample();
  }};
}

// Every row is selected through the newly created profile, invitation and token binding.
// No update, no listing, no access to historical sessions, credentials or transcripts here.
export async function observe(query, identity) {
  const { id, token, label, name, email, mode, linkId } = identity;
  const result = await query(
    "select s.semantic_consent as consent,s.semantic_consent_revision as epoch," +
    " coalesce(i.revision,0) as revision,i.pending,coalesce(r.hits,0) as hits," +
    " (select coalesce(json_agg(json_build_object('q',question_id,'part',sub_key,'state',state,'attempts',attempts)" +
    " order by question_id,sub_key),'[]') from discovery_analysis_work where session_id=s.id) as work," +
    " (select coalesce(json_agg(json_build_object('group',group_no,'provider',payload->>'provider','gaps',payload->'gaps')" +
    " order by created_at,group_no),'[]') from discovery_assessment_groups where session_id=s.id) as groups" +
    " from sessions s join links l on l.id=s.link_id left join discovery_interview_state i on i.session_id=s.id" +
    " left join request_limits r on r.bucket='original-semantic-session:'||s.id" +
    " where s.id=$1 and s.resume_token_hash=$2 and l.label=$3 and s.respondent_name=$4 and s.respondent_email=$5 and s.mode=$6 and l.id=$7",
    [id, hash(token), label, name, email, mode, linkId]);
  requireThat(result.length === 1 && Number.isInteger(result[0].hits), 'fictional_session_binding');
  return result[0];
}

function http(fetcher, row, secrets) {
  let cookie = '', token = '';
  return async function request(path, body, expected = 200) {
    const admin = path.startsWith('admin/');
    const headers = { 'sec-fetch-site': 'same-origin', 'x-real-ip': '127.0.0.1', 'content-type': 'application/json' };
    if (admin && cookie) headers.cookie = cookie;
    if (!admin && token) headers.authorization = 'Bearer ' + token;
    const event = { path, method: body ? 'POST' : 'GET', at: now(), status: null };
    row.requests.push(event);
    const t = performance.now();
    let response;
    try {
      response = await fetcher('http://127.0.0.1:3000/api/' + path, {
        headers, method: event.method, redirect: 'error', signal: AbortSignal.timeout(135000),
        body: body ? JSON.stringify(body) : undefined });
      event.status = response.status;
      requireThat(response.status === expected, 'http_' + response.status + '_' + path);
      requireThat(/no-store/i.test(response.headers.get('cache-control') ?? ''), 'cache_policy');
      if (path === 'admin/login') {
        cookie = response.headers.get('set-cookie')?.split(';')[0] ?? '';
        requireThat(/^imprint_admin=[a-f0-9]{64}\.[A-Za-z0-9_-]+$/.test(cookie), 'admin_session_missing');
        secrets.push(cookie.slice(14), cookie.slice(14).split('.')[0]);
      }
      if (path === 'admin/logout') cookie = '';
      const data = await response.json();
      if (path === 'sessions' && expected === 200) {
        requireThat(/^[a-f0-9]{64}$/.test(data.token), 'missing_resume');
        token = data.token;
        secrets.push(token);
      }
      return data;
    } finally { event.ms = Math.round(performance.now() - t); }
  };
}

const current = 'sessions/current';
async function openInterview(ctx, row) {
  const suffix = randomUUID();
  const label = 'E440 fictional ' + row.id + ' ' + row.mode + ' ' + suffix;
  const name = 'Synthetic E440 ' + suffix, email = suffix + '@example.invalid';
  const req = http(ctx.fetcher, row, ctx.secrets);
  await req(current, null, 401);
  await req('admin/login', {key: ctx.adminKey});
  let link;
  try { ({link} = await req('admin/links', {label})); }
  finally { await req('admin/logout', {}); }
  requireThat(link?.label === label && /^[A-Za-z0-9]{8}$/.test(link.code), 'invalid_fresh_invitation');
  ctx.secrets.push(link.code);
  const profile = { name, email, mode: row.mode, linkCode: link.code };
  const {token, view} = await req('sessions', profile);
  requireThat(view?.respondentName === name && view.respondentEmail === email && view.linkLabel === label &&
    view.mode === row.mode && view.phase === 'status' && view.history.length === 0 &&
    view.semanticAvailable && view.semanticConsent === false && !ctx.ids.has(view.id), 'unexpected_initial_state');
  ctx.ids.add(view.id);
  const identity = {id: view.id, token, label, name, email, mode: row.mode, linkId: link.id};
  const snapshot = () => observe(ctx.query, identity);
  const before = await snapshot();
  requireThat(!before.consent && !before.hits && !before.revision && !before.groups.length && !before.work.length, 'nonempty_session');
  row.session = hash(view.id).slice(0,16);
  const verify = (v, consent) => {
    requireThat(v?.id === view.id && v.respondentName === name && v.respondentEmail === email &&
      v.linkLabel === label && v.mode === row.mode && v.semanticConsent === consent, 'session_or_consent_changed');
    return v;
  };
  return {req, snapshot, verify, view, profile};
}

async function consentControl(ctx, row) {
  const {req, snapshot, verify, profile} = await openInterview(ctx, row);
  await req('sessions', profile, 409);
  for (const consent of [true, false]) verify((await req(current + '/semantic-consent', {consent})).view, consent);
  const v = verify((await req(current + '/status', {status: scenarios[0].status, continue: true})).view, false);
  requireThat(v.prompt.questionId === 1, 'control_prompt');
  const text = 'Fictional consent control. We plan to sell paper bookmarks.';
  verify((await req(current + '/answers', {questionId: 1, subKey: '', text, source:'typed', submissionId: randomUUID()})).view, false);
  row.turns.push({ask:v.prompt.ask, answer:text});
  const s = await snapshot();
  requireThat(!s.consent && !s.hits && !s.revision && !s.groups.length && !s.work.length, 'revoked_consent_analysis');
  check(row,'revoked_consent_and_single_use',true,'Reused invitation rejected. No analysis authorization, proposal or work after withdrawal.');
  row.completed = true;
}

function trace(p, revision, input, source) {
  return { phase:p.phase, questionId:p.questionId, subKey:p.subKey, field:p.field, input:p.input,
    lead:p.lead, ask:p.ask, spoken:p.spoken, revision, source, answer:input.text ?? input.choice ??
    [input.price,input.channel].join('\n'), price:input.price, channel:input.channel };
}

async function exercise(ctx, scenario, row) {
  const {req, snapshot, verify, view} = await openInterview(ctx, row);
  const voice = row.mode === 'voice';
  const consent = verify((await req(current+'/semantic-consent',{consent:true})).view, true);
  requireThat(consent.phase === 'status', 'invalid_consent_phase');
  const state = async () => {
    const s = await snapshot();
    requireThat(s.consent === true && s.epoch === 1, 'consent_epoch_changed');
    return s;
  };
  let v = verify((await req(current+'/status',{status:scenario.status,continue:true})).view,true);
  let prior = await state(), misses = 0;
  const source = voice ? 'voice' : 'typed';
  for (let i=0; i<36 && v.phase !== 'review'; ++i) {
    const p = v.prompt, revision = v.interviewRevision;
    requireThat(p?.ask && p.phase === v.phase && (revision == null || revision === prior.revision), 'prompt_revision');
    const input = answerFor(scenario,p,row.turns);
    const edited = voice && p.phase === 'question' && p.questionId === 1;
    const origin = edited ? 'voice + edited' : source;
    const body = {...input, questionId:p.questionId, subKey:p.subKey, source:origin, submissionId:randomUUID()};
    if (revision != null) body.revision = revision;
    if (voice && input.text) body.rawTranscript = edited ? 'RAW_ONLY_E440 misheard words.' : input.text;
    const t = trace(p,revision,input,origin);
    t.rawTranscript = body.rawTranscript;
    t.promptOrigin = revision != null ? 'semantic' : 'application';
    if (revision != null) t.proposal = prior.pending;
    row.unsent = t;
    if (!input.choice) t.keyDeltaBeforeUSD = await ctx.guard.before('live',ctx.priorHits + prior.hits);
    row.turns.push(t);
    delete row.unsent;
    const next = verify((await req(current+'/answers',body)).view,true);
    t.ms = row.requests.at(-1).ms;
    const s = await state();
    t.authorizationDelta = s.hits - prior.hits;
    t.revisionDelta = s.revision - prior.revision;
    t.workChanges = s.work.filter(w => !prior.work.some(a=>isDeepStrictEqual(a,w)));
    t.newProposal = s.pending;
    t.validatedDecisions = t.revisionDelta - Number(p.phase === 'followup' && revision != null);
    requireThat(t.authorizationDelta >= 0 && t.authorizationDelta <= 3 && s.hits <= 36, 'authorization_drift');
    row.analysis = {authorizations:s.hits, work:s.work, revision:s.revision};
    const rejectedConfirmation = p.phase === 'question' && revision != null &&
      next.interviewRevision == null && next.prompt?.questionId === p.questionId &&
      next.prompt?.subKey === p.subKey && next.prompt.phase === 'question' && !t.authorizationDelta;
    if (rejectedConfirmation) {
      t.rejectedConfirmation = true;
      t.validatedDecisions = 0;
    }
    // A receipt replay must not invoke the model, advance the revision or change the displayed prompt.
    if (i === 0) {
      const replay = verify((await req(current+'/answers',body)).view,true);
      requireThat(isDeepStrictEqual(await state(),s) && isDeepStrictEqual(replay.prompt,next.prompt), 'duplicate_side_effect');
      check(row,'submission.idempotent',true,'First submission replay left the prompt and analysis unchanged.');
    }
    misses = p.phase === 'question' && !rejectedConfirmation && !t.validatedDecisions ? misses+1 : 0;
    requireThat(misses < 3, 'three_consecutive_missing_semantic_decisions');
    prior = s;
    v = next;
  }
  requireThat(v.phase === 'review', 'main_turn_limit');
  ctx.priorHits += prior.hits;
  const resumed = verify((await req(current)).view,true);
  requireThat(resumed.phase === 'review' && resumed.completedAt && resumed.interviewRevision == null, 'resume_not_review');
  row.review = (await req(current+'/review')).review;
  requireThat(row.review && !row.review.stale, 'review_not_current');
  const exportRecord = async () => {
    const {record} = await req(current+'/export');
    requireThat(record?.session_id === view.id && record.respondent === view.respondentName &&
      record.respondent_email === view.respondentEmail && record.schema === 'imprint.discovery.v2', 'wrong_export');
    return record;
  };
  let record = await exportRecord();
  row.original = {answers:record.raw_answers, followups:record.raw_followups, handover:record.discovery_semantic_handover,
    nameLocked:record.name_locked, namingScope:record.naming_scope, freedom:record.creative_freedom,
    skipped:record.answers.filter(a=>a.skip_reason).map(a=>({id:a.id,reason:a.skip_reason}))};
  row.initialFinalStatus = record.discovery_final?.status;
  check(row,'review.original',row.review.status === 'unapproved draft' && record.status === 'unapproved client responses',
    'Freshly resumed respondent export stays unapproved.');
  const work = prior.work;
  const allAnalyzed = record.raw_answers.length > 0 && record.raw_answers.length === work.length &&
    record.raw_answers.every(a=>work.some(w=>w.q===a.questionId && w.part===a.subKey && w.state==='complete' && w.attempts===1));
  const semanticFollowups = row.turns.filter(t=>t.phase==='followup' && t.revision != null);
  const decisions = row.turns.reduce((n,t)=>n+t.validatedDecisions,0);
  check(row, 'provider.validated_decisions', allAnalyzed && decisions === prior.hits &&
    decisions === work.length + semanticFollowups.length && row.turns.every(t=>t.authorizationDelta===t.validatedDecisions),
    {validated:decisions,authorizations:prior.hits,missing:work.filter(w=>w.state!=='complete')});
  const q10 = row.turns.filter(t=>t.phase==='question' && t.questionId===10 && !t.rejectedConfirmation);
  check(row,'mode.pricing',voice ? q10.map(t=>t.subKey).join(',')==='price,channel' :
    q10.length===1 && q10[0].input==='split10',q10.map(t=>t.ask));
  const first = record.raw_answers.find(a=>a.questionId===1);
  check(row,'mode.sources',record.raw_answers.every(a=>a.source === (voice && a.questionId===1 ? 'voice + edited' : source)) &&
    record.raw_followups.every(a=>a.source===source) && (!voice ||
      (first?.rawTranscript === 'RAW_ONLY_E440 misheard words.' && first.answer === scenario.answers[1] &&
      row.turns.filter(t=>t.phase!=='freedom').every(t=>t.spoken?.length))), 'Reviewed transcripts and written sources persist separately.');
  requireThat(view.followupEnabled, 'assessment_route_disabled');
  const path = current+'/followup';
  let session = (await req(path)).session;
  requireThat(session?.state === 'not_started' && !session.revision, 'unexpected_assessment_session');
  await req(path,{action:'start',revision:0,consent:false},409);
  requireThat(!(await state()).groups.length, 'assessment_without_consent');
  check(row,'consent.assessment',true,'Explicit denial blocked analysis. Separate consent provided for the fictional assessment.');
  for (let i=0;i<7;++i) {
    const body = {action:i ? 'answer':'start',revision:session.revision,consent:true};
    let t;
    if (i) {
      const g = session.next;
      requireThat(session.state==='active' && g?.question && g.owner==='client','missing_assessment_question');
      const p = {phase:'assessment',questionId:g.questionId,field:g.field,ask:g.question,
        subKey:g.field==='price'?'price':g.field==='channels'?'channel':''};
      const input = answerFor(scenario,p,row.turns);
      t = trace(p,session.revision,input,source);
      row.unsent = t;
      Object.assign(body,{field:g.field,text:input.text,source});
    }
    await state();
    const keyDeltaBeforeUSD = await ctx.guard.before('assessment');
    if (t) { row.turns.push(t); delete row.unsent; }
    session = (await req(path,body)).session;
    const ms = row.requests.at(-1).ms;
    if (t) t.ms = ms;
    requireThat(session && session.approved === false && session.revision > body.revision, 'assessment_revision');
    record = await exportRecord();
    const f = record.discovery_followup;
    requireThat(f && !f.stale && f.revision === session.revision && f.state === session.state, 'stale_assessment');
    row.assessments.push({ms,keyDeltaBeforeUSD,revision:f.revision,provider:f.provider,state:f.state,
      next:session.next, gaps:f.assessment});
    row.final = record.discovery_final;
    const db = await state();
    row.assessmentGroups = db.groups.map(({group,provider})=>({group,provider}));
    if (f.state === 'assessment_unavailable') row.partialGroups = db.groups.slice(4*i);
    if (f.state !== 'active') break;
  }
  const f = record.discovery_followup;
  row.completed = f.state==='review' && record.discovery_final?.status==='review';
  check(row,'provider.full_assessment',row.assessments.length > 0 && row.assessments.every(a=>
    a.provider==='openrouter' && a.gaps.length===22) && row.assessmentGroups.length===row.assessments.length*4 &&
    row.assessmentGroups.every(g=>g.provider==='openrouter'),row.assessmentGroups);
  check(row,'mode.reviewed_evidence',f.turns.every(t=>t.source===source) &&
    !JSON.stringify([row.final,row.assessments]).includes('RAW_ONLY_E440'), 'No raw-only voice marker in final evidence or proposals.');
  const result = evaluate({scenario,turns:row.turns,record,assessment:{gaps:f.assessment,provider:f.provider,approved:f.approved}});
  row.assertions.push(...result.assertions);
  row.qualitative = result.qualitative;
  row.brief = result.brief;
}

function paired(rows) {
  const [a,b] = rows;
  if (!a?.completed || !b?.completed) return {pass:false,reason:'incomplete paired interviews'};
  const values = row => Object.fromEntries(row.original.answers.map(x=>[x.questionId+':'+x.subKey,x.answer]));
  const left=values(a), right=values(b);
  const compared = [...new Set([...Object.keys(left),...Object.keys(right)])];
  const differences = compared.filter(k=>left[k]!==right[k]);
  const labels = row => Object.fromEntries(row.final.fields.map(x=>[x.field,x.assessment]));
  const x=labels(a), y=labels(b);
  const differentAssessments = Object.keys(x).filter(k=>x[k]!==y[k]);
  const verified = [a,b].every(r=>['provider.validated_decisions','provider.full_assessment','mode.pricing','mode.sources','mode.reviewed_evidence']
    .every(name=>r.assertions.some(test=>test.id===name && test.pass)));
  return {pass:verified && compared.length>=15 && !differences.length, compared, differences, differentAssessments,
    qualitative:'Review differences in outcomes and follow-ups. Wording can legitimately vary by mode.'};
}

export async function runSuite({fetcher,query,adminKey,readBudget,live=false}) {
  const row = (id,mode) => ({id,mode,completed:false,turns:[],assessments:[],requests:[],assertions:[]});
  const report = {schema:'imprint.ava.qa.v1',status:'blocked',release,started:now(),
    scope:live?'Vultr QA':'disposable routes with synthetic provider', configuredModel:model,
    providerEvidence:live ? 'Pinned single model, saved decisions, OpenRouter group records and key meter. No independent model receipt.' :
      'Synthetic provider double. Zero external inference. No claim about GPT quality.',
    paidCalls:live?null:0, usage:{}, control:row('withdrawal','write'), cases:[],
    microphone:'not tested', playback:'not tested', qualitativeStatus:'awaiting_review', approved:false};
  const secrets = [adminKey];
  const guard = budget(readBudget,report.usage);
  const ctx = {fetcher,query,adminKey,guard,secrets,ids:new Set(),priorHits:0};
  try {
    await guard.sample();
    await consentControl(ctx,report.control);
    for (const [scenario,mode] of matrix) {
      const item = row(scenario.id,mode);
      report.cases.push(item);
      const before = report.usage.observedDeltaUSD;
      await exercise(ctx,scenario,item);
      item.keyDeltaAtEndUSD = await guard.sample();
      if (live) {
        item.observedKeyIncreaseUSD = Number((item.keyDeltaAtEndUSD-before).toFixed(9));
        check(item,'provider.key_activity',item.observedKeyIncreaseUSD>0,
          'Observed key-level activity during this case. A zero delta is inconclusive, including delayed billing.');
      }
    }
    report.paired = paired(report.cases);
    report.usage.liveAuthorizations = ctx.priorHits;
    report.status = report.paired.pass && report.cases.every(r=>r.completed && r.assertions.every(a=>a.pass))
      ? 'review_required' : 'failed';
  } catch(e) {
    report.failure = e instanceof Stop ? e.message : 'unexpected_transport_or_contract_error';
  }
  try {
    if (report.usage.keyLimitUSD && !report.usage.meterStop) await guard.sample();
    if (live && !(report.usage.observedDeltaUSD>0) && report.status==='review_required') {
      report.status='failed'; report.failure='provider_billing_unconfirmed';
    }
  } catch { report.status='blocked'; report.failure ??= report.usage.meterStop ?? 'meter_unavailable'; }
  if (report.usage.meterStop) report.meterFailure=true;
  report.finished=now();
  report.usage.lastObservedLiveAuthorizations = report.cases.reduce((n,c)=>n+(c.analysis?.authorizations??0),0);
  for(const c of report.cases) {
    const times = c.turns.map(t=>t.ms).filter(Number.isFinite).sort((a,b)=>a-b);
    c.turnLatencyMs = times.length ? {count:times.length, median:times[Math.ceil(times.length/2)-1],
      p95:times[Math.ceil(times.length*0.95)-1], max:times.at(-1)} : null;
  }
  if (!live) report.usage.observedDeltaUSD = null;
  const raw = JSON.stringify(report);
  if (secrets.some(secret=>secret && raw.includes(secret))) return {schema:report.schema,status:'blocked',cases:[],failure:'secret_in_report'};
  return report;
}
