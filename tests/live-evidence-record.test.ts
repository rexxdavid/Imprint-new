import test from "node:test";
import assert from "node:assert/strict";
import {liveEvidenceRecord} from "../src/lib/live-evidence-record";
import type {SavedAnswer,Followup} from "../src/lib/adapt";
const a:SavedAnswer={questionId:6,subKey:"",answer:"Everyone",source:"typed",presentedAsk:"Who buys?",presentedLead:""};
const turn:Followup={questionId:6,subKey:"",prompt:"Who buys first?",answer:"Students",evidenceProposal:{field:"audience",questionId:6,status:"partial",evidenceIds:["answer:6:"],claims:[{evidenceId:"answer:6:",quote:"Everyone",subject:"buyers",temporal:"unspecified",polarity:"affirmed"}],reason:"Clarify audience",owner:"client",priority:1,blocking:false,question:"Who buys first?"}};
test("answered live proposal retains historical source attribution without confirmation",()=>{
 const r=liveEvidenceRecord([a],[turn])[0];
 assert.equal(r.sourceLinkValid,true);assert.equal(r.confirmed,false);
 assert.equal(r.sourceSpans[0].quote,"Everyone");
});
test("edited source invalidates historical source link",()=>{
 const r=liveEvidenceRecord([{...a,answer:"Teachers"}],[turn])[0];
 assert.equal(r.sourceLinkValid,false);assert.deepEqual(r.sourceSpans,[]);
});
