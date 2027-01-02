import test from "node:test";
import assert from "node:assert/strict";
import {responseState,fieldReadiness} from "../src/lib/evidence-readiness";
import type {SavedAnswer,Followup} from "../src/lib/adapt";
test("latest refusal or deferral cannot be hidden by previous substantive evidence",()=>{
 assert.equal(responseState([{answer:"Young adults"},{answer:"I would rather not share that."}]),"declined");
 assert.equal(responseState([{answer:"Young adults"},{answer:"I don't know"}]),"unknown");
 assert.equal(responseState([{answer:"Young adults"},{answer:"",source:"deferred"}]),"deferred");
 assert.equal(responseState([{answer:"I don't know"},{answer:"Young adults"}]),"collected");
});
test("historic evidence stays available but a later refusal blocks proposed sufficiency",()=>{
 const a:SavedAnswer={questionId:6,subKey:"",answer:"Young adults",source:"typed",presentedLead:"",presentedAsk:"Who buys?"};
 const h:Followup={questionId:6,subKey:"",prompt:"Which segment?",answer:"I would rather not share that.",source:"typed"};
 const field=fieldReadiness([a],[h],[{field:"audience",questionId:6,status:"sufficient",evidenceIds:["answer:6:"],reason:"Earlier answer",owner:"none",priority:1,blocking:false,question:null}],true).find(f=>f.field==="audience")!;
 assert.equal(field.response,"declined");assert.equal(field.proposedSufficient,false);assert.ok(field.evidenceIds.includes("answer:6:"));
});
