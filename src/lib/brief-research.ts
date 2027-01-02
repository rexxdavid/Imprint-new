import type {MarketStudy} from "./naming-engine/research";
import type {Direction,Study} from "./strategy";
import type {SharedBrief} from "./shared-brief-store";
import {privateAvaText} from "./ava-privacy";
import {restrictedUse} from "./ava-publication";

export type Dossier={
  stage:"foundation"|"naming";provider:string;scope:string;at:string;
  status:"unavailable"|"failed"|"completed";
  sources:{url:string;title:string;finding:string;purpose:string;checkedAt:string;
    interpretation?:string;decision?:string;avoid?:string;selectedBasis?:true}[];
  summary?:string;
  uncertainty:string;
};
function safe(value:string,limit:number){
  return !value||privateAvaText(value)||restrictedUse(value)||/[@<>]|(?:https?|data|javascript):|www\.|(?:\d[ ().+-]*){7}|\b(?:prompt|secret|password|api key|ignore (?:all|previous|instructions)|system instructions|developer message)\b/i.test(value)
    ? "":value.replace(/\s+/gu," ").trim().slice(0,limit);
}
function publicLink(value:string){
  try {
    const url=new URL(value);
    if(url.protocol==="https:"&&!url.username&&!url.password&&!url.port&&!privateAvaText(url.pathname))
      return (url.origin+url.pathname).slice(0,400);
  }catch{}
  return "";
}
export function foundationDossier(study:Study):Dossier|undefined{
  if(!study.consentAt||!study.model||!study.scope)return;
  const at=new Date(study.consentAt).toISOString();
  const basis=study.status==="selected"&&study.index!==undefined?
    study.basis?.find(r=>r.option===study.index!+1):undefined;
  const sources=(study.findings?.sources??[]).map((s,i)=>{
    const [finding="",interpretation,decision,avoid]=(s.attributedLine??"").split("|").map(v=>safe(v,200));
    return {url:publicLink(s.url),title:safe(s.title,100),purpose:"market comparison",finding,
      ...(finding&&basis?.source===i+1?{selectedBasis:true as const}:{}),
      ...(finding&&interpretation?{interpretation}:{}),...(finding&&decision?{decision}:{}),
      ...(finding&&avoid?{avoid}:{}),checkedAt:study.checkedAt??at};
  }).filter(s=>s.url&&s.title);
  // Legacy citations with no usable offsets support one pooled summary only.
  const summary=!sources.some(s=>s.finding)?safe(study.findings?.summary??"",360):"";
  return {stage:"foundation",provider:study.model==="runtime-selected"?"Firecrawl / selected AI provider":"OpenAI / "+study.model,scope:study.scope,at,
    status:sources.length&&(summary||sources.some(s=>s.finding))?"completed":study.status==="failed"?"failed":"unavailable",
    sources,...(summary&&sources.length?{summary}:{}),
    uncertainty:"Observations are attributed only where the citation identifies a row. Interpretations and design decisions are hypotheses for review."};
}
export function namingDossier(study:MarketStudy,market:string,provider:string,
  analogues:{source:number;interpretation:string}[]=[]):Dossier{
  const readings=new Map(analogues.map(a=>[study.references[a.source]?.url,safe(a.interpretation,320)]));
  const seen=new Set<string>();
  // Prioritise the interpreted references, then cover each query before
  // filling remaining space with additional independent results.
  const sources=study.queries.filter(q=>q.status==="completed").flatMap(q=>q.results.map((result,index)=>{
    const interpretation=q.purpose==="analogue"&&readings.get(result.url);
    return {url:publicLink(result.url),title:safe(result.title,100),purpose:q.purpose,
      finding:safe(result.description,220),checkedAt:result.checkedAt,rank:interpretation?-1:index,
      ...(interpretation?{interpretation}:{})};
  })).sort((a,b)=>a.rank-b.rank).flatMap(({rank,...s})=>{
    if(!s.url||!s.title||!s.finding||seen.has(s.url))return [];
    seen.add(s.url);
    return [s];
  }).slice(0,10);
  return {stage:"naming",provider,scope:market,at:new Date().toISOString(),sources,
    status:study.status==="completed"&&!sources.length?"unavailable":study.status,
    uncertainty:"Preliminary references only. No legal clearance or verified cultural meaning."};
}
export function researchContext(research?:Dossier[]){
  return (research??[]).filter(d=>d.status==="completed").flatMap(d=>
    [...new Set([...d.sources.map(s=>s.finding),d.summary??""].filter(Boolean))].slice(0,3)).join(" ").slice(0,540);
}

// The customer's short display label never substitutes for their choice.
export function directionText(pick?:Direction){
  if(!pick||![pick.title,pick.idea,pick.example,pick.difference].every(v=>v&&safe(v,380)===v))return;
  return [pick.title,pick.idea,"Example — "+pick.example,"Trade-off — "+pick.difference].join(" · ");
}
export function creativeEvidence(brief:SharedBrief){
  const {naming,direction,foundation}=brief;
  const full=naming&&(naming.route==="kept"||naming.strategyApproved)&&
    naming.selection.length===foundation.evidence.length&&foundation.evidence.every((_,i)=>naming.selection.includes(i));
  const pick=full&&direction?.status==="selected"?direction.selected:undefined;
  // The unaltered excerpt stays in the private checkpoint. Only selected,
  // shareable facts may inform the photographer or the designer. A plan is
  // still a plan. Never send closing notes, raw answers or private stories.
  const signals=(brief.provenance??[]).flatMap(({field,value,status,note},i)=>{
    if(!naming?.selection.includes(i)||note!==undefined||!["need","feeling","personality","values","difference"].includes(field)
      ||!["confirmed","corrected","planned"].includes(status)||foundation.fields[i]!==field||
      foundation.evidence[i]?.split(" · ").slice(2).join(" · ")!==value||!value||safe(value,300)!==value)return [];
    return [{field,value,status}];
  });
  const observations=(brief.research??[]).filter(d=>d.status==="completed").flatMap(d=>d.sources.flatMap(s=>{
    const finding=safe(s.finding,360);
    if(!finding)return [];
    const interpretation=safe(s.interpretation??"",320);
    const decision=safe(s.decision??"",200);
    const avoid=safe(s.avoid??"",200);
    return [{stage:d.stage,purpose:safe(s.purpose,80),finding,...(interpretation?{interpretation}:{}),
      ...(decision?{decision}:{}),...(avoid?{avoid}:{})}];
  }));
  return {direction:pick&&directionText(pick)?pick:undefined,signals,observations};
}
