import {foundationDossier,type Dossier} from "./brief-research";
import {attachBrandMemory} from "./brand-memory";
// Only server-side, reviewed projections cross the session boundary.
// The complete Ava transcript stays in its own record.
import type {AvaMemory} from "./ava-supervisor";
import {closingMemory} from "./ava-closing-review";
import {namingInputs,confirmedExistingName,type NamingState} from "./naming-state";
import {chosen,selectedStrategy,type Study} from "./strategy";
import {privateNamingNote,restrictedUse,withholdStrategy} from "./ava-publication";
import {privateAvaText} from "./ava-privacy";
import {validCulture} from "./naming-culture";
import {publicTerm,validPublicTerm} from "./naming-terms";
import {digestOf} from "./identity-engine/digest";
import {privateReviewEvidence} from "./identity-engine/context";
import {keptName} from "./identity-engine/logo-source";
import {commitBrief,readSharedBrief,sameBrief,type BriefSql,type Foundation,type NameDecision,type SharedBrief} from "./shared-brief-store";

type Names=Pick<NamingState,"rounds"|"finalist"|"pending"|"keptName"|"studies">;
type Inputs=ReturnType<typeof namingInputs>;
function foundation({fields,refs,evidence,language,unanswered,fill}:Inputs):Foundation{
  return {fields,refs,evidence,language,unanswered,market:fill.market};
}
export function sharedInputs(b:SharedBrief|undefined,m:AvaMemory,epoch:number,interview:number):Inputs{
  const current=namingInputs(closingMemory(m));
  if(!b)return current;
  sameBrief(b.epoch===epoch&&b.interview===interview&&digestOf(b.foundation)===digestOf(foundation(current)));
  const {market,...facts}=b.foundation;
  return {...current,...facts,fill:{...current.fill,market}};
}

// The interview's limits field also contains visual guidance. Only an explicit
// list of words/phrases becomes an exact visible-copy exclusion. Do not turn
// "no circles", research traps or inferred preferences into forbidden copy.
function explicitWordExclusions(value:string):string[]{
  if(privateAvaText(value)||restrictedUse(value)||/\b(?:private|confidential|withdrawn)\b/i.test(value))return [];
  const list=value.normalize("NFC").trim().match(/^(?:(?:words?|terms?|phrases?)\s+to\s+avoid|(?:avoid|do not use|don['’]t use|never use)\s+(?:the\s+)?(?:words?|terms?|phrases?))\s*:?\s+(.+?)[.!]?$/iu)?.[1];
  if(!list)return [];
  const quoted=/^(?:"[^"]+"|“[^”]+”|‘[^’]+’|'[^']+')$/u;
  const words=list.split(/\s*[,;]\s*/u).flatMap(part=>quoted.test(part.trim())?[part]:part.split(/\s+(?:and|or)\s+/iu))
    .map(part=>{const text=part.trim();return quoted.test(text)?text.slice(1,-1):text;});
  if(!words.length||words.length>16||words.some(word=>!word||word.length>64||!validPublicTerm("avoid",word)||privateNamingNote(word)))return [];
  return [...new Set(words)];
}

function retainedNameExclusions(m:AvaMemory):string[]{
  const row=m.coverage.find(item=>item.field==="limits");
  if(!m.done||!row||["declined","not_applicable","contradiction","research"].includes(row.status))return [];
  const notes=m.topUp?.filter(note=>note.field==="limits")??[];
  if(notes.length)return notes.length===1&&notes[0].reviewed?explicitWordExclusions(notes[0].answer):[];
  if(!["confirmed","corrected"].includes(row.status))return [];
  const latest=Math.max(...row.evidence.map(source=>source.turn));
  const sources=row.evidence.filter(source=>source.turn===latest);
  if(sources.length!==1)return [];
  const source=sources[0],turn=m.turns.find(item=>item.id===source.turn);
  if(!turn||turn.reviewRequired||!turn.answer.includes(source.quote)||
    m.turns.some(item=>item.id>turn.id&&item.focus==="limits")||
    m.voiceChecks?.some(check=>check.turn===turn.id||check.replyTurn===turn.id&&check.status!=="clarified"))return [];
  // A model excerpt cannot discard the complete answer's privacy boundary or
  // qualifier. Both the approved quote and its source must be the same list.
  const complete=explicitWordExclusions(turn.answer),quoted=explicitWordExclusions(source.quote);
  return complete.length&&JSON.stringify(complete)===JSON.stringify(quoted)?complete:[];
}

function decision(m:AvaMemory,s:Names|null,inputs:Inputs,epoch:number,interview:number,hasStrategy=false):NameDecision|undefined{
  if(s?.pending)return;
  const pick=s?.finalist,round=pick?s?.rounds[pick.mode]:undefined;
  const confirmed=s?confirmedExistingName(s,m,epoch,interview):undefined;
  const name=pick?round?.ideas[pick.index]?.name:keptName(m,confirmed);
  if(!name)return;
  const selection=round?round.evidence.map(e=>inputs.evidence.indexOf(e)):inputs.evidence.map((_,i)=>i);
  sameBrief(selection.every(i=>i>=0)&&new Set(selection).size===selection.length);
  const review=privateReviewEvidence(inputs,round?.evidence);
  if(!round){
    const excludedWords=retainedNameExclusions(m);
    return {name,route:"kept",culture:null,selection,review,...(excludedWords.length?{excludedWords}:{})};
  }
  const {scope,mode,language}=round;
  sameBrief(mode===pick?.mode&&(mode!=="cultural"||validCulture(language)));
  // Price not set overrides previously selected evidence for this handover.
  if(scope.priceUnset&&review.buying)delete review.buying.price;
  const shareable=!withholdStrategy(inputs.evidence.length,selection.length,round.preferences?.notes);
  // The selected round owns the reviewed list. Never infer it from notes,
  // discarded rounds or a withdrawn answer, or include it in public search.
  const avoid=scope.avoid;
  const excludedWords=shareable&&avoid&&!privateNamingNote(avoid)&&!privateAvaText(avoid)&&
      !/\b(?:private|confidential|withdrawn)\b/i.test(avoid)
    ?avoid.split(",").map(s=>s.trim().normalize("NFC")).filter(s=>s.length<=64&&validPublicTerm("avoid",s)):[];
  return {name,route:mode,selection,review,culture:mode==="cultural"?language:null,
    ...(!shareable?{narrowed:true as const}:{}),
    ...(excludedWords.length?{excludedWords}:{}),
    ...(hasStrategy&&shareable?{strategyApproved:true as const}:{}),
    scopeDigest:digestOf({scope,run:round.run,preferences:round.preferences,selected:round.ideas[pick.index]}),
    search:{market:scope.market,price:scope.priceUnset?null:publicTerm("price",scope.price),
      category:scope.subcategory,job:scope.job}};
}

// Earlier signed decisions bound the entire scope by digest only. Compare
// those records in their original format without rewriting their grants.
function sameDecision(saved?:NameDecision,next?:NameDecision){
  if(saved&&!saved.narrowed&&next?.narrowed&&saved.scopeDigest===next.scopeDigest){
    // Before the memory index the same restriction was bound by scopeDigest.
    const {narrowed,...legacy}=next;
    return digestOf(saved)===digestOf(legacy);
  }
  if((saved?.scopeDigest||saved?.route==="kept")&&!saved.excludedWords&&next?.excludedWords){
    const {excludedWords,...legacy}=next;
    return digestOf(saved)===digestOf(legacy);
  }
  return digestOf(saved??null)===digestOf(next??null);
}

export async function saveFoundation(sql:BriefSql,id:string,m:AvaMemory,epoch:number,interview:number){
  sameBrief(m.done&&Number.isSafeInteger(epoch)&&epoch>=0&&Number.isSafeInteger(interview)&&interview>=0);
  const prior=await readSharedBrief(sql,id,true);
  const inputs=sharedInputs(undefined,m,epoch,interview);
  const facts=foundation(inputs);
  if(prior){
    sameBrief(prior.epoch<=epoch&&prior.interview<=interview);
    if(prior.epoch===epoch&&prior.interview===interview){
      sameBrief(digestOf(prior.foundation)===digestOf(facts));
      return prior;
    }
  }
  // Only retain the original supporting excerpt for approved facts.
  // Private, withheld, superseded and rejected values stay out of the handover.
  const provenance=facts.refs.map((ref,i)=>{
    const current=m.coverage.find(row=>row.field===ref.field);
    const note=ref.note!==undefined?m.topUp?.[ref.note-1]:undefined;
    const turn=m.turns.find(row=>row.id===ref.turn);
    const value=facts.evidence[i].split(" · ").slice(2).join(" · ");
    // A raw extraction can be wider than the reviewed phrase. Never retain
    // contact details or another field's withdrawn text as its original.
    const exact=(quote:string|undefined)=>quote?.normalize("NFC").replace(/\s+/gu," ").trim()===value;
    const original=[note?.answer,turn?.extractions?.find(x=>x.field===ref.field)?.quote,
      current?.evidence.find(x=>x.turn===ref.turn)?.quote].find(q=>q&&exact(q)&&!privateAvaText(q)&&
        (note?.answer===q||turn?.answer.includes(q)))??value;
    return {...ref,original,value,status:note?(note.reviewed?"reviewed":"note"):current?.status??"unknown"};
  });
  // Updating a foundation invalidates downstream references. Never mutate
  // the corresponding approved files or reuse an old consent decision.
  return commitBrief(sql,attachBrandMemory({version:1,sessionId:id,epoch,interview,revision:prior?.revision??0,
    foundation:facts,provenance,...(m.range?{range:m.range}:{}),naming:decision(m,null,inputs,epoch,interview)},m.materials));
}
export async function saveDirection(sql:BriefSql,id:string,study:Study){
  const b=await readSharedBrief(sql,id,true);
  if(!b)return;
  sameBrief(b.epoch===study.epoch&&b.interview===study.interview&&!b.identity&&
    (!b.direction||study.revision>=b.direction.revision));
  const selected=selectedStrategy(study);
  const direction={revision:study.revision,status:study.status,choice:chosen(study),...(selected?{selected}:{})};
  if(b.direction&&b.direction.revision===study.revision){
    // Old signed snapshots only carry the display label. Keep their exact
    // digest and require a new revision to introduce the structured record.
    sameBrief(digestOf(b.direction)===digestOf(b.direction.selected?direction:
      {revision:study.revision,status:study.status,choice:direction.choice}));
    return b;
  }
  const dossier=foundationDossier(study);
  return commitBrief(sql,{...b,direction,...(dossier?{research:[dossier]}:{})});
}
export async function saveName(sql:BriefSql,id:string,m:AvaMemory,epoch:number,interview:number,s:Names|null){
  const b=await readSharedBrief(sql,id,true)??await saveFoundation(sql,id,m,epoch,interview);
  const inputs=sharedInputs(b,m,epoch,interview);
  const naming=decision(m,s,inputs,epoch,interview,!!b.direction?.selected);
  sameBrief(!s?.finalist&&!s?.keptName||!!naming);
  if(sameDecision(b.naming,naming))return b;
  const {identity,studio,...base}=b;
  // Reopening one mode after exploring another must not apply the most
  // recent search or a failed attempt to the selected name.
  const mode=s?.finalist?.mode;
  const study=mode?s.studies?.find(row=>row.run===s.rounds[mode]?.run):undefined;
  if(s?.studies){
    const research=(base.research??[]).filter(r=>r.stage!=="naming");
    if(study)research.push(study.dossier);
    base.research=research;
  }
  return commitBrief(sql,{...base,naming});
}
export function selectedBrief(b:SharedBrief,id:string,m:AvaMemory,epoch:number,interview:number,s:Names|null){
  const inputs=sharedInputs(b,m,epoch,interview);
  sameBrief(b.sessionId===id&&b.naming&&sameDecision(b.naming,decision(m,s,inputs,epoch,interview,!!b.direction?.selected)));
  return b.naming;
}

export async function saveNamingResearch(sql:BriefSql,id:string,epoch:number,interview:number,dossier:Dossier){
  const b=await readSharedBrief(sql,id,true);
  sameBrief(b && b.epoch===epoch && b.interview===interview && !b.identity && dossier.stage==="naming");
  const research=[...(b.research??[]).filter(d=>d.stage!=="naming"),dossier];
  return commitBrief(sql,{...b,research});
}
