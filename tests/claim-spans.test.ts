import test from "node:test";
import assert from "node:assert/strict";
import {validateClaimSpans,validateAssessment,TOPICS,type Gap} from "../src/lib/followup";
import {fieldReadiness} from "../src/lib/evidence-readiness";
import {interviewEvidence} from "../src/lib/interview-intelligence";
import type {SavedAnswer} from "../src/lib/adapt";
const a:SavedAnswer={questionId:1,subKey:"",answer:"We sell candles to young professionals in Lagos. We plan to sell in Ghana.",source:"typed",presentedAsk:"What do you sell?",presentedLead:""};
const ev=interviewEvidence([a],[]);
const claim={evidenceId:ev[0].id,quote:"young professionals in Lagos",subject:"candle buyers",temporal:"current",polarity:"affirmed"};
test("E336 exact source spans, rejects invented quotes and unknown references",()=>{
 assert.equal(validateClaimSpans([claim],ev,[ev[0].id])?.length,1);
 assert.equal(validateClaimSpans([{...claim,quote:"wealthy customers"}],ev,[ev[0].id]),null);
 assert.equal(validateClaimSpans([claim],ev,[]),null);
 assert.equal(validateClaimSpans([claim,claim],ev,[ev[0].id]),null);
});
test("E336 cross-question evidence stays a proposal; stale evidence disappears",()=>{
 const g:Gap={field:"audience",questionId:6,status:"sufficient",evidenceIds:[ev[0].id],reason:"reported buyers",owner:"none",priority:1,blocking:false,question:null,claims:validateClaimSpans([claim],ev,[ev[0].id])!};
 const field=fieldReadiness([a],[],[g],true).find(f=>f.field==="audience")!;
 assert.equal(field.crossQuestion.length,1);assert.equal(field.confirmed,false);assert.equal(field.proposedSufficient,false);
 assert.equal(fieldReadiness([a],[],[g],false).find(f=>f.field==="audience")!.claims.length,0);
});
test("E336 strict assessment requires supporting spans",()=>{
 const fields=Object.entries(TOPICS).map(([field,questionId])=>({field,questionId,status:"unknown",evidenceIds:[],reason:"not established",owner:"none",priority:2,blocking:false,question:null,claims:[]}));
 assert.ok(validateAssessment({fields},ev,true));
 const audience=fields.find(f=>f.field==="audience")!;
 Object.assign(audience,{status:"sufficient",evidenceIds:[ev[0].id]});
 assert.ok(!validateAssessment({fields},ev,true)?.some(row=>row.field==="audience"));
 Object.assign(audience,{claims:[claim]});
 assert.ok(validateAssessment({fields},ev,true));
});
