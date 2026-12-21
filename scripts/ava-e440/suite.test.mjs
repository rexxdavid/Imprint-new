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
