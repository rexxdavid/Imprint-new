import type {SavedAnswer,Followup} from "./adapt";
import {interviewEvidence} from "./interview-intelligence";
import {validateClaimSpans,TOPICS} from "./followup";
// Persisted proposals are historical model interpretations, not confirmed facts.
// Follow-up indices may change after edits. Revalidate exact source quotes and
// never promote historical proposals to current sufficiency.
export function liveEvidenceRecord(answers:SavedAnswer[],history:Followup[]){
 const evidence=interviewEvidence(answers,history);
 return history.flatMap((turn,index)=>{
  const gap=turn.evidenceProposal;
  if(!gap||!Object.hasOwn(TOPICS,gap.field)||gap.questionId!==turn.questionId)return [];
  const spans=validateClaimSpans(gap.claims??[],evidence,gap.evidenceIds);
  return [{field:gap.field,questionId:turn.questionId,followupIndex:index,
   status:"historical_proposal" as const,sourceSpans:spans??[],sourceLinkValid:!!spans&&spans.length>0,
   confirmed:false as const}];
 });
}
