import type {AvaMemory} from "./ava-supervisor";
import {refinedBrief} from "./ava-refinement";
import {privateAvaText} from "./ava-privacy";
import {restrictedUse} from "./ava-publication";
import {uncertainValue} from "./ava-current";

// A founder's order is significant. Proposals describe an idea and its fit,
// never a current offer, purchase option or verified product specification.
export type ProductProposal={
  name:string;
  reason:string;
  category:string;
  priceLevel:string;
  materials:string;
  story:string;
};
export type ProductRange={heroes:string[];proposals:ProductProposal[]};
const fields=["name","reason","category","priceLevel","materials","story"] as const;
const exact=(value:unknown,keys:readonly string[]):value is Record<string,unknown> =>
  !!value && typeof value==="object" && !Array.isArray(value) &&
  Object.keys(value).length===keys.length && keys.every(key=>Object.hasOwn(value,key));
const normal=(text:string)=>text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu," ").trim();
const distinct=(text:string)=>normal(text).normalize("NFD").replace(/\p{M}/gu,"").replace(/([a-z]{3,})s\b/g,"$1");
const safe=(value:unknown,max:number):value is string=>typeof value==="string" &&
  value===value.trim() && value.length<=max && /\p{L}/u.test(value) &&
  !/[\p{Cc}\p{Cf}<>@]|https?:|www\.|\b(?:ignore (?:previous|all)|instructions?|prompt|password|token|api key|bearer|secret|private|confidential)\b/iu.test(value) &&
  !/^(?:unknown|none|nothing|no idea|none yet|skip|pass|n a|tbd|anything|something|yes|no|test|good|ok)$/iu.test(normal(value)) &&
  !privateAvaText(value) && !restrictedUse(value);
const claim=/(?:\b(?:sells? for|priced at|retails? at|launch price|price of|now in stores|currently available|now selling)\b|\d{1,3}(?:,\d{3})+|\p{Sc}|\b(?:ngn|usd|eur|gbp|naira|dollars?|pounds?)\s*\d|\d+\s*(?:%|ngn|naira|dollars?|pounds?)|\b(?:on sale|order now|buy now|in stock|already (?:available|sold)|available (?:in|on|at|now|today|for)|now (?:available|selling)|retails? for|costs?|contains?|formulated with|made with|ingredients? include|guarantees?|prevents?|treats?|cures?|heals?|clinically proven)\b)/iu;

export function validProductRange(value:unknown):value is ProductRange{
  if(!exact(value,["heroes","proposals"]))return false;
  const {heroes,proposals}=value;
  if(!Array.isArray(heroes)||!Array.isArray(proposals)||!heroes.length||proposals.length>heroes.length)return false;
  const names=new Set<string>();
  for(const hero of heroes){
    if(!safe(hero,90)||uncertainValue(hero)||names.has(distinct(hero)))return false;
    names.add(distinct(hero));
  }
  for(const item of proposals){
    if(!exact(item,fields))return false;
    for(const field of fields){
      const text=item[field];
      if(!safe(text,field==="name"?90:200)||claim.test(text))return false;
    }
    const name=distinct(item.name as string);
    if(names.has(name)||/\b(?:and|or)\b|[,&/+;]/i.test(item.name as string))return false;
    names.add(name);
  }
  return new TextEncoder().encode(JSON.stringify(value)).length<=12_000;
}

export function currentOffers(memory:AvaMemory){
  const sources=refinedBrief(memory)?.sections.flatMap(section=>section.sources)??[];
  return sources.filter(source=>source.field==="offer" && source.kind==="Direct").map(source=>source.quote);
}

export function rangeMatchesOffers(value:unknown,offers:string[]):value is ProductRange {
  if(!validProductRange(value))return false;
  // A shorter alias or a nested phrase cannot create a second allowance.
  const names=value.heroes.map(name=>" "+distinct(name)+" ");
  if(names.some((name,i)=>names.some((other,j)=>i!==j&&other.includes(name))))return false;
  return value.heroes.every(hero=>offers.some(quote=>{
    const source=" "+normal(quote)+" ",target=" "+normal(hero)+" ";
    const start=source.indexOf(target);
    if(start<0)return false;
    const prefix=source.slice(0,start);
    if(/\b(?:not|no longer|instead of|avoid|without|no|never|excluding|except|rather than|don t|do not|won t)(?: (?:sell|selling|include|produce|offer|make|making|stock|any|the|our)){0,3}$/.test(prefix))return false;
    return !/^(?:is|are) (?:not|no longer)\b/.test(source.slice(start+target.length));
  }));
}

// Naming may withhold individual statements. Re-check the approved selection
// before forwarding offers or granting Studio access.
export function selectedRange(brief?:import("./shared-brief-store").SharedBrief){
  const selected=brief?.naming?.selection;
  const offers=brief?.provenance?.flatMap((f,i)=>f.field==="offer"&&selected?.includes(i)?[f.value]:[])??[];
  if(!brief||!rangeMatchesOffers(brief.range,offers))return;
  return brief.range;
}
