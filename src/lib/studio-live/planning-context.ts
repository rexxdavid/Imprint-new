import {creativeEvidence} from "../brief-research";
import {brandMemoryContext,wholeScope} from "../brand-memory";
import {sameRef} from "../identity-engine/digest";
import type {IdentityState} from "../identity-engine/types";
import type {SharedBrief} from "../shared-brief-store";
import {privateStudioCopy} from "./publication";

// Server-only planning material. Strip IDs, raw notes, queries, URLs and
// citations. A tagged interpretation never becomes a verified founder fact.
export function planningContext(state:IdentityState,brief:SharedBrief){
  const ctx=state.context,profile=state.name_profile;
  if(!ctx||!profile||!sameRef(ctx.name_profile,profile.profile)||
     profile.name.value!==brief.naming?.name||ctx.session_id!==brief.sessionId)throw Error("approval_changed");
  // Existing photo approvals and delivery inspections bind the exact
  // projection. Only a newly registered identity can change that contract.
  const currentRules=state.registration?.studioStyleVersion===1;
  const soundKey="d04_pronunciation_rhythm_sound";
  const historicalEstimate=currentRules&&profile[soundKey]?.evidence?.includes("computed_from_spelling");
  const gaps=historicalEstimate&&!profile.gaps.some(g=>g.field===soundKey)
    ? [...profile.gaps,{field:soundKey,blocking:false,question_for_ava:"How do you pronounce the name?"}]:profile.gaps;
  const dimensions=Object.fromEntries(Object.entries(profile).flatMap(([key,tag])=>{
    if(!/^d(?:0[1-9]|1[012])_/.test(key))return [];
    const {value,provenance,confidence}=tag;
    if(key===soundKey&&historicalEstimate)return [[key,{value,provenance:"interpreted",confidence:"low"}]];
    return [[key,{value,provenance,confidence}]];
  }));
  if(Object.keys(dimensions).length!==12)throw Error("incomplete_name_profile");
  // A comparison or rejected direction can indirectly disclose an answer
  // removed in Naming. Retain only the remaining direct facts in that case.
  const narrowed=!!brief.memory&&!wholeScope(brief);
  const research=narrowed?undefined:state.research;
  const current=research&&research.approved_name===profile.name.value&&sameRef(ctx.research,research.dossier)&&
    sameRef(ctx.dna,research.context_inputs.dna)&&sameRef(profile.profile,research.context_inputs.name_profile)&&
    sameRef(ctx.visual_discovery,research.context_inputs.visual_discovery)?research:undefined;
  const decisions=currentRules?creativeEvidence(narrowed?{...brief,direction:undefined,research:undefined}:brief):undefined;
  // The Brand DNA record can include draft mission and vision statements.
  // Only the selected design direction is commissioned for publication.
  if(brief.memory&&decisions?.direction){
    const {title,idea,example,difference}=decisions.direction;
    decisions.direction={title,idea,example,difference};
  }
  const brandMemory=currentRules?brandMemoryContext(brief,"studio").filter(line=>!privateStudioCopy(line)):[];
  const context={
    ...(brandMemory.length?{brandMemory}:{}),
    ...(decisions&&(decisions.direction||decisions.signals.length||decisions.observations.length)?{decisions}:{}),
    nameIntelligence:{name:profile.name.value,source:profile.name_source,dimensions,
      territories:profile.conceptual_territories.map(({territory,why_rich})=>({territory,why_rich})),gaps},
    research:(narrowed?[]:brief.research??[]).map(({stage,status,uncertainty,sources,summary})=>({stage,status,uncertainty,
      ...(currentRules&&summary?{pooledSummary:summary}:{}),
      findings:[...new Set(sources.map(s=>s.finding).filter(f=>!currentRules||!!f))]})),
    references:current?{
      avoid:current.category_cliches.map(({cliche,why_avoid})=>({cliche,why_avoid})),
      comparisons:current.cross_industry_references.map(({reference,principle_borrowed,not_to_copy})=>({reference,principle_borrowed,not_to_copy})),
      gaps:current.research_truthfulness.gaps
    }:{status:"unavailable"},
    rejected:!narrowed&&state.handoff?.session_id===brief.sessionId&&state.handoff.identity_system.digest===state.production_handoff?.identity_system.digest
      ?state.handoff.design_rationale.rejected_directions:[],
  };
  if(privateStudioCopy(context))throw Error("unsafe_planning_evidence");
  return context;
}
