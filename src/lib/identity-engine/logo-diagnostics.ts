import {AsyncLocalStorage} from "node:async_hooks";
import {privateAvaText} from "../ava-privacy";
import {clientTesting} from "../client-testing";
import {transaction} from "../db";
import {journal} from "../journey-log";
import {reportText} from "../report-safe";
import {forms} from "./logo-strategy";
import type {SketchConcept} from "./logo-contract";

// A bounded projection of the model's proposal before selection, including
// rejected rows. Never save model traffic, rejected bodies, images, requests,
// free-form errors or context from the interview in a usage receipt or case.
type Proposal={
  index:number;source:string;form:string;technique:string;presentation:string;basis:string;
  title:string;idea:string;construction:string;rationale:string;feature:string;insight:string;
  why:string;left:string;right:string;decisions:string[];
};
export type LogoReview={
  kind:"logo_review";run:string;completion:boolean;references:number[];requested:string[];
  returned:number;proposals:Proposal[];decisions:string[];selected?:string[];
};
type Scope={
  enabled:boolean;sessionId?:string;runId:string;completion:boolean;checkProject:()=>Promise<void>;
};
const context=new AsyncLocalStorage<LogoReview>();
const codes=new Set([
  "invalid_record","invalid_form","invalid_technique","invalid_anchor","incomplete_strategy",
  "incomplete_copy","blocked_drawing","omitted_citation","retained","duplicate_or_unrequested",
  "invalid_response","generation_failed","invalid_naming_result","incomplete_naming_result",
  "oversized_naming_result","unverified_usage","provider_timeout","provider_mismatch","cancelled","spend_limit",
]);
function row(value:unknown):Record<string,unknown>{
  return value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
}
const normalize=(s:string)=>s.normalize("NFKC").replace(/\p{Cf}/gu,"").replace(/[\p{Cc}\s]+/gu," ").trim();
function inputFragments(inputs:unknown){
  // The plan contains the founder's own words. Detect both literal copies
  // and fragments embedded in longer model output without storing the input.
  const data=row(inputs),plan=row(data.plan);
  const fields=[...Object.values(row(data.brand)),plan.hardestUse,
    ...(Array.isArray(plan.anchors)?plan.anchors.map(v=>row(v).value):[])];
  const fragments=new Set<string>();
  for(const text of fields){
    if(typeof text!=="string")continue;
    const words=normalize(text).toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
    if(words.length<4 && words.join(" ").length>=5)fragments.add(words.join(" "));
    for(let i=0;i+4<=words.length;i++)fragments.add(words.slice(i,i+4).join(" "));
  }
  return fragments;
}
// Drop the whole field on a credential cue. Masking a single token could
// expose the remaining words of a phrase or an instruction with a hidden key.
const credential=/(?:auth(?:orization)?(?:token|key|code)|apikey|privatekey|access(?:key|code|token)|pass(?:word|wd|code|phrase)|recovery(?:key|phrase|code)|secret|session(?:id|key)|creditcard|securitycode|verificationcode|signincode|logincode|onetime(?:password|code)|credentials|clienttoken)/i;
const unsafe=/@|[<>]|:\/\/|\b(?:data|blob|javascript|mailto):|\b(?:base64|bearer|confidential|system prompt|system instructions|developer message|ignore (?:all|your|previous|prior)|cookie|ticket|token|authorization|otp|pin(?:\s+is)?\s*\d+|pwd|passwd)\b|\b[\w-]+\.[a-z]{2,}\b|[a-z\d_+-]{32,}/iu;
function safeCopy(value:unknown,limit:number,fragments:Set<string>){
  if(value==null||value==="")return "";
  if(typeof value!=="string")return "[invalid type]";
  if(value.length>2048)return "[oversized]";
  const text=normalize(value);
  if(/\p{Cs}/u.test(text)||unsafe.test(text)||credential.test(text.replace(/[^a-z]/gi,""))||
    privateAvaText(text)||reportText(text)!==text)return "[redacted]";
  const canonical=" "+text.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean).join(" ")+" ";
  for(const phrase of fragments)if(canonical.includes(" "+phrase+" "))return "[brief omitted]";
  return text.length>limit?text.slice(0,limit-1).replace(/\p{Cs}$/u,"")+"…":text;
}
function identifier(value:unknown){
  if(value===undefined||value===null)return "missing";
  if(typeof value==="number"&&Number.isSafeInteger(value)&&Math.abs(value)<10000)return String(value);
  if(typeof value==="string"&&/^\d{1,4}$/.test(value))return value+" (text)";
  return "invalid";
}

export function captureLogoReply(reply:unknown,references:number[],requested:unknown,inputs?:unknown){
  const review=context.getStore();
  if(!review)return;
  const source=row(reply).concepts;
  const fragments=inputFragments(inputs);
  const field=(value:unknown,limit=48)=>safeCopy(value,limit,fragments);
  review.references=references.filter(n=>Number.isSafeInteger(n)&&n>0&&n<10000).slice(0,12);
  if(Array.isArray(requested))review.requested=requested.slice(0,3).map(s=>field(row(s).kind||row(s).form));
  if(!Array.isArray(source)||!source.length){noteLogoDecision(-1,"invalid_response");return;}
  review.returned=source.length;
  review.proposals=source.slice(0,12).map((item,i)=>{
    const v=row(item),strategy=row(v.strategy),studies=row(strategy.studies);
    return {
      index:i+1,source:identifier(v.source),basis:identifier(strategy.basis),
      form:field(strategy.form),technique:field(strategy.technique),presentation:field(strategy.presentation),
      title:field(v.title,100),idea:field(v.idea,550),construction:field(v.construction,560),rationale:field(v.rationale,450),
      feature:field(strategy.feature,220),insight:field(strategy.insight,330),why:field(strategy.why,300),
      left:field(studies.left,150),right:field(studies.right,150),decisions:[],
    };
  });
}
export function noteLogoDecision(index:number,code:string){
  const review=context.getStore();
  const notes=index===-1?review?.decisions:review?.proposals[index]?.decisions;
  const reason=codes.has(code)?code:"other";
  if(notes&&!notes.includes(reason))notes.push(reason);
}
export function finishLogoDiagnostics(directions:readonly SketchConcept[]){
  const review=context.getStore();
  if(review)review.selected=directions.slice(0,3).map(d=>d.strategy&&Object.hasOwn(forms,d.strategy.form)?d.strategy.form:"unknown");
}
export async function withLogoDiagnostics<T>(scope:Scope,work:()=>Promise<T>):Promise<T>{
  const id=scope.sessionId;
  if(!scope.enabled||!id||!clientTesting()||!/^[a-f\d]{64}$/.test(scope.runId))return context.exit(work);
  const review:LogoReview={kind:"logo_review",run:scope.runId,completion:scope.completion,
    references:[],requested:[],returned:0,proposals:[],decisions:[]};
  try{return await context.run(review,work);}
  finally{
    if(review.returned||review.decisions.length){
      // Recheck the original source revision and consent under the same lock
      // as the write. Failure must never trigger a second paid operation.
      await transaction(async()=>{
        await scope.checkProject();
        await journal(id,review,review.run);
      }).catch(()=>{});
    }
  }
}
