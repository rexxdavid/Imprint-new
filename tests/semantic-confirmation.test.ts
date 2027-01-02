import test from "node:test";
import assert from "node:assert/strict";
import {validateConfirmation} from "../src/lib/semantic-confirmation";
import type {Evidence} from "../src/lib/followup";
const e:Evidence[]=[{id:"answer:1:",questionId:1,subKey:"",text:"We sell candles to students.",source:"typed"}];
const next={phase:"question",questionId:6,subKey:"",input:"text"} as const;
const raw={field:"audience",questionId:6,subKey:"",claims:[{evidenceId:e[0].id,quote:"students",subject:"buyers",temporal:"current",polarity:"affirmed"}],question:"Which students should we focus on first?"};
test("next-question confirmation needs exact earlier evidence and target scope",()=>{
 assert.ok(validateConfirmation(raw,e,next,[]));
 assert.equal(validateConfirmation({...raw,questionId:7},e,next,[]),null);
 assert.equal(validateConfirmation({...raw,claims:[{...raw.claims[0],quote:"teachers"}]},e,next,[]),null);
 assert.equal(validateConfirmation(raw,e,{...next,input:"split10"},[]),null);
 assert.equal(validateConfirmation(raw,e,next,[raw.question]),null);
});
