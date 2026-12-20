import type { CoreRecord } from "./imprint-core.js";
import { retrieveCoreRecords } from "./imprint-core.js";

/** E412: deterministic evidence retrieval, not generative recall. */
export type MemoryQuery = Readonly<{
  brandId: string;
  kinds?: readonly CoreRecord["kind"][];
  statuses?: readonly CoreRecord["status"][];
  includeGlobalMethods?: boolean;
  limit?: number;
}>;
export type MemoryHit = Readonly<{
  record: CoreRecord;
  evidence: { sourceId: string; sourceSha256?: string; approvalEvidenceId?: string };
}>;

export function queryBrandMemory(
  records: readonly CoreRecord[],
  query: MemoryQuery,
): MemoryHit[] {
  const limit = query.limit ?? 100;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500) {
    throw new Error("Memory query limit must be between 1 and 500");
  }
  const visible = retrieveCoreRecords(records, query.brandId);
  return visible
    .filter((record) => query.includeGlobalMethods === true || record.scope === "brand")
    .filter((record) => !query.kinds || query.kinds.includes(record.kind))
    .filter((record) => !query.statuses || query.statuses.includes(record.status))
    .sort((a, b) => a.id.localeCompare(b.id))
    .slice(0, limit)
    .map((record) => ({
      record,
      evidence: {
        sourceId: record.sourceId,
        sourceSha256: record.sourceSha256,
        approvalEvidenceId: record.approvalEvidenceId,
      },
    }));
}

/** Global methodology is never implicitly available to a brand query. */
export function approvedBrandMemory(
  records: readonly CoreRecord[],
  brandId: string,
  kinds?: readonly CoreRecord["kind"][],
): MemoryHit[] {
  return queryBrandMemory(records, { brandId, kinds, statuses: ["approved"] });
}
