// Customer creative approvals and structured admin exceptions. Technical
// gates are mandatory: an asset or system with blocking technical defects
// cannot be approved. Exceptions keep an audit trail of actor, reason and time.

import { lookupCatalogueFont } from "./font-catalogue";
import { digestOf } from "./digest";
import { requireIdentitySystem } from "./flag";
import {
  ADMIN_EXCEPTION_VERSION,
  APPROVALS_VERSION,
  type AdminException,
  type AdminExceptionKind,
  type ApprovalLedger,
  type CustomerApprovalKind,
  type TypographyEngineContract,
  type IdentityState,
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
  const previous = ledger.customer.find(item => item.kind === "logo_direction");
  const changed = input.kind === "logo_direction" && (!previous || previous.ref !== approval.ref ||
    JSON.stringify([...previous.asset_ids].sort()) !== JSON.stringify([...approval.asset_ids].sort()));
  const retained = ledger.customer.filter(item => item.kind !== input.kind && !(changed && item.kind === "identity_system"));
  return { ...ledger, customer: [...retained, approval] };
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
  if (input.kind === "commercial_font_licence" && !input.family?.trim()) throw new Error("approval_font_family_required");
  const exception: AdminException = {
    schema: ADMIN_EXCEPTION_VERSION,
    id: "exc-" + input.kind + "-" + (ledger.exceptions.length + 1),
    kind: input.kind,
    actor: input.actor.trim(),
    reason: input.reason.trim(),
    at: input.at ?? new Date().toISOString(),
    asset_id: input.asset_id,
    family: input.family?.trim(),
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
  if (kind === "commercial_font_licence") {
    const family = match?.family?.trim().toLowerCase();
    if (!family) return false;
    // An explicit withdrawal supersedes all earlier licences for this family only.
    return [...(ledger?.exceptions ?? [])].reverse().find(item =>
      item.kind === kind && item.family?.trim().toLowerCase() === family)?.approved === true;
  }
  return !!ledger?.exceptions.some((item) => {
    if (!item.approved || item.kind !== kind) return false;
    if (match?.asset_id && item.asset_id && item.asset_id !== match.asset_id) return false;
    if (match?.family && item.family && item.family.toLowerCase() !== match.family.toLowerCase()) return false;
    return true;
  });
}

export function unclearedFamilies(contract: TypographyEngineContract, ledger?: ApprovalLedger) {
  const families = contract.roles.filter(({face}) => face.commercial_clearance_required ||
    face.availability === "commercial_licence_required" || face.licence?.type === "commercial" ||
    lookupCatalogueFont(face.family)?.commercial).map(({face}) => face.family.trim());
  return [...new Set(families)].filter(family => !hasAdminException(ledger, "commercial_font_licence", {family}));
}

// Bind new votes to the actual artwork, registry versions and selected styles.
// Status transitions from production_ready to approved are deliberately excluded.
export function approvalReference(state: IdentityState, kind: CustomerApprovalKind) {
  const assets = state.asset_registry?.assets.filter(asset => asset.kind === "logo_variant" || asset.asset_id === "logo-primary")
    .map(({asset_id,version,digest}) => ({asset_id,version,digest}));
  const styles = kind === "identity_system" ? {type: state.typography?.roles, colour: state.colour?.roles,
    ...(state.registration?.studioStyleVersion?{studioStyleVersion:state.registration.studioStyleVersion}:{})} : undefined;
  return "identity-v2/" + kind + "/" + digestOf({...(state.registration?.testProof?{testProof:true}:{}),assets, svg: state.reconstruction?.svg, icon: state.approved_icon, ...(state.registration?.markUse?{markUse:state.registration.markUse}:{}), paper:state.registration?.paper, styles});
}
export function approvalCurrent(state: IdentityState, kind: CustomerApprovalKind) {
  const vote = state.approvals?.customer.find(item => item.kind === kind);
  return !!vote?.technical_gate_passed && ((!state.registration && !vote.ref.startsWith("identity-v2/")) ||
    vote.ref === approvalReference(state,kind));
}

export function blockingTechnicalDefects(checks: { id: string; passed: boolean; detail: string }[]): string[] {
  return checks.filter((check) => !check.passed).map((check) => check.id + ":" + check.detail);
}
