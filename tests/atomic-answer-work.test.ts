import test from "node:test";
import assert from "node:assert/strict";
import {createSession,saveStatus,saveAnswer} from "../src/lib/sessions";
import {sql,resetLocalDbForTests} from "../src/lib/db";
import {answerWorkKey,readAnalysisWork} from "../src/lib/analysis-work";
test("E333 accepted answer and durable intent share one database write and key",async()=>{
 await resetLocalDbForTests();
 try{
 const c=await createSession({name:"Synthetic atomic write",email:"",mode:"write"});assert.ok(c?.view);
 await saveStatus(c.token,{startingFromScratch:true},true);
 await sql("update sessions set semantic_consent=true where id=$1",[c.view.id]);
 await saveAnswer(c.token,{text:"We sell Àdùn candles in Lagos.",source:"typed"});
 const [a]=await sql<{question_id:number;sub_key:string;answer:string;source:string;presented_ask:string;presented_lead:string}>("select * from answers where session_id=$1",[c.view.id]);
 assert.equal(a.answer,"We sell Àdùn candles in Lagos.");
 const work=await readAnalysisWork(c.view.id);
 assert.equal(work.length,1);
 assert.equal(work[0].evidence_key,answerWorkKey({questionId:a.question_id,subKey:a.sub_key,answer:a.answer,source:a.source,presentedAsk:a.presented_ask,presentedLead:a.presented_lead}));
 assert.equal(work[0].state,"pending");
 }finally{await resetLocalDbForTests();}
});
