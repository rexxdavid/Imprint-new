import assert from "node:assert/strict";
import test from "node:test";
import { approvedBrief, retrieveCoreRecords, routeCoreTask, type CoreRecord } from "../src/lib/imprint-core.js";

const records: CoreRecord[] = [
  { id:"a-brief-v1", scope:"brand", brandId:"a", kind:"brief", revision:"v1", status:"approved", text:"Original", sourceId:"client-a" },
  { id:"a-brief-v2", scope:"brand", brandId:"a", kind:"brief", revision:"v2", status:"draft", text:"Unapproved change", sourceId:"client-a" },
  { id:"b-brief-v1", scope:"brand", brandId:"b", kind:"brief", revision:"v1", status:"approved", text:"Private B", sourceId:"client-b" },
  { id:"method-1", scope:"global-method", kind:"method", revision:"v1", status:"approved", text:"Preserve originals", sourceId:"archive" },
  { id:"a-research", scope:"brand", brandId:"a", kind:"research", revision:"r1", status:"approved", supersedes:"a-brief-v1", text:"Sourced findings", sourceId:"research-log" },
  { id:"a-identity", scope:"brand", brandId:"a", kind:"identity", revision:"i1", status:"approved", supersedes:"a-brief-v1", text:"Locked identity", sourceId:"approval-log" }
];
test("brand isolation and global methodology", () => {
  const visible = retrieveCoreRecords(records,"a");
  assert.equal(visible.some(x=>x.brandId==="b"),false);
  assert.equal(visible.some(x=>x.id==="method-1"),true);
  assert.equal(records.length,6);
});
test("draft does not supersede approved brief", () => {
  assert.equal(approvedBrief(records,"a","v1")?.id,"a-brief-v1");
  assert.equal(approvedBrief(records,"a","v2"),undefined);
});
test("research blocked until explicit exact-revision approval", () => {
  assert.equal(routeCoreTask(records,{brandId:"a",task:"research",briefRevision:"v2"}).ready,false);
  assert.equal(routeCoreTask(records,{brandId:"a",task:"research",briefRevision:"v1"}).ready,true);
});
test("research cannot use another brand approval", () => {
  assert.equal(routeCoreTask(records,{brandId:"b",task:"strategy",briefRevision:"v1"}).ready,false);
});
test("studio requires identity; naming is conditional", () => {
  assert.equal(routeCoreTask(records,{brandId:"a",task:"studio",briefRevision:"v1"}).ready,true);
  assert.equal(routeCoreTask(records,{brandId:"a",task:"naming",briefRevision:"v1",namingInScope:false}).ready,false);
});
test("duplicate approved brief fails closed", () => {
  const duplicate={...records[0],id:"another-approval"};
  assert.throws(()=>approvedBrief([...records,duplicate],"a","v1"),/Ambiguous/);
});
test("unapproved research cannot unlock strategy", () => {
  const draft=records.map(x=>x.id==="a-research"?{...x,status:"draft" as const}:x);
  assert.equal(routeCoreTask(draft,{brandId:"a",task:"strategy",briefRevision:"v1"}).ready,false);
});
test("invalid identifier is rejected",()=>assert.throws(()=>retrieveCoreRecords(records,"../b"),/Invalid/));
