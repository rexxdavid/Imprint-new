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
