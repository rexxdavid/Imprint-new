import test from "node:test";
import assert from "node:assert/strict";
import {validateConfirmation,confirmedAnswer} from "../src/lib/semantic-confirmation";
import type {Evidence} from "../src/lib/followup";
const evidence:Evidence[]=[{id:"answer:1:",questionId:1,subKey:"",text:"Our main customers are university students.",source:"typed"}];
const raw={field:"audience",questionId:6,subKey:"",action:"confirm_covered",claims:[{evidenceId:"answer:1:",quote:"Our main customers are university students.",subject:"buyers",temporal:"current",polarity:"affirmed"}],question:"Is that still correct?"};
test("explicit confirmation reuses exact source text without accepting a negative or ambiguous reply",()=>{
 const c=validateConfirmation(raw,evidence,{phase:"question",questionId:6,subKey:"",input:"text"},[])!;
 assert.ok(c);
 assert.equal(confirmedAnswer(c,"Yes, that's correct."),evidence[0].text);
 assert.equal(confirmedAnswer(c,"No"),null);
 assert.equal(confirmedAnswer(c,"Yes, but only graduates"),null);
});
test("confirmation cannot replace a multi-field question",()=>{
 assert.equal(validateConfirmation({...raw,field:"location",questionId:5},evidence,{phase:"question",questionId:5,subKey:"",input:"text"},[]),null);
});
