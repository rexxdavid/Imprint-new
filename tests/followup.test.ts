import { test } from "node:test";
import assert from "node:assert/strict";
import { followupEvidence, validateAssessment, nextFollowup, TOPICS, type Gap } from "../src/lib/followup";
const evidence=followupEvidence([{questionId:6,subKey:"",answer:"Everyone matters",source:"typed",presentedLead:"",presentedAsk:"Who buys?"},{questionId:7,subKey:"",answer:"",source:"deferred",presentedLead:"",presentedAsk:"Need?",rawTranscript:"private"}]);
function assessment():Gap[]{return Object.entries(TOPICS).map(([field,questionId])=>({field,questionId,status:"not_applicable",evidenceIds:[],reason:"Synthetic fixture",owner:"none",priority:3,blocking:false,question:null}));}
function sample(){const rows=assessment();Object.assign(rows.find(x=>x.field==="audience")!,{status:"partial",evidenceIds:["6:"],owner:"client",priority:1,blocking:true,question:"Who has purchased most often?"});Object.assign(rows.find(x=>x.field==="competitors")!,{status:"researchable",owner:"research"});return rows;}
test("only submitted text enters assessment; deferrals and raw transcript excluded",()=>{assert.equal(evidence.length,1);assert.equal(evidence[0].text,"Everyone matters");assert.equal("rawTranscript" in evidence[0],false);});
test("valid proposal routes blocker and research separately",()=>{const rows=validateAssessment({fields:sample()},evidence)!;assert.ok(rows);const result=nextFollowup(rows,[]);assert.equal(result.next?.field,"audience");assert.equal(result.research[0].field,"competitors");assert.equal(result.approved,false);});
test("reject invented evidence and missing/duplicate topic",()=>{const rows=sample();rows[0].evidenceIds=["invented"];assert.equal(validateAssessment({fields:rows},evidence),null);assert.equal(validateAssessment({fields:sample().slice(1)},evidence),null);const duplicate=sample();duplicate[1]=duplicate[0];assert.equal(validateAssessment({fields:duplicate},evidence),null);});
test("defer and attempt limits stop questioning but retain blockers",()=>{const rows=sample();for(const attempts of [[{field:"audience",answer:"",deferred:true}],[{field:"audience",answer:"unsure",deferred:false},{field:"audience",answer:"unsure",deferred:false}]]){const result=nextFollowup(rows,attempts);assert.equal(result.next,null);assert.equal(result.needsConsultant,true);assert.equal(result.approved,false);}});
test("session budget and research never become client questions",()=>{const rows=sample();assert.equal(nextFollowup(rows,[{field:"offer",answer:"x",deferred:false}],{turns:1,perField:2}).next,null);const invalid=sample();Object.assign(invalid.find(x=>x.field==="competitors")!,{status:"partial",owner:"client",question:"Name a competitor"});assert.equal(validateAssessment({fields:invalid},evidence),null);});

test("E330 a contradiction requires at least two distinct evidence references",()=>{
 const rows=sample();Object.assign(rows.find(x=>x.field==="audience")!,{status:"contradictory"});
 assert.equal(validateAssessment({fields:rows},evidence),null);
});
