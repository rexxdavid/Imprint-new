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
import { reconstructLogo } from "../src/lib/identity-engine/reconstruction";
import { sql, transaction } from "../src/lib/db";
import { ON, phase5System } from "./identity-phase5-helpers";

export { ON };

export async function seedIdentitySession(sessionId: string, kind: "early" | "sidestep" = "early") {
  const store = createIdentityStore(sessionId, { sql, transaction });
  const ready = await phase5System({ kind, session_id: sessionId, approve: false });
  const gate1 = runSupervisorGate1({
    context: ready.context,
    profile: ready.profile,
    discovery: ready.discovery,
    research: ready.research,
    env: ON,
  });
  const critique = evaluateBlindCandidate({
    candidate: {
      artifact_id: "logo-primary",
      digest: "phase6",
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

  await persistPhase2Records({
    store,
    expectedRevision: 0,
    state: { ...freshIdentityState(), context: ready.context, name_profile: ready.profile },
    discovery: ready.discovery,
    research: ready.research,
    gate1,
  });
  const assembled = {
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
    concepts: ready.developed.concepts,
    experimentation_log: ready.developed.log,
    reconstruction: ready.reconstruction,
    typography: ready.typography,
    colour: { ...ready.colour, contrast_matrix: ready.colour.contrast_matrix.slice(0, 8) },
    approvals: ready.approvals,
    asset_registry: ready.registry,
    refinement_ledger: emptyRefinementLedger(),
    influence_traces: ready.influence_traces,
  };
  const compact = {
    ...assembled,
    concepts: ready.developed.strongest,
    experimentation_log: { ...ready.developed.log, explorations: ready.developed.log.explorations.slice(0, 3) },
    colour: { ...ready.colour, contrast_matrix: ready.colour.contrast_matrix.slice(0, 4) },
    influence_traces: [],
  };
  const state = await store.writeState(1, compact);
  return { store, state, ready, gate1, gate2, gate3, gate4 };
}

export async function seedTrackCSession(sessionId: string) {
  const store = createIdentityStore(sessionId, { sql, transaction });
  const reconstruction = reconstructLogo({
    approved_name: "Early Club",
    track: "C",
    source: { kind: "vector_blueprint" },
    env: ON,
  });
  const state = await store.writeState(0, {
    ...freshIdentityState(),
    reconstruction,
  });
  return { store, state, reconstruction };
}
