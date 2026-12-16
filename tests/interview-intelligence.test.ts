import {test} from "node:test";
import assert from "node:assert/strict";
import {interviewEvidence,selectInterviewGap,interviewPrompt} from "../src/lib/interview-intelligence";
import {TOPICS} from "../src/lib/followup";
import type {SavedAnswer,Prompt} from "../src/lib/adapt";
const answer:SavedAnswer={questionId:6,subKey:"",answer:"Everyone",source:"typed",presentedLead:"",presentedAsk:"Who buys from you?"};
const evidence=interviewEvidence([answer],[]);
const assessment={fields:Object.entries(TOPICS).map(([field,questionId])=>({field,questionId,status:field==="audience"?"partial":"not_applicable",evidenceIds:field==="audience"?[evidence[0].id]:[],reason:"Synthetic test",owner:field==="audience"?"client":"none",priority:1,blocking:field==="audience",question:field==="audience"?"Who is most likely to buy first?":null}))};
test("shared router asks a grounded follow-up for typed and reviewed voice answers",()=>{
 for(const source of ["typed","voice","voice + edited"]){
 const a={...answer,source};const gap=selectInterviewGap(assessment,interviewEvidence([a],[]),a,[]);assert.equal(gap?.field,"audience");
 const prompt=interviewPrompt({chapter:"Audience"} as Prompt,gap!,"");assert.equal(prompt.ask,prompt.spoken);assert.deepEqual(prompt.steps,[{say:prompt.ask}]);assert.equal(prompt.phase,"followup");
 }
});
test("rejects unsupported assessments, repeated questions, refusal and exhausted budget",()=>{
 assert.equal(selectInterviewGap(assessment,[],answer,[]),null);
 assert.equal(selectInterviewGap(assessment,evidence,{...answer,answer:"Not sure yet"},[]),null);
 const history=[{questionId:6,subKey:"",prompt:"Who is most likely to buy first?",answer:"Not sure",source:"typed"}];
 assert.equal(selectInterviewGap(assessment,evidence,answer,history),null);
 assert.equal(selectInterviewGap(assessment,evidence,answer,[...history,...history]),null);
 assert.equal(selectInterviewGap(assessment,evidence,{...answer,source:"deferred"},[]),null);
});
test("memory excludes deferred replies and raw voice transcripts",()=>{
 const result=interviewEvidence([{...answer,rawTranscript:"private raw audio text"}],[{questionId:6,subKey:"",prompt:"Q",answer:"skip",source:"deferred"},{questionId:6,subKey:"",prompt:"Q",answer:"Office workers",source:"voice"}]);
 assert.equal(result.length,2);assert.equal(result[1].text,"Office workers");assert.ok(!JSON.stringify(result).includes("private raw"));
});

import {derive} from "../src/lib/adapt";
import {localInterviewClarification} from "../src/lib/interview-intelligence";
test("offline clarification distinguishes vague differentiation and refuses deferred answers",()=>{
 const a={...answer,questionId:8,answer:"Quality"};
 assert.match(localInterviewClarification(a,[a],[])??"",/customer actually notice/);
 assert.equal(localInterviewClarification({...a,source:"deferred"},[a],[]),null);
 assert.equal(localInterviewClarification(a,[a],[{questionId:8,subKey:"",prompt:"Earlier question",answer:"Not sure",source:"typed"}]),null);
});
test("original interview derives the same contextual clarification for both modes on reload",()=>{
 const rows:SavedAnswer[]=[1,2,3,4,5,6,7,8].map(questionId=>({...answer,questionId,source:questionId===8?"typed":"deferred",answer:questionId===8?"Quality":""}));
 for(const mode of ["voice","write"] as const){
  const input={answers:rows,followups:[],freedom:"",mode,realtimeClarification:true};
  const first=derive(input).prompt;const reload=derive(input).prompt;
  assert.equal(first.phase,"followup");assert.equal(first.questionId,8);
  assert.match(first.ask,/customer actually notice/);assert.deepEqual(reload,first);
  assert.notEqual(derive({...input,followups:[{questionId:8,subKey:"",prompt:first.ask,answer:"We provide a two year repair service",source:"typed"}]}).prompt.questionId,8);
 }
});
