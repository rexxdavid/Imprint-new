import type {SavedAnswer,Followup} from "./adapt";
import {TOPICS,validateClaimSpans,type Gap} from "./followup";
import {interviewEvidence} from "./interview-intelligence";
export type Applicability="unconfirmed"|"proposed_applicable"|"proposed_not_applicable"|"explicit_not_applicable";
export type ResponseState="missing"|"deferred"|"unknown"|"declined"|"collected";
const unknown=/^(not sure( yet)?|unsure|i (don['’]t|do not) know|no idea)[.!]?$/i;
const declined=/^(prefer not to answer|skip|i (would rather not|don['’]t want to|do not want to) (say|answer|share)( (that|this))?)[.!]?$/i;
export function responseState(rows:{answer:string;source?:string}[]):ResponseState{
 const latest=rows.filter(r=>r.source==="deferred"||r.answer.trim()).at(-1);
 if(!latest)return "missing";
 if(latest.source==="deferred")return "deferred";
 if(declined.test(latest.answer.trim()))return "declined";
 if(unknown.test(latest.answer.trim()))return "unknown";
 return "collected";
}
const scope=(field:string,q:number,sub:string)=>q!==10||sub===(field==="price"?"price":"channel");
export function fieldReadiness(answers:SavedAnswer[],history:Followup[],assessment:Gap[],fresh:boolean,evidenceOverride?:import("./followup").Evidence[]){
 const evidence=evidenceOverride??interviewEvidence(answers,history);
 return Object.entries(TOPICS).map(([field,questionId])=>{
  const rows=[...answers,...history].filter(r=>r.questionId===questionId&&scope(field,questionId,r.subKey));
  const response=responseState(rows);
  const direct=evidence.filter(e=>e.questionId===questionId&&scope(field,questionId,e.subKey));
  const gap=fresh?assessment.find(g=>g.field===field&&g.questionId===questionId):undefined;
  const cited=gap?.evidenceIds.map(id=>evidence.find(e=>e.id===id)).filter(e=>e!==undefined)??[];
  // Cross-topic evidence remains a proposal, not independently verified support.
  const linked=!!gap&&cited.length===gap.evidenceIds.length&&cited.some(e=>e.questionId===questionId&&scope(field,questionId,e.subKey)&&responseState([{answer:e.text,source:e.source}])==="collected");
  const claims=gap?validateClaimSpans(gap.claims??[],evidence,gap.evidenceIds)??[]:[];
  const crossQuestion=claims.filter(c=>{const source=evidence.find(e=>e.id===c.evidenceId);return source&&!(source.questionId===questionId&&scope(field,questionId,source.subKey));});
  const assessmentState=gap?gap.status:"not_assessed";
  // A model proposal is not a confirmed exemption. Explicit exemptions require
  // a direct, field-specific answer, not an inference from an unrelated field.
  const latest=rows.filter(r=>r.source==="deferred"||r.answer.trim()).at(-1);
  const explicit=latest?.source!=="deferred"&&/^(?:not applicable|does not apply|n\/?a)[.!]?$/i.test(latest?.answer.trim()??"");
  // Multi-field questions cannot establish a separate exemption with a generic N/A.
  const singleField=Object.values(TOPICS).filter(q=>q===questionId).length===1;
  const applicability:Applicability=explicit&&singleField?"explicit_not_applicable":
    assessmentState==="not_applicable"?"proposed_not_applicable":
    gap&&assessmentState!=="unknown"&&gap.evidenceIds.length?"proposed_applicable":"unconfirmed";
  return {field,questionId,response,assessment:assessmentState,applicability,
    provenance:"respondent_report" as const,evidenceIds:direct.map(e=>e.id),claims,crossQuestion,
    proposedSufficient:assessmentState==="sufficient"&&linked&&response==="collected"&&applicability!=="explicit_not_applicable",
    confirmed:false as const};
 });
}
const required={strategy:["offer","assortment","location","audience","customerNeed","differentiation"],product_card:["assortment","price"],content_calendar:["offer","audience","channels","vision"],naming:["namingScope"]} as const;
export function readinessSummary(fields:ReturnType<typeof fieldReadiness>){
 return Object.fromEntries(Object.entries(required).map(([deliverable,keys])=>[deliverable,{
  unresolved:keys.filter(key=>!fields.find(f=>f.field===key)?.proposedSufficient),
  approved:false,requiresHumanReview:true
 }]));
}
