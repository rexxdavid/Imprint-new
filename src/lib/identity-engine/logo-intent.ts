import type { LogoBrief, LogoStrategy } from "./logo-contract";
import { planLogo } from "./logo-strategy";

// The first three positions describe the requested primary designs only.
// A companion mark is always a separate decision in the existing workflow.
export const logoKinds=[
  ["wordmark","Wordmark","The full name","wordmark"],
  ["initials","Initials","A few letters","lettermark"],
  ["letter","Single letter","One distinctive letter","typographic-symbol"],
  ["picture","Picture","A familiar object","pictorial"],
  ["abstract","Abstract","A shape with meaning","abstract"],
  ["mascot","Mascot","A character","mascot"],
  ["combo","Icon + name","Two parts together","combination"],
  ["badge","Badge","A seal or crest","emblem"],
  ["illustration","Illustration","A little scene","pictorial"],
] as const;
export const logoFeelings=["Playful","Friendly","Bold","Calm","Elegant","Warm","Confident","Curious","Sophisticated"] as const;
type Kind=typeof logoKinds[number][0];
type Feeling=typeof logoFeelings[number];
export type LogoIntent={kinds:Kind[];feelings:Feeling[];essential:boolean};
export type ClientBrief=LogoBrief & {logoIntent?:LogoIntent;namingCulture?:string};

export function selectableKinds(b:LogoBrief){
  const {available}=planLogo(b,[]);
  return logoKinds.filter(k=>available.includes(k[3])).map(k=>k[0]);
}
function valid<T extends string>(v:unknown,allowed:readonly T[]):v is T[] {
  return Array.isArray(v)&&v.length<=3&&new Set(v).size===v.length&&
    v.every(item=>typeof item==="string"&&allowed.includes(item as T));
}
// Allowlist the complete extension before the research budget is reserved.
export function readLogoIntent(v:unknown,b:LogoBrief):LogoIntent|undefined {
  if(v===undefined)return;
  if(!v||typeof v!=="object"||Array.isArray(v))throw Error("invalid_logo_intent");
  const {kinds,feelings,essential}=v as Record<string,unknown>;
  if(!valid(kinds,selectableKinds(b))||!valid(feelings,logoFeelings)||typeof essential!=="boolean"||
    (essential&&!feelings.length))throw Error("invalid_logo_intent");
  if(kinds.length||feelings.length)return {kinds:[...kinds],feelings:[...feelings],essential};
}

export function requestedSlots(i:LogoIntent){
  return i.kinds.map(kind=>{
    const row=logoKinds.find(k=>k[0]===kind)!;
    return {kind:row[1],form:row[3],purpose:row[2],
      ...(kind==="illustration"?{technique:"illustrated"}:kind==="picture"?{technique:"direct"}:{})};
  });
}
export function assignLogoSlots<T extends {strategy?:LogoStrategy}>(i:LogoIntent|undefined,ideas:readonly T[]) {
  const slots=i?requestedSlots(i):[];
  const extras=[...ideas], matched:T[]=[];
  const missing=slots.filter(({form,technique})=>{
    const pos=extras.findIndex(idea=>idea.strategy?.form===form&&(!technique||idea.strategy.technique===technique));
    if(pos===-1)return true;
    matched.push(...extras.splice(pos,1));
    return false;
  });
  return {matched,missing,extras};
}
export function matchesRequestedSlots(i:LogoIntent,ideas:readonly {strategy?:LogoStrategy}[]) {
  return ideas.length===3 && !assignLogoSlots(i,ideas).missing.length;
}
export function logoFeeling(b:ClientBrief){
  const i=b.logoIntent;
  return i?.feelings.length?(i.essential?"Required":"Preferred")+" character for all three logos: "+i.feelings.join(", "):"";
}
