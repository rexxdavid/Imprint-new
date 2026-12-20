import { importArchiveEntries, type ArchiveEntry } from "./imprint-archive.js";
import type { CoreRecord } from "./imprint-core.js";
import { verifyArchiveSourceBytes } from "./imprint-source-integrity.js";

/** E422: prepare one authorized brand/source batch without any database access.
 * Returned records are snapshots, not references to mutable caller objects.
 * A provenance reference is not a new approval or a signed approval receipt.
 */
export function prepareVerifiedArchiveBatch(
  entries: readonly ArchiveEntry[],
  originalSourceBytes: Uint8Array,
  authorizedBrandId: string,
): CoreRecord[] {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(authorizedBrandId)) {
    throw new Error("Invalid authorized brand identifier");
  }
  if (!Array.isArray(entries) || entries.length < 1 || entries.length > 500) {
    throw new Error("Core archive batch must contain between 1 and 500 entries");
  }
  const imported = importArchiveEntries(entries);
  if (imported.quarantined.length || imported.records.length !== entries.length) {
    throw new Error("Core archive entry failed provenance validation");
  }
  const records = imported.records;
  if (records.some(record => record.scope !== "brand" || record.brandId !== authorizedBrandId)) {
    throw new Error("Core memory brand authorization mismatch");
  }
  const digest = records[0].sourceSha256!;
  if (records.some(record => record.sourceSha256 !== digest) ||
      !verifyArchiveSourceBytes(originalSourceBytes, digest)) {
    throw new Error("Core source bytes failed SHA-256 verification");
  }
  const sourceText = new TextDecoder("utf-8", { fatal: true }).decode(originalSourceBytes);
  if (records.some(record => !sourceText.includes(record.text))) {
    throw new Error("Core excerpt not found in verified source bytes");
  }
  return records;
}
