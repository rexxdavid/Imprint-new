import type {MarketStudy} from "./naming-engine/research";
import type {Study} from "./strategy";
import {privateAvaText} from "./ava-privacy";
import {restrictedUse} from "./ava-publication";

export type Dossier={
  stage:"foundation"|"naming";provider:string;scope:string;at:string;
  status:"unavailable"|"failed"|"completed";
  sources:{url:string;title:string;finding:string;purpose:string;checkedAt:string}[];
  uncertainty:string;
};
function safe(value:string,limit:number){
  return !value||privateAvaText(value)||restrictedUse(value)||/@|https?:|www\.|\b(?:prompt|secret|password|api key|ignore instructions)\b/i.test(value)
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
  const sources=(study.findings?.sources??[]).map(s=>({
    url:publicLink(s.url),title:safe(s.title,100),purpose:"market comparison",
    finding:safe(study.findings!.summary,360),checkedAt:study.checkedAt??at,
  })).filter(s=>s.url&&s.title&&s.finding);
  return {stage:"foundation",provider:"OpenAI / "+study.model,scope:study.scope,at,
    status:sources.length?"completed":study.status==="failed"?"failed":"unavailable",sources,
    uncertainty:"Search summary across sources. Check language and cultural meaning with a fluent reviewer."};
}
export function namingDossier(study:MarketStudy,market:string,provider:string):Dossier{
  const sources=study.queries.flatMap(q=>q.results.slice(0,1).map(result=>({
    url:publicLink(result.url),title:safe(result.title,100),purpose:q.purpose,
    finding:safe(result.description,220),checkedAt:result.checkedAt,
  }))).filter(s=>s.url&&s.title&&s.finding).slice(0,10);
  return {stage:"naming",provider,scope:market,at:new Date().toISOString(),sources,
    status:study.status==="completed"&&!sources.length?"unavailable":study.status,
    uncertainty:"Preliminary references only. No legal clearance or verified cultural meaning."};
}
export function researchContext(research?:Dossier[]){
  return (research??[]).filter(d=>d.status==="completed").flatMap(d=>
    [...new Set(d.sources.map(s=>s.finding))].slice(0,3)).join(" ").slice(0,540);
}
