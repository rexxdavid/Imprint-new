import { STUDIO_HANDOFF_VERSION, type IdentityVisualLanguageProfile, type StudioHandoffContract, type VersionRef } from "./types";
import { validateVisualLanguageProfile } from "./visual-language";

export function buildStudioHandoff(input: {
  session_id: string;
  identity_system: VersionRef;
  visual_language: IdentityVisualLanguageProfile;
  approved_assets: StudioHandoffContract["approved_assets"];
  design_rationale: StudioHandoffContract["design_rationale"];
  visual_rules: StudioHandoffContract["visual_rules"];
  typography: StudioHandoffContract["typography"];
  colour_architecture: StudioHandoffContract["colour_architecture"];
  permitted_variations: string[];
  prohibited_treatments: string[];
  approvals: StudioHandoffContract["approvals"];
  provenance?: StudioHandoffContract["provenance"];
}): StudioHandoffContract {
  return {
    contract_version: STUDIO_HANDOFF_VERSION,
    session_id: input.session_id,
    identity_system: input.identity_system,
    visual_language: input.visual_language,
    approved_assets: input.approved_assets,
    design_rationale: input.design_rationale,
    visual_rules: input.visual_rules,
    typography: input.typography,
    colour_architecture: input.colour_architecture,
    permitted_variations: input.permitted_variations,
    prohibited_treatments: input.prohibited_treatments,
    approvals: input.approvals,
    provenance: input.provenance ?? { prompt_versions: [], models: [], renderer_versions: [] },
  };
}

export function validateStudioHandoff(contract: StudioHandoffContract): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (contract.contract_version !== STUDIO_HANDOFF_VERSION) errors.push("contract_version");
  if (!contract.session_id.trim()) errors.push("session_id");
  if (!contract.identity_system?.digest) errors.push("identity_system_ref");
  const language = validateVisualLanguageProfile(contract.visual_language);
  if (!language.ok) errors.push(...language.errors);
  if (!contract.design_rationale.name_traceability.trim()) errors.push("name_traceability");
  if (!contract.design_rationale.logo.trim()) errors.push("logo_rationale");
  if (!contract.visual_rules.clearspace.trim()) errors.push("clearspace");
  if (!contract.approvals?.customer?.ref) errors.push("customer_approval");
  if (contract.approvals?.technical_gate4 !== "pass") errors.push("technical_gate4");
  if (contract.approved_assets.some((asset) => !asset.digest || asset.version < 1)) errors.push("approved_asset_ref");
  return { ok: errors.length === 0, errors };
}
