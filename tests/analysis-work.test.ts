import test from "node:test";
import assert from "node:assert/strict";
import {createSession} from "../src/lib/sessions";
import {sql,resetLocalDbForTests} from "../src/lib/db";
import {enqueueAnalysis,readAnalysisWork,claimAnalysis,finishAnalysis,cancelAnalysis} from "../src/lib/analysis-work";
import type {SavedAnswer} from "../src/lib/adapt";
test("E331 separate durable price and channel work, duplicate claims, expiry and cancellation",async()=>{
 await resetLocalDbForTests();
 try{
 const c=await createSession({name:"Synthetic work ledger",email:"",mode:"write"});assert.ok(c?.view);
 const id=c.view.id;
 const price:SavedAnswer={questionId:10,subKey:"price",answer:"Mid-range",source:"typed",presentedAsk:"Price?",presentedLead:""};
 const channel={...price,subKey:"channel",answer:"Website",presentedAsk:"Where?"};
 await enqueueAnalysis(id,price);assert.equal((await readAnalysisWork(id)).length,0);
 await sql("update sessions set semantic_consent=true where id=$1",[id]);
 await enqueueAnalysis(id,price);await enqueueAnalysis(id,channel);await enqueueAnalysis(id,price);
 const work=await readAnalysisWork(id);assert.equal(work.length,2);
 const p=work.find(w=>w.sub_key==="price")!, ch=work.find(w=>w.sub_key==="channel")!;
 const claims=await Promise.all([claimAnalysis(id,p),claimAnalysis(id,p)]);
 assert.equal(claims.filter(x=>x!==null).length,1);
 await finishAnalysis(id,p,1,"complete");
 assert.equal((await readAnalysisWork(id)).find(w=>w.sub_key==="channel")?.state,"pending");
 assert.equal(await claimAnalysis(id,ch),1);
 await sql("update discovery_analysis_work set lease_until=now()-interval '1 second' where session_id=$1 and sub_key='channel'",[id]);
 assert.equal(await claimAnalysis(id,ch),2);
 await finishAnalysis(id,ch,1,"complete");
 assert.equal((await readAnalysisWork(id)).find(w=>w.sub_key==="channel")?.state,"running");
 await cancelAnalysis(id);
 assert.equal((await readAnalysisWork(id)).find(w=>w.sub_key==="channel")?.state,"cancelled");
 await finishAnalysis(id,ch,2,"complete");
 assert.equal((await readAnalysisWork(id)).find(w=>w.sub_key==="channel")?.state,"cancelled");
 }finally{await resetLocalDbForTests();}
});

test("E332 exhausted leases become unavailable and price is ordered before channel",async()=>{
 await resetLocalDbForTests();
 try{
 const c=await createSession({name:"Synthetic exhausted lease",email:"",mode:"write"});assert.ok(c?.view);
 const id=c.view.id;
 const price:SavedAnswer={questionId:10,subKey:"price",answer:"Mid-range",source:"typed",presentedAsk:"Price?",presentedLead:""};
 await sql("update sessions set semantic_consent=true where id=$1",[id]);
 await enqueueAnalysis(id,{...price,subKey:"channel",answer:"Website"});await enqueueAnalysis(id,price);
 const work=await readAnalysisWork(id);assert.equal(work[0].sub_key,"price");
 await sql("update discovery_analysis_work set state='running',attempts=2,lease_until=now()-interval '1 second' where session_id=$1 and sub_key='price'",[id]);
 assert.equal((await readAnalysisWork(id))[0].state,"unavailable");
 assert.equal(await claimAnalysis(id,work[1]),1);
 }finally{await resetLocalDbForTests();}
});
