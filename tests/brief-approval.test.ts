import test from "node:test";
import assert from "node:assert/strict";
import {buildReviewHandoff} from "../src/lib/review-handoff";
import {checkBriefApprovalRequest} from "../src/lib/brief-approval";
function fixture(): Record<string, unknown> {
 return {session_id:"synthetic-approval",raw_answers:[{questionId:1,subKey:"",answer:"Candles",source:"typed"}],review_draft:{items:[{key:"1:",original:"Candles",reviewed:"Candles",status:"confirmed"}],gaps:[]},discovery_final:{status:"review",evidenceRevision:"synthetic",unresolved:[],research:[{field:"competitors",reason:"Research market"}]}};
}
function check(record: Record<string, unknown>) {
 const packet=buildReviewHandoff(record);
 return checkBriefApprovalRequest(packet,{sessionId:packet.sessionId,revision:packet.revision,explicitlyApproved:true});
}
test("eligible snapshot does not itself become approved",()=>{
 const packet=buildReviewHandoff(fixture());
 assert.equal(check(fixture()).eligible,true);
 assert.equal(packet.approved,false);
 assert.equal(packet.productionAllowed,false);
});
test("reject stale revision, other session and absent explicit approval",()=>{
 const packet=buildReviewHandoff(fixture());
 for(const request of [{sessionId:"other",revision:packet.revision,explicitlyApproved:true},{sessionId:packet.sessionId,revision:"old",explicitlyApproved:true},{sessionId:packet.sessionId,revision:packet.revision,explicitlyApproved:false}]) assert.equal(checkBriefApprovalRequest(packet,request).eligible,false);
});
test("reject missing, stale and incomplete evidence",()=>{
 assert.equal(check({}).eligible,false);
 const r=fixture(); r.discovery_final={status:"stale",evidenceRevision:"old"}; assert.equal(check(r).eligible,false);
 const s=fixture(); s.review_draft={items:[],gaps:[]}; assert.equal(check(s).eligible,false);
});
test("reject blocking clarification, draft gaps and continuation",()=>{
 const r=fixture(); r.discovery_final={status:"review",evidenceRevision:"synthetic",unresolved:[{field:"audience",blocking:true}]}; assert.ok(check(r).blockers.includes("client_clarification_required"));
 const s=fixture(); (s.review_draft as {gaps:string[]}).gaps=["Clarify scope"]; assert.ok(check(s).blockers.includes("review_gaps_unresolved"));
 const t=fixture(); t.discovery_continuation={state:"complete"}; assert.ok(check(t).blockers.includes("continuation_unconsolidated"));
});
