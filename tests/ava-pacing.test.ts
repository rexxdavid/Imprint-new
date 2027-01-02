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

function established() {
  const m=fixture("A bakery for shift workers.",6);
  for(const row of m.coverage) {
    if(!["brand","offer","audience","need","difference","origin","vision"].includes(row.field))continue;
    row.status="confirmed";
    row.evidence=[{turn:1,quote:m.turns[0].answer}];
    m.turns[0].assessment.push(row);
  }
  return m;
}

test("43 seconds left can still fit one short question about an unresolved objective",()=>{
  for(const mode of ["voice","write"] as const) {
    const m=established();
    for (const turn of m.turns) turn.mode=mode;
    m.focus="price";
    m.question="How would you describe your prices?";
    const goal=m.coverage.find(r=>r.field==="vision")!;
    goal.status="missing";
    goal.evidence=[];
    const next=paceInterview(m,43_000);
    assert.equal(next.focus,"vision");
    assert.ok(!next.done && next.question.length<75 && next.question.endsWith("?"));
    const deadline=paceInterview(next,0);
    assert.equal(deadline.done,true);
    assert.equal(deadline.question,"");
    assert.equal(deadline.pacing?.reason,"deadline");
    assert.deepEqual(deadline.coverage,m.coverage);
  }
});

test("the last 90 seconds protect both buying decisions, never presuming two answers",()=>{
  const m=established(),copy=structuredClone(m);
  const next=paceInterview(m,90000);
  assert.equal(next.focus,"price");
  assert.match(next.question,/pay and where can they buy/i);
  assert.deepEqual(next.coverage,copy.coverage);
  assert.deepEqual(m,copy);
  for (const [answered,missing] of [["price","channels"],["channels","price"]]) {
    const half=established();
    half.coverage.find(row=>row.field===answered)!.status="confirmed";
    const single=paceInterview(half,90000);
    assert.equal(single.focus,missing);
    assert.doesNotMatch(single.question,/pay and where/);
  }
  const slow=established();
  slow.turns=slow.turns.slice(0,3);
  assert.equal(paceInterview(slow,150000).focus,"price");
  assert.equal(paceInterview(slow,260000),slow);
  assert.equal(paceInterview(slow,15000).done,true);
});

test("pricing never preempts clarification and only unresolved questions reopen",()=>{
  const m=established();
  m.voiceChecks=[{turn:5,kinds:["vision"],status:"pending",question:"Did I hear that right?"}];
  assert.equal(paceInterview(m,110000).focus,"origin");
  delete m.voiceChecks;
  const next=paceInterview(m,90000);
  m.turns.push({id:7,focus:next.focus,question:next.question,mode:"voice",answer:"Skip this.",assessment:[]});
  const closed=paceInterview(m,5000);
  assert.ok(!topUpQuestions(closed).some(q=>["price","channels"].includes(q.field)));
  assert.equal(validateTopUp(closed,[{field:"price",answer:"Budget"}]),undefined);
  const old={...established(),done:true};
  const available=topUpQuestions(old);
  assert.deepEqual(available.slice(0,2).map(q=>q.field),["price","channels"]);
  const saved=validateTopUp(old,[{field:"channels",answer:"WhatsApp, Retail"}]);
  assert.equal(saved?.length,1);
  const pending=topUpQuestions({...old,topUp:saved}).map(q=>q.field);
  assert.ok(pending.includes("price"));
  assert.ok(!pending.includes("channels"));
});
