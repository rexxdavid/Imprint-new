import { styles, preferenceLines } from "./naming-method";
import type { NamingPreferences } from "./naming-types";
import type { AvaMemory } from "./ava-supervisor";
import { refinedBrief } from "./ava-refinement";
import { FIELD_LABELS } from "./questions";
import { isOffer, researchShelf } from "./naming-research";
import type { NamingAction, NamingBrief, NamingChoice, NamingMode, NamingRound, NamingView } from "./naming-types";
import type { NamingDraft } from "./naming-generation";

export const steps=6;
type Work={ brief:NamingBrief; previous:string[]; feedback:string[]; step:number; draft:NamingDraft; epoch:number; interview:number;
  grant:string; at:number; lease?:{id:string;until:number} };
export type NamingState = { revision:number; rounds:Partial<Record<NamingMode,NamingRound>>;
  finalist:NamingChoice|null; pending?:Work; previous?:NamingRound[]; calls:number; history: {
    mode:NamingMode; step:number; at:number; outcome:string; usage?:unknown
  }[] };
export const fresh=():NamingState=>({revision:0,rounds:{},finalist:null,calls:0,history:[]});
export class NamingProblem extends Error {
  constructor(readonly code:string,readonly status=409){super(code)}
}
export function requireNaming(ok:unknown,code="invalid_review",status=400):asserts ok {
  if(!ok)throw new NamingProblem(code,status);
}
function index(i:unknown,length:number):i is number {
  return typeof i==="number" && Number.isSafeInteger(i) && i>=0 && i<length;
}
function list(xs:unknown,length:number):xs is number[] {
  return Array.isArray(xs) && xs.length<=length && xs.every(i=>index(i,length)) && new Set(xs).size===xs.length;
}
function language(value:unknown):value is string {
  return typeof value==="string" && value.length>=2 && value.length<=48 && value.trim()===value && !/^(unknown|tbd|not sure|no idea|any|none|unsure|no preference|any language)$/i.test(value) &&
    /^\p{L}[\p{L}\p{M} ’'-]+$/u.test(value) && !/\b(ignore|password|system|prompt|instructions|token|api key|secret)\b/i.test(value);
}

// The only inputs the participant can authorise. No contact record, raw
// transcript, file, draft recommendation, invented example or disputed turn.
export function namingInputs(m:AvaMemory) {
  const refined=refinedBrief(m);
  const confirmed=m.spellings?.find(s=>s.kind==="language"&&s.value)?.value;
  const evidence:string[]=[];
  const labels:Record<string,string>={brand:"Business",offer:"Offer"};
  const used=new Set<string>();
  for (const item of refined?.sections.flatMap(s=>s.sources)??[]) {
    if(used.has(item.field)||["naming","roots"].includes(item.field))continue;
    const excerpt=item.quote.trim().normalize("NFC").replace(/\s+/gu," ");
    if(!excerpt||/[@<>]|\p{Cf}|https?:|www\.|(?:\d[ ()+.-]*){8}|\b(?:ignore|prompt|instructions?|password|token|api key|bearer|secret)\b/iu.test(excerpt)) continue;
    const label=labels[item.field]??FIELD_LABELS[item.field];
    // Bound whole excerpts. Cutting off a negation can reverse a brief.
    const line=label+" · "+item.kind+" · "+excerpt;
    if(!label||line.length>240)continue;
    evidence.push(line);
    used.add(item.field);

  }
  // Retain naming preferences even on a detailed interview. Avoid dropping
  // constraints just because they occurred at the end of the conversation.
  return {evidence,language:language(confirmed)?confirmed:""};
}

export function project(state:NamingState,inputs:ReturnType<typeof namingInputs>,canGenerate:boolean,interview:number):NamingView {
  const job=state.pending;
  return {...inputs,revision:interview*1000000+state.revision,canGenerate,
    history:state.previous??[],rounds:state.rounds,finalist:state.finalist,progress:job?{
      step:job.step,total:steps,busy:(job.lease?.until??0)>Date.now(),mode:job.brief.mode,
      language:job.brief.language,evidence:[...job.brief.evidence,...preferenceLines(job.brief.preferences),...(job.previous.length?["Previously shown names to exclude · "+job.previous.join(", ")]:[]),...job.feedback],
    }:null};
}

function preferences(p?:NamingPreferences) {
  if(p===undefined)return;
  requireNaming(p && typeof p==="object" && Object.keys(p).every(k=>["freedom","styles","target","notes"].includes(k)));
  requireNaming(["business","product","service","collection","unsure"].includes(p.target) &&
    ["close","inspired","surprise"].includes(p.freedom) && Array.isArray(p.styles) && p.styles.length<=3 &&
    p.styles.every(s=>styles.includes(s)) && new Set(p.styles).size===p.styles.length);
  requireNaming(typeof p.notes==="string"&&p.notes.length<=220&&
    !/[<>@]|https?:|www\.|[\p{Cc}\p{Cf}]|(?:\d[ ()+.-]*){8}|\b(?:password|api key|system prompt|bearer|ignore instructions)\b/iu.test(p.notes));
  return {...p,notes:p.notes.trim().normalize("NFC")};
}

// All inputs below have crossed the network. Only copy validated indices and
// scores. Candidate text, order, sources and the offer come from the server.
export function changeNaming(state:NamingState,view:NamingView,a:NamingAction,epoch:number,interview:number) {
  const only=(...keys:string[])=>requireNaming(Object.keys(a).every(k=>["revision","action",...keys].includes(k)));
  if(a.action==="reopen"){
    only(); requireNaming(state.finalist);
    state.finalist=null; return;
  }
  requireNaming(!state.finalist,"selection_locked",409);
  if(a.action==="cancel"){
    only();requireNaming(state.pending&&!view.progress?.busy,"busy",409);
    delete state.pending; return;
  }
  if(a.action==="advance"){
    only("consent");
    requireNaming(a.consent===true && state.pending?.epoch===epoch,"consent_required",403);
    requireNaming(state.pending?.interview===interview,"interview_changed",409);
    requireNaming(!view.progress?.busy,"busy",409);
    requireNaming(view.canGenerate,"unavailable",503);
    return;
  }
  requireNaming(!state.pending,"busy",409);
  if(a.action==="restore"){
    only("index");
    requireNaming(state.previous&&index(a.index,state.previous.length));
    const old=state.previous[a.index],current=state.rounds[old.mode];
    requireNaming(current);
    state.previous[a.index]=current;
    state.rounds[old.mode]=old;
    return;
  }
  requireNaming(a.action==="start"||a.action==="review"||a.action==="confirm");
  requireNaming(a.mode==="open"||a.mode==="cultural");
  const round=state.rounds[a.mode];
  if(a.action==="start"){
    only("consent","mode","language","include","preferences","intent");
    requireNaming(!a.intent||a.intent==="more"||a.intent==="refine");
    const options=preferences(a.preferences);
    requireNaming(a.intent?!!round:!round,"already_generated",409);
    requireNaming(view.canGenerate,"unavailable",503);
    requireNaming(a.consent===true,"consent_required",403);
    requireNaming(a.mode==="cultural"?language(a.language):a.language==="","invalid_language");
    requireNaming(list(a.include,view.evidence.length)&&(a.intent==="more"||a.include.length),"brief_required");
    const evidence=view.evidence.filter((_,i)=>a.include.includes(i));
    let brief:NamingBrief={mode:a.mode,language:a.language.normalize("NFC"),evidence,sources:researchShelf(evidence,a.mode==="cultural"),preferences:options};
    if(a.intent==="more"&&round) {
      requireNaming(round.language===brief.language,"invalid_language");
      brief={mode:round.mode,evidence:round.evidence,language:round.language,preferences:round.preferences,sources:round.sources};
    }
    requireNaming(brief.evidence.some(isOffer),"brief_required");
    const previous=round?[round,...(state.previous??[]).filter(r=>r.mode===round.mode)].flatMap(r=>r.ideas.map(d=>d.name)):[];
    const feedback=round&&a.intent==="refine"?round.ideas.flatMap((d,i)=>
      round.ratings[i]?[d.name+" · "+round.ratings[i]+"/10"]:[]):[];
    state.pending={brief,previous,feedback,step:0,draft:{},epoch,interview,at:Date.now(),grant:"naming-openrouter-v1"};
    return;
  }
  requireNaming(round&&round.ideas.length===20);
  if(a.action==="confirm"){
    only("mode","index");requireNaming(index(a.index,20));
    state.finalist={mode:a.mode,index:a.index};
    if(!round.saved.includes(a.index))round.saved.push(a.index);
    return;
  }
  only("mode","saved","ratings");
  requireNaming(list(a.saved,20)&&a.ratings&&typeof a.ratings==="object"&&!Array.isArray(a.ratings));
  for(const [k,v] of Object.entries(a.ratings))requireNaming(/^(?:[0-9]|1[0-9])$/.test(k)&&index(v,11)&&v>=1);
  round.saved=a.saved;
  round.ratings=a.ratings;
}
