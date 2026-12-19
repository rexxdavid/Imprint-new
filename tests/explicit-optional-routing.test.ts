import test from "node:test";
import assert from "node:assert/strict";
import {explicitOptionalSkip} from "../src/lib/adaptive-confirmation";
import type {SavedAnswer} from "../src/lib/adapt";
const a=(answer:string,questionId=1,source="typed"):SavedAnswer=>({questionId,subKey:"",answer,source,presentedLead:"",presentedAsk:""});
test("explicit optional omission does not imply critical field coverage",()=>{
 const rows=[a("Please skip my founder story.")];
 assert.ok(explicitOptionalSkip(3,rows,[]));
 assert.equal(explicitOptionalSkip(6,rows,[]),null);
 assert.equal(explicitOptionalSkip(10,rows,[]),null);
});
test("quoted, hypothetical, stale or deferred requests do not omit questions",()=>{
 for(const rows of [[a("Someone said please skip my founder story.")],[a("Please skip my founder story.",1,"deferred")],[a("Please skip my founder story."),a("I changed my mind.",2)]])assert.equal(explicitOptionalSkip(3,rows,[]),null);
});
