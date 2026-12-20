import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { importArchiveEntries, type ArchiveEntry } from "../src/lib/imprint-archive.js";
import { evaluateMemoryRecall } from "../src/lib/imprint-memory-evaluation.js";

test("historical Chop Yard recall returns approved benchmarks without rejected V107",async()=>{
 const manifest=JSON.parse(await readFile("fixtures/core/verified-archive-e413.json","utf8")) as {entries:ArchiveEntry[]};
 const imported=importArchiveEntries(manifest.entries);
 assert.equal(imported.quarantined.length,0);
 const cases=[
  {name:"approved Chop Yard",brandId:"chop-yard",statuses:["approved"] as const,
   expectedIds:["chop-yard-v104-approved-story","chop-yard-v106-approved-story"],
   forbiddenIds:["chop-yard-v107-rejected-feedback"]},
  {name:"rejected Chop Yard",brandId:"chop-yard",statuses:["rejected"] as const,
   expectedIds:["chop-yard-v107-rejected-feedback"],
   forbiddenIds:["chop-yard-v104-approved-story","chop-yard-v106-approved-story"]},
  {name:"Orange Room isolation",brandId:"orange-room",statuses:["approved","rejected"] as const,
   expectedIds:[],forbiddenIds:manifest.entries.map(x=>x.id)},
  {name:"Rova isolation",brandId:"rova",statuses:["approved","rejected"] as const,
   expectedIds:[],forbiddenIds:manifest.entries.map(x=>x.id)}
 ];
 const results=evaluateMemoryRecall(imported.records,cases);
 assert.equal(results.length,4);
 assert.ok(results.every(x=>x.passed),JSON.stringify(results));
});
test("recall evaluation detects contaminated approvals",()=>{
 const records=importArchiveEntries([{
  id:"leak",sourceId:"fixture",sourceSha256:"a".repeat(64),revision:"v1",
  kind:"feedback",scope:"brand",brandId:"chop-yard",text:"wrong approval",status:"approved",
  approvalEvidenceId:"synthetic"
 }]).records;
 const [result]=evaluateMemoryRecall(records,[{name:"must be empty",brandId:"chop-yard",
  statuses:["approved"],expectedIds:[]}]);
 assert.equal(result.passed,false);
 assert.deepEqual(result.unexpected,["leak"]);
});

test("Orange Room proposed brief is visible only under its own status and brand",async()=>{
 const manifest=JSON.parse(await readFile("fixtures/core/verified-archive-e413.json","utf8")) as {entries:ArchiveEntry[]};
 const records=importArchiveEntries(manifest.entries).records;
 const results=evaluateMemoryRecall(records,[
  {name:"Orange Room proposed",brandId:"orange-room",statuses:["proposed"],
   expectedIds:["orange-room-v214-proposed-brief"]},
  {name:"Chop Yard proposed",brandId:"chop-yard",statuses:["proposed"],expectedIds:[]},
  {name:"Orange Room approved",brandId:"orange-room",statuses:["approved"],expectedIds:[]}
 ]);
 assert.ok(results.every(x=>x.passed),JSON.stringify(results));
});

test("Rova selection remains proposed, never a Chop Yard or Orange Room approval",async()=>{
 const manifest=JSON.parse(await readFile("fixtures/core/verified-archive-e413.json","utf8")) as {entries:ArchiveEntry[]};
 const records=importArchiveEntries(manifest.entries).records;
 const cases=[
  {name:"Rova proposed",brandId:"rova",statuses:["proposed"] as const,expectedIds:["rova-v137-selected-direction"]},
  {name:"Rova approved",brandId:"rova",statuses:["approved"] as const,expectedIds:[]},
  {name:"Chop Yard proposed",brandId:"chop-yard",statuses:["proposed"] as const,expectedIds:[]}
 ];
 assert.ok(evaluateMemoryRecall(records,cases).every(x=>x.passed));
});
