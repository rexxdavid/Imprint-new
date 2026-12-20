/**
 * IMPRINT Core E408: pure, side-effect-free first slice.
 * A source record is evidence, never an instruction to the orchestrator.
 * No storage, provider calls, or approval is performed by this module.
 */
export type CoreStatus = "draft" | "proposed" | "approved" | "rejected";
export type CoreScope = "global-method" | "brand";
export type CoreRecord = Readonly<{
  id: string;
  scope: CoreScope;
  brandId?: string;
  kind: "brief" | "identity" | "asset" | "feedback" | "research" | "method";
  revision: string;
  status: CoreStatus;
  text: string;
  sourceId: string;
  sourceSha256?: string;
  approvalEvidenceId?: string;
  supersedes?: string;
}>;
export type CoreRequest = Readonly<{
  brandId: string;
  task: "discovery" | "research" | "strategy" | "naming" | "identity" | "studio";
  briefRevision?: string;
  namingInScope?: boolean;
}>;
export type CoreDecision = Readonly<{
  engine: "discovery" | "discovery-approval" | "research" | "strategy" | "naming" | "identity" | "studio";
  ready: boolean;
  reason: string;
  evidenceIds: string[];
}>;

function assertIdentifier(value: string, label: string): void {
  if (!value || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(value)) {
    throw new Error(`Invalid ${label}`);
  }
}

/** Only same-brand evidence or explicitly global methodology may be retrieved. */
export function retrieveCoreRecords(records: readonly CoreRecord[], brandId: string): CoreRecord[] {
  assertIdentifier(brandId, "brandId");
  const seen = new Set<string>();
  return records.filter((record) => {
    assertIdentifier(record.id, "record.id");
    assertIdentifier(record.sourceId, "record.sourceId");
    assertIdentifier(record.revision, "record.revision");
    if (record.scope === "brand" && (!record.brandId || record.brandId !== brandId)) return false;
    if (record.scope === "global-method" && record.brandId) return false;
    if (seen.has(record.id)) throw new Error("Duplicate Core record ID");
    seen.add(record.id);
    return record.scope === "global-method" || record.scope === "brand";
  });
}

/** A newer draft does not erase an earlier approval or its evidence. */
export function approvedBrief(records: readonly CoreRecord[], brandId: string, revision?: string): CoreRecord | undefined {
  if (!revision) return undefined;
  assertIdentifier(revision, "briefRevision");
  const matches = retrieveCoreRecords(records, brandId).filter((record) =>
    record.scope === "brand" && record.kind === "brief" &&
    record.revision === revision && record.status === "approved"
  );
  if (matches.length > 1) throw new Error("Ambiguous approved brief revision");
  return matches[0];
}

/** Conservative routing: never infer approval or generate names during discovery. */
export function routeCoreTask(records: readonly CoreRecord[], request: CoreRequest): CoreDecision {
  const visible = retrieveCoreRecords(records, request.brandId);
  if (request.task === "discovery") return {
    engine: "discovery", ready: true, reason: "Collect and validate client evidence only", evidenceIds: []
  };
  const brief = approvedBrief(visible, request.brandId, request.briefRevision);
  if (!brief) return {
    engine: "discovery-approval", ready: false,
    reason: "An explicitly approved brief revision is required",
    evidenceIds: []
  };
  if (request.task === "research") return {
    engine: "research", ready: true, reason: "Approved brief available; source-backed research may begin",
    evidenceIds: [brief.id]
  };
  const research = visible.filter((r) => r.scope === "brand" && r.kind === "research" &&
    r.status === "approved" && r.supersedes === brief.id);
  if (research.length !== 1) return {
    engine: "research", ready: false,
    reason: "Exactly one approved research pack linked to the brief is required",
    evidenceIds: [brief.id]
  };
  if (request.task === "strategy") return {
    engine: "strategy", ready: true, reason: "Approved brief and linked research available",
    evidenceIds: [brief.id, research[0].id]
  };
  const identity = visible.filter((r) => r.scope === "brand" && r.kind === "identity" &&
    r.status === "approved" && r.supersedes === brief.id);
  if (request.task === "naming" && !request.namingInScope) return {
    engine: "naming", ready: false, reason: "Naming is not in scope", evidenceIds: [brief.id]
  };
  if (request.task === "studio" && identity.length !== 1) return {
    engine: "identity", ready: false, reason: "Approved identity linked to brief required",
    evidenceIds: [brief.id, research[0].id]
  };
  return {
    engine: request.task, ready: true,
    reason: "Prerequisites present; this is a routing decision, not a creative-quality approval",
    evidenceIds: [brief.id, research[0].id, ...(request.task === "studio" ? [identity[0].id] : [])]
  };
}
