import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { importArchiveEntries, type ArchiveEntry } from "../src/lib/imprint-archive.js";
import { queryBrandMemory } from "../src/lib/imprint-memory-query.js";

test("historical V104/V106 approvals and V107 rejection retain exact status and scope",async()=>{
 const fixture=JSON.parse(await readFile("fixtures/core/verified-archive-e413.json","utf8")) as {
  source_sha256:string; entries:ArchiveEntry[]
 };
 assert.equal(fixture.entries.length,5);
 assert.ok(fixture.entries.every(x=>x.sourceSha256===fixture.source_sha256));
 const result=importArchiveEntries(fixture.entries);
 assert.equal(result.quarantined.length,0);
 assert.equal(queryBrandMemory(result.records,{brandId:"orange-room",statuses:["approved"]}).length,0);
 assert.equal(queryBrandMemory(result.records,{brandId:"orange-room",statuses:["proposed"]}).length,1);
 assert.equal(queryBrandMemory(result.records,{brandId:"rova",statuses:["proposed"]}).length,1);
 assert.equal(queryBrandMemory(result.records,{brandId:"rova",statuses:["approved"]}).length,0);
 const approved=queryBrandMemory(result.records,{brandId:"chop-yard",statuses:["approved"]});
 const rejected=queryBrandMemory(result.records,{brandId:"chop-yard",statuses:["rejected"]});
 assert.deepEqual(approved.map(x=>x.record.revision),["v104","v106"]);
 assert.deepEqual(rejected.map(x=>x.record.revision),["v107"]);
 assert.ok(approved.every(x=>x.evidence.approvalEvidenceId?.startsWith("studio-training-v220-review-table-")));
 assert.ok(rejected.every(x=>!x.evidence.approvalEvidenceId));
});
