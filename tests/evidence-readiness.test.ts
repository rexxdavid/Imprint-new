import test from "node:test";
import assert from "node:assert/strict";
import {fieldReadiness,readinessSummary,responseState} from "../src/lib/evidence-readiness";
import type {SavedAnswer} from "../src/lib/adapt";
import type {Gap} from "../src/lib/followup";
const row=(questionId:number,answer:string,subKey="",source="typed"):SavedAnswer=>({questionId,subKey,answer,source,presentedAsk:"",presentedLead:""});
const gap=(field:string,questionId:number,evidenceIds:string[]):Gap=>({field,questionId,evidenceIds,status:"sufficient",reason:"Synthetic proposal",owner:"none",priority:1,blocking:false,question:null});
test("E334 field response and assessment states remain distinct",()=>{
 const fields=fieldReadiness([row(10,"","price","deferred"),row(10,"Website","channel"),row(6,"I don't know"),row(8,"Quality")],[],[gap("price",10,["answer:10:channel"]),gap("channels",10,["answer:10:channel"]),gap("audience",6,["answer:6:"])],true);
 const get=(f:string)=>fields.find(x=>x.field===f)!;
 assert.equal(get("price").response,"deferred");assert.equal(get("price").proposedSufficient,false);
 assert.equal(get("channels").proposedSufficient,true);
 assert.equal(get("audience").response,"unknown");assert.equal(get("audience").proposedSufficient,false);
 assert.equal(get("differentiation").assessment,"not_assessed");assert.equal(get("differentiation").proposedSufficient,false);
 assert.equal(responseState([row(6,"Prefer not to answer")]),"declined");
 assert.equal(readinessSummary(fields).product_card.approved,false);
});
test("E334 stale assessment and legacy combined answer cannot establish readiness",()=>{
 const a=[row(10,"Affordable online"),row(6,"Local students")];
 const fields=fieldReadiness(a,[],[gap("audience",6,["answer:6:"]),gap("price",10,["answer:10:"])],false);
 assert.equal(fields.find(f=>f.field==="audience")?.proposedSufficient,false);
 assert.equal(fields.find(f=>f.field==="price")?.response,"missing");
 assert.ok(fields.every(f=>!f.confirmed));
});
