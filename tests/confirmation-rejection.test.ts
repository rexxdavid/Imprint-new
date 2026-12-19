import test from "node:test";
import assert from "node:assert/strict";
import {needsOriginalQuestion,confirmedAnswer,type Confirmation} from "../src/lib/semantic-confirmation";
const c:Confirmation={field:"audience",questionId:6,subKey:"",claims:[{evidenceId:"answer:1:",quote:"University students",subject:"buyers",temporal:"current",polarity:"affirmed"}],question:"Is that correct?",action:"confirm_covered"};
test("rejection and ambiguous short replies return to the original question",()=>{for(const text of ["No","Not quite","Maybe","Yes but no"])assert.equal(needsOriginalQuestion(c,text),true);assert.equal(needsOriginalQuestion(c,"Yes, that's correct"),false);assert.equal(needsOriginalQuestion(c,"Our actual customers are working parents and teachers"),false);});
test("explicit optional applicability confirmation does not manufacture business facts",()=>{const optional={...c,action:"confirm_not_applicable" as const};assert.equal(confirmedAnswer(optional,"Yes"),"Not applicable");assert.equal(confirmedAnswer(optional,"No"),null);});
