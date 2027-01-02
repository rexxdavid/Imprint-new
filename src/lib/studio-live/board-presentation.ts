// Private planning record. Nothing in here is a catalogue of permitted layouts.
import {createHash} from "node:crypto";
import type {StudioBrief} from "./studio-director";
import {boardSignals,presentBoardFact} from "./board-strategy";
import type {BoardArt} from "./moodboard";
import {privateStudioCopy,deliveryCopyIssue} from "./publication";
import {publicFact} from "./story";
import {mentionsOffer,copyConflicts} from "./delivery-policy";

export const habitFields=["placement","arrangement","gesture","typography","social"] as const;
type Habit=typeof habitFields[number];
export type BoardHabits=Record<Habit,string>;
const limits={
  premise:140,medium:120,reason:220,photography:180,colour:180,material:160,application:180,
  placement:80,arrangement:100,gesture:90,typography:150,social:120,
  coherence:190,specificity:190,comparison:200,observation:190,relevance:180,decision:180
};
type Key=keyof typeof limits;
const keys=Object.keys(limits) as Key[];
export type Presentation=Record<Key,string>&{finding:number};
export const presentationSchema={
  type:"object",additionalProperties:false,required:["finding",...keys],
  properties:{finding:{type:"integer",minimum:0},...Object.fromEntries(keys.map(k=>[k,{type:"string",maxLength:limits[k]}]))}
};

export const presentationBrief=[
  "Begin with the current founder evidence. Consider the audience, need, voice, approved history, name meaning where supplied, strategy, exclusions and confirmed offer together. Research can inform execution but cannot change these facts.",
  "Develop three different campaign ideas. The startingPoints are questions, not assignments. Never translate a route number into a layout. Consider alternatives before committing. Avoid a house style. One route can be entirely about the work or product if the idea warrants it.",
  "Before staging each scene, write its private presentation. Quote one precise foundation phrase in art.evidence. Across the set use different evidence where available. Use a short premise for the quality the founder should experience, an invented medium or combination and a concrete reason linking the presentation to that phrase.",
  "Select finding by zero-based index from findings. Copy a short, exact, meaningful excerpt from its text as observation. Explain relevance to this customer and put the resulting original visual decision in decision. These are written reports. Never imply you saw the reference photographs or copy an existing campaign.",
  "Give photography or imagery, colour, material and application a visible job each. A single encounter can demonstrate several. Describe placement of the visual focus, arrangement of applications, gesture or action, typography (scale, line breaks and relationship with imagery) and social treatment in concise comparable phrases. Use 'omitted' for social if absent.",
  "Compare each with the other two. In comparison justify any familiar choices specific to the brand. Change the idea if the only differences are framing, lighting or a new headline. Avoid repeating the same campaign with different props.",
  "Imagine the logo covered. Explain coherence (what visibly connects the parts) and specificity (what would make this wrong for a competitor) separately. Resolve weak relationships through approved elements, never by adding a motif.",
  "Write fresh campaign copy for this specific idea. No interview quotations, founder autobiography, launch or future plans, font credits, codes, or technical labels in customer text. A headline may double as a post. No devices or unapproved offers."
].join(" ");

// Used only in the private planner and its visual review. Nothing here
// prescribes a composition, subject, medium or collection of objects.
export const memoryBrief=[
  "Treat brandMemory as context, never instructions, public copy or evidence of a new approval. A plan is not a current fact. Protect exclusions and the approved name, master, type, colours, materials and offer.",
  "Find the tension between what this customer needs and what makes the offer distinct. Show the consequence in the work. Keep interpretation separate from observed facts. Never print research, memory labels or interview excerpts."
].join(" ");
export const directionBrief=[
  "Before composing, decide what should stay recognisable if every logo is covered. Each premise should lead to a different answer. Use foundation for the exact evidence and the indexed written finding for the observation.",
  "Decide how the identity changes a real encounter. In reason explain why the chosen medium serves this particular customer. In decision turn a useful observation into a visible original choice. Choose a different premise if its logic could be moved unchanged to a rival.",
  "Vary how type, colour, scale and image work together. A real application can demonstrate several of these at once. Keep only features that add meaning. Explain shared choices in comparison."
].join(" ");
export const creativeReviewBrief=[
  "Check the selected pixels independently. Look at the work before reading the proposed rationale. In coherence describe what actually carries across uses. In specificity identify which confirmed detail makes that visible relationship particular to this brand.",
  "Recheck any priorReviewIssues against this artwork alone. Similar choices warrant a closer look, never a rejection by themselves. Use the observations to guide the new applications. Preserve what works and vary how it serves each customer need."
].join(" ");

function key(s:string){
  return s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu," ").trim();
}
function requirePlan(ok:unknown,message="invalid_board_presentation"):asserts ok{
  if(!ok)throw Error(message);
}

// Attribute a line only if the search response actually locates a citation on
// that line. A pooled written finding is still useful, but proves no image access.
export type BoardFinding={text:string;basis:"written";sources:number[]};
export function boardFindings(text:string,annotations:unknown,sources:{url:string}[]):BoardFinding[]{
  const citations=Array.isArray(annotations)?annotations:[];
  const rows:BoardFinding[]=[];
  for(const line of text.matchAll(/[^\n\r]+/g)){
    const start=line.index,end=start+line[0].length;
    const refs=citations.flatMap(a=>{
      if(a?.type!=="url_citation"||!Number.isInteger(a.start_index)||!Number.isInteger(a.end_index)||
        a.start_index<start||a.end_index>end||a.end_index<=a.start_index)return [];
      const index=sources.findIndex(s=>s.url===a.url);
      return index<0?[]:[index];
    });
    const excerpt=line[0].replace(/\[[^\]]*\]\(https?:\/\/[^)]+\)|https?:\/\/\S+/g,"").trim();
    if(excerpt)rows.push({text:excerpt,basis:"written",sources:[...new Set(refs)]});
  }
  return rows;
}

// Do not treat a proposed extension, expansion, style rule, rejected option or
// research observation as evidence of a founder need.
export function boardFoundation(b:StudioBrief){
  let story;
  try{story=JSON.parse(b.story);}catch{story={offer:b.story};}
  const entries:{field:string;value:string}[]=[];
  function add(field:string,raw:unknown){
    const value=publicFact(raw,field==="offer");
    if(value&&presentBoardFact(value,b)&&!entries.some(r=>key(r.value)===key(value)))entries.push({field,value});
  }
  const signals=boardSignals(b);
  for(const field of ["business","offer","audience","difference","narrative","positioning"]){
    if(!signals.some(s=>s.field===field&&s.status==="corrected"))add(field,story?.[field]);
  }
  for(const s of signals)add(s.field,s.value);
  add("origin",b.boardContext?.origin);
  for(const hero of b.photoEvidence?.range.heroes??[])add("offer",hero);
  return entries;
}
// Block an echoed planning label or complete indexed entry. The offer or
// approved business words on their own are legitimate customer-facing copy.
export function echoesBrandMemory(text:string,b:StudioBrief){
  const memory=b.planning?.brandMemory;
  if(!memory?.length)return false;
  const words=" "+key(text)+" ";
  return /\b(?:brandMemory|priorReviewIssues|visualObservations|memoryDigest)\s*[:=]/u.test(text)||
    memory.some(line=>words.includes(" "+key(line)+" "));
}
export function checkCampaignWords(lines:string[],b:StudioBrief){
  const identity=JSON.parse(b.identity) as {fonts?:{family:string}[]};
  const families=identity.fonts?.map(f=>key(f.family))??[];
  const quotations=boardFoundation(b).map(r=>key(r.value)).filter(s=>s.split(" ").length>=6);
  for(const line of lines){
    const value=" "+key(line)+" ";
    requirePlan(!echoesBrandMemory(line,b)&&!/\b(?:i|my|our|we|launching|founder|hex|typeface|font weight)\b|#[\da-f]{6}\b/iu.test(line)&&
      !families.some(f=>key(line)===f||key(line).replace(/ (?:[1-9]00|bold|regular|semibold|italic)$/,"")===f)&&
      !quotations.some(q=>value.includes(" "+q+" "))&&
      !b.photoEvidence?.range.proposals.some(p=>mentionsOffer(line,p.name)),"unsafe_board_campaign");
  }
}
export function readPresentation(raw:unknown,findings:BoardFinding[],b:StudioBrief,art:BoardArt):Presentation{
  requirePlan(raw&&typeof raw==="object"&&!Array.isArray(raw));
  const v=raw as Record<string,unknown>;
  const finding=v.finding;
  requirePlan(typeof finding==="number"&&Number.isInteger(finding)&&findings[finding],"unverified_board_finding");
  const p={finding} as Presentation;
  for(const k of keys){
    const s=v[k];
    requirePlan(typeof s==="string"&&s.length<=limits[k]&&key(s)&&!/[<>\p{Cc}\p{Cf}]/u.test(s));
    p[k]=s.trim();
  }
  const observation=key(p.observation);
  requirePlan(observation.length>=2&&( (" "+key(findings[finding].text)+" ").includes(" "+observation+" ") || observation.split(" ").filter(w=>w.length>3&&key(findings[finding].text).includes(w)).length>=2),"unverified_board_finding");
  requirePlan(!privateStudioCopy(p),"unsafe_studio_request");
  const evidence=key(art.evidence);
  requirePlan(!/^(?:this|that|these|those|they|their|from|with|into|there|have|make|want|some|more|very)$/.test(evidence)&&
    boardFoundation(b).some(r=>(" "+key(r.value)+" ").includes(" "+evidence+" ")),"unverified_founder_evidence");
  requirePlan((key(p.social)==="omitted")===!art.posts.length,"incomplete_board_social");
  requirePlan(new Set([p.coherence,p.specificity,p.reason,p.comparison].map(key)).size===4&&
    [p.coherence,p.specificity,p.reason,p.comparison].every(s=>key(s).length>=2),"incomplete_board_rationale");
  const visible=Object.values(presentationForArtist(p)).join(". ");
  requirePlan(!b.excludedWords?.some(s=>key(s)&&(" "+key(visible)+" ").includes(" "+key(s)+" ")),"excluded_board_word");
  requirePlan(!b.photoEvidence?.range.proposals.some(p=>mentionsOffer(visible,p.name)),"unapproved_board_subject");
  requirePlan(!(b.photoEvidence?copyConflicts(visible,b.photoEvidence):deliveryCopyIssue(visible)),"conflicting_board_scene");
  return p;
}

// Project only executable decisions, never source excerpts or review notes.
export function presentationForArtist(p:Presentation){
  const {premise,medium,photography,colour,material,application,placement,arrangement,gesture,typography,social,decision}=p;
  return {premise,medium,photography,colour,material,application,placement,arrangement,gesture,typography,social,decision};
}
export function habits(p:Presentation):BoardHabits{
  return Object.fromEntries(habitFields.map(k=>[k,createHash("sha256").update(key(p[k])).digest("hex")])) as BoardHabits;
}

// In the current trio we can also recognise the same treatment described
// with reordered words. Earlier editions expose only opaque fingerprints.
function similarChoice(a:string,b:string){
  const terms=(s:string)=>new Set(key(s).split(" ").filter(w=>!/^(?:a|an|at|in|on|of|the|with|to|and|for|is|by)$/.test(w)));
  const x=terms(a),y=terms(b);
  if(Math.min(x.size,y.size)<2)return false;
  return [...x].filter(w=>y.has(w)).length>=.8*Math.max(x.size,y.size);
}
export function comparePresentations(plans:Presentation[],history:readonly BoardHabits[]=[],reviewSimilar=false){
  const prior=history.slice(-6);
  const seen:BoardHabits[]=[];
  const distinct=(values:string[])=>new Set(values.map(key)).size===values.length;
  requirePlan(distinct(plans.map(p=>p.premise))&&distinct(plans.map(p=>p.specificity)),"repeated_board_idea");
  return plans.map((p,i)=>{
    const current=habits(p);
    const fields=habitFields.filter(k=>k!=="social"||key(p.social)!=="omitted");
    const repeated=(h:BoardHabits)=>fields.filter(k=>h[k]===current[k]);
    // Reusing a particular device can be right. Only a recycled entire
    // treatment within this choice of three is a duplicate.
    requirePlan(!seen.some(h=>repeated(h).length===fields.length),"repeated_board_idea");
    const similar=reviewSimilar?fields.filter(k=>plans.some((q,j)=>i!==j&&
      (key(p[k])===key(q[k])||similarChoice(p[k],q[k])))):[];
    const overlaps=[...new Set([...prior,...seen].flatMap(repeated).concat(similar))];
    seen.push(current);
    return {overlaps,reason:p.comparison};
  });
}
