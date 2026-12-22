import test from "node:test";
import assert from "node:assert/strict";
import { activity, avaSummary, briefReadiness, studioSummary, reportText, supportedQuote, type AvaReport, type AvaReceipt } from "../src/lib/ava-report";

const report: AvaReport = {
  memory: {
    done:true, dna:{approved:false,proposals:[],assumptions:[],plans:[],facts:[],unresolved:[],research:[]},
    turns:[{id:1,mode:"voice",answer:"Keep our logo.",question:"What should stay?",focus:"brand",assessment:[]},
      {id:2,mode:"write",answer:"Only the lettering.",question:"Which part?",focus:"brand",assessment:[]}],
    usage:[], question:"",focus:"",
    coverage:[
      {area:1,field:"brand",status:"confirmed",evidence:[{turn:1,quote:"Keep our logo."}]},
      {area:1,field:"offer",status:"partial",evidence:[]},
      {area:2,field:"price",status:"declined",evidence:[]},
      {area:3,field:"naming",status:"not_applicable",evidence:[]},
      {area:4,field:"launch",status:"planned",evidence:[]},
    ],
  },
  spoken:{1:"Which part?"},audit:[],attempts:2,voice_attempts:1,approval:"Unapproved",updated_at:"",receipts:[],
};

test("Ava summary counts unique applicable areas and keeps completion separate from coverage",()=>{
  assert.deepEqual(avaSummary(report.memory),{supported:2,applicable:3,areas:4,turns:2,voices:1,done:true,channel:"Voice and text"});
  assert.equal(avaSummary({...report.memory,done:false,turns:[]}).channel,"Preparation");
});

test("Quotes require the right answer and verbatim text",()=>{
  assert.ok(supportedQuote(report.memory,2,"the lettering"));
  assert.ok(!supportedQuote(report.memory,1,"the lettering"));
  assert.ok(!supportedQuote(report.memory,1,""));
  assert.ok(!supportedQuote(report.memory,2,"THE LETTERING"));
  assert.ok(!supportedQuote(report.memory,2,"Which part?"));
});

test("Text export follows the saved evidence and never inserts an unsupported quote",()=>{
  const copy=structuredClone(report);
  copy.memory.coverage[0].evidence.push({turn:9,quote:"invented"});
  const text=reportText(copy);
  for(const snippet of ["Draft for consultant review","Which part?","Only the lettering.","Source needs review","Cost unavailable","Declined"])assert.ok(text.includes(snippet));
  assert.doesNotMatch(text,/invented|NaN|undefined/);
});

test("Usage counts each reading once and never turns missing costs into zero cost",()=>{
  const r:AvaReceipt={mode:"voice",revision:1,started_at:"",ended_at:null,outcome:"complete",
    usage:[{model:"supervisor",inputTokens:3,outputTokens:2,costUSD:.002},
      {transport:"realtime-alpha",transcriptionCostUsd:.001,estimatedUsd:.003,inputTokens:8,outputTokens:10}]};
  const a=activity([r]);
  assert.equal(a.subtotal,.005);
  assert.equal(a.input,11);
  assert.equal(a.output,12);
  assert.equal(a.estimates,1);
  assert.equal(a.unpriced,0);
  const partial=activity([r,{...r,outcome:"audio_interrupted",usage:[]}]);
  assert.ok(partial.unpriced>0 && partial.incompleteTokens);
  assert.equal(partial.subtotal,.005);
  assert.equal(activity([]).priced,0);
});

test("Readiness uses verified essentials, one identity slot, current status and no answer-count bonus",()=>{
  const m=structuredClone(report.memory);
  assert.equal(briefReadiness({...m,turns:[]}).score,null);
  assert.equal(briefReadiness(m).score,11);
  const value=m.coverage[0];
  m.coverage.push({...value},{...value,field:"feeling"},{...value,field:"values"},
    {...value,field:"need",status:"corrected"},{...value,field:"channels",status:"planned"},
    {...value,field:"audience",evidence:[{turn:2,quote:"Keep our logo."}]});
  const result=briefReadiness(m);
  assert.equal(result.confirmed,3);
  assert.equal(result.plans.length,1);
  assert.equal(result.score,39);
  assert.equal(result.gaps.length,5);
  const listed=studioSummary({done:m.done,turns:m.turns.map(({mode})=>({mode})),
    coverage:m.coverage.map(({field,status,area,evidence})=>({field,status,area,
      verified:evidence.some(e=>supportedQuote(m,e.turn,e.quote))}))});
  assert.equal(listed.score,result.score);
  assert.ok(!JSON.stringify(listed).includes("Keep our logo."));
  m.coverage.push({...value,status:"contradiction"});
  assert.equal(briefReadiness(m).score,28);
  assert.equal(briefReadiness(m).conflict,true);
});

test("Only grounded answers across all nine essentials yield 100",()=>{
  const m=structuredClone(report.memory);
  m.coverage=["brand","offer","audience","need","difference","launch","price","channels","values"].map(field=>({...m.coverage[0],field}));
  assert.equal(briefReadiness(m).score,100);
  for(const status of ["partial","assumption","declined","unknown","research","contradiction","missing","founder_note"] as const) {
    m.coverage[1].status=status;
    assert.equal(briefReadiness(m).score,89);
  }
});
