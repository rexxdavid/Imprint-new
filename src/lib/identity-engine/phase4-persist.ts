// Persist Phase 4 typography, colour and Gate 3 records in versioned
// identity:v1 JSONB. Full payloads live in insert-only snapshots.

import { IDENTITY_ROW_BUDGET, IdentityStoreError, type createIdentityStore } from "./store";
import { buildStudioHandoff } from "./handoff";
import type {
  ColourArchitectureContract,
  IdentityState,
  StudioHandoffContract,
  SupervisorGate3Report,
  TypographyEngineContract,
} from "./types";

type Store = ReturnType<typeof createIdentityStore>;

function bytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}

export function mapPhase4StudioHandoff(input: {
  state: IdentityState;
  typography: TypographyEngineContract;
  colour: ColourArchitectureContract;
}): StudioHandoffContract | undefined {
  const context = input.state.context;
  if (!context) return undefined;
  const existing = input.state.handoff;
  return buildStudioHandoff({
    session_id: context.session_id,
    identity_system: existing?.identity_system ?? context.context,
    visual_language: context.visual_language,
    approved_assets: existing?.approved_assets ?? [],
    design_rationale: {
      name_traceability: existing?.design_rationale.name_traceability ?? "Name Intelligence traces are stored with typography and colour.",
      logo: existing?.design_rationale.logo ?? "Selected logo direction",
      typography: input.typography.pairing_rationale,
      colour: input.colour.architecture_rationale,
      visual_language: existing?.design_rationale.visual_language ?? context.visual_language.photography_imagery_direction,
      rejected_directions: existing?.design_rationale.rejected_directions ?? [],
    },
    visual_rules: existing?.visual_rules ?? { clearspace: "pending_phase7", minimum_sizes: [], alignment: [] },
    typography: {
      roles: input.typography.roles,
      hierarchy: input.typography.hierarchy.levels,
      licences: [...new Set(input.typography.roles.map((role) => role.face.licence.type + ":" + role.face.family))],
    },
    colour_architecture: {
      roles: input.colour.roles,
      approved_pairs: input.colour.approved_pairs,
      proportions_note: input.colour.proportions_note,
    },
    permitted_variations: existing?.permitted_variations ?? [],
    prohibited_treatments: existing?.prohibited_treatments ?? [],
    approvals: existing?.approvals ?? { customer: { at: "", ref: "" }, technical_gate4: "pass" },
    provenance: existing?.provenance,
  });
}

export async function persistPhase4Records(input: {
  store: Store;
  expectedRevision: number;
  state: IdentityState;
  typography?: TypographyEngineContract;
  colour?: ColourArchitectureContract;
  gate3?: SupervisorGate3Report;
}): Promise<IdentityState> {
  if (input.typography) await input.store.putSnapshot("typography", 1, input.typography);
  if (input.colour) await input.store.putSnapshot("colour", 1, input.colour);
  if (input.gate3) await input.store.putSnapshot("gate3", 1, input.gate3);

  const typography = input.typography ?? input.state.typography;
  const colour = input.colour ?? input.state.colour;
  const handoff = typography && colour
    ? mapPhase4StudioHandoff({ state: input.state, typography, colour })
    : input.state.handoff;

  const next: IdentityState = {
    ...input.state,
    typography,
    colour,
    gate3: input.gate3 ?? input.state.gate3,
    handoff,
    influence_traces: [
      ...input.state.influence_traces.filter((trace) => trace.engine !== "typography" && trace.engine !== "colour"),
      ...(typography ? [typography.name_influence] : []),
      ...(colour ? [colour.name_influence] : []),
    ],
  };

  if (bytes(next) > IDENTITY_ROW_BUDGET) {
    const compact: IdentityState = {
      ...next,
      typography: next.typography
        ? { ...next.typography, specimens: next.typography.specimens, roles: next.typography.roles }
        : undefined,
      colour: next.colour
        ? { ...next.colour, contrast_matrix: next.colour.contrast_matrix.slice(0, 12) }
        : undefined,
    };
    if (bytes(compact) > IDENTITY_ROW_BUDGET) throw new IdentityStoreError("row_budget_exceeded", 413);
    return input.store.writeState(input.expectedRevision, compact);
  }
  return input.store.writeState(input.expectedRevision, next);
}
