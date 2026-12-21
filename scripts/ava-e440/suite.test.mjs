import test from 'node:test';
import assert from 'node:assert/strict';
import {budget, observe, runSuite} from './suite.mjs';
import {mockGateway} from './fake.mjs';

const key = {limit:5, limit_remaining:4.5, usage:0.5, limit_reset:null};
test('unbounded, expiring, inconsistent or depleted meters stop before app access', async ()=>{
  for (const bad of [null, {limit:null}, {limit:6}, {usage:NaN}, {limit_remaining:0.1}, {limit_reset:'daily'}]) {
    let calls=0;
    const report=await runSuite({live:true,readBudget:async()=>bad && {...key,...bad},fetcher:async()=>calls++});
    assert.equal(calls,0);assert.equal(report.status,'blocked');
  }
});
test('no new paid turn after spend stop, rollover or changing limit',async()=>{
  for (const delta of [{usage:2},{usage:0},{limit:4},{limit_remaining:4.6}]) {
    let r=key;
    const b=budget(async()=>r,{});
    await b.sample();r={...r,...delta};
    await assert.rejects(b.before('live',0));
  }
});
test('a temporary reversal must recover twice without resetting usage or reserving extra work', async()=>{
  const samples = [key, {...key,usage:0.7,limit_remaining:4.3}, key,
    {...key,usage:0.7,limit_remaining:4.3}, {...key,usage:0.8,limit_remaining:4.2}, {...key,usage:2}];
  const metrics = {}, b = budget(async()=>samples.shift(),metrics);
  await b.sample();
  await b.before('live',0);
  assert.equal(await b.before('assessment'),0.3);
  assert.equal(metrics.meterRechecks,2);
  assert.equal(metrics.meterRecoveries,1);
  assert.equal(metrics.keyReads,5);
  assert.equal(metrics.reservedAssessmentAttempts,4);
  await assert.rejects(b.before('live',1), /spend_stop/);
  assert.equal(samples.length,0);
});
test('a second reversal or a changed cap during recovery blocks all further work', async()=>{
  for (const [candidate,reason] of [
    [{...key,usage:0.55},/meter_usage_reversed/],
    [{...key,usage:0.6,limit_remaining:4.5},/meter_remaining_increased/],
    [{...key,limit:4,limit_remaining:3.5},/meter_limit_changed/]
  ]) {
    const samples=[key,{...key,usage:0.4},{...key,usage:0.6,limit_remaining:4.4},candidate,key];
    const metrics={},b=budget(async()=>samples.shift(),metrics);
    await b.sample();
    await assert.rejects(b.before('live',0),reason);
    await assert.rejects(b.sample(),reason);
    assert.equal(samples.length,1);
    assert.equal(metrics.meterRecoveries,0);
  }
});
test('a suspect sample cannot hide depletion, drifting policy, invalid metadata or HTTP failure', async()=>{
  for (const [candidate,reason] of [
    [{...key,usage:0.4,limit_remaining:0.1},/spend_stop/],
    [{...key,usage:0.4,limit_remaining:3},/spend_stop/],
    [{...key,usage:2,limit_remaining:4.6},/spend_stop/],
    [{...key,limit:4,limit_remaining:3.5},/meter_limit_changed/],
    [{...key,limit_reset:'daily'},/meter_reset_or_missing/],
    [{...key,limit_reset:undefined},/meter_reset_or_missing/],
    [{...key,limit:null},/meter_unbounded/],
    [null,/meter_invalid/],
    [{httpStatus:429},/meter_http_429/]
  ]) {
    const samples=[key,candidate,key],metrics={},b=budget(async()=>samples.shift(),metrics);
    await b.sample();
    await assert.rejects(b.before('live',0),reason);
    assert.equal(metrics.keyReads,2);
    assert.equal(metrics.meterRechecks,0);
  }
});
test('the 160th read cannot authorize another lookup to recover a reversal', async()=>{
  let count=0;
  const metrics={},b=budget(async()=>++count===160 ? {...key,usage:0.4} : key,metrics);
  for(let i=0;i<159;++i) await b.sample();
  await assert.rejects(b.before('live',0),/key_read_cap/);
  assert.equal(count,160);
  assert.equal(metrics.keyReads,160);
});
test('meter transport diagnostics never include raw errors or issue application requests', async()=>{
  let calls=0;
  const report=await runSuite({live:true,readBudget:async()=>{throw Error('synthetic-private-diagnostic');},fetcher:async()=>calls++});
  assert.equal(report.failure,'meter_transport_error');
  assert.equal(report.meterFailure,true);
  assert.equal(calls,0);
  assert.ok(!JSON.stringify(report).includes('synthetic-private-diagnostic'));
});
test('bound live fanout, grouped attempts and key reads',async()=>{
  const metrics={}, b=budget(async()=>key,metrics);
  await b.before('live',77);
  await assert.rejects(b.before('live',78), /live_cap/);
  for(let n=0;n<21;n++) await b.before('assessment');
  assert.equal(metrics.reservedAssessmentAttempts,84);
  await assert.rejects(b.before('assessment'),/assessment_cap/);
  while (metrics.keyReads<160) await b.sample();
  await assert.rejects(b.sample(),/key_read_cap/);
});
test('unbound session cannot be observed and plaintext token never enters SQL',async()=>{
  const identity={id:'fictional',token:'never-in-sql',label:'new',name:'actor',email:'actor@example.invalid',mode:'write',linkId:'fresh'};
  await assert.rejects(observe(async (sql,params)=>{
    assert.match(sql,/^select /i);assert.equal(params.length,7);
    assert.ok(!JSON.stringify([sql,params]).includes(identity.token));
    return [];
  },identity),/fictional_session_binding/);
});
test('gate rejects network fallback and sanitizes transport failures',async()=>{
  const gateway=mockGateway();
  await assert.rejects(gateway.fetch('https://example.invalid/'));
  const report=await runSuite({readBudget:async()=>key,adminKey:'synthetic-only',fetcher:async (url,opts)=>{
    assert.equal(url,'http://127.0.0.1:3000/api/sessions/current');assert.equal(opts.redirect,'error');
    throw Error('synthetic-only');
  }});
  assert.equal(report.status,'blocked');assert.ok(!JSON.stringify(report).includes('synthetic-only'));
});
