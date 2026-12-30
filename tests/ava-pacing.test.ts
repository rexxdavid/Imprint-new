import assert from "node:assert/strict";
import {test} from "node:test";
import {initialMemory, paceInterview, topUpQuestions, validateTopUp, type AvaMemory} from "../src/lib/ava-supervisor";

function fixture(answer="Small batches.", count=10):AvaMemory {
  const m=initialMemory();
  m.turns=Array.from({length:count},(_,i)=>({id:i+1,focus:"brand",mode:"write" as const,
    question:"What do you make?",answer,assessment:[]}));
  m.focus="origin";
  m.question="What made you start?";
  return m;
}

test("the original deadline is respected, with no new clock for an empty or completed interview",()=>{
  const m=fixture();
  assert.equal(paceInterview(m,120001),m);
  const empty=initialMemory();
  assert.equal(paceInterview(empty,0),empty);
  const finished={...m,done:true};
  assert.equal(paceInterview(finished,0),finished);
  for(const ms of [0,-6000]){
    const end=paceInterview(m,ms);
    assert.equal(end.pacing?.reason,"deadline");
    assert.equal(end.pacing?.remainingSeconds,0);
    assert.equal(end.done,true);
    assert.equal(end.focus,"");
    assert.equal(end.question,"");
    assert.deepEqual(end.turns,m.turns);
    assert.equal(end.dna?.approved,false);
    assert.equal(paceInterview(end,119000),end);
  }
});

test("judges the next question from past turn time and writing speed, prioritising a missing decision",()=>{
  const fast=fixture();
  assert.equal(paceInterview(fast,80000),fast);
  const long=fixture("We provide lunch for the neighbours. ".repeat(8));
  assert.equal(paceInterview(long,80000).pacing?.deferredField,"origin");
  assert.equal(paceInterview(fixture("Short",4),80000).done,true);
  assert.equal(paceInterview(fast,55000).done,true);
  for(const focus of ["price","values"]){
    const essential={...fast,focus};
    assert.equal(paceInterview(essential,55000),essential);
    assert.equal(paceInterview(essential,5000).done,true);
  }
});

test("automatic wrap retains unconfirmed speech and separate written slots for price and channels",()=>{
  const m=fixture();
  m.coverage.find(r=>r.field==="brand")!.status="confirmed";
  m.coverage.find(r=>r.field==="offer")!.status="confirmed";
  m.turns.at(-1)!.mode="voice";
  m.voiceChecks=[{turn:10,kinds:["vision"],question:"How many stores?",status:"pending"}];
  const end=paceInterview(m,3000);
  assert.equal(end.voiceChecks?.[0].status,"unresolved");
  assert.equal(m.voiceChecks[0].status,"pending");
  assert.equal(end.dna?.approved,false);
  assert.deepEqual(end.coverage,m.coverage);
  const prompts=topUpQuestions(end);
  assert.ok(prompts.length<=7);
  for(const field of ["price","channels"])assert.ok(prompts.some(p=>p.field===field));
  const details=[{field:"price",answer:"Affordable"},{field:"channels",answer:"At the shop"}];
  assert.equal(validateTopUp(end,details)?.length,2);
  assert.equal(validateTopUp(end,[details[0],details[0]]),undefined);
  assert.equal(end.topUp,undefined);
});
