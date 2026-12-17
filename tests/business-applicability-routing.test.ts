import test from "node:test";
import assert from "node:assert/strict";
import {validateConfirmation,confirmedAnswer,needsOriginalQuestion} from "../src/lib/semantic-confirmation";
import type {Evidence} from "../src/lib/followup";
const evidence:Evidence[]=[{id:"answer:1:",questionId:1,subKey:"",text:"Our service has no pricing or fees.",source:"typed"}];
const raw={field:"price",questionId:10,subKey:"price",action:"confirm_not_applicable",claims:[{evidenceId:"answer:1:",quote:evidence[0].text,subject:"pricing",temporal:"current",polarity:"affirmed"}],question:"Does pricing not apply?"};
test("price applicability requires explicit confirmation and stays scoped",()=>{const c=validateConfirmation(raw,evidence,{phase:"question",questionId:10,subKey:"price",input:"text"},[])!;assert.ok(c);assert.equal(confirmedAnswer(c,"Not applicable"),"Not applicable");assert.equal(confirmedAnswer(c,"No"),null);assert.equal(needsOriginalQuestion(c,"No, we actually charge corporate sponsors"),true);assert.equal(validateConfirmation(raw,evidence,{phase:"question",questionId:10,subKey:"channel",input:"text"},[]),null);});
