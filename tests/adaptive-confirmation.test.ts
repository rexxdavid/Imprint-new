import test from "node:test";
import assert from "node:assert/strict";
import {adaptiveAudienceAsk} from "../src/lib/adaptive-confirmation";
import type {SavedAnswer} from "../src/lib/adapt";
const a=(answer:string,source="typed",questionId=1):SavedAnswer=>({questionId,subKey:"",answer,source,presentedAsk:"",presentedLead:""});
test("acknowledge earlier audience wording without claiming completeness",()=>{
 assert.match(adaptiveAudienceAsk([a("We sell to young professionals.")],[])??"",/focus on first/);
});
test("negated, hypothetical, deferred and future-topic evidence do not trigger cue",()=>{
 for(const row of [a("We do not sell to students."),a("We plan to sell to students."),a("We sell to students.","deferred"),a("We sell to students.","typed",7)]) assert.equal(adaptiveAudienceAsk([row],[]),null);
});
