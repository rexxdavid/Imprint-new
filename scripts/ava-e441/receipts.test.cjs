'use strict';
// Executes the actual report projection and reconciliation, without a network,
// database, provider key, browser, or any paid operation.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const source = readFileSync(__dirname + '/live.mjs', 'utf8');
const section = source.slice(source.indexOf('function validationSummary('), source.indexOf('function verifyStep('));
const model = 'openai/gpt-6.2-sol';
function harness(attempts) {
  const report = { usage:{attempts,complete:false}, limits:{maxUSDPerCall:0.1}, cases:[{id:'morrow'}] };
  const api = runInNewContext(section + '\n({capture,validationSummary});', {report,model});
  const state = receipts => ({memory:{turns:[],coverage:[],dna:null},receipts});
  return {report,api,state,row:report.cases[0]};
}
const usage = (costUSD, changes={}) => ({provider:'openrouter',model,latencyMs:25,
  inputTokens:100,outputTokens:20,costUSD,...changes});
const receipt = (revision, outcome, bill, extra=[]) => ({revision,mode:'write',outcome,
  started_at:'2026-12-21T00:00:00Z',ended_at:'2026-12-21T00:00:01Z',usage:[bill,...extra]});

test('E451 accounting: six accepted and one rejected charge are summed once after recovery',()=>{
  const {report,api,state,row}=harness(7);
  // Known historical totals used only as a synthetic arithmetic fixture.
  const accepted=Array.from({length:6},(_,i)=>receipt(i,'complete',usage(0.007883)));
  const validation={reason:'quote_not_in_latest_answer',updateIndex:1,field:'brand',turn:7,
    quote:'PRIVATE_RAW_OUTPUT',raw:'PRIVATE_RAW_OUTPUT',apiKey:'PRIVATE_RAW_OUTPUT'};
  const rejected=receipt(6,'unsupported_evidence',usage(0.009518,{validation}));
  api.capture(row,state(accepted));
  assert.equal(report.usage.reportedCostUSD,0.047298);
  assert.equal(report.usage.complete,false);
  api.capture(row,state([...accepted,rejected]));
  const snapshot=JSON.stringify(report.usage);
  assert.equal(report.usage.reportedCostUSD,0.056816);
  assert.equal(report.usage.successfulCostUSD,0.047298);
  assert.equal(report.usage.failedCostUSD,0.009518);
  assert.equal(report.usage.failedReceipts,1);
  assert.equal(report.usage.verifiedReceipts,7);
  assert.equal(report.usage.complete,true); // Accounting complete, not interview success.
  assert.ok(!JSON.stringify(report).includes('PRIVATE_RAW_OUTPUT'));
  assert.deepEqual(JSON.parse(JSON.stringify(row.receipts.at(-1).usage[0].validation)),{
    reason:'quote_not_in_latest_answer',updateIndex:1,field:'brand',turn:7});
  api.capture(row,state([...accepted,rejected]));
  assert.equal(JSON.stringify(report.usage),snapshot);
});

test('E451 accounting: missing or invalid usage is not claimed verified; known over-limit charges still count',()=>{
  const {report,api,state,row}=harness(3);
  api.capture(row,state([
    receipt(0,'unverified_usage',usage(null)),
    receipt(1,'spend_limit',usage(0.101)),
    receipt(2,'provider_mismatch',usage(0.01,{model:'different/model'})),
  ]));
  assert.equal(report.usage.reportedCostUSD,0.111);
  assert.equal(report.usage.failedCostUSD,0.111);
  assert.equal(report.usage.reportedReceipts,2);
  assert.equal(report.usage.verifiedReceipts,0);
  assert.equal(report.usage.unverifiedAttempts,3);
  assert.equal(report.usage.complete,false);
});

test('E451 accounting: text and recovered failed voice receipts share totals without treating estimates as bills',()=>{
  const {report,api,state,row}=harness(2);
  api.capture(row,state([receipt(0,'complete',usage(0.002))]));
  const voice=report.voice={id:'spoken'};
  const failed=receipt(0,'audio_interrupted',usage(0.003),[
    {provider:'openrouter',model:'openai/gpt-realtime-2.1',estimatedUsd:0.006,inputTokens:9,outputTokens:7},
  ]);
  failed.mode='voice';
  api.capture(voice,state([failed]));
  api.capture(voice,state([failed]));
  assert.equal(report.usage.reportedCostUSD,0.005);
  assert.equal(report.usage.successfulCostUSD,0.002);
  assert.equal(report.usage.failedCostUSD,0.003);
  assert.equal(report.usage.verifiedReceipts,2);
  assert.equal(report.usage.inputTokens,200);
  assert.equal(report.usage.outputTokens,40);
});

test('E451 accounting: diagnostic projection rejects arbitrary values and drops extra keys',()=>{
  const {api}=harness(0);
  const valid={reason:'invalid_field',updateIndex:0,field:null,turn:1};
  for(const change of [{reason:'PRIVATE'},{field:'PRIVATE'},{updateIndex:22},{turn:19},{turn:'PRIVATE'}])
    assert.equal(api.validationSummary({...valid,...change}),undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(api.validationSummary({...valid,quote:'PRIVATE'}))),valid);
});
