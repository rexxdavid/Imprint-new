import test from "node:test";
import assert from "node:assert/strict";
import {interviewEvidence,liveDecisionGap,validateLiveDecisionShape} from "../src/lib/interview-intelligence";
import type {SavedAnswer} from "../src/lib/adapt";
const a:SavedAnswer={questionId:6,subKey:"",answer:"Everyone",source:"typed",presentedAsk:"Who buys?",presentedLead:""};
const ev=interviewEvidence([a],[]);
const claim={evidenceId:ev[0].id,quote:"Everyone",subject:"buyers",temporal:"unspecified",polarity:"affirmed"};
const raw={gap:{field:"audience",status:"partial",evidenceIds:[ev[0].id],question:"Who is most likely to buy first?",claims:[claim]}};
test("live source spans are retained and fabricated spans rejected",()=>{
 assert.equal(validateLiveDecisionShape(raw,ev,ev[0].id,[]),true);
 assert.deepEqual(liveDecisionGap(raw,ev,a,[],ev[0].id)?.claims,[claim]);
 const fake={gap:{...raw.gap,claims:[{...claim,quote:"Teenagers"}]}};
 assert.equal(validateLiveDecisionShape(fake,ev,ev[0].id,[]),false);
 assert.equal(liveDecisionGap(fake,ev,a,[],ev[0].id),null);
});
