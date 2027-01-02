import test from "node:test";
import assert from "node:assert/strict";
import {liveQuestionAllowed} from "../src/lib/interview-intelligence";
test("E353 reserves final followup for contradiction",()=>{
 for(let i=0;i<5;i++)assert.equal(liveQuestionAllowed(i,"partial"),true);
 assert.equal(liveQuestionAllowed(5,"partial"),false);
 assert.equal(liveQuestionAllowed(5,"contradictory"),true);
 assert.equal(liveQuestionAllowed(6,"contradictory"),false);
});
