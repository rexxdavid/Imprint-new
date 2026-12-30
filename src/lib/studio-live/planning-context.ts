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
  const dimensions=Object.fromEntries(Object.entries(profile).flatMap(([key,tag])=>{
    if(!/^d(?:0[1-9]|1[012])_/.test(key))return [];
    const {value,provenance,confidence}=tag;
    return [[key,{value,provenance,confidence}]];
  }));
  if(Object.keys(dimensions).length!==12)throw Error("incomplete_name_profile");
  const research=state.research;
  const current=research&&research.approved_name===profile.name.value&&sameRef(ctx.research,research.dossier)&&
    sameRef(ctx.dna,research.context_inputs.dna)&&sameRef(profile.profile,research.context_inputs.name_profile)&&
    sameRef(ctx.visual_discovery,research.context_inputs.visual_discovery)?research:undefined;
  const context={
    nameIntelligence:{name:profile.name.value,source:profile.name_source,dimensions,
      territories:profile.conceptual_territories.map(({territory,why_rich})=>({territory,why_rich})),gaps:profile.gaps},
    research:(brief.research??[]).map(({stage,status,uncertainty,sources})=>({stage,status,uncertainty,
      findings:[...new Set(sources.map(s=>s.finding))]})),
    references:current?{
      avoid:current.category_cliches.map(({cliche,why_avoid})=>({cliche,why_avoid})),
      comparisons:current.cross_industry_references.map(({reference,principle_borrowed,not_to_copy})=>({reference,principle_borrowed,not_to_copy})),
      gaps:current.research_truthfulness.gaps
    }:{status:"unavailable"},
    rejected:state.handoff?.session_id===brief.sessionId&&state.handoff.identity_system.digest===state.production_handoff?.identity_system.digest
      ?state.handoff.design_rationale.rejected_directions:[],
  };
  if(privateStudioCopy(context))throw Error("unsafe_planning_evidence");
  return context;
}
