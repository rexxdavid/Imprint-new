import assert from "node:assert/strict";
import test from "node:test";
import { importArchiveEntries, type ArchiveEntry } from "../src/lib/imprint-archive.js";

const sample: ArchiveEntry = {
  id:"chop-yard-feedback-v107", sourceId:"master-v110", sourceSha256:"a".repeat(64),
  revision:"v107", scope:"brand", brandId:"chop-yard", kind:"feedback",
  status:"rejected", text:"Header too big; poll must remain native"
};
test("rejected evidence is retained, not promoted", () => {
  const out=importArchiveEntries([sample]);
  assert.equal(out.records[0]?.status,"rejected");
  assert.equal(out.quarantined.length,0);
});
test("unproven approval is quarantined", () => {
  const out=importArchiveEntries([{...sample,status:"approved"}]);
  assert.equal(out.records.length,0);
  assert.match(out.quarantined[0].reason,/approval/);
});
test("explicitly evidenced approval is retained", () => {
  const out=importArchiveEntries([{...sample,status:"approved",approvalEvidenceId:"client-signoff-v107"}]);
  assert.equal(out.records[0].status,"approved");
});
test("brand-specific content cannot be imported as global method", () => {
  const out=importArchiveEntries([{...sample,scope:"global-method"}]);
  assert.equal(out.records.length,0);
});
test("invalid hashes, duplicate IDs, missing brand IDs are quarantined", () => {
  const out=importArchiveEntries([sample,sample,{...sample,id:"bad-hash",sourceSha256:"x"},
    {...sample,id:"missing-brand",brandId:undefined}]);
  assert.equal(out.records.length,1);
  assert.equal(out.quarantined.length,3);
});
test("unapproved method is not silently approved", () => {
  const out=importArchiveEntries([{...sample,id:"global-lesson",scope:"global-method",brandId:undefined,
    kind:"method",status:"proposed"}]);
  assert.equal(out.records[0].status,"proposed");
});

test("source hash and approval provenance survive import", () => {
  const entry={...sample,id:"approved-with-source",status:"approved" as const,
    approvalEvidenceId:"signed-revision-01"};
  const out=importArchiveEntries([entry]);
  assert.equal(out.records[0].sourceSha256,"a".repeat(64));
  assert.equal(out.records[0].approvalEvidenceId,"signed-revision-01");
});
