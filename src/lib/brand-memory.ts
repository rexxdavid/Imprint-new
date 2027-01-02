// Project-private recall. The index refers to evidence in the same immutable
// brief. No transcript copy, free-form model writes or global similarity pool.
import type {SharedBrief} from "./shared-brief-store";
import type {AvaMaterials} from "./ava-materials";
import {isMaterialKind} from "./ava-materials";
import {digestOf} from "./identity-engine/digest";
import {privateAvaText} from "./ava-privacy";
import {restrictedUse,withholdStrategy} from "./ava-publication";
import {publicResearchJob} from "./naming-terms";
import {rangeMatchesOffers} from "./product-range";
import {researchContext} from "./brief-research";
import {reportUrl} from "./report-safe";

type Stage="strategy"|"naming"|"logo"|"identity"|"studio";
type Creative=Exclude<Stage,"strategy">;
type Disposition={kind:string;action:string};
export type BrandIndex={version:1;positions:number[];assets:Disposition[];binding:string};
export type MemoryItem={
  kind:"answer"|"decision"|"research"|"plan"|"constraint"|"asset";
  field:string;status:string;text:string;source:string;
};

const fields:Record<Stage,string[]>={
  strategy:["need","audience","difference","offer","values","feeling","vision","channels","personality","launch","reach"],
  naming:["limits","difference","need","personality","audience","feeling","style","values","offer"],
  logo:["limits","difference","personality","feeling","values","audience","need","offer"],
  identity:["feeling","personality","values","difference","need"],
  studio:["limits","difference","need","feeling","audience","channels","personality","values","offer"]
};
const validText=(s:string|undefined,max=320):s is string=>!!s?.trim()&&s.length<=max&&
  !privateAvaText(s)&&!restrictedUse(s)&&!!publicResearchJob(s)&&
  !/[\p{Cc}\p{Cf}<>@]|(?:https?|data|javascript):|www\.|(?:\d[ ().+-]*){7}|\b(?:prompt|instructions?|ignore|private|withdrawn|confidential|access token|secret|password|bearer|api key)\b/iu.test(s);

function evidencePositions(b:SharedBrief){
  const f=b.foundation;
  return (b.provenance??[]).flatMap((p,i)=>{
    const ref=f.refs[i],line=f.evidence[i]?.split(" · ");
    if(b.provenance?.some(next=>next.field===p.field&&
      (next.status==="reviewed"&&(next.note??0)>(p.note??0)||
        p.note===undefined&&next.status==="corrected"&&(next.turn??0)>(p.turn??0))))return [];
    const number=p.turn??p.note;
    if(!ref||!line||p.field!==ref.field||f.fields[i]!==p.field||ref.note!==p.note||ref.turn!==p.turn||
      (p.turn===undefined)===(p.note===undefined)||number===undefined||!Number.isSafeInteger(number)||number<=0||
      !validText(p.value)||line.slice(2).join(" · ")!==p.value||p.original.normalize("NFC").replace(/\s+/gu," ").trim()!==p.value)return [];
    if(p.note!==undefined)return p.status==="reviewed"&&["Direct","Note"].includes(line[1])?[i]:[];
    return (p.status==="planned"?line[1]==="Plan":["confirmed","corrected"].includes(p.status)&&line[1]==="Direct")?[i]:[];
  });
}

function binding(b:SharedBrief,assets:Disposition[],positions:number[]){
  const {sessionId,epoch,interview,foundation,provenance,range}=b;
  return digestOf({sessionId,epoch,interview,foundation,provenance,range,assets,positions});
}

export function attachBrandMemory(b:SharedBrief,materials?:AvaMaterials):SharedBrief{
  const positions=evidencePositions(b);
  // Only an explicit action, never the uploaded file, its notes or the model's
  // opinion. Several different instructions on the same kind need clarification.
  const actions=new Map<string,Set<string>>();
  for(const a of [...materials?.assets??[],...materials?.uploads??[]]){
    if(!isMaterialKind(a.kind)||!a.disposition)continue;
    if(!actions.has(a.kind))actions.set(a.kind,new Set());
    actions.get(a.kind)!.add(a.disposition);
  }
  const assets=Array.from(actions,([kind,values])=>({kind,action:values.size===1?[...values][0]:"undecided"}))
    .filter(a=>["keep","refine","replace"].includes(a.action));
  return {...b,memory:{version:1,positions,assets,binding:binding(b,assets,positions)}};
}
function current(b:SharedBrief){
  const m=b.memory;
  return m?.version===1&&Array.isArray(m.positions)&&Array.isArray(m.assets)&&
    binding(b,m.assets,m.positions)===m.binding&&m;
}
export function wholeScope(b:SharedBrief){
  const name=b.naming;
  return !name||!name.narrowed&&name.selection.length===b.foundation.evidence.length&&
    b.foundation.evidence.every((_,i)=>name.selection.includes(i))&&
    (name.route==="kept"||!b.direction?.selected||name.strategyApproved===true);
}
function answers(b:SharedBrief){
  const index=current(b);
  if(!index)return [];
  return index.positions.flatMap(i=>{
    const p=b.provenance?.[i];
    return p&&(!b.naming||b.naming.selection.includes(i))?[p]:[];
  });
}
function range(b:SharedBrief){
  const offers=answers(b).filter(p=>p.field==="offer"&&p.status!=="planned").map(p=>p.value);
  return rangeMatchesOffers(b.range,offers)?b.range:undefined;
}

// Data only for the private step, never a source for public search terms.
// Refuse partial scope for derived material: even a generalisation can reveal
// something the founder removed. A later Naming choice takes precedence.
export function brandMemoryContext(b:SharedBrief,stage:Stage):string[]{
  const m=current(b);
  if(!m||!wholeScope(b)||(!b.naming&&stage!=="naming"&&stage!=="strategy"))return [];
  const facts=answers(b),result:string[]=[];
  const push=(s:string)=>{if(s.length<=220&&result.length<4)result.push(s)};
  const excluded=b.naming?.excludedWords;
  if(stage!=="identity"&&excluded?.length&&excluded.every(w=>validText(w,64)))push("Avoid in copy — "+excluded.join(", "));
  const leads=range(b)?.heroes;
  if(stage!=="identity"&&leads?.length&&leads.every(h=>validText(h,90)))push("Lead offers — "+leads.join(", "));
  if(stage!=="naming"&&stage!=="identity"&&m.assets.length)push("Existing work — "+m.assets.map(a=>a.kind+": "+a.action).join(", "));
  // Prioritise clarifications about the business over secondary details.
  // A corrected location mustn't displace the reason to choose the brand.
  const reviewed=new Set(facts.filter(p=>p.status==="reviewed" &&
    ["offer","audience","need","difference"].includes(p.field)).map(p=>p.field));
  const priority=[...fields[stage]].sort((a,b)=>Number(reviewed.has(b))-Number(reviewed.has(a)));
  for(const key of priority){
    if(key==="limits"&&excluded?.length||key==="offer"&&leads?.length)continue;
    // The index only admits notes the founder reviewed. A later clarification
    // is the current answer, even when it arrived after the spoken interview.
    const p=facts.find(f=>f.field===key);
    if(p)push(key+" ("+p.status+") — "+p.value);
  }
  return result;
}

export function namingMemory(b:SharedBrief|undefined,selected:string[],notes?:string){
  if(!b||withholdStrategy(b.foundation.evidence.length,selected.length,notes)||
    !b.foundation.evidence.every(e=>selected.includes(e)))return {memory:[],research:""};
  return {memory:brandMemoryContext(b,"naming"),research:rankedResearch(b,"naming")};
}

const normalize=(s:string)=>s.toLowerCase().normalize("NFKD").replace(/\p{M}/gu,"");
const words=(s:string)=>[...new Set(normalize(s).match(/[\p{L}\p{N}]+/gu)??[])]
  .filter(w=>w.length>1&&!/^(?:the|and|for|our|are|your|with|from|has|was|you|its|what|will|have|this|their|they|why|did|were|which|how|that|does|about|can|who|where|we|it|to|in|my|is|on|us|or|do|at|of|an|as|me)$/u.test(w));
const countOverlap=(a:Set<string>,b:string)=>words(b).filter(w=>a.has(w)).length;
const interests:Record<Creative,string>={
  naming:"name words language spelling meaning category competitor cultural analogue pronunciation",
  logo:"mark signage lettering wordmark recognition scale symbol shape logo legibility",
  identity:"typography type colour color contrast font spacing typeface texture material palette hierarchy",
  studio:"packaging photography format ritual retail material service application use social campaign"
};
function references(b:SharedBrief,stage:Creative){
  const interest=new Set(words(interests[stage]));
  const briefWords=new Set(words(answers(b).filter(p=>fields[stage].includes(p.field)).map(p=>p.value).join(" ")));
  const rows=(b.research??[]).flatMap(d=>{
    if(d.status!=="completed"||stage==="naming"&&d.stage!=="foundation")return [];
    return d.sources.flatMap(s=>{
      if(!reportUrl(s.url)||!validText(s.finding,360))return [];
      const decision=validText(s.decision,200)?s.decision:undefined;
      const interpretation=validText(s.interpretation,320)?s.interpretation:undefined;
      const related=[s.purpose,s.finding,decision,interpretation].join(" ");
      const score=4*countOverlap(interest,related)+2*countOverlap(briefWords,related)+(decision?1:0)+(s.selectedBasis?4:0);
      return [{source:s,score,decision,interpretation,stage:d.stage}];
    });
  });
  return rows.sort((a,b)=>b.score-a.score);
}

export function rankedResearch(b:SharedBrief,stage:Creative):string{
  if(!b.memory&&stage==="studio")return researchContext(b.research);
  if(!wholeScope(b))return "";
  if(!b.memory)return researchContext(b.research?.filter(d=>stage!=="naming"||d.stage==="foundation"));
  if(!current(b)||!b.naming&&stage!=="naming")return "";
  // Fit complete observations in the receiving surface. Never chop a claim
  // in the middle of a qualification or pass a copied source as a directive.
  const seen=new Set<string>(),hosts=new Set<string>();
  const max=stage==="naming"?1400:540;
  let text="";
  for(const {source,decision,interpretation} of references(b,stage)){
    const key=normalize(source.finding),host=new URL(source.url).hostname.replace(/^www\./,"");
    if(seen.has(key)||hosts.has(host))continue;
    const prefix=text?text+" · ":"",fact=prefix+"Observed — "+source.finding;
    const idea=decision??interpretation;
    const line=idea?fact+" / To test — "+idea:fact;
    if(fact.length>max)continue;
    text=line.length<=max?line:fact;
    seen.add(key);hosts.add(host);
  }
  return text;
}

export type ResearchPlan={questions:string[];fields:string[];unknowns:string[]};
// Rank locally before limiting to one result per publisher. No founder text,
// fields or questions are appended to the approved public query.
export function rankMarketSources<T extends {title:string;description:string}>(sources:T[],plan?:ResearchPlan){
  if(!plan)return sources;
  const anchors=new Set(plan.questions.flatMap(q=>words(q.split(" — ").at(-1)!.split("? ").at(-1)!)));
  return sources.map(source=>({source,score:countOverlap(anchors,source.title+" "+source.description)}))
    .sort((a,b)=>b.score-a.score).map(row=>row.source);
}
export function planResearch(b:SharedBrief):ResearchPlan{
  const facts=wholeScope(b)?answers(b):[];
  const get=(field:string)=>facts.find(p=>p.field===field&&p.value.length<=190);
  const questions:string[]=[],used=new Set<string>();
  const ask=(key:string,question:string)=>{
    const p=get(key);
    if(!p)return;
    used.add(key);
    questions.push(question+" ("+p.status+" — "+p.value+")");
  };
  const leads=range(b)?.heroes;
  if(leads&&leads.length>1&&leads.join(", ").length<=180&&wholeScope(b)){
    used.add("offer");questions.push("How do other businesses help people tell these offers apart while keeping them recognisable together? "+leads.join(" / "));
  }else ask("offer","Which alternatives solve the same need another way?");
  ask("need","What evidence suggests that other options leave this problem unsolved?");
  ask("audience","What do these customers compare when choosing?");
  ask("difference","Is this proposed difference already common? Find a counterexample.");
  ask("channels","How do comparable offers work where customers buy?");
  if(!questions.length)questions.push("What alternatives can customers choose, and where is the evidence thin?");
  return {questions,fields:[...used],unknowns:["need","audience","difference","channels"].filter(k=>!get(k))};
}

export function recallBrandMemory(b:SharedBrief,query=""):MemoryItem[]{
  const m=current(b);
  if(!m)return [];
  const items:MemoryItem[]=[];
  const add=(kind:MemoryItem["kind"],field:string,status:string,text:string,source:string)=>{
    if(validText(text,400))items.push({kind,field,status,text,source});
  };
  for(const p of answers(b)){
    if(!Object.hasOwn(fieldsForRecall,p.field))continue;
    // Only a general tier belongs in private recall. A later Naming choice
    // can withhold or replace it, even when all the other notes are selected.
    if(p.field==="price"&&(!/^(?:mid[- ]?range|low[- ]cost|affordable|budget(?:[- ]friendly)?|premium|luxury|high[- ]end)[.!]?$/i.test(p.value)||
        b.naming?.search&&normalize(b.naming.search.price??"")!==normalize(p.value)))continue;
    if((p.field==="origin"||p.field==="price")&&!wholeScope(b))continue;
    add(p.status==="planned"?"plan":"answer",p.field,p.status,p.value,p.note?"Review "+p.note:"Ava turn "+p.turn);
  }
  if(b.naming)add("decision","name","chosen",b.naming.name,"Naming");
  if(wholeScope(b)){
    const d=b.direction;
    if(d?.status==="selected"&&d.selected){
      for(const field of ["title","idea","difference","example"] as const)
        add("decision","direction","selected",d.selected[field],"Brand DNA "+field);
    }
    for(const a of m.assets)add("asset",a.kind,a.action,a.kind+" — "+a.action,"Existing work");
    for(const word of b.naming?.excludedWords??[])add("constraint","limits","avoid",word,"Naming");
    const products=range(b);
    for(const name of products?.heroes??[])add("decision","offer","lead",name,"Product review");
    for(const item of products?.proposals??[])add("plan","offer","proposal only",item.name,"Product review");
    for(const study of b.research??[])if(study.status==="completed")
      for(const s of study.sources){
        const url=reportUrl(s.url);
        if(!url||!validText(s.finding,360))continue;
        add("research",study.stage,"observed",s.finding,url);
        if(s.interpretation)add("research",study.stage,"interpretation",s.interpretation,url);
        if(s.decision)add("research",study.stage,"to test",s.decision,url);
        if(s.avoid)add("research",study.stage,"avoid copying",s.avoid,url);
      }
  }
  if(b.identity)add("decision","identity","current",b.identity.stage,"Identity revision "+b.identity.revision);
  if(b.studio)add("decision","studio","current",b.studio.stage,"Studio revision "+b.studio.revision);
  return matchMemory(items,query);
}
export function matchMemory(items:MemoryItem[],query=""){
  if(!query.trim())return items;
  const terms=new Set(words(query));
  return items.flatMap(item=>{
    const rank=countOverlap(terms,[item.field,item.text,item.status,item.source,item.kind,fieldsForRecall[item.field]].join(" "));
    return rank?[{item,rank}]:[];
  }).sort((a,b)=>b.rank-a.rank).map(r=>r.item);
}
const fieldsForRecall:Record<string,string>={
  origin:"story motivation started why",price:"pricing cost tier budget",
  brand:"business",offer:"product products services sell",need:"problem",launch:"city location start first market",
  reach:"later expansion future",audience:"buyer customers people",difference:"unique",channels:"sell buy",
  personality:"voice",feeling:"feel",values:"believe",limits:"avoid exclude forbidden",style:"look",vision:"future goal",
  type:"typography typeface fonts font",colour:"color colors palette colours",application:"applications",
  moodboard:"board art direction",core:"elements"
};
