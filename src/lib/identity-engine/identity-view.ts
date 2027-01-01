// Customer and admin view models. Creative presentation stays separate from
// technical status. Unrendered assets are never described as production-ready.

import { remainingBudget } from "./budget";
import { identityCheckpointProgress, type IdentityProgress } from "./identity-progress";
import { hasAdminException, approvalCurrent, unclearedFamilies } from "./approvals";
import { validateSvg } from "./validators";
import type {
  ApprovalLedger,
  AssetRegistry,
  AssetRegistryStatus,
  CreativeVerdict,
  GateDefect,
  IdentityState,
  IdentityVisualLanguageProfile,
  ReconstructionResult,
  SupervisorDecision,
} from "./types";

export const CUSTOMER_STATUS_BADGES = [
  "sketch",
  "reconstructed_draft",
  "reviewed",
  "production_ready",
  "approved",
  "needs_review",
] as const;

export type CustomerStatusBadge = (typeof CUSTOMER_STATUS_BADGES)[number] | AssetRegistryStatus;

export interface GateView {
  gate: 1 | 2 | 3 | 4;
  present: boolean;
  technical: { status: "pass" | "fail" | "pending"; checks: { id: string; passed: boolean; detail: string }[] };
  creative: { verdict: CreativeVerdict | "pending"; notes: string; defects: GateDefect[] };
  supervisor: { decision: SupervisorDecision | "pending"; reasons: string[] };
}

export interface CustomerWorkspaceView {
  schema: "identity-customer-workspace/v1";
  testProof?:{adjusted:boolean;proof:string};
  originalDownload?:boolean;
  originalReview?:boolean;
  confirmName?:boolean;
  kept?:NonNullable<ReturnType<typeof import("./retained-master").retainedChoices>>&{revision:number;testing?:true};
  enabled: true;
  revision: number;
  progress: IdentityProgress;
  live_sketches_authorised: boolean;
  brand: {
    approved_name: string | null;
    audience: string | null;
    positioning: string | null;
    personality: string[];
    industry: string | null;
    name_intelligence: {
      literal: string[];
      implied: string[];
      emotional: string[];
      territories: string[];
      literal_traps: { trap: string; why: string }[];
    } | null;
  };
  logo: {
    present: boolean;
    concept_name: string | null;
    story: string | null;
    status: CustomerStatusBadge | "not_started";
    production_ready_claimed: boolean;
    svg: string | null;
    svg_renderable: boolean;
    icon_svg?: string;
    markUse?:string;
    small_size_use?: import("./render-proofs").SmallSizeUse;
    paper?: string;
    reconstruction_track: string | null;
    needs_review: boolean;
  };
  typography: {
    present: boolean;
    pairing_rationale: string | null;
    roles: {
      role: string;
      family: string;
      weight?: number;
      licence_type: string;
      licence_verified: boolean;
      availability: string;
      commercial_clearance_required: boolean;
      justification: string;
    }[];
    calibration_verification: string | null;
  };
  colour: {
    present: boolean;
    architecture_rationale: string | null;
    proportions_note: string | null;
    roles: {
      role: string;
      name: string;
      hex: string;
      usage_proportion_pct: number;
      cmyk_approx: [number, number, number, number];
      meaning: string;
    }[];
    approved_pairs: { fg: string; bg: string; use: string; contrast_ratio: number; wcag: string }[];
    pantone_status: "not_provided" | "licensed_library_match" | "absent";
    cmyk_approximate: true;
    cmyk_note: string;
  };
  visual_language: IdentityVisualLanguageProfile | null;
  supporting_graphics_optional: true;
  approvals: {
    logo_direction: boolean;
    identity_system: boolean;
    can_approve_logo: boolean;
    can_approve_system: boolean;
    logo_block_reason: string | null;
    system_block_reason: string | null;
  };
  refinement: {
    used: number;
    remaining: number;
    max: 2;
    cap_usd: 5;
    remaining_usd: number;
    can_request: boolean;
    block_reason: string | null;
  };
  stale_decisions: IdentityState["stale_decisions"];
}

export interface AdminInspectionView {
  schema: "identity-admin-inspection/v1";
  enabled: true;
  session_id: string;
  revision: number;
  progress: IdentityProgress;
  live_sketches_authorised: boolean;
  gates: GateView[];
  defects: { gate: 1 | 2 | 3 | 4; severity: "blocking" | "warning"; element: string; detail: string; check: string }[];
  cost: {
    cap_usd: 5;
    reserved_usd: number;
    spent_usd: number;
    remaining_usd: number;
    entries: IdentityState["cost_ledger"]["entries"];
    refinement_used: number;
    refinement_max: 2;
  };
  registry: {
    assets: {
      asset_id: string;
      kind: string;
      version: number;
      status: AssetRegistryStatus;
      disposition?: string;
      track?: string;
      needs_review: boolean;
      immutable: boolean;
    }[];
    rejected: string[];
    unselected_alternatives: string[];
  };
  track_c: {
    required: boolean;
    status: string | null;
    inspection: ReconstructionResult["human_inspection"] | null;
    svg_hygiene: { status: "pass" | "fail" | "absent"; checks: { id: string; passed: boolean; detail: string }[] };
  };
  keep_logo: {
    raster_only: boolean;
    disposition: string | null;
    integrity: string | null;
    exception_recorded: boolean;
  };
  commercial_fonts: { family: string; clearance_recorded: boolean }[];
  approvals: ApprovalLedger | null;
  exceptions: ApprovalLedger["exceptions"];
}

function selectedConcept(state: IdentityState) {
  const selected = state.context?.selected_logo?.id;
  const strongest = state.experimentation_log?.strongest[0]?.concept_id;
  return state.concepts?.find((concept) => concept.id === selected)
    ?? state.concepts?.find((concept) => concept.id === strongest)
    ?? state.concepts?.find((concept) => concept.disposition === "approved")
    ?? state.concepts?.[0]
    ?? null;
}

function logoStatus(state: IdentityState): CustomerStatusBadge | "not_started" {
  const registryLogo = state.asset_registry?.assets.find((asset) => asset.kind === "logo_variant" || asset.asset_id === "logo-primary");
  if (registryLogo?.status === "needs_review") return "needs_review";
  if (registryLogo?.status) return registryLogo.status;
  if (state.reconstruction?.status) return state.reconstruction.status;
  if (state.concepts?.length) return "sketch";
  return "not_started";
}

function productionReadyClaimed(status: CustomerStatusBadge | "not_started"): boolean {
  return status === "production_ready" || status === "approved";
}

function gateView(state: IdentityState, gate: 1 | 2 | 3 | 4): GateView {
  const report = gate === 1 ? state.gate1 : gate === 2 ? state.gate2 : gate === 3 ? state.gate3 : state.gate4;
  if (!report) {
    return {
      gate,
      present: false,
      technical: { status: "pending", checks: [] },
      creative: { verdict: "pending", notes: "This gate has not been recorded.", defects: [] },
      supervisor: { decision: "pending", reasons: [] },
    };
  }
  const defects = ("defects" in report.creative ? report.creative.defects : []) as GateDefect[];
  return {
    gate,
    present: true,
    technical: { status: report.technical.status, checks: report.technical.checks },
    creative: {
      verdict: report.creative.verdict,
      notes: report.creative.notes,
      defects,
    },
    supervisor: { decision: report.supervisor.decision, reasons: report.supervisor.reasons },
  };
}

function blockingFromState(state: IdentityState): string[] {
  const defects: string[] = [];
  for (const gate of [state.gate1, state.gate2, state.gate3, state.gate4]) {
    if (!gate) continue;
    if (gate.technical.status === "fail") defects.push("gate" + gate.gate + "_technical_fail");
    for (const defect of gate.creative.defects ?? []) {
      if (defect.severity === "blocking") defects.push(defect.id);
    }
  }
  if (state.stale_decisions.some((item) => item.status === "needs_review")) defects.push("needs_review");
  return defects;
}

export function customerApprovalGuards(state: IdentityState): CustomerWorkspaceView["approvals"] {
  const logoApproved = approvalCurrent(state, "logo_direction");
  const systemApproved = logoApproved && approvalCurrent(state, "identity_system");
  const blocking = blockingFromState(state);
  let logo_block_reason: string | null = null;
  if (!state.gate2) logo_block_reason = "gate2_checkpoint_missing";
  else if (state.gate2.technical.status !== "pass") logo_block_reason = "gate2_technical_fail";
  else if (!state.reconstruction) logo_block_reason = "reconstruction_missing";
  else if (blocking.includes("needs_review")) logo_block_reason = "needs_review";
  let system_block_reason: string | null = null;
  if (!logoApproved) system_block_reason = "logo_direction_approval_required";
  else if (!state.gate4) system_block_reason = "gate4_checkpoint_missing";
  else if (state.gate4.technical.status !== "pass") system_block_reason = "gate4_technical_fail";
  else if (!state.typography || !state.colour) system_block_reason = "typography_or_colour_missing";
  else if (blocking.includes("needs_review")) system_block_reason = "needs_review";
  return {
    logo_direction: logoApproved,
    identity_system: systemApproved,
    can_approve_logo: !logoApproved && !logo_block_reason,
    can_approve_system: !systemApproved && !system_block_reason,
    logo_block_reason,
    system_block_reason,
  };
}

export function refinementGuards(state: IdentityState): CustomerWorkspaceView["refinement"] {
  const used = state.refinement_ledger?.used ?? 0;
  const remaining = Math.max(0, 2 - used);
  const remaining_usd = remainingBudget(state.cost_ledger);
  let block_reason: string | null = null;
  if (remaining <= 0) block_reason = "refinement_limit";
  else if (remaining_usd + 1e-9 < 0.35) block_reason = "budget_exhausted";
  return {
    used,
    remaining,
    max: 2,
    cap_usd: 5,
    remaining_usd,
    can_request: !block_reason,
    block_reason,
  };
}

export function buildCustomerWorkspaceView(
  state: IdentityState,
  live_sketches_authorised: boolean,
): CustomerWorkspaceView {
  const concept = selectedConcept(state);
  const status = logoStatus(state);
  const svg = state.reconstruction?.svg?.trim() ? state.reconstruction.svg : null;
  const hygiene = svg ? validateSvg(svg, productionReadyClaimed(status) ? "production" : "draft", state.context?.approved_name.value) : null;
  const profile = state.name_profile;
  return {
    schema: "identity-customer-workspace/v1",
    ...(state.registration?.testProof?{testProof:{adjusted:!!state.registration.repair,proof:state.registration.proof}}:{}),
    ...(state.registration?.originalDigest?{originalDownload:true}:{}),
    enabled: true,
    revision: state.revision,
    progress: identityCheckpointProgress(state),
    live_sketches_authorised,
    brand: {
      approved_name: state.context?.approved_name.value ?? profile?.name.value ?? null,
      audience: state.context?.audience.value ?? null,
      positioning: state.context?.positioning.value ?? null,
      personality: state.context?.personality.value ?? [],
      industry: state.context?.industry.value ?? null,
      name_intelligence: profile ? {
        literal: profile.d01_literal_and_implied_meaning.value.literal,
        implied: profile.d01_literal_and_implied_meaning.value.implied,
        emotional: profile.d03_emotional_associations.value,
        territories: profile.conceptual_territories.map((item) => item.territory),
        literal_traps: profile.d10_literal_traps_to_avoid.value,
      } : null,
    },
    logo: {
      present: !!(svg || concept || state.reconstruction),
      concept_name: concept?.name ?? null,
      story: state.registration ? null : concept?.story ?? null,
      paper: state.registration?.paper,
      small_size_use: state.registration?.smallSizeProofs,
      ...(state.approved_icon&&state.registration?.markUse?{markUse:state.registration.markUse}:{}),
      icon_svg: state.approved_icon?.svg && validateSvg(state.approved_icon.svg,"production").status==="pass"
        ? state.approved_icon.svg : undefined,
      status,
      production_ready_claimed: productionReadyClaimed(status),
      svg,
      svg_renderable: !!svg && hygiene?.status === "pass",
      reconstruction_track: state.reconstruction?.track ?? concept?.reconstruction_track ?? null,
      needs_review: status === "needs_review" || state.stale_decisions.length > 0,
    },
    typography: {
      present: !!state.typography,
      pairing_rationale: state.typography?.pairing_rationale ?? null,
      roles: (state.typography?.roles ?? []).map((role) => ({
        role: role.role,
        family: role.face.family,
        weight: role.face.weights_used?.[0],
        licence_type: role.face.licence.type,
        licence_verified: role.face.licence.verified,
        availability: role.face.availability,
        commercial_clearance_required: role.face.commercial_clearance_required,
        justification: role.face.justification,
      })),
      calibration_verification: state.typography?.calibration_typography_verification ?? null,
    },
    colour: {
      present: !!state.colour,
      architecture_rationale: state.colour?.architecture_rationale ?? null,
      proportions_note: state.colour?.proportions_note ?? null,
      roles: (state.colour?.roles ?? []).map((role) => ({
        role: role.role,
        name: role.name,
        hex: role.hex,
        usage_proportion_pct: role.usage_proportion_pct,
        cmyk_approx: role.cmyk_approx,
        meaning: role.meaning,
      })),
      approved_pairs: (state.colour?.approved_pairs ?? []).map((pair) => ({
        fg: pair.fg,
        bg: pair.bg,
        use: pair.use,
        contrast_ratio: pair.contrast_ratio,
        wcag: pair.wcag,
      })),
      pantone_status: state.colour?.pantone.status ?? "absent",
      cmyk_approximate: true,
      cmyk_note: state.colour?.cmyk_conversion.note ?? "CMYK values are approximate conversions from RGB, not press proofs.",
    },
    visual_language: state.visual_language ?? state.context?.visual_language ?? null,
    supporting_graphics_optional: true,
    approvals: customerApprovalGuards(state),
    refinement: refinementGuards(state),
    stale_decisions: state.stale_decisions,
  };
}

export function buildAdminInspectionView(
  session_id: string,
  state: IdentityState,
  live_sketches_authorised: boolean,
): AdminInspectionView {
  const gates = ([1, 2, 3, 4] as const).map((gate) => gateView(state, gate));
  const defects = gates.flatMap((gate) => gate.creative.defects.map((defect) => ({
    gate: gate.gate,
    severity: defect.severity,
    element: defect.element,
    detail: defect.detail,
    check: defect.check,
  })));
  const registry: AssetRegistry | undefined = state.asset_registry;
  const svg = state.reconstruction?.svg ?? "";
  const hygiene = svg ? validateSvg(svg, "draft", state.context?.approved_name.value) : null;
  const keep = state.context?.asset_locks.find((lock) => lock.asset === "logo");
  const commercial = state.typography ? unclearedFamilies(state.typography) : [];
  return {
    schema: "identity-admin-inspection/v1",
    enabled: true,
    session_id,
    revision: state.revision,
    progress: identityCheckpointProgress(state),
    live_sketches_authorised,
    gates,
    defects,
    cost: {
      cap_usd: 5,
      reserved_usd: state.cost_ledger.reserved_usd,
      spent_usd: state.cost_ledger.spent_usd,
      remaining_usd: remainingBudget(state.cost_ledger),
      entries: state.cost_ledger.entries,
      refinement_used: state.refinement_ledger?.used ?? 0,
      refinement_max: 2,
    },
    registry: {
      assets: (registry?.assets ?? []).map((asset) => ({
        asset_id: asset.asset_id,
        kind: asset.kind,
        version: asset.version,
        status: asset.status,
        disposition: asset.disposition,
        track: asset.track,
        needs_review: asset.status === "needs_review",
        immutable: asset.immutable,
      })),
      rejected: (registry?.assets ?? []).filter((asset) => asset.status === "rejected" || asset.disposition === "rejected").map((asset) => asset.asset_id),
      unselected_alternatives: (registry?.assets ?? []).filter((asset) => asset.status === "unselected_alternative" || asset.disposition === "unselected_alternative").map((asset) => asset.asset_id),
    },
    track_c: {
      required: state.reconstruction?.track === "C",
      status: state.reconstruction?.status ?? null,
      inspection: state.reconstruction?.human_inspection ?? null,
      svg_hygiene: hygiene
        ? { status: hygiene.status, checks: hygiene.checks }
        : { status: "absent", checks: [] },
    },
    keep_logo: {
      raster_only: keep?.disposition === "keep" && keep.original_ref?.integrity === "raster_only",
      disposition: keep?.disposition ?? null,
      integrity: keep?.original_ref?.integrity ?? null,
      exception_recorded: hasAdminException(state.approvals, "raster_only_keep_logo"),
    },
    commercial_fonts: commercial.map((family) => ({
      family,
      clearance_recorded: hasAdminException(state.approvals, "commercial_font_licence", { family }),
    })),
    approvals: state.approvals ?? null,
    exceptions: state.approvals?.exceptions ?? [],
  };
}

export function viewSeparatesVerdicts(view: AdminInspectionView): boolean {
  return view.gates.every((gate) => {
    const technicalKeys = Object.keys(gate.technical);
    const creativeKeys = Object.keys(gate.creative);
    return technicalKeys.includes("status") && creativeKeys.includes("verdict") && !("score" in gate) && String(gate.creative.verdict) !== "pass";
  });
}
