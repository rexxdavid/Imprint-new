import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { importArchiveEntries, type ArchiveEntry } from "../src/lib/imprint-archive.js";
import { queryBrandMemory } from "../src/lib/imprint-memory-query.js";

test("verified historical V107 rejection stays rejected and brand-scoped",async()=>{
 const fixture=JSON.parse(await readFile("fixtures/core/verified-archive-e413.json","utf8")) as {
  source_sha256:string; entries:ArchiveEntry[]
 };
 assert.equal(fixture.entries.length,1);
 assert.equal(fixture.entries[0].sourceSha256,fixture.source_sha256);
 const result=importArchiveEntries(fixture.entries);
 assert.equal(result.quarantined.length,0);
 assert.equal(result.records[0].status,"rejected");
 assert.equal(result.records[0].scope,"brand");
 assert.equal(queryBrandMemory(result.records,{brandId:"orange-room"}).length,0);
 assert.equal(queryBrandMemory(result.records,{brandId:"chop-yard",statuses:["approved"]}).length,0);
 assert.equal(queryBrandMemory(result.records,{brandId:"chop-yard",statuses:["rejected"]}).length,1);
});
