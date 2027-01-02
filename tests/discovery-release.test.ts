import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createSession,createRepeatInterview,adminSession} from "../src/lib/sessions";
import {sql,resetLocalDbForTests} from "../src/lib/db";
import {discoveryHandover,evidenceHash} from "../src/lib/interview-state";
import type {Gap} from "../src/lib/followup";
import type {SavedAnswer} from "../src/lib/adapt";
test("research gaps are not client questions and stale evidence cannot authorize production",()=>{
 const answer:SavedAnswer={questionId:6,subKey:"",answer:"Students",source:"typed",presentedLead:"",presentedAsk:"Who buys?"};
 const gap:Gap={field:"competitors",questionId:9,status:"researchable",evidenceIds:[],reason:"Independent market research needed",owner:"research",priority:2,blocking:false,question:null};
 const state={revision:1,evidence_hash:evidenceHash([answer],[]),pending:null,assessment:[gap]};
 const handover=discoveryHandover(state,[answer],[]);
 assert.equal(handover.research.length,1);assert.equal(handover.unresolved.length,0);assert.equal(handover.approved,false);
 const stale=discoveryHandover(state,[{...answer,answer:"Retailers"}],[]);
 assert.equal(stale.status,"stale");assert.equal(stale.research.length,0);assert.equal(stale.needsConsultant,true);
});
test("repeat invitation creates an independent session linked only for consultants",async()=>{
 await resetLocalDbForTests();
 try{
 const name="Synthetic "+randomUUID();
 const first=await createSession({name,email:"",mode:"write"},"repeat-test");assert.ok(first?.view);
 const parentId=first.view.id;
 assert.equal(await createRepeatInterview(parentId,"Repeat"),null);
 await sql("update sessions set phase='review' where id=$1",[parentId]);
 const link=await createRepeatInterview(parentId,"Synthetic repeat");assert.ok(link);
 const second=await createSession({name,email:"",mode:"voice",linkCode:link.code},"repeat-test");assert.ok(second?.view);
 assert.notEqual(second.view.id,parentId);assert.notEqual(second.token,first.token);
 assert.equal(second.view.history.length,0);
 assert.equal((await adminSession(second.view.id))?.record.discovery_repeat_parent,parentId);
 const history=(await adminSession(parentId))?.record.discovery_repeat_history as {id:string}[];
 assert.ok(history.some(r=>r.id===second.view!.id));
 assert.equal((await sql("select id from sessions where id=$1",[parentId])).length,1);
 }finally{await resetLocalDbForTests();}
});
