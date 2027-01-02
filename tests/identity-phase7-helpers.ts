import { persistPhase2Records } from "../src/lib/identity-engine/phase2-persist";
import { createIdentityStore, freshIdentityState } from "../src/lib/identity-engine/store";
import { runSupervisorGate1 } from "../src/lib/identity-engine/supervisor-gate1";
import { runSupervisorGate2 } from "../src/lib/identity-engine/supervisor-gate2";
import { runSupervisorGate3 } from "../src/lib/identity-engine/supervisor-gate3";
import { runSupervisorGate4 } from "../src/lib/identity-engine/supervisor-gate4";
import { evaluateBlindCandidate } from "../src/lib/identity-engine/blind-critic";
import { checkOcrSpelling } from "../src/lib/identity-engine/ocr-check";
import { officialCalibrationFixtures } from "../src/lib/identity-engine/calibration-fixtures";
import { emptyRefinementLedger } from "../src/lib/identity-engine/refinement";
import { recordAdminException, recordCustomerApproval } from "../src/lib/identity-engine/approvals";
import { sql, transaction } from "../src/lib/db";
import { ON, phase5System } from "./identity-phase5-helpers";
import type { IdentityState } from "../src/lib/identity-engine/types";

export { ON };

export async function phase7ReadyState(input: {
  kind: "early" | "sidestep";
  session_id: string;
  approve?: boolean;
}): Promise<IdentityState> {
  const ready = await phase5System({ kind: input.kind, session_id: input.session_id, approve: input.approve !== false });
  const gate1 = runSupervisorGate1({
    context: ready.context, profile: ready.profile, discovery: ready.discovery, research: ready.research, env: ON,
  });
  const critique = evaluateBlindCandidate({
    candidate: {
      artifact_id: "logo-primary",
      digest: "phase7",
      kind: "vector_draft",
      visible_text: ready.profile.name.value,
      description: ready.profile.name.value + " reconstructed wordmark for this brand",
    },
    brand_dna: ready.context.dna,
    approved_name: ready.profile.name.value,
    name_intelligence: ready.profile,
    visual_discovery: ready.discovery,
    asset_constraints: ready.context.asset_locks,
    calibration: officialCalibrationFixtures(),
    env: ON,
  });
  const ocr = checkOcrSpelling({ approved_name: ready.profile.name.value, detected_text: ready.profile.name.value });
  const gate2 = runSupervisorGate2({
    context: ready.context,
    profile: ready.profile,
    concepts: ready.developed.strongest,
    sketches: [{
      id: "sk1",
      concept_id: ready.developed.strongest[0].id,
      status: "sketch",
      origin: "vector_construction",
      storage_ref: "identity:v1:preview:sk1",
      ocr_spelling: { detected_text: ready.profile.name.value, matches_name: true },
      label: "sketch",
    }],
    log: ready.developed.log,
    ocr: [ocr],
    critiques: [critique],
    influence: ready.developed.name_influence,
    reconstructed_svg: ready.reconstruction.svg,
    asset_status: ready.reconstruction.status,
    calibration: officialCalibrationFixtures(),
    env: ON,
  });
  const gate3 = runSupervisorGate3({
    context: ready.context,
    profile: ready.profile,
    typography: ready.typography,
    colour: ready.colour,
    selected_logo_present: true,
    calibration: [ready.calibration],
    env: ON,
  });
  const gate4 = runSupervisorGate4({
    context: ready.context,
    profile: ready.profile,
    reconstruction: ready.reconstruction,
    typography: ready.typography,
    colour: ready.colour,
    visual_language: ready.visual_language,
    influence_traces: ready.influence_traces,
    approvals: ready.approvals,
    calibration: officialCalibrationFixtures(),
    env: ON,
  });
  return {
    ...freshIdentityState(),
    context: ready.context,
    name_profile: ready.profile,
    visual_language: ready.visual_language,
    visual_discovery: ready.discovery,
    research: ready.research,
    gate1,
    gate2,
    gate3,
    gate4,
    reconstruction: ready.reconstruction,
    typography: ready.typography,
    colour: { ...ready.colour, contrast_matrix: ready.colour.contrast_matrix.slice(0, 8) },
    approvals: ready.approvals,
    asset_registry: ready.registry,
    refinement_ledger: emptyRefinementLedger(),
    influence_traces: ready.influence_traces,
  };
}

export async function seedPhase7Session(sessionId: string, kind: "early" | "sidestep" = "early", approve = true) {
  const store = createIdentityStore(sessionId, { sql, transaction });
  const assembled = await phase7ReadyState({ kind, session_id: sessionId, approve });
  const gate1 = assembled.gate1!;
  await persistPhase2Records({
    store,
    expectedRevision: 0,
    state: { ...freshIdentityState(), context: assembled.context, name_profile: assembled.name_profile },
    discovery: assembled.visual_discovery!,
    research: assembled.research!,
    gate1,
  });
  const compact = {
    ...assembled,
    colour: assembled.colour ? { ...assembled.colour, contrast_matrix: assembled.colour.contrast_matrix.slice(0, 4) } : undefined,
    influence_traces: [],
  };
  const state = await store.writeState(1, compact);
  return { store, state, assembled };
}

export function withCommercialFont(state: IdentityState): IdentityState {
  if (!state.typography) return state;
  return {
    ...state,
    typography: {
      ...state.typography,
      roles: state.typography.roles.map((role, index) => index === 0
        ? {
          ...role,
          face: {
            ...role.face,
            family: "Commercial Display",
            availability: "commercial_licence_required",
            commercial_clearance_required: true,
            licence: { ...role.face.licence, type: "commercial", verified: false, source: "uncleared" },
          },
        }
        : role),
    },
  };
}

export function clearCommercialFont(state: IdentityState): IdentityState {
  return {
    ...state,
    approvals: recordAdminException(state.approvals!, {
      kind: "commercial_font_licence",
      actor: "David",
      reason: "Customer holds a commercial licence for Commercial Display.",
      family: "Commercial Display",
      env: ON,
    }),
  };
}

export function approveState(state: IdentityState, sessionId: string): IdentityState {
  let approvals = state.approvals!;
  approvals = recordCustomerApproval(approvals, {
    kind: "logo_direction", actor: "customer", ref: "logo:" + sessionId, asset_ids: ["logo-primary"], technical_status: "pass", env: ON,
  });
  approvals = recordCustomerApproval(approvals, {
    kind: "identity_system", actor: "customer", ref: "system:" + sessionId, asset_ids: ["logo-primary", "typography", "colour"], technical_status: "pass", env: ON,
  });
  return { ...state, approvals };
}
