import { sql, transaction } from "./db.js";
import { retrieveCoreRecords, type CoreRecord } from "./imprint-core.js";
import { importArchiveEntries, type ArchiveEntry } from "./imprint-archive.js";
import { verifyArchiveSourceBytes } from "./imprint-source-integrity.js";
import { queryBrandMemory, type MemoryHit, type MemoryQuery } from "./imprint-memory-query.js";

/**
 * E411 internal persistence. Trusted server callers must authorize brandId
 * before calling; this module deliberately exposes no public API.
 */
export async function appendVerifiedArchiveMemory(
  entry: ArchiveEntry,
  originalSourceBytes: Uint8Array,
  authorizedBrandId: string,
): Promise<void> {
  if (!verifyArchiveSourceBytes(originalSourceBytes, entry.sourceSha256)) {
    throw new Error("Core source bytes failed SHA-256 verification");
  }
  const sourceText = new TextDecoder("utf-8", { fatal: true }).decode(originalSourceBytes);
  if (!sourceText.includes(entry.text)) {
    throw new Error("Core excerpt not found in verified source bytes");
  }
  if (entry.scope !== "brand" || entry.brandId !== authorizedBrandId) {
    throw new Error("Core memory brand authorization mismatch");
  }
  const result = importArchiveEntries([entry]);
  if (result.quarantined.length || result.records.length !== 1) {
    throw new Error("Core archive entry failed provenance validation");
  }
  const record = result.records[0];
  await transaction(async () => {
    await sql(
      `insert into imprint_core_memory
       (id,brand_id,scope,kind,revision,status,source_id,source_sha256,
        approval_evidence_id,supersedes,body)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [record.id, authorizedBrandId, record.scope, record.kind,
       record.revision, record.status, record.sourceId, record.sourceSha256,
       record.approvalEvidenceId ?? null, record.supersedes ?? null, record.text],
    );
  });
}

/** Explicit brand-filtered retrieval; no cross-brand search or write APIs. */
export async function readBrandCoreMemory(authorizedBrandId: string): Promise<CoreRecord[]> {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(authorizedBrandId)) {
    throw new Error("Invalid authorized brand identifier");
  }
  const rows = await sql<{
    id:string; brand_id:string; scope:"brand"; kind:CoreRecord["kind"];
    revision:string; status:CoreRecord["status"]; source_id:string;
    source_sha256:string; approval_evidence_id:string|null;
    supersedes:string|null; body:string;
  }>(
    `select id,brand_id,scope,kind,revision,status,source_id,source_sha256,
            approval_evidence_id,supersedes,body
       from imprint_core_memory
      where brand_id=$1 and scope='brand'
      order by created_at asc,id asc`,
    [authorizedBrandId],
  );
  const records:CoreRecord[] = rows.map(row=>({
    id:row.id,brandId:row.brand_id,scope:row.scope,kind:row.kind,
    revision:row.revision,status:row.status,sourceId:row.source_id,
    sourceSha256:row.source_sha256,approvalEvidenceId:row.approval_evidence_id ?? undefined,
    supersedes:row.supersedes ?? undefined,text:row.body,
  }));
  return retrieveCoreRecords(records,authorizedBrandId);
}

/** Query persisted brand records through the same strict in-memory filters. */
export async function searchPersistedBrandMemory(query: MemoryQuery): Promise<MemoryHit[]> {
  const records = await readBrandCoreMemory(query.brandId);
  // Global methods are deliberately not retrieved by this tenant-only store.
  if (query.includeGlobalMethods) {
    throw new Error("Global methodology requires a separately authorized review");
  }
  return queryBrandMemory(records, query);
}
