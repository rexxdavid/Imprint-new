import { appearedInExperiments } from "../naming-archive";
import { studyNames } from "./studies";

export type GateOptions = {
  competitors:string[]; history:string[];
  language?:string; marksRequired?:boolean; lockedSpellings?:string[]; avoid?:string[];
};
export type GateResult = {name:string; reasons:string[]; warnings:string[]};

// Comparison only. Keep the original display spelling all the way to the critic.
export const identity=(s:string)=>s.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const words=(s:string)=>s.normalize("NFKD").toLowerCase().replace(/\p{M}/gu,"").replace(/[^\p{L}\p{N}]+/gu," ").trim();
const studies=new Set(studyNames.map(identity));

// Port of palette-and-persona 8ad1fae0 src/lib/create.ts. The original
// deliberately matches whole words longer than three characters. A real word
// like "Family" or "Amplify" does not become generic because of its ending.
const filler=new Set([
  "brandify","nexa","nexus","lumina","lumen","nova","synergy","synergi","quantum","vertex","zenith",
  "apex","elevate","innov","optima","omni","aether","aura","evolve","infinit","sphere",
  "matrix","pulse","spark","fusion","vibe","hub","genius","smart","ai ","ly.","ify",
].filter(s=>s.trim().length>3));
export function isGenericName(name:string) {
  const tokens=words(name);
  return !tokens||/^(the )?(best|top|pro|global|digital)\b/.test(tokens)||
    tokens.split(" ").some(s=>filler.has(s))||
    /^(?:nexa|lumina|nexus|nova|synergi|synergy|quantum|smart|apex)(?:ai|pay|ify|tech|hub|labs?|bot|flow|app|genius)$/.test(identity(name));
}

function campaign(name:string) {
  const normalized=words(name);
  return /[!?！？؟]/u.test(name)||normalized.split(" ").length>4||
    /^(?:in the meantime|have you eaten|you deserve|we (?:are|make|deliver|bring|do|build)|let s|lets|(?:have|did|do|can|are|would|will) you|(?:taste|feel|discover|try|find|unlock|own|order|keep|meet|make|get|enjoy|experience) (?:your|a|an|the|it|more|now|today)|(?:built|made|just) for you|buy now|order now|say hello to)\b/.test(normalized);
}

// Deliberately narrow Latin-script sound key. This is a preliminary guard
// against obvious respellings. It does not establish pronunciation in a locale.
export function sound(key:string) {
  if(!/^[a-z]{4,}$/.test(key))return "";
  return key.replace(/^kn/,"n").replace(/^wr/,"r").replace(/ph/g,"f")
    .replace(/ck|kh|qu/g,"k").replace(/c(?=[iey])/g,"s").replace(/c/g,"k")
    .replace(/(?:oo|ou)/g,"u").replace(/(?:ee|ie)/g,"i").replace(/y$/,"i")
    .replace(/(.)\1+/g,"$1");
}

// Bounded edit distance, with adjacent transpositions. A single change in
// very short words is too broad to veto all of them.
export function near(a:string,b:string):boolean {
  const x=Array.from(a),y=Array.from(b);
  const shorter=Math.min(x.length,y.length), limit=shorter>=9?2:1;
  if(shorter<4||Math.abs(x.length-y.length)>limit)return false;
  let prev=y.map((_,i)=>i+1),prev2:number[]=[];
  prev.unshift(0);
  for(let i=1;i<=x.length;i++){
    const row=[i];
    let best=i;
    for(let j=1;j<=y.length;j++) {
      let d=Math.min(row[j-1]+1,prev[j]+1,prev[j-1]+Number(x[i-1]!==y[j-1]));
      if(i>1&&j>1&&x[i-1]===y[j-2]&&x[i-2]===y[j-1])d=Math.min(d,prev2[j-2]+1);
      row.push(d);
      best=Math.min(best,d);
    }
    if(best>limit)return false;
    prev2=prev;prev=row;
  }
  return prev[y.length]<=limit;
}

const compare=(name:string)=>{
  const key=identity(name);
  return {key,phone:sound(key)};
};
type Comparison=ReturnType<typeof compare>;
function overlap(a:Comparison,others:Comparison[],latinSound:boolean) {
  if(others.some(b=>a.key===b.key))return "exact";
  if(others.some(b=>near(a.key,b.key)))return "spelling";
  if(latinSound&&a.phone&&others.some(b=>a.phone===b.phone))return "sound";
  return "";
}

// If the candidate uses a locked term it must preserve the approved marks.
// Unrelated names need not incorporate the owner's term.
function changedMarks(name:string,locked:string) {
  const original=words(locked);
  if(!original)return false;
  const canonical=(s:string)=>s.normalize("NFD").toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu," ").trim();
  if(identity(name)===identity(locked))return canonical(name).replace(/ /g,"")!==canonical(locked).replace(/ /g,"");
  const n=canonical(name).split(" "), size=original.split(" ").length;
  for(let i=0;i+size<=n.length;i++) {
    const phrase=n.slice(i,i+size).join(" ");
    if(words(phrase)===original&&phrase!==canonical(locked))return true;
  }
  return false;
}

function affixes(name:string) {
  const key=identity(name.replace(/^the\s+/i,""));
  if(!/^[a-z]{4,}$/.test(key))return [];
  const parts=["first:"+key.slice(0,4),"last:"+key.slice(-4)];
  const prefix=/^(pay|moni|app|pro|neo|eco|cash|hub|tech)/.exec(key);
  const suffix=/(pay|app|hub|bot|ify|ly|ai|lab|co|pro)$/.exec(key);
  if(prefix)parts.push("prefix:"+prefix[0]);
  if(suffix)parts.push("suffix:"+suffix[0]);
  return parts;
}

// Trim only repeated structures past the cap. Re-check after trimming as
// the denominator is the surviving collection, not the raw batch.
function diversity(results:GateResult[]) {
  let active=results.filter(r=>!r.reasons.length);
  while(active.length>=4) {
    const counts=new Map<string,number>();
    const cap=Math.max(1,Math.floor(active.length*0.3));
    const kept=active.filter(r=>{
      const parts=affixes(r.name);
      if(parts.some(p=>(counts.get(p)??0)>=cap)){r.reasons.push("repeated_stem_or_suffix");return false;}
      for(const p of parts)counts.set(p,(counts.get(p)??0)+1);
      return true;
    });
    if(kept.length===active.length)break;
    active=kept;
  }
}

export function gateNames(names:string[],opts:GateOptions):GateResult[] {
  const past=opts.history.map(compare).filter(x=>x.key);
  const rivals=opts.competitors.map(compare).filter(x=>x.key);
  const latinSound=!opts.language||/^english(?:\b|$)/i.test(opts.language);
  const avoids=(opts.avoid??[]).map(words).filter(Boolean);
  const accepted:Comparison[]=[];
  const results:GateResult[]=names.map(name=>{
    const reasons:string[]=[],warnings:string[]=[];
    const fail=(reason:string)=>{if(!reasons.includes(reason))reasons.push(reason)};
    const item=compare(name);
    if(!item.key||name.length>48||name!==name.trim()||
      /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>@/\\]|www\.|https?:|\d{8}/iu.test(name)){
      fail("invalid_name");
      return {name,reasons,warnings};
    }
    if(isGenericName(name))fail("generic");
    if(campaign(name))fail("campaign_phrase");
    if(studies.has(item.key)||appearedInExperiments(item.key))fail("research_reuse");
    if(avoids.some(word=>(" "+words(name)+" ").includes(" "+word+" ")||item.key===identity(word)))fail("owner_exclusion");
    if(opts.marksRequired&&!opts.language?.trim())fail("unconfirmed_language");
    if(opts.marksRequired&&!/\p{M}/u.test(name.normalize("NFD")))fail("missing_marks");
    if(opts.lockedSpellings?.some(term=>changedMarks(name,term)))fail("changed_spelling");
    if(opts.language)warnings.push("native_review");
    if(/(\p{L})\1{3,}/iu.test(name))fail("unstable_spelling");
    if(latinSound&&/^[a-z]+$/.test(item.key)) {
      if(!/[aeiouy]/.test(item.key)&&item.key.length>=5&&name!==name.toUpperCase())fail("opaque_cluster");
      else if(/[bcdfghjklmnpqrstvwxz]{5}/.test(item.key))warnings.push("check_pronunciation");
      if(/(?:ly|ify)$/.test(item.key))warnings.push("check_formulaic_ending");
    }
    for(const [tag,list] of [["history",past],["competitor",rivals],["batch",accepted]] as const){
      const hit=overlap(item,list,latinSound);
      if(hit)fail(tag+"_"+hit);
    }
    if(!reasons.length)accepted.push(item);
    return {name,reasons,warnings};
  });
  diversity(results);
  return results;
}
