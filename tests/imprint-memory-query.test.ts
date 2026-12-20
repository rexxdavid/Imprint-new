import assert from "node:assert/strict";
import test from "node:test";
import { approvedBrandMemory, queryBrandMemory } from "../src/lib/imprint-memory-query.js";
import type { CoreRecord } from "../src/lib/imprint-core.js";
const data:CoreRecord[]=[
 {id:"cy-rejected",scope:"brand",brandId:"chop-yard",kind:"feedback",revision:"v107",status:"rejected",text:"Synthetic rejection",sourceId:"test"},
 {id:"cy-approved",scope:"brand",brandId:"chop-yard",kind:"identity",revision:"v91",status:"approved",text:"Synthetic approval",sourceId:"test",approvalEvidenceId:"fixture-approval"},
 {id:"tor-approved",scope:"brand",brandId:"orange-room",kind:"identity",revision:"v1",status:"approved",text:"Other brand",sourceId:"test"},
 {id:"rova-draft",scope:"brand",brandId:"rova",kind:"brief",revision:"v1",status:"draft",text:"Draft",sourceId:"test"},
 {id:"global-method",scope:"global-method",kind:"method",revision:"v1",status:"proposed",text:"Proposed shared method",sourceId:"test"},
];
test("Chop Yard retrieval cannot see TOR or Rova",()=>{
 const hits=queryBrandMemory(data,{brandId:"chop-yard"});
 assert.deepEqual(hits.map(x=>x.record.id),["cy-approved","cy-rejected"]);
});
test("rejections remain available for learning, but not as approvals",()=>{
 const all=queryBrandMemory(data,{brandId:"chop-yard"});
 assert.equal(all.some(x=>x.record.status==="rejected"),true);
 assert.deepEqual(approvedBrandMemory(data,"chop-yard").map(x=>x.record.id),["cy-approved"]);
});
test("global methodology requires explicit opt-in and remains proposed",()=>{
 assert.equal(queryBrandMemory(data,{brandId:"rova"}).length,1);
 const hits=queryBrandMemory(data,{brandId:"rova",includeGlobalMethods:true});
 assert.equal(hits.length,2);
 assert.equal(hits.find(x=>x.record.id==="global-method")?.record.status,"proposed");
});
test("source provenance is returned with hits",()=>{
 const hit=approvedBrandMemory(data,"chop-yard")[0];
 assert.equal(hit.evidence.approvalEvidenceId,"fixture-approval");
 assert.equal(hit.evidence.sourceId,"test");
});
test("kind filtering and strict bounds",()=>{
 assert.equal(queryBrandMemory(data,{brandId:"chop-yard",kinds:["feedback"]}).length,1);
 assert.throws(()=>queryBrandMemory(data,{brandId:"chop-yard",limit:501}),/limit/);
});
