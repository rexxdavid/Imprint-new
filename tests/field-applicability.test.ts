import test from "node:test";
import assert from "node:assert/strict";
import {fieldReadiness,readinessSummary} from "../src/lib/evidence-readiness";
import type {SavedAnswer} from "../src/lib/adapt";
import type {Gap} from "../src/lib/followup";
const row=(questionId:number,answer:string,subKey=""):SavedAnswer=>({questionId,subKey,answer,source:"typed",presentedLead:"",presentedAsk:""});
test("model exemption stays provisional and cannot unlock a required deliverable",()=>{
 const gap:Gap={field:"price",questionId:10,status:"not_applicable",evidenceIds:[],reason:"Proposed free service",owner:"none",priority:2,blocking:false,question:null};
 const fields=fieldReadiness([],[],[gap],true);
 assert.equal(fields.find(f=>f.field==="price")?.applicability,"proposed_not_applicable");
 assert.ok(readinessSummary(fields).product_card.unresolved.includes("price"));
 assert.equal(fieldReadiness([],[],[gap],false).find(f=>f.field==="price")?.applicability,"unconfirmed");
});
test("explicit field-specific exemption differs from generic unknown and combined answer",()=>{
 const fields=fieldReadiness([row(18,"Not applicable"),row(6,"Not sure"),row(10,"N/A")],[],[],true);
 assert.equal(fields.find(f=>f.field==="heritage")?.applicability,"explicit_not_applicable");
 assert.equal(fields.find(f=>f.field==="audience")?.applicability,"unconfirmed");
 assert.equal(fields.find(f=>f.field==="price")?.applicability,"unconfirmed");
 assert.ok(fields.every(f=>!f.confirmed));
});
