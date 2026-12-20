import assert from "node:assert/strict";
import test from "node:test";
import { createHash, randomUUID } from "node:crypto";
import type { ArchiveEntry } from "../src/lib/imprint-archive.js";
import { prepareVerifiedArchiveBatch } from "../src/lib/imprint-archive-verification.js";
import { appendVerifiedArchiveMemoryBatch, readBrandCoreMemory } from "../src/lib/imprint-memory-store.js";

const source = Buffer.from("E422 synthetic archive: rejected original. Proposed direction. Explicitly approved fixture.");
const digest = createHash("sha256").update(source).digest("hex");
const brand = () => "e422-" + randomUUID();
const id = () => "e422-" + randomUUID();
function entry(brandId: string, recordId = id()): ArchiveEntry {
  return { id: recordId, sourceId: "synthetic-e422", sourceSha256: digest,
    revision: "v1", scope: "brand", brandId, kind: "feedback",
    status: "rejected", text: "rejected original." };
}

test("batch preserves original text, status, hash and explicit approval references", async () => {
  const tenant = brand();
  const entries: ArchiveEntry[] = [
    entry(tenant),
    { ...entry(tenant), status: "proposed", text: "Proposed direction." },
    { ...entry(tenant), status: "approved", text: "Explicitly approved fixture.",
      approvalEvidenceId: "synthetic-e422-approval" },
  ];
  const result = await appendVerifiedArchiveMemoryBatch(entries, source, tenant);
  assert.equal(result.inserted, 3);
  assert.deepEqual(result.recordIds, entries.map(record => record.id));
  const restored = await readBrandCoreMemory(tenant);
  for (const original of entries) {
    const actual = restored.find(record => record.id === original.id)!;
    assert.equal(actual.text, original.text);
    assert.equal(actual.status, original.status);
    assert.equal(actual.sourceSha256, digest);
    assert.equal(actual.approvalEvidenceId, original.approvalEvidenceId);
  }
  assert.deepEqual(await readBrandCoreMemory(brand()), []);
});

test("late existing-ID conflict rolls back earlier inserts without replacing history", async () => {
  const tenant = brand(), existing = entry(tenant), first = entry(tenant);
  await appendVerifiedArchiveMemoryBatch([existing], source, tenant);
  await assert.rejects(appendVerifiedArchiveMemoryBatch([
    first, { ...existing, status: "proposed", text: "Proposed direction." },
  ], source, tenant));
  const rows = await readBrandCoreMemory(tenant);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, existing.id);
  assert.equal(rows[0].status, "rejected");
  assert.equal(rows[0].text, existing.text);
});

test("mixed-brand batch fails as a whole", async () => {
  const tenant = brand(), other = brand();
  await assert.rejects(appendVerifiedArchiveMemoryBatch(
    [entry(tenant), entry(other)], source, tenant), /authorization/);
  assert.deepEqual(await readBrandCoreMemory(tenant), []);
  assert.deepEqual(await readBrandCoreMemory(other), []);
});

test("a forged excerpt anywhere in a batch prevents all writes", async () => {
  const tenant = brand();
  await assert.rejects(appendVerifiedArchiveMemoryBatch(
    [entry(tenant), { ...entry(tenant), text: "invented client claim" }],
    source, tenant), /excerpt/);
  assert.deepEqual(await readBrandCoreMemory(tenant), []);
});

test("tampered bytes and mixed source digests fail closed", async () => {
  const tenant = brand();
  await assert.rejects(appendVerifiedArchiveMemoryBatch(
    [entry(tenant)], Buffer.concat([source, Buffer.from("changed")]), tenant), /SHA-256/);
  await assert.rejects(appendVerifiedArchiveMemoryBatch(
    [entry(tenant), { ...entry(tenant), sourceSha256: "a".repeat(64) }],
    source, tenant), /SHA-256/);
  assert.deepEqual(await readBrandCoreMemory(tenant), []);
});

test("duplicate IDs and an unsupported approval reject the entire batch", async () => {
  const tenant = brand(), original = entry(tenant);
  await assert.rejects(appendVerifiedArchiveMemoryBatch(
    [original, original], source, tenant), /provenance/);
  await assert.rejects(appendVerifiedArchiveMemoryBatch(
    [original, { ...entry(tenant), status: "approved" }], source, tenant), /provenance/);
  assert.deepEqual(await readBrandCoreMemory(tenant), []);
});

test("empty, over-limit and invalid authorization batches are refused", () => {
  const tenant = brand();
  assert.throws(() => prepareVerifiedArchiveBatch([], source, tenant), /1 and 500/);
  assert.throws(() => prepareVerifiedArchiveBatch(
    Array.from({ length: 501 }, () => entry(tenant)), source, tenant), /1 and 500/);
  assert.throws(() => prepareVerifiedArchiveBatch([entry(tenant)], source, " "), /identifier/);
});

test("prepared records cannot be changed by mutating caller-owned entries", () => {
  const tenant = brand(), mutable = { ...entry(tenant) };
  const records = prepareVerifiedArchiveBatch([mutable], source, tenant);
  mutable.text = "changed after verification";
  mutable.brandId = brand();
  assert.equal(records[0].text, "rejected original.");
  assert.equal(records[0].brandId, tenant);
});

test("concurrent conflicting batches commit one complete winner, never half a loser", async () => {
  const tenant = brand(), sharedId = id(), a = entry(tenant), b = entry(tenant);
  const results = await Promise.allSettled([
    appendVerifiedArchiveMemoryBatch([a, entry(tenant, sharedId)], source, tenant),
    appendVerifiedArchiveMemoryBatch([b, entry(tenant, sharedId)], source, tenant),
  ]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  assert.equal(results.filter(result => result.status === "rejected").length, 1);
  const restored = await readBrandCoreMemory(tenant);
  assert.equal(restored.length, 2);
  assert.equal(restored.filter(record => record.id === sharedId).length, 1);
  assert.equal(restored.filter(record => record.id === a.id || record.id === b.id).length, 1);
});
