// Customer creative approvals and structured admin exceptions. Technical
// gates are mandatory: an asset or system with blocking technical defects
// cannot be approved. Exceptions keep an audit trail of actor, reason and time.

import { requireIdentitySystem } from "./flag";
import {
  ADMIN_EXCEPTION_VERSION,
  APPROVALS_VERSION,
  type AdminException,
  type AdminExceptionKind,
  type ApprovalLedger,
  type CustomerApprovalKind,
} from "./types";

export function emptyApprovalLedger(): ApprovalLedger {
  return { schema: APPROVALS_VERSION, customer: [], exceptions: [] };
}

function requireActorReason(actor: string, reason: string): void {
  if (!actor.trim()) throw new Error("approval_actor_required");
  if (!reason.trim()) throw new Error("approval_reason_required");
}

export function recordCustomerApproval(ledger: ApprovalLedger, input: {
  kind: CustomerApprovalKind;
  actor: string;
  ref: string;
  asset_ids: string[];
  technical_status: "pass" | "fail";
  blocking_defects?: string[];
  at?: string;
  env?: Record<string, string | undefined>;
}): ApprovalLedger {
  requireIdentitySystem(input.env);
  if (!input.actor.trim()) throw new Error("approval_actor_required");
  if (!input.ref.trim()) throw new Error("approval_ref_required");
  if (input.technical_status !== "pass" || (input.blocking_defects ?? []).length) {
    throw new Error("cannot_approve_blocking_technical_defects");
  }
  if (input.kind === "identity_system" && !ledger.customer.some((item) => item.kind === "logo_direction")) {
    throw new Error("logo_direction_approval_required");
  }
  const approval = {
    kind: input.kind,
    at: input.at ?? new Date().toISOString(),
    actor: input.actor.trim(),
    ref: input.ref.trim(),
    asset_ids: [...input.asset_ids],
    technical_gate_passed: true as const,
  };
  return {
    ...ledger,
    customer: [...ledger.customer.filter((item) => item.kind !== input.kind), approval],
  };
}

export function recordAdminException(ledger: ApprovalLedger, input: {
  kind: AdminExceptionKind;
  actor: string;
  reason: string;
  approved?: boolean;
  asset_id?: string;
  family?: string;
  at?: string;
  env?: Record<string, string | undefined>;
}): ApprovalLedger {
  requireIdentitySystem(input.env);
  requireActorReason(input.actor, input.reason);
  const exception: AdminException = {
    schema: ADMIN_EXCEPTION_VERSION,
    id: "exc-" + input.kind + "-" + (ledger.exceptions.length + 1),
    kind: input.kind,
    actor: input.actor.trim(),
    reason: input.reason.trim(),
    at: input.at ?? new Date().toISOString(),
    asset_id: input.asset_id,
    family: input.family,
    approved: input.approved !== false,
  };
  return { ...ledger, exceptions: [...ledger.exceptions, exception] };
}

export function hasCustomerApproval(ledger: ApprovalLedger | undefined, kind: CustomerApprovalKind): boolean {
  return !!ledger?.customer.some((item) => item.kind === kind && item.technical_gate_passed);
}

export function hasAdminException(
  ledger: ApprovalLedger | undefined,
  kind: AdminExceptionKind,
  match?: { asset_id?: string; family?: string },
): boolean {
  return !!ledger?.exceptions.some((item) => {
    if (!item.approved || item.kind !== kind) return false;
    if (match?.asset_id && item.asset_id && item.asset_id !== match.asset_id) return false;
    if (match?.family && item.family && item.family.toLowerCase() !== match.family.toLowerCase()) return false;
    return true;
  });
}

export function blockingTechnicalDefects(checks: { id: string; passed: boolean; detail: string }[]): string[] {
  return checks.filter((check) => !check.passed).map((check) => check.id + ":" + check.detail);
}
