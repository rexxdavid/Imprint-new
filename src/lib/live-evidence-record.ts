import type {SavedAnswer,Followup} from "./adapt";
import {interviewEvidence} from "./interview-intelligence";
import {validateClaimSpans,TOPICS,type Evidence} from "./followup";
import {createHash} from "node:crypto";
export function sourceBindings(evidence:Evidence[],ids:string[]){return Object.fromEntries(evidence.filter(e=>ids.includes(e.id)).map(e=>[e.id,createHash("sha256").update(JSON.stringify([e.questionId,e.subKey,e.text,e.source])).digest("hex")]));}
// Persisted proposals are historical model interpretations, not confirmed facts.
// Follow-up indices may change after edits. Revalidate exact source quotes and
// never promote historical proposals to current sufficiency.
export function liveEvidenceRecord(answers:SavedAnswer[],history:Followup[]){
 const evidence=interviewEvidence(answers,history);
 return history.flatMap((turn,index)=>{
  const gap=turn.evidenceProposal;
  if(!gap||!Object.hasOwn(TOPICS,gap.field)||gap.questionId!==turn.questionId)return [];
  const spans=validateClaimSpans(gap.claims??[],evidence,gap.evidenceIds);
  const current=sourceBindings(evidence,gap.evidenceIds);
  const revisionBound=!!turn.evidenceBindings&&gap.evidenceIds.every(id=>!!current[id]&&current[id]===turn.evidenceBindings?.[id]);
  return [{field:gap.field,questionId:turn.questionId,followupIndex:index,
   status:"historical_proposal" as const,sourceSpans:spans??[],sourceLinkValid:!!spans&&spans.length>0,revisionBound,
   confirmed:false as const}];
 });
}
