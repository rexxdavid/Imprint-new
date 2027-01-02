import test from "node:test";
import assert from "node:assert/strict";
import {buildFinalAssessment} from "../src/lib/followup-session";
import {TOPICS,type Gap,type Evidence} from "../src/lib/followup";
import type {SavedAnswer} from "../src/lib/adapt";
const a:SavedAnswer={questionId:6,subKey:"",answer:"Students",source:"typed",presentedAsk:"Who buys?",presentedLead:""};
const evidence:Evidence[]=[{id:"6:",questionId:6,subKey:"",text:"Students",source:"typed"}];
const gaps:Gap[]=Object.entries(TOPICS).map(([field,questionId])=>({field,questionId,status:field==="audience"?"sufficient":"unknown",evidenceIds:field==="audience"?["6:"]:[],reason:"Synthetic assessment",owner:"none",priority:2,blocking:false,question:null}));
test("final contract resolves assessment evidence identifiers and retains approval boundary",()=>{
 const r=buildFinalAssessment("revision",2,"review",[a],[],evidence,gaps);
 assert.equal(r.fields.find(f=>f.field==="audience")?.proposedSufficient,true);
 assert.equal(r.approved,false);assert.equal(r.schemaVersion,"discovery.final.v1");
});
test("stale assessment cannot enter active readiness",()=>{
 const r=buildFinalAssessment("new-revision",2,"stale",[a],[],evidence,gaps);
 assert.equal(r.fields.find(f=>f.field==="audience")?.proposedSufficient,false);
 assert.equal(r.status,"stale");assert.deepEqual(r.research,[]);
});
