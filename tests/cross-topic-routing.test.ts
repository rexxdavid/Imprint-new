import test from "node:test";
import assert from "node:assert/strict";
import {interviewEvidence,liveDecisionGap} from "../src/lib/interview-intelligence";
import type {SavedAnswer,Followup} from "../src/lib/adapt";
const answer=(questionId:number,subKey:string,text:string):SavedAnswer=>({questionId,subKey,answer:text,source:"typed",presentedAsk:"Original question",presentedLead:""});
const price=answer(10,"price","Our retail candles cost 15000 naira.");
const current=answer(14,"","Our retail candles cost 50000 naira.");
const evidence=interviewEvidence([price,current],[]);
const raw={gap:{field:"price",status:"contradictory",evidenceIds:evidence.map(e=>e.id),question:"Which price is current for your retail candles?"}};
test("cross-topic contradiction is attributed to the actual price field",()=>{
 const result=liveDecisionGap(raw,evidence,current,[],evidence[1].id);
 assert.equal(result?.questionId,10);
 assert.equal(result?.field,"price");
});
test("cross-topic clarification respects target field budget",()=>{
 const history:Followup[]=[1,2].map(i=>({questionId:10,subKey:"price",prompt:"Earlier question "+i,answer:"Retail price",source:"typed"}));
 assert.equal(liveDecisionGap(raw,evidence,current,history,evidence[1].id),null);
});
