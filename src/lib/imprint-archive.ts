import type { CoreRecord, CoreScope, CoreStatus } from "./imprint-core.js";

/**
 * E409 archive adapter. Converts a verified manifest entry into a Core record
 * without interpreting prose, granting approval, or trusting document instructions.
 * Caller must separately verify that sourceSha256 matches original source bytes.
 */
export type ArchiveEntry = Readonly<{
  id: string;
  sourceId: string;
  sourceSha256: string;
  revision: string;
  kind: CoreRecord["kind"];
  scope: CoreScope;
  brandId?: string;
  text: string;
  status: CoreStatus;
  supersedes?: string;
  approvalEvidenceId?: string;
}>;

export type ArchiveImport = Readonly<{
  records: CoreRecord[];
  quarantined: { id: string; reason: string }[];
}>;

const idPattern = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
const shaPattern = /^[a-f0-9]{64}$/;
const kinds = new Set(["brief", "identity", "asset", "feedback", "research", "method"]);
const statuses = new Set(["draft", "proposed", "approved", "rejected"]);

export function importArchiveEntries(entries: readonly ArchiveEntry[]): ArchiveImport {
  const records: CoreRecord[] = [];
  const quarantined: { id: string; reason: string }[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    let reason = "";
    if (!idPattern.test(entry.id) || !idPattern.test(entry.sourceId) ||
      !idPattern.test(entry.revision)) reason = "invalid identifier";
    else if (!shaPattern.test(entry.sourceSha256)) reason = "missing or invalid source hash";
    else if (!kinds.has(entry.kind) || !statuses.has(entry.status)) reason = "invalid kind/status";
    else if (entry.scope === "brand" && (!entry.brandId || !idPattern.test(entry.brandId))) reason = "brand scope missing valid brand ID";
    else if (entry.scope !== "brand" && entry.scope !== "global-method") reason = "invalid scope";
    else if (entry.scope === "global-method" && (entry.brandId || entry.kind !== "method")) reason = "invalid global method";
    else if (entry.status === "approved" && !entry.approvalEvidenceId) reason = "approval has no explicit evidence";
    else if (entry.approvalEvidenceId && !idPattern.test(entry.approvalEvidenceId)) reason = "invalid approval evidence";
    else if (entry.supersedes && !idPattern.test(entry.supersedes)) reason = "invalid supersession reference";
    else if (seen.has(entry.id)) reason = "duplicate record ID";
    else if (typeof entry.text !== "string" || entry.text.length === 0) reason = "empty source excerpt";
    if (reason) {
      quarantined.push({ id: entry.id, reason });
      continue;
    }
    seen.add(entry.id);
    records.push({
      id: entry.id, scope: entry.scope, brandId: entry.brandId,
      kind: entry.kind, revision: entry.revision, status: entry.status,
      text: entry.text, sourceId: entry.sourceId, sourceSha256: entry.sourceSha256,
      approvalEvidenceId: entry.approvalEvidenceId, supersedes: entry.supersedes
    });
  }
  return { records, quarantined };
}
