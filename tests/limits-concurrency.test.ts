import test from "node:test";
import assert from "node:assert/strict";
import {allow} from "../src/lib/limits";
import {resetLocalDbForTests,sql} from "../src/lib/db";
test("E329 atomic limiter admits only the configured number and resets expired buckets",async()=>{
 await resetLocalDbForTests();
 try{
 const outcomes=await Promise.all(Array.from({length:16},()=>allow("synthetic-concurrent",5,60000)));
 assert.equal(outcomes.filter(Boolean).length,5);
 assert.equal(await allow("synthetic-concurrent",5,60000),false);
 await sql("update request_limits set window_start=now()-interval '2 minutes' where bucket=$1",["synthetic-concurrent"]);
 const next=await Promise.all(Array.from({length:9},()=>allow("synthetic-concurrent",5,60000)));
 assert.equal(next.filter(Boolean).length,5);
 assert.equal(await allow("synthetic-other",1,60000),true);
 assert.equal(await allow("synthetic-invalid",0,60000),false);
 }finally{await resetLocalDbForTests();}
});
