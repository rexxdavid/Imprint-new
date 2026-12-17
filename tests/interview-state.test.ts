import {test} from "node:test";
import assert from "node:assert/strict";
import {createSession} from "../src/lib/sessions";
import {resetLocalDbForTests,sql} from "../src/lib/db";
import {readInterviewState,pendingFor,saveInterviewProposal,claimInterviewRevision,consumeInterviewQuestion} from "../src/lib/interview-state";
import {TOPICS} from "../src/lib/followup";
import {interviewEvidence} from "../src/lib/interview-intelligence";
import type {SavedAnswer} from "../src/lib/adapt";
test("semantic proposal reload, stale revisions, evidence changes and duplicate claims",async()=>{
 await resetLocalDbForTests();
 try{
 const session=await createSession({name:"Synthetic semantic state",email:"",mode:"write"},"semantic-test");
 assert.ok(session);
 const [row]=await sql<{id:string}>("select id from sessions where respondent_name=$1",["Synthetic semantic state"]);
 const answer:SavedAnswer={questionId:6,subKey:"",answer:"Everyone",source:"typed",presentedLead:"",presentedAsk:"Who buys from you?"};
 const evidence=interviewEvidence([answer],[]);
 const assessment={fields:Object.entries(TOPICS).map(([field,questionId])=>({field,questionId,status:field==="audience"?"partial":"not_applicable",evidenceIds:field==="audience"?[evidence[0].id]:[],reason:"Synthetic test",owner:field==="audience"?"client":"none",priority:1,blocking:field==="audience",question:field==="audience"?"Who is most likely to buy first?":null}))};
 assert.equal(await saveInterviewProposal(row.id,0,[answer],[],answer,assessment),true);
 assert.equal(await saveInterviewProposal(row.id,0,[answer],[],answer,assessment),false);
 const state=await readInterviewState(row.id);assert.ok(state);
 assert.equal(state.revision,1);
 assert.equal(pendingFor(state,[answer],[])?.gap.question,"Who is most likely to buy first?");
 assert.equal(pendingFor(state,[{...answer,answer:"Local students"}],[]),null);
 assert.equal(pendingFor(state,[answer],[{questionId:6,subKey:"",prompt:"Follow up",answer:"",source:"deferred"}]),null);
 const results=await Promise.all([claimInterviewRevision(row.id,1),claimInterviewRevision(row.id,1)]);
 assert.equal(results.filter(Boolean).length,1);
 assert.equal(await claimInterviewRevision(row.id,2),false);
 }finally{await resetLocalDbForTests();}
});

test("E329 semantic followup preserves original edited voice transcript",async()=>{
 await resetLocalDbForTests();
 try{
 const session=await createSession({name:"Synthetic voice evidence",email:"",mode:"voice"},"semantic-test");
 assert.ok(session?.view);
 const id=session.view.id;
 const answer:SavedAnswer={questionId:6,subKey:"",answer:"Everyone",source:"typed",presentedLead:"",presentedAsk:"Who buys from you?"};
 const assessment={fields:Object.entries(TOPICS).map(([field,questionId])=>({field,questionId,status:field==="audience"?"partial":"not_applicable",evidenceIds:field==="audience"?["answer:6:"]:[],reason:"Synthetic test",owner:field==="audience"?"client":"none",priority:1,blocking:field==="audience",question:field==="audience"?"Who is most likely to buy first?":null}))};
 assert.equal(await saveInterviewProposal(id,0,[answer],[],answer,assessment),true);
 const state=await readInterviewState(id);assert.ok(state);
 assert.equal(await consumeInterviewQuestion(id,state,[answer],[],{revision:state.revision,questionId:6,subKey:"",source:"voice + edited",text:"Local students",rawTranscript:"Local student"}),true);
 const [saved]=await sql<{followups:{answer:string;rawTranscript:string;source:string}[]}>("select followups from sessions where id=$1",[id]);
 assert.equal(saved.followups[0].answer,"Local students");
 assert.equal(saved.followups[0].rawTranscript,"Local student");
 assert.equal(saved.followups[0].source,"voice + edited");
 }finally{await resetLocalDbForTests();}
});
