'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const source = readFileSync(__dirname+'/live.mjs','utf8');
const db = 'postgresql://ava:synthetic@imprint-qa-db:5432/imprint_qa';
const env = {
  DATABASE_URL:db,DATABASE_URL_UNPOOLED:db,IMPRINT_REQUIRE_DATABASE:'1',
  IMPRINT_ENABLE_FOLLOWUP:'1',IMPRINT_ENABLE_CLIENT_AI:'1',IMPRINT_REALTIME_SEMANTIC:'1',
  IMPRINT_SEMANTIC_PROVIDER_CLEARED:'1',IMPRINT_OPENROUTER_MODELS:'openai/gpt-6.2-sol',
  IMPRINT_OPENROUTER_RETENTION:'approved_safety_retention',IMPRINT_ADMIN_KEY:'fictional-admin-material',
  IMPRINT_OPENROUTER_API_KEY:'unit-test-data-only',
};
const good = {limit:5,limit_remaining:3,usage:2};
function run(meter,override={}) {
  // Production uses a Linux abstract socket. On macOS simulate only the
  // process lock for these meter-only negative tests. Linux CI uses the real lock.
  const platform = process.platform === 'linux' ? '' :
    'import { Server } from "node:net"; Server.prototype.listen=function(_,resolve){ resolve(); return this; };\n';
  const pre = platform + 'globalThis.fetch=async (url)=>{if(url!=="https://openrouter.ai/api/v1/key")process.exit(86);return Response.json({data:'+JSON.stringify(meter)+'})};\n';
  const p=spawnSync(process.execPath,['--input-type=module','-'],{
    input:pre+source,env:{...env,...override},encoding:'utf8',timeout:6000});
  assert.equal(p.status,1);
  const report=JSON.parse(p.stdout);
  assert.equal(report.status,'blocked');
  assert.equal(report.usage.attempts,0);
  assert.deepEqual(report.cases,[]);
  return report.failures[0];
}
test('no admin calls for an unlimited, resetting, high or nearly depleted key',()=>{
  for(const bad of [{limit:null},{limit:6},{limit_reset:'daily'},{limit_remaining:6}])
    assert.equal(run({...good,...bad}),'unbounded_or_changed_key');
  assert.equal(run({...good,limit_remaining:0.1}),'spend_stop');
});
test('an unexpected deployment, fallback or client binding fails before any session',()=>{
  assert.equal(run(good,{DATABASE_URL:'postgres://client/client'}),'qa_only');
  assert.equal(run(good,{IMPRINT_AVA_QA:'0'}),'qa_provider_or_access_disabled');
  assert.equal(run(good,{IMPRINT_OPENROUTER_MODELS:'local/fallback'}),'qa_provider_or_access_disabled');
  assert.equal(run(good,{IMPRINT_ENABLE_CLIENT_AI:'0'}),'qa_provider_or_access_disabled');
});
