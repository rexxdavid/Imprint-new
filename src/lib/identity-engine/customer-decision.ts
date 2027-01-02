import { approvalReference, emptyApprovalLedger, recordCustomerApproval } from "./approvals";
import { approveRegisteredAsset, registryToIdentityAssets } from "./asset-registry";
import { runSupervisorGate4 } from "./supervisor-gate4";
import { IdentityStoreError } from "./store";
import { validTestDraft } from "./studio-handoff";
import { customerApprovalGuards } from "./identity-view";
import type { CustomerApprovalKind, IdentityState } from "./types";

export function applyCustomerDecision(state:IdentityState,kind:CustomerApprovalKind,env:Record<string,string|undefined>):IdentityState {
  const testProof=state.registration?.testProof;
  if(testProof&&!validTestDraft(state))throw new IdentityStoreError("invalid_test_proof");
  const guards = customerApprovalGuards(state);
  if (kind === "logo_direction" && !guards.can_approve_logo) {
    throw new IdentityStoreError(guards.logo_block_reason ?? "cannot_approve_logo");
  }
  if (kind === "identity_system" && !guards.can_approve_system) {
    throw new IdentityStoreError(guards.system_block_reason ?? "cannot_approve_system");
  }
  const technical_status = kind === "logo_direction"
    ? (state.gate2?.technical.status ?? "fail")
    : (state.gate4?.technical.status ?? "fail");
  const logos = state.approved_icon ? ["logo-primary","logo-icon"] : ["logo-primary"];
  const approvals = recordCustomerApproval(state.approvals ?? emptyApprovalLedger(), {
    kind,
    actor: "customer",
    ref: approvalReference(state, kind),
    asset_ids: kind === "logo_direction" ? logos : [...logos, "typography", "colour"],
    technical_status,
    env,
  });
  let registry = state.asset_registry;
  let gate4=state.gate4;
  if (registry && kind === "identity_system") {
    if(state.registration){
      if(!state.context||!state.name_profile||!state.reconstruction)throw new IdentityStoreError("incomplete_registration");
      gate4=runSupervisorGate4({...state,testProof,paper:state.registration.paper,context:state.context,profile:state.name_profile,approvals,env,
        production_logos:[state.reconstruction,...(state.approved_icon?[{...state.reconstruction,svg:state.approved_icon.svg}]:[])]});
      if(gate4.technical.status!=="pass"||gate4.supervisor.decision!=="pass")throw new IdentityStoreError("gate4_review_required");
    }
    if(!testProof)for(const asset_id of state.registration?[...logos,"typography","colour"]:logos){
      const asset=registry.assets.find(item=>item.asset_id===asset_id);
      if(asset?.status==="production_ready")registry=approveRegisteredAsset(registry,{asset_id,env});
      else if(state.registration&&asset?.status!=="approved")throw new IdentityStoreError("asset_review_required");
    }
  }
  return { ...state, approvals, gate4, asset_registry:registry, production_handoff: undefined,
    assets:registry&&state.registration?registryToIdentityAssets(registry):state.assets };
}
