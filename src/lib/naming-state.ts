import {restrictedUse,privateNamingNote,namingPrivacyConflicts,withholdStrategy} from "./ava-publication";
import {currentCulture,verifiedMarket} from "./ava-extraction";
import {languageSpan} from "./ava-examples";
import {validCulture} from "./naming-culture";
import {randomUUID} from "node:crypto";
import type {AvaMemory} from "./ava-supervisor";
import type {Dossier} from "./brief-research";
import {canConfirmExistingName} from "./naming-access";
import {closingMemory} from "./ava-closing-review";
import {refinedBrief} from "./ava-refinement";
import {launchMarket,matchesLaunchMarket} from "./naming-terms";
import {hasProtectedTerm} from "./strategy-topic";
import {uncertainValue} from "./ava-current";
import {FIELD_LABELS} from "./questions";
import {clientTesting} from "./client-testing";
import {fromReport,digest,version,priorNameContextSize,field,type Approval,type Choices} from "./naming-engine/brief";
import type {NamingAction,NamingBrief,NamingChoice,NamingScope,NamingCost,NamingMode,NamingRound,NamingView,NamingRecovery} from "./naming-types";

export type Work={run:string;brief:NamingBrief;step:number;epoch:number;interview:number;at:number;
  choices:Choices;receipt:Approval;lease:{until:number};grant:string};
export type NamingState={revision:number;sharedSource?:string;rounds:Partial<Record<NamingMode,NamingRound>>;finalist:NamingChoice|null;
  // Keep the evidence for restored rounds too. Excluded from project().
  studies?:{run:string;dossier:Dossier}[];
  keptName?:{name:string;approval:true;interview:number;epoch:number};
  recovery?:NamingRecovery;
  pending?:Work;previous:NamingRound[];costs:NamingCost[];issue?:string};
export function confirmedExistingName(s:Pick<NamingState,"keptName"|"rounds"|"finalist"|"pending">,m:AvaMemory,epoch:number,interview:number) {
  const kept=s.keptName;
  if(kept?.approval!==true||kept.epoch!==epoch||kept.interview!==interview||s.pending||s.finalist||
     s.rounds.open||s.rounds.cultural||!canConfirmExistingName(m))return;
  const name=kept.name;
  if(typeof name!=="string"||name.length>48||name!==name.normalize("NFC").trim()||
     !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} ’'.&-]*$/u.test(name)||!/\p{L}/u.test(name)||name.includes("  ")||
     m.spellings?.some(row=>row.kind==="brand"&&row.value&&row.value!==name))return;
  return name;
}
export const fresh=():NamingState=>({revision:0,rounds:{},finalist:null,previous:[],costs:[]});
// Crash recovery still uses a 15-minute lease. Active workers roll that lease
// forward so Firecrawl rate-limit waits can run past the original window.
// The 45-minute ceiling is the last-resort stop for a runaway worker.
export const NAMING_LEASE_MS=900_000;
export const NAMING_HEARTBEAT_MS=30_000;
export const NAMING_RUN_TIMEOUT_MS=2_700_000;
export function refreshNamingLease(s:NamingState,run:string,now=Date.now()){
  const work=s.pending;
  if(!work||work.run!==run||work.lease.until<=now)return false;
  work.lease.until=now+NAMING_LEASE_MS;
  return true;
}
export class NamingProblem extends Error {
  constructor(readonly code:string,readonly status=409){super(code)}
}
export function requireNaming(ok:unknown,code="invalid_review",status=400):asserts ok {
  if(!ok)throw new NamingProblem(code,status);
}
function index(i:unknown,n:number):i is number {
  return typeof i==="number"&&Number.isSafeInteger(i)&&i>=0&&i<n;
}
function list(xs:unknown,n:number):xs is number[] {
  return Array.isArray(xs)&&xs.length<=n&&xs.every(i=>index(i,n))&&new Set(xs).size===xs.length;
}
const compact=(s:string)=>s.toLowerCase().normalize("NFC").replace(/[^\p{L}\p{M}\p{N}]+/gu," ").trim();
export const blank=():NamingScope=>({subcategory:"",businessModel:"",market:"",job:"",price:"",balance:"balanced",audience:"",channels:"",character:"",marksRequired:false,avoid:""});

// Public search suggestions are vocabulary, not transcripts. Consider one
// confirmed offer at a time so a buyer, packaging reference or supplier
// cannot donate a category and two separate quotes cannot form a new term.
function offerCategory(text:string) {
  if (restrictedUse(text) || uncertainValue(text) ||
      /[?？]|\b(?:private|confidential|used to|not|never|no longer|instead|rather than|might|maybe|except|don['’]t|competitor|supplier)\b/i.test(text))return "";
  const subject=text.split(/\s+(?:for|about|like|with|who|where|inspired by|targeting|sell to|market to)\s+/i)[0];
  const category=subject.match(/\b(?:food delivery|coffee tables?|instant coffee|coffee shop|coffee|bakery|bread|architecture|bookkeeping|fintech|cosmetics|skincare|plantain chips|haircare|fashion|clothing|photography|software|real estate|furniture|perfume|restaurant|hotel|cleaning|jewellery|consulting)\b/i);
  // "Drip bags" and "beans" alone do not establish coffee. Likewise
  // "clothes racks" and "body oil bottles" describe different products.
  const product=subject.match(/\b(workwear|clothes|body[- ]care|body oils?)\b(?=\s*(?:[,.!;]|$|(?:and|brand|business|company|line|range|in|on|at|from|through|online)\b))/i);
  if (product && (!category || product.index! < category.index!)) {
    if (/\b(?:print|photograph|package|packaging|bottles?|labels?|repair|wash|clean|advertise|distribute content)\b/i.test(subject.slice(0,product.index)))return "";
    const noun=product[1].toLowerCase();
    if (noun==="clothes")return "clothing";
    if (noun.startsWith("body oil"))return "body oil";
    return noun==="workwear"?"workwear":"body care";
  }
  if (category?.[0].toLowerCase()==="coffee" &&
      /\bcoffee (?:bean )?(?:grinders?|machines?|mugs?|cups?|filters?|bags?|packaging|equipment|makers?|accessories)\b/i.test(subject))return "";
  return category?.[0]??"";
}

function defaults(lines:string[],fields:string[],memory:AvaMemory){
  const s=blank();
  for (const [i,line] of lines.entries()) {
    if (!["brand","offer"].includes(fields[i]))continue;
    const [,kind,...value]=line.split(" · ");
    if (kind!=="Direct" && kind!=="Plan")continue;
    const category=offerCategory(value.join(" · "));
    if (category && !hasProtectedTerm(category,memory)) { s.subcategory=category; break; }
  }
  // Private founder notes require an explicit selection before any keyword
  // can be proposed for a public search.
  const launch=lines.find((line,i)=>fields[i]==="launch" && !line.includes(" · Note · ") && !line.includes(" · Clue · "));
  if(launch)s.market=launchMarket(launch.split(" · ").slice(2).join(" · "));
  const price=lines.find((line,i)=>fields[i]==="price" && !line.includes(" · Note · "));
  s.price=price?.split(" · ").slice(2).join(" ").match(/\b(?:mid range|mid-range|affordable|budget|premium|luxury|low cost)\b/i)?.[0]??"";
  return s;
}
export function namingInputs(m:AvaMemory) {
  const refined=refinedBrief(m);
  const withheld=new Set(m.turns.filter(t=>restrictedUse(t.answer)).map(t=>t.id));
  const checks=(m.spellings??[]).filter(check=>!withheld.has(check.turn));
  const languageReview=checks.find(s=>s.kind==="language");
  // Propose an explicit written naming request for the owner to review. A
  // later skip, ambiguous change or privacy request cancels the suggestion.
  const topics=m.turns.filter(t=>["roots","style","ideas","naming"].includes(t.focus));
  const written=topics.flatMap(t=>t.mode!=="write"||t.reviewRequired||withheld.has(t.id)?[]:
    t.answer.split(/[.!?;。！？]/u).flatMap(part=>{
      if(!/\b(?:name|word|language)\b/i.test(part))return [];
      const value=languageSpan(part);
      return validCulture(value)?[{value,turn:t.id}]:[];
    }));
  const last=written.at(-1);
  const candidate=last && new Set(written.map(v=>v.value)).size===1 &&
    !topics.some(t=>t.id>=last.turn&&(t.reviewRequired||withheld.has(t.id)||
      /\b(?:skip|no|not|avoid|instead|rather|without|decline|prefer not|any language|changed my mind|no preference)\b/i.test(t.answer))) &&
    !m.coverage.some(x=>["roots","style","naming"].includes(x.field)&&["contradiction","declined","not_applicable"].includes(x.status)) ?
    last.value:"";
  const language=currentCulture(m)??(languageReview ? languageReview.value??"" : candidate);
  const evidence:string[]=[],fields:string[]=[],refs:Choices["include"]=[];
  const labels:Record<string,string>={brand:"Business",offer:"Offer"};
  const all=refined?.sections.flatMap(s=>s.sources)??[];
  const additionalOffers:{line:string;ref:Choices["include"][number]}[]=[];
  for(const item of all){
    if(item.field==="audience" && item.kind==="Note")continue;
    // A closing answer should not be displaced by an earlier partial clue.
    if(item.kind==="Clue" && ["launch","personality","feeling","values"].includes(item.field) &&
       all.some(s=>s.field===item.field && s.kind==="Note"))continue;
    const extraOffer=item.field==="offer"&&item.kind==="Direct"&&fields.includes("offer");
    if((!extraOffer&&fields.includes(item.field))||["naming","roots"].includes(item.field)||fields.length>=22)continue;
    if(all.filter(s=>s.field===item.field&&s.turn===item.turn&&s.note===item.note).length!==1)continue;
    const excerpt=item.quote.trim().normalize("NFC").replace(/\s+/gu," ");
    if(checks.some(s=>s.turn===item.turn&&(s.kind==="language"||s.value!==s.heard)&&(" "+compact(excerpt)+" ").includes(" "+compact(s.heard)+" "))||/\bin your back\b/i.test(excerpt))continue;
    // A physical item at the end of an offer carries no credential
    // value. Leave the broader restrictions on public searches intact.
    const checked=item.field==="offer" ? excerpt.replace(/\ba (?:meal|return) token[.!]?$/i,"") : excerpt;
    if(!excerpt||/[@<>]|\p{Cf}|https?:|www\.|(?:\d[ ()+.-]*){7}|\b(?:ignore|prompt|instructions?|password|token|api key|bearer|secret)\b/iu.test(checked))continue;
    const label=labels[item.field]??FIELD_LABELS[item.field];
    const line=label+" · "+item.kind+" · "+excerpt;
    if(!label)continue;
    // The brief validator caps the original quote at 300 characters, not
    // the presentation label. Never truncate a qualifier or a privacy cue.
    if(["offer","audience","difference"].includes(item.field)){
      try{field(item.quote,300);}catch{continue;}
    }else if(line.length>240)continue;
    const ref={field:item.field,turn:item.turn,note:item.note};
    if(extraOffer)additionalOffers.push({line,ref});
    else{evidence.push(line);fields.push(item.field);refs.push(ref);}
  }
  // Append distinct offers after the other topics. Existing checkbox indices
  // and all essential fields stay stable inside the 22-entry review limit.
  for(const {line,ref} of additionalOffers){
    if(fields.length>=22)break;
    if(evidence.includes(line))continue;
    evidence.push(line);fields.push("offer");refs.push(ref);
  }
  const proposals=(m.dna?.proposals??[]).flatMap(item=>{
    if(item.evidence.some(e=>withheld.has(e.turn)))return [];
    const quotes=item.evidence.map(e=>e.quote.trim().normalize("NFC").replace(/\s+/gu," ")).filter(Boolean);
    const proposal=item.proposal.trim().normalize("NFC").replace(/\s+/gu," ");
    if(!proposal||!quotes.length||proposal.length>280||
       !item.evidence.every(e=>all.some(s=>s.turn===e.turn&&s.quote===e.quote&&item.fields.includes(s.field))))return [];
    if(/[@<>]|\p{Cf}|https?:|www\.|(?:\d[ ()+.-]*){7}|\b(?:ignore|prompt|instructions?|password|token|api key|bearer|secret)\b/iu.test(proposal+" "+quotes.join(" ")))return [];
    return [{title:item.title.trim().slice(0,80),proposal,fields:item.fields.filter(field=>fields.includes(field)),quotes}];
  }).filter(item=>item.fields.length);
  // Only reviewed candidates traceable to eligible, selected interview
  // evidence can contribute a spelling rule. Never promote a rejected quote.
  const seen=new Set<string>();
  const spellingOptions=checks.flatMap(row=>{
    if(row.kind!=="candidate"||!row.value||row.value.length>48)return [];
    const value=row.value.normalize("NFC"),key=value.toLowerCase();
    const source=all.find(x=>x.turn===row.turn&&x.quote.includes(row.heard));
    // Tentative ideas are deliberately absent from factual evidence. Allow
    // a reviewed one as an opt-in spelling rule, never as a founder fact.
    const tentative=m.coverage.some(r=>r.field==="ideas"&&r.status==="assumption"&&
      r.evidence.some(e=>e.turn===row.turn&&e.quote.includes(row.heard)))&&
      m.turns.some(t=>t.id===row.turn&&t.mode==="voice"&&!t.reviewRequired&&t.answer.includes(row.heard))&&
      !m.voiceChecks?.some(c=>c.turn===row.turn||c.replyTurn===row.turn);
    if((!source&&!tentative)||seen.has(key))return [];
    const index=refs.findIndex((r,i)=>r.turn===row.turn&&evidence[i].includes(row.heard));
    // A corrected spelling can be explicitly included on its own. Its
    // unreliable original sentence remains excluded from the naming brief.
    if(index===-1&&row.heard===value&&!tentative)return [];
    seen.add(key);
    return [{value,index}];
  });
  const unanswered=(["price","channels","launch"] as const).filter(field=>!fields.includes(field));
  const market=verifiedMarket(m);
  const launchIndex=fields.indexOf("launch");
  const selectedMarket=market && launchIndex>=0 && refs[launchIndex].turn===market.turn &&
    evidence[launchIndex].split(" · ").slice(2).join(" · ")===market.value.normalize("NFC").replace(/\s+/gu," ") ? market : undefined;
  const suggested=defaults(evidence,fields,m);
  if(selectedMarket && !evidence[launchIndex].includes(" · Clue · "))suggested.market=selectedMarket.place;
  return {...(unanswered.length?{unanswered}:{}),...(spellingOptions.length?{spellingOptions}:{}),evidence,fields,refs,language:language.length<=48&&!/\b(?:ignore|prompt|instructions?|bearer|password|secret|token|key)\b/iu.test(language)&&/^\p{L}[\p{L}\p{M} ’'-]+$/u.test(language)?language:"",
    conflicts:refined?.conflicts??[],suggested,fill:{proposals,...(selectedMarket?{market:selectedMarket}:{})}};
}
export function project(s:NamingState,inputs:ReturnType<typeof namingInputs>,canGenerate:boolean,revision:number):NamingView{
  const {fields,conflicts,suggested,evidence,language,fill}=inputs;
  const job=s.pending;
  return {fields,conflicts,suggested,evidence,language,fill,unanswered:inputs.unanswered,spellingOptions:inputs.spellingOptions,issue:s.issue,revision:revision*1000000+s.revision,
    canGenerate,history:s.previous,rounds:s.rounds,finalist:s.finalist,recovery:s.recovery,
    progress:job?{mode:job.brief.mode,language:job.brief.language,step:job.step,total:6,busy:true,evidence:job.brief.evidence}:null};
}
function validateScope(v:NamingScope){
  requireNaming(v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).every(k=>k==="priceUnset"||Object.hasOwn(blank(),k)));
  requireNaming(v.priceUnset===undefined || (typeof v.priceUnset==="boolean" && (!v.priceUnset || v.price==="")),"invalid_price");
  for(const k of Object.keys(blank()) as (keyof NamingScope)[]){
    if(k==="marksRequired"){requireNaming(typeof v[k]==="boolean");continue}
    const x=v[k];requireNaming(typeof x==="string"&&x.length<=(k==="avoid"?200:140));
    if(x)field(x,200);
  }
}
function start(s:NamingState,a:Extract<NamingAction,{action:"start"}>,m:AvaMemory,epoch:number,revision:number,direction?:string){
  requireNaming(a.approval===true&&a.consent===true,"consent_required",403);
  const r=s.rounds[a.mode],p=a.preferences;
  requireNaming(a.intent===undefined||a.intent==="more"||a.intent==="refine");
  requireNaming(a.intent?!!r:!r,"already_generated",409);
  const input=namingInputs(m);
  requireNaming(!input.conflicts.length,"resolve_conflicts");
  requireNaming(list(a.include,input.evidence.length)&&a.include.length,"brief_required");
  requireNaming(p&&typeof p==="object"&&p.target!=="unsure"&&typeof p.notes==="string"&&p.notes.length<=220);
  requireNaming(Object.keys(p).every(k=>["target","freedom","styles","notes"].includes(k)));
  requireNaming(a.mode==="open"?a.language==="":validCulture(a.language),"invalid_language");
  const scope=a.scope;
  validateScope(scope);
  const evidence=input.evidence.filter((_,i)=>a.include.includes(i));
  const restricted=privateNamingNote(p.notes);
  if(withholdStrategy(input.evidence.length,evidence.length,p.notes))direction=undefined;
  const preferences={styles:p.styles,target:p.target,notes:p.notes,freedom:p.freedom};
  const options=(input.spellingOptions??[]).filter(row=>row.index===-1||a.include.includes(row.index));
  const defaults=options.filter(row=>row.index!==-1).map(row=>row.value);
  const protect=a.protectedSpellings===undefined?(a.intent==="more"?r?.protectedSpellings??[]:defaults):a.protectedSpellings;
  requireNaming(Array.isArray(protect)&&protect.length<=5&&new Set(protect).size===protect.length&&
    protect.every(word=>options.some(row=>row.value===word)),"confirm_spelling");
  requireNaming(!namingPrivacyConflicts(p.notes,input,a.include,scope,a.language,protect).blocked,"privacy_conflict");
  requireNaming(matchesLaunchMarket(scope.market,input.suggested.market,m.topUp),"launch_market_changed");
  const brief:NamingBrief={...(protect.length?{protectedSpellings:protect}:{}),scope,mode:a.mode,language:a.language.normalize("NFC"),preferences,evidence,sources:[]};
  if(a.intent==="more"&&r){
    requireNaming(JSON.stringify(protect)===JSON.stringify(r.protectedSpellings??[])&&r.language===brief.language&&r.evidence.length===evidence.length&&r.evidence.every(e=>evidence.includes(e))&&
      Object.keys(scope).every(k=>scope[k as keyof NamingScope]===r.scope[k as keyof NamingScope])&&
      p.target===r.preferences?.target&&p.freedom===r.preferences?.freedom&&p.notes===r.preferences?.notes&&
      JSON.stringify(p.styles)===JSON.stringify(r.preferences?.styles),"interview_changed");
  }
  // Do not send text from older, wider approvals to a fresh generator.
  const eligible=(old:NamingRound)=>!restricted&&old.evidence.every(line=>evidence.includes(line));
  // Only bound the model context. The full history stays on the server
  // and the publication ledger still checks every previously claimed name.
  const testing=clientTesting();
  const previous=r?s.previous.filter(x=>x.mode===r.mode):[];
  const names=r?[r,...(testing?previous.reverse():previous)].filter(eligible).flatMap(x=>x.ideas.map(d=>d.name)):[];
  const prior=testing?names.slice(0,priorNameContextSize):names;
  const feedback=r&&eligible(r)&&a.intent==="refine"?r.ideas.flatMap((d,i)=>{
    const messages=[r.ratings[i]?r.ratings[i]+"/10":"",r.rejected?.includes(i)?"passed over":"",r.reasons?.[i]].filter(Boolean);
    return messages.length?[d.name+" · "+messages.join(" · ")]:[];
  }):[];
  const choices:Choices={...(direction?{direction}:{}),subcategory:scope.subcategory,businessModel:scope.businessModel,market:scope.market,
    job:scope.job,price:scope.price,...(scope.priceUnset?{priceUnset:true}:{}),balance:scope.balance,freedom:p.freedom,aesthetics:p.styles,target:p.target,
    avoid:scope.avoid.split(",").map(t=>t.trim()).filter(Boolean),include:input.refs.filter((_,i)=>a.include.includes(i)),
    supplement:{audience:scope.audience,channels:scope.channels,character:scope.character},
    ...(brief.language?{language:{value:brief.language,status:"owner_confirmed" as const,marksRequired:scope.marksRequired,spellings:protect}}:protect.length?{spellings:protect}:{}),
    ...(!restricted&&p.notes.trim()?{notes:p.notes}:{}),...(feedback.length?{feedback}:{}),...(prior.length?{prior}:{})};
  const approved=fromReport({memory:m},choices,revision);
  const receipt:Approval={version,revision,digest:digest(approved),approved:true,model:true,publicSearch:true};
  const at=Date.now();
  s.pending={run:randomUUID(),brief,receipt,choices,at,step:0,epoch,interview:revision,lease:{until:at+NAMING_LEASE_MS},grant:a.grant??""};
  s.costs.push({at,models:0,queries:0,unverified:0,modelUSD:0,searchUSD:0,status:"working"});
  delete s.issue;
}
export function changeNaming(s:NamingState,a:NamingAction,m:AvaMemory,epoch:number,revision:number,enabled:boolean,direction?:string){
  if(a.action==="reopen"){requireNaming(s.finalist);s.finalist=null;return}
  requireNaming(!s.finalist,"selection_locked",409);
  if(a.action==="cancel"){
    requireNaming(s.pending);s.costs[s.costs.length-1].status="cancelled";delete s.pending;delete s.issue;return;
  }
  requireNaming(!s.pending,"busy",409);
  if(a.action==="restore"){
    requireNaming(index(a.index,s.previous.length));const old=s.previous[a.index],active=s.rounds[old.mode];
    requireNaming(active);s.previous[a.index]=active;s.rounds[old.mode]=old;delete s.issue;return;
  }
  requireNaming(a.mode==="open"||a.mode==="cultural");
  if(a.action==="start"){
    requireNaming(enabled,"unavailable",503);
    try{start(s,a,closingMemory(m),epoch,revision,direction)}catch(e){
      if(e instanceof NamingProblem)throw e;
      throw new NamingProblem(e instanceof Error&&/^(resolve_conflicts|confirm_spelling|confirm_language|public_keywords_required|incomplete_dna|unsafe_field|invalid_style)$/.test(e.message)?e.message:"brief_required",400);
    }
    return;
  }
  const r=s.rounds[a.mode];
  requireNaming(r&&r.ideas.length>=1&&r.ideas.length<=20);
  const n=r.ideas.length;
  if(a.action==="confirm"){
    requireNaming(index(a.index,n)&&!r.rejected?.includes(a.index));
    s.finalist={mode:a.mode,index:a.index};if(!r.saved.includes(a.index))r.saved.push(a.index);return;
  }
  requireNaming(a.action==="review");
  const reasons=a.reasons??{},rejected=a.rejected??[];
  requireNaming(list(a.saved,n)&&list(rejected,n)&&!a.saved.some(i=>rejected.includes(i))&&
    (r.rejected??[]).every(i=>rejected.includes(i)));
  for(const values of [a.ratings,reasons]){
    requireNaming(values&&typeof values==="object"&&!Array.isArray(values));
    for(const [k,v] of Object.entries(values)){
      requireNaming(String(Number(k))===k&&index(Number(k),n));
      if(values===a.ratings)requireNaming(index(v,11)&&v>=1);
      else requireNaming(typeof v==="string"&&v.length<=160&&v.trim()&&!/[\p{Cc}\p{Cf}<>@]|https?:|www\.|(?:\d[ ()+.-]*){7}|\b(?:system prompt|password|api key|bearer|secret)\b/iu.test(v));
    }
  }
  r.saved=a.saved;r.ratings=a.ratings;r.reasons=reasons;r.rejected=rejected;
}
