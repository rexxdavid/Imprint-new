import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID, createHash } from "node:crypto";
import { appendVerifiedArchiveMemory, readBrandCoreMemory, searchPersistedBrandMemory } from "../src/lib/imprint-memory-store.js";
import type { ArchiveEntry } from "../src/lib/imprint-archive.js";

const source=Buffer.from("IMPRINT E411 synthetic archive source");
const sha=createHash("sha256").update(source).digest("hex");
function fixture(brandId:string,id:string):ArchiveEntry {
  return {id,sourceId:"synthetic-e411",sourceSha256:sha,revision:"v1",
    scope:"brand",brandId,kind:"feedback",status:"rejected",
    text:"IMPRINT E411 synthetic archive source"};
}
test("verified records persist, survive read, and remain tenant-isolated",async()=>{
  const brandA="test-a-"+randomUUID();
  const brandB="test-b-"+randomUUID();
  const id="record-"+randomUUID();
  await appendVerifiedArchiveMemory(fixture(brandA,id),source,brandA);
  const a=await readBrandCoreMemory(brandA);
  const b=await readBrandCoreMemory(brandB);
  assert.equal(a.find(x=>x.id===id)?.status,"rejected");
  assert.equal(a.find(x=>x.id===id)?.sourceSha256,sha);
  assert.equal(b.some(x=>x.id===id),false);
});
test("wrong source bytes fail before any write",async()=>{
  const brand="test-"+randomUUID(),id="record-"+randomUUID();
  await assert.rejects(
    appendVerifiedArchiveMemory(fixture(brand,id),Buffer.from("tampered"),brand),/SHA-256/);
  assert.equal((await readBrandCoreMemory(brand)).some(x=>x.id===id),false);
});
test("wrong brand is denied",async()=>{
  const brand="test-"+randomUUID(),id="record-"+randomUUID();
  await assert.rejects(
    appendVerifiedArchiveMemory(fixture(brand,id),source,"other-"+randomUUID()),/authorization/);
});
test("unproven approval cannot persist",async()=>{
  const brand="test-"+randomUUID(),id="record-"+randomUUID();
  await assert.rejects(
    appendVerifiedArchiveMemory({...fixture(brand,id),status:"approved"},source,brand),/provenance/);
});
test("duplicate record ID cannot overwrite historical record",async()=>{
  const brand="test-"+randomUUID(),id="record-"+randomUUID(),entry=fixture(brand,id);
  await appendVerifiedArchiveMemory(entry,source,brand);
  await assert.rejects(appendVerifiedArchiveMemory(entry,source,brand));
  assert.equal((await readBrandCoreMemory(brand)).filter(x=>x.id===id).length,1);
});

test("persisted memory query returns original provenance and enforces brand boundary",async()=>{
 const brand="test-"+randomUUID(),other="test-"+randomUUID(),id="record-"+randomUUID();
 await appendVerifiedArchiveMemory(fixture(brand,id),source,brand);
 const hits=await searchPersistedBrandMemory({brandId:brand,kinds:["feedback"]});
 assert.equal(hits.find(x=>x.record.id===id)?.evidence.sourceSha256,sha);
 assert.equal((await searchPersistedBrandMemory({brandId:other})).some(x=>x.record.id===id),false);
 await assert.rejects(searchPersistedBrandMemory({brandId:brand,includeGlobalMethods:true}),/separately authorized/);
});

test("fabricated excerpt is rejected even when source hash matches",async()=>{
 const brand="test-"+randomUUID(),id="record-"+randomUUID();
 await assert.rejects(
  appendVerifiedArchiveMemory({...fixture(brand,id),text:"invented approval"},source,brand),
  /excerpt not found/
 );
});
