import test from "node:test";
import assert from "node:assert/strict";
import {interpretNaming} from "../src/lib/adapt";
import {emptyStatus} from "../src/lib/status";
test("explicit settled name and no additional naming can close naming scope",()=>{
 assert.equal(interpretNaming("The name is final.",emptyStatus()).locked,true);
});
test("unknown naming scope is not equivalent to an explicit lock",()=>{
 assert.equal(interpretNaming("Not sure yet",emptyStatus()).locked,false);
});
test("collection naming is distinct from business naming",()=>{
 assert.equal(interpretNaming("We need a collection name",emptyStatus()).scope,"collection");
});
