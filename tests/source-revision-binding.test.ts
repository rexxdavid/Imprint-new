import test from "node:test";
import assert from "node:assert/strict";
import {sourceBindings} from "../src/lib/live-evidence-record";
import type {Evidence} from "../src/lib/followup";
test("full source binding changes even when the selected quote survives an edit",()=>{
 const e:Evidence={id:"answer:6:",questionId:6,subKey:"",text:"We sell to students",source:"typed"};
 assert.notDeepEqual(sourceBindings([e],[e.id]),sourceBindings([{...e,text:"We no longer sell to students"}],[e.id]));
 assert.deepEqual(sourceBindings([e],["missing"]),{});
});
