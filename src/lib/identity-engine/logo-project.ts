import {creativeEvidence,directionText} from "../brief-research";
import {brandMemoryContext,rankedResearch} from "../brand-memory";
import {selectedRange} from "../product-range";
import {generationReady} from "../generation-readiness";
import {sharedInputs,selectedBrief} from "../shared-brief";
import {readSharedBrief,briefPointer,BriefChanged,type SharedBrief} from "../shared-brief-store";
import { restrictedUse, withholdStrategy, privateNamingNote } from "../ava-publication";
import { checkedFacts } from "../studio-live/story";
import { dottedTradingName } from "../asset-intent";
import {selectionFor} from "../strategy-store";
import { closingMemory } from "../ava-closing-review";
import {retainedMaster} from "./retained-master";
import { clientProjection, eligible, onlyMaterialFiles, storedMaterial, type Identity } from "../ava-gate";
import { readState } from "../ava-store";
import type { AvaMemory } from "../ava-supervisor";
import { sql, transaction } from "../db";
import { sha256 } from "../http";
import { confirmedExistingName, namingInputs, type NamingState } from "../naming-state";
import { digestOf } from "./digest";
import { privateReviewEvidence } from "./context";
import { FONT_CATALOGUE } from "./font-catalogue";
import {validCulture} from "../naming-culture";
import type { LogoProject, LogoStyleEvidence } from "./logo-contract";
import { ensure, initialBrief, LogoError } from "./logo-engine";
import { logoPublicTopic } from "./logo-research";
import { cleanLogoText, resolveLogoSource } from "./logo-source";
import { createIdentityStore, IDENTITY_STATE_GROUP } from "./store";
import { IDENTITY_SCHEMA_VERSION, type CreativeResearchDossier, type IdentityState, type VisualDiscoveryAnswer } from "./types";

type Interview = {
  revision:number; consent_revision:number|null; memory:AvaMemory; lease:string|null; busy:boolean;
};
type Owner = Identity & {semantic_consent:boolean;semantic_consent_revision:number};
type Records = {
  sharedBrief?:SharedBrief;
  owner:Owner;
  interview:Interview;
  naming:Pick<NamingState,"rounds"|"finalist"|"pending"|"keptName"|"sharedSource">|null;
  identity:IdentityState;
  logoApproved:boolean;
  review?:boolean;
  direction?:string;
};

const unavailable = "Choose an available IMPRINT interview.";
function safe(value:unknown) {
  const text = cleanLogoText(value);
  return /[\p{Cs}\u0000-\u001f]|\b(?:private|confidential|sk-(?:or|proj)-|api[_ -]?key|access[_ -]?token|developer message)\b|[a-z0-9-]+\.[a-z]{2,24}\b/iu.test(text) ? "" : text;
}
function excerpts(limit:number,...values:unknown[]) {
  const parts = values.flatMap(v => typeof v === "string" ? v.split(" · ") : []).map(safe).filter(Boolean);
  const lines:string[]=[];
  const key=(s:string)=>s.toLowerCase().replace(/[.!?]+$/,"").trim();
  // Keep the complete version of a short form already present in a longer
  // answer. Never leak a trailing word fragment into an identity brief.
  const unique=[...new Set(parts)].filter((part,i,list)=>!list.some((other,j)=>
    (i>j && key(other)===key(part)) || (key(part).length>=24 && key(other).startsWith(key(part)+" "))));
  for(const part of unique) {
    if([...lines,part].join(" · ").length<=limit) {lines.push(part);continue}
    if(!lines.length){
      const first=part.match(/^.+?[.!?](?:\s|$)/u)?.[0]?.trim();
      if(first && first.length<=limit)lines.push(first);
    }
  }
  return lines.join(" · ");
}
function publicSearch(category:string|undefined,market:string|undefined,name:string) {
  // Never search for a name, an interview quote or a free-form business description.
  const subject=safe(category),place=safe(market);
  if(!subject||(market!==undefined&&market!==""&&!place))return "";
  const topic = [subject,place].filter(Boolean).join(" ");
  if (topic.toLowerCase().includes(name.toLowerCase())) return "";
  try { return logoPublicTopic(topic); } catch { return ""; }
}

// Kept names skip Naming. Admit only direct, verified Ava facts through the
// same transcript, correction and spelling filters used in Naming review.
function confirmedMemory(memory:AvaMemory,inputs:ReturnType<typeof namingInputs>) {
  const coverage = memory.coverage.flatMap(row => {
    const i = inputs.fields.indexOf(row.field);
    if (i < 0 || inputs.evidence[i].split(" · ")[1] !== "Direct") return [];
    const quote = safe(inputs.evidence[i].split(" · ").slice(2).join(" · "));
    const turn = inputs.refs[i]?.turn;
    if (!quote || !turn) return [];
    return [{...row,status:"confirmed" as const,evidence:[{turn,quote}]}];
  });
  return {...memory,coverage};
}

// Allow only recognised design terms, open catalogue families and RGB hex
// values. The client never receives the underlying free text, links or files.
const character = "warm cool bright dark light soft bold playful restrained quiet minimal muted neutral expressive classic contemporary elegant premium modern precise contrast friendly organic tactile technical editorial industrial";
const typeCues = new Set((character+" serif sans slab rounded round angular geometric straight curved compact condensed wide narrow italic italics script handwritten grotesk humanist monospaced stacked weight heavy thin display uppercase lowercase legible accessible").split(" "));
const colourCues = new Set((character+" monochrome black white grey gray pastel vibrant vivid saturated earthy red reds scarlet crimson burgundy vermilion wine maroon cherry ruby orange oranges terracotta rust copper coral peach brown umber tan yellow yellows gold mustard amber cream beige ochre sand lime olive chartreuse citron green greens emerald sage mint forest moss khaki teal aqua turquoise cyan seafoam blue blues navy azure cobalt cerulean sapphire purple purples violet lavender plum lilac indigo mauve pink pinks rose magenta fuchsia blush raspberry").split(" "));
const researchCues = new Set([...typeCues,...colourCues,
  ..."stitch stitching thread seam binding book books fold folded paper page pages print linen cotton textile woven fabric coffee roast cocoa espresso clay kiln ceramic sunrise daylight dawn energy motion speed sport kinetic garden botanical leaf plant ocean water wave river steel metal grid architecture sky dusk night moon orbit bloom flower".split(" ")]);
const families = FONT_CATALOGUE.filter(font=>font.availability==="catalogue_verified" && font.licence.redistribution_allowed);
const familyPattern = families.map(f=>f.family.replace(/[.*+?^$()|[\]\\]/g,"\\$&")).join("|");
const tokens = new RegExp("#[a-f0-9]{6}\\b|\\b(?:"+familyPattern+"|sans[ -]serif|[a-z]+)\\b","gi");
function signals(cues:Set<string>,positive:unknown[],negative:unknown[]=[]){
  const include=new Set<string>(),exclude=new Set<string>();
  function collect(input:unknown,avoid:boolean){
    for(const part of safe(input).split(/[.;·]|\bbut\b/i)){
      const no=part.search(/\b(avoid|exclude|excluding|dislike|never|no|not|without|reject|hate|don't|don’t)\b/i);
      for(const match of part.matchAll(tokens)){
        const raw=match[0],word=raw.toLowerCase().replace(/^sans[ -]serif$/,"sans");
        const family=cues===typeCues && families.find(f=>f.family.toLowerCase()===word);
        const signal=family ? family.family : cues.has(word) ? word : cues===colourCues && raw.startsWith("#") ? raw : "";
        if(signal)(avoid || (no>=0 && match.index>=no) ? exclude : include).add(signal);
      }
    }
  }
  positive.forEach(value=>collect(value,false));
  negative.forEach(value=>collect(value,true));
  return [...Array.from(exclude,x=>"avoid "+x),...[...include].filter(x=>!exclude.has(x))];
}
function preference(answer?:VisualDiscoveryAnswer){
  const value=answer?.status==="answered" || answer?.status==="already_known_from_dna" ? answer.value : undefined;
  const row=value && typeof value==="object" && !Array.isArray(value) ? value as Record<string,unknown> : {};
  return {preferred:[value,row.note,row.preferred,row.picks].flat(),avoid:[row.avoid].flat(),
    disposition:answer?.source_ref==="intake:keep" ? "keep" : row.disposition};
}
function styleEvidence(records:Records,resolved:ReturnType<typeof resolveLogoSource>,memory:string[],references:string):LogoStyleEvidence {
  const {identity,interview:{memory:{materials}}}=records;
  const {intelligence,discovery,research,source}=resolved;
  const intake=[...(materials?.assets??[]),...(materials?.uploads??[])];
  const decisions=[...(identity.context?.asset_locks??[]),...(identity.visual_discovery?.asset_decisions??[])];
  // Restrictions survive stale creative evidence. No general-purpose pairing
  // or palette generator can prove compliance with a limited refine permission.
  function lock(asset:"typography"|"colours"):LogoStyleEvidence["typeLock"]{
    const type=asset==="typography";
    const keep=type ? /\b(typography|fonts?|typefaces?|wordmark)\b/i : /\b(colou?rs?|palette)\b/i;
    const answer=identity.visual_discovery?.answers?.[type?"typography_style":"colour_preferences"];
    const rules=[...intake.filter(a=>a.kind===asset).map(a=>a.disposition),
      ...decisions.filter(a=>a.asset===asset).map(a=>a.disposition),preference(answer).disposition];
    if(keep.test(materials?.keep??"") || rules.includes("keep"))return "keep";
    return rules.includes("refine")?"refine":"open";
  }
  const type=preference(discovery?.answers?.typography_style);
  const colour=preference(discovery?.answers?.colour_preferences);
  const influence=intelligence?.d11_influence?.value;
  const notes=(kind:string)=>intake.filter(a=>a.kind===kind && a.disposition!=="replace").map(a=>a.note);
  const avoid=discovery?.customer_nos??[];
  // Preserve only complete, explicitly supplied values. Guesses and free-text
  // impressions are never authority to change a protected family or ink.
  const exact=(kind:string)=>intake.filter(a=>a.kind===kind&&["keep","refine"].includes(a.disposition??""))
    .map(a=>a.note.split(" Keep ")[0].trim());
  const rawType=exact("typography").flatMap(t=>t.split(/[,;+&/]/).map(x=>x.trim()));
  const preservedType=rawType.map(t=>families.find(f=>f.family.toLowerCase()===t.toLowerCase()&&f.licence.verified&&!f.commercial&&
    f.weights.includes(400)&&f.weights.includes(700))?.family);
  const rawColours=exact("colours").flatMap(t=>t.split(/[ ,;]+/));
  const preservedColours=[...new Set(rawColours.map(t=>t.toUpperCase()))];
  // A material (amber glass, for example) is not an ink instruction. Limit
  // the direct influence on type and colour to reviewed character cues.
  const characterNotes=memory.filter(line=>/^(personality|feeling|values) \((confirmed|corrected)\)/i.test(line));
  const observations=memory.filter(line=>/^(difference|need|personality|feeling|values) \((confirmed|corrected)\)/i.test(line));
  return {typeLock:lock("typography"),colourLock:lock("colours"),
    ...(preservedType.length>0&&preservedType.length<=2&&preservedType.every(Boolean)?{preservedType:preservedType as string[]}:{}),
    ...(preservedColours.length>0&&preservedColours.length<=4&&preservedColours.every(c=>/^#[A-F0-9]{6}$/.test(c))?{preservedColours}:{}),
    typeSignals:signals(typeCues,[...type.preferred,...notes("typography"),...(influence?.typography??[]),...characterNotes],[...type.avoid,...avoid]),
    colourSignals:signals(colourCues,[...colour.preferred,...notes("colours"),...(influence?.colour??[]),...characterNotes],[...colour.avoid,...avoid]),
    research:signals(researchCues,[...source.research.split(" · "),...(research?.whitespace_opportunities??[]),
      ...(influence?.art_direction??[]),...observations,references])};
}

export function projectLogoBrief(sessionId:string, records:Records, client=false, forSymbol=false, keptMaster?:LogoProject["keptMaster"]):LogoProject {
  const {owner,interview,naming,identity,logoApproved} = records;
  ensure(owner.id === sessionId && identity.schema === IDENTITY_SCHEMA_VERSION &&
    (!identity.context || identity.context.session_id === sessionId),unavailable,"project_unavailable",404);
  ensure(owner.semantic_consent === true && Number.isSafeInteger(interview.consent_revision) &&
    interview.consent_revision === owner.semantic_consent_revision,
    "Renew consent in the interview before loading this brief.","consent_required",403);
  const {memory,lease,busy} = interview;
  ensure(memory?.done && memory.turns.length && !lease && !busy,
    "Finish the interview before loading this brief.","brief_unavailable",409);
  ensure(!naming?.pending,"Finish or stop the current Naming run first.","naming_busy",409);
  const intake = [...(memory.materials?.assets ?? []),...(memory.materials?.uploads ?? [])];
  const protectedLogo = intake.some(a=>a.kind === "logo" && a.disposition === "keep") ||
    identity.context?.asset_locks.some(a=>a.asset === "logo" && a.disposition === "keep") ||
    identity.visual_discovery?.asset_decisions.some(a=>a.asset === "logo" && a.disposition === "keep");
  ensure(!keptMaster||protectedLogo,"The protected file was changed.","brief_changed",409);
  ensure(!protectedLogo||!!keptMaster,"The existing logo is marked for retention.","logo_kept",409);
  // A previously checked master may have no styles yet. It must match
  // the upload exactly, without superseding an approved or registered identity.
  const same=keptMaster&&identity.reconstruction?.svg===keptMaster.svg&&
    identity.reconstruction.status==="production_ready"&&!identity.registration&&!identity.typography&&!identity.colour;
  ensure(!logoApproved && (same||(!identity.context?.selected_logo && !identity.reconstruction)) &&
    !identity.approvals?.customer.length && !identity.production_handoff &&
    ![...identity.assets,...(identity.asset_registry?.assets ?? [])].some(a=>
      a.kind.includes("logo") && (a.status === "approved" || a.status === "production_ready")),
    "This project has a protected logo or identity. Use its review process.","existing_identity",409);

  const chosen = naming?.finalist;
  const confirmed = naming ? confirmedExistingName(naming,memory,owner.semantic_consent_revision,interview.revision) : undefined;
  const kept = !!confirmed || intake.some(a=>a.kind === "name" && a.disposition === "keep");
  // Do not infer a name from a prior admin entry or an interview sentence.
  const needsName = "Choose a finalist in Naming or confirm an existing name in the interview.";
  ensure(chosen ? !kept : kept,needsName,"name_required",409);
  const shared=records.sharedBrief;
  const inputs=sharedInputs(shared,memory,owner.semantic_consent_revision,interview.revision);
  const approved=shared?selectedBrief(shared,sessionId,memory,owner.semantic_consent_revision,interview.revision,naming):undefined;
  const pointer=shared?briefPointer(shared):undefined;
  ensure(!naming?.sharedSource||naming.sharedSource===pointer?.source,
    "Review the updated answers in Naming.","stale_naming",409);
  const evidence = chosen ? memory : confirmedMemory(memory,inputs);
  const activeRound=chosen?naming?.rounds[chosen.mode]:undefined;
  const narrowed=!!activeRound&&withholdStrategy(inputs.evidence.length,activeRound.evidence.length,activeRound.preferences?.notes);
  const reviewed=narrowed?undefined:shared;
  const guidance=reviewed&&creativeEvidence(reviewed);
  const selectedDirection=guidance?.direction;
  const direction=narrowed?undefined:shared?.direction?.selected?directionText(selectedDirection):
    shared?.direction?shared.direction.choice:records.direction;
  const stale = [...identity.stale_decisions,...(identity.context?.stale_decisions ?? [])];
  // Separately approved style guidance stays usable unless a strategy or
  // a private instruction may have contaminated the derived context.
  const retiredContext=narrowed&&(!!records.direction||privateNamingNote(activeRound?.preferences?.notes??""));
  const current = retiredContext||stale.some(s=>/name|naming|dna|discovery|research|context/i.test(s.stage)) ? null :
    identity.gate1 && (identity.gate1.technical.status !== "pass" || identity.gate1.supervisor.decision !== "pass")
    ? {...identity,research:undefined} : identity;
  const resolved=resolveLogoSource(sessionId,{memory:evidence,naming,identity:current},confirmed);
  const {source,selected,brief:round,ctx,intelligence,discovery,research}=resolved;
  ensure(source.lockedName && (!confirmed || source.name===confirmed) && (source.name.replace(/ +/g," ")===safe(source.name)||
      (kept&&dottedTradingName(source.name))) && source.name.length <= 48 &&
    (!chosen || (selected && round?.run && round.evidence?.length)),needsName,"name_required",409);
  ensure(!round || round.evidence.every(line=>inputs.evidence.includes(line)),
    "The interview changed. Review the selected brief in Naming first.","stale_naming",409);
  const brief = initialBrief(source);
  const nameSource = chosen ? "naming" : "kept";
  const sources = ["Ava interview", chosen ? "Selected name" : "Kept name"];
  if (ctx) sources.push("Shared Identity Context");
  if (intelligence) sources.push("Name Intelligence");
  if (discovery) sources.push("Visual Discovery");
  if (research) sources.push("Creative Research");

  // A single offer line may represent only part of the founder's range.
  // Give every selected lead priority over the category summary.
  const leads=selectedRange(shared)?.heroes;
  const offer=leads?.join(" and ");
  brief.business = excerpts(320,offer,source.business);
  ensure(!leads||leads.every(h=>brief.business.toLowerCase().includes(h.toLowerCase())),
    "Shorten your lead offer names in Closing Review so each fits the brief.","brief_unavailable",409);
  brief.audience = excerpts(320,source.audience);
  brief.personality = excerpts(320,source.personality,...(ctx?.values.value ?? []),...(ctx?.emotional_objectives.value ?? []));
  // A long answer-based strategy can exceed the editable research field.
  // Keep the approved example and trade-off together even in that case.
  const longDirection=!!selectedDirection&&!!direction&&direction.length>800;
  brief.positioning = excerpts(320,longDirection?"Trade-off — "+selectedDirection.difference:"",source.positioning);
  if(direction){
    sources.push("Selected discovery direction");
  }
  brief.meaning = excerpts(320,source.meaning,selected?.why);
  const say = safe(selected?.say);
  ensure(!approved||approved.name===brief.name,"Review your approved name again.","stale_naming",409);
  const language = safe(approved?.culture??round?.language);
  if(round?.mode==="cultural")ensure(validCulture(language),"Confirm your naming direction again.","stale_naming",409);
  const culture=round?.mode==="cultural"?{namingCulture:language}:{};
  const ranked=reviewed&&rankedResearch(reviewed,"logo");
  brief.research = excerpts(800,longDirection?[selectedDirection.title,selectedDirection.idea,
      "Example — "+selectedDirection.example].join(" · "):direction,language && "Naming language — "+language,
    say && "Pronunciation from Naming — "+say,
    reviewed?.memory&&ranked,
    ...(guidance?.observations.flatMap(o=>o.decision?["Design hypothesis — "+o.decision]:[])??[]),
    ...(intelligence?.d06_visual_metaphors.value ?? []),source.research,
    !reviewed?.memory&&ranked,
    ...(intelligence?.d07_narrative_opportunities.value ?? []),
    ...(intelligence?.d09_unexpected_interpretations.value ?? []));
  brief.avoid = excerpts(320,source.avoid);
  // A sales channel does not establish where the logo will be applied.
  brief.use = excerpts(320,...(ctx?.applications ?? []));
  const publicTopic = publicSearch(round?.scope.subcategory,round?.scope.market,brief.name);
  const logoRows=intake.filter(a=>a.kind==="logo");
  const resolve=[...new Set(intake.filter(a=>["logo","typography","colours"].includes(a.kind)&&(!a.disposition||a.disposition==="undecided")).map(a=>a.kind))];
  const refining=logoRows.filter(a=>a.disposition==="refine");
  const decision=refining.length?"refine":resolve.includes("logo")?"undecided":logoRows.length?"replace":"new";
  const instructions=[...new Set(refining.map(a=>restrictedUse(a.note)?"":safe(a.note)).filter(v=>v&&!/\b(?:never share|do not (?:share|publish)|personal|do not disclose)\b/i.test(v)))];
  const instruction=instructions.join(" · ");
  const missingDetail=!!refining.length&&(!instruction||instruction.length>600||refining.some(a=>!instructions.includes(safe(a.note))||restrictedUse(a.note)));
  const keepMark=decision==="refine"&&instructions.some(line=>
    /\b(?:keep|preserve|retain|reuse|maintain)\b[^.!?]{0,55}\b(?:icon|mark|symbol|monogram|emblem)\b|\b(?:icon|mark|symbol|monogram|emblem)\b[^.!?]{0,35}\b(?:unchanged|intact|as is)\b/i.test(line));
  const scope:LogoProject["scope"]=logoRows.length||resolve.length?{decision,resolve,instruction:missingDetail?"":instruction,missingDetail,...(keepMark?{keepMark:true}:{})}:undefined;
  if(scope){
    const cue=decision==="refine"?"Refine the existing logo. Preserve its defining features. "+scope.instruction:
      decision==="undecided"?"Existing logo. Replacement needs explicit confirmation.":decision==="replace"?"Replace the existing logo.":"";
    if(cue)brief.research=excerpts(800,cue,brief.research);
    if(decision==="refine")sources.push("Existing logo and preservation notes");
    if(resolve.length)sources.push("Decision needed for "+resolve.join(", "));
  }
  const styles=styleEvidence(records,resolved,reviewed?brandMemoryContext(reviewed,"identity"):[],
    reviewed?.memory?rankedResearch(reviewed,"identity"):"");
  if(selectedDirection){
    const selectedCues=signals(researchCues,[selectedDirection.idea,selectedDirection.example,selectedDirection.difference],
      [source.avoid]);
    styles.research=[...new Set([...styles.research,...selectedCues])];
  }
  const locks=styles.typeLock!=="open"||styles.colourLock!=="open";
  // Stage only the selected, direct business facts. Never substitute a raw
  // turn or an earlier context when a customer removed an answer in Naming.
  const fact=(field:string)=>{
    const i=inputs.fields.indexOf(field);
    if(i<0||round&&!round.evidence.includes(inputs.evidence[i]))return;
    const row=memory.coverage.find(r=>r.field===field);
    const note=inputs.refs[i]?.note;
    const reviewed=note!==undefined && memory.topUp?.[note-1]?.reviewed;
    if(!reviewed && (!row||!(row.status==="confirmed"||row.status==="corrected")))return;
    const [,kind,...parts]=inputs.evidence[i].split(" · ");
    return kind==="Direct"?parts.join(" · "):undefined;
  };
  const storyFacts=checkedFacts({business:fact("brand"),offer:offer||fact("offer"),
    audience:round?.scope.audience||fact("audience"),difference:fact("difference")});
  const sourceRevision = digestOf({version:"logo-project/v1",sessionId,source:source.fingerprint,storyFacts,...(pointer?{pointer}:{}),
    consent:interview.consent_revision,interview:interview.revision,nameSource,...culture,
    ...(scope?{scopeDecision:scope,originals:logoRows.map(a=>digestOf(a))}:{}),
    ...(keptMaster?{original:keptMaster.digest}:{}),
    ...(locks?{protectedStyles:styles}:{}),
    approvedEvidence:round?.evidence,scope:round?.scope,brief,publicTopic,sources});
  // Keep the normal project response and revision stable for existing archives.
  // Only selected Ava evidence is eligible. Never forward raw turns, uploads or contact fields.
  const symbolEvidence:string[]=[];
  if(client && forSymbol){
    const add=(label:string,...values:unknown[])=>{
      const detail=excerpts(320,...values);
      if(detail && !symbolEvidence.some(line=>line.endsWith(" — "+detail)))symbolEvidence.push(label+" — "+detail);
    };
    add("Founder story",ctx?.founder_story?.value);
    add("Brand story",ctx?.narrative?.value);
    add("Purpose",round?.scope.job,ctx?.positioning.value);
    add("Values",...(ctx?.values.value??[]));
    add("How people should feel",...(ctx?.emotional_objectives.value??[]));
    add("Product and service",source.business);
    add("Customer",source.audience,ctx?.audience.value);
    add("Character",source.personality,...(ctx?.personality.value??[]));
    add("Applications",...(ctx?.applications??[]));
    if(round?.scope.market)add("Market",round.scope.market,round.scope.price);
    else if(!round?.scope.priceUnset)add("Price",round?.scope.price);
    add("Customer touchpoints",round?.scope.channels);
    for(const line of round?.evidence??inputs.evidence){
      const [label,kind,...parts]=line.split(" · ");
      if(kind==="Direct" && safe(label))add(label,parts.join(" · "));
    }
    add("Positioning",source.positioning);
    add("Creative opportunities",...(research?.whitespace_opportunities??[]),...(research?.differentiation_opportunities??[]));
    add("Cross-industry principles",...(research?.cross_industry_references??[]).map(r=>r.principle_borrowed));
    add("Creative boundaries",source.avoid);
    // The client reviews these same anchors and the server checks them again
    // before planning. A selected anchor reaches the drawing as strategy.basis.
    // Keep five slots for the editable symbol fields within its 42-fact limit.
    if(reviewed?.memory){
      const anchors=brandMemoryContext(reviewed,"logo").map(safe).filter(Boolean)
        .slice(0,Math.max(0,37-symbolEvidence.length));
      const detail=(line:string)=>line.slice(line.indexOf(" — ")+3);
      const seen=new Set(anchors.map(detail));
      const other=symbolEvidence.filter(line=>!seen.has(detail(line)));
      symbolEvidence.splice(0,symbolEvidence.length,...anchors,...other);
    }
  }
  return {sessionId,sourceRevision,nameSource,...culture,brief,publicTopic,sources,storyFacts,...(keptMaster?{keptMaster}:{}),
    ...(records.review?(approved?.review??privateReviewEvidence(inputs,round?.evidence)):{}),
    ...(records.review&&pointer?{sharedSource:pointer}:{}),
    ...(client && forSymbol?{symbolEvidence}:{}),
    ...(scope?{scope}:{}),...(client?{styleEvidence:styles}:{})};
}

// Admin lookup accepts an interview ID only after admin authentication.
export async function loadLogoProject(sessionId:string):Promise<LogoProject> {
  ensure(typeof sessionId==="string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(sessionId),
    unavailable,"project_unavailable",404);
  return readProject({sessionId});
}

const resume = "Open your saved interview to continue.";
export async function loadClientLogoProject(token:string,forSymbol=false):Promise<LogoProject> {
  ensure(token,resume,"sign_in_required",401);
  return readProject({tokenHash:sha256(token)},forSymbol);
}

// The client path always resolves the credential in the locked owner query.
// Neither a caller-supplied ID nor a second session cookie can select a project.
export async function loadReviewLogoProject(sessionId:string):Promise<LogoProject> {
  ensure(typeof sessionId==="string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(sessionId),
    unavailable,"project_unavailable",404);
  return readProject({sessionId},false,true);
}
export async function loadKeptProject(token:string){
  ensure(token,resume,"sign_in_required",401);
  return readProject({tokenHash:sha256(token)},false,true,true);
}
export async function originalFile(sessionId:string,expected:string){
  return transaction(async()=>{
    const [owner]=await sql<Owner>("select semantic_consent,semantic_consent_revision from sessions where id=$1 for update",[sessionId]);
    ensure(owner?.semantic_consent===true,unavailable,"consent_required",403);
    const [row]=await sql<Interview>(readState+" for update",[sessionId]);
    ensure(Number.isSafeInteger(row?.consent_revision)&&row?.consent_revision===owner.semantic_consent_revision,unavailable,"consent_required",403);
    const {bytes,master}=await keptFile(sessionId,row);
    ensure(master.digest===expected,unavailable,"brief_changed",409);
    return bytes;
  });
}
async function keptFile(sessionId:string,interview:Interview){
  const m=interview.memory.materials;
  const list=m?.uploads.filter(f=>f.kind==="logo"&&f.disposition==="keep");
  const item=m&&list?.length===1?await storedMaterial(sessionId,m.uploads.indexOf(list[0]),m):null;
  const bytes=Buffer.from(item?.data??"","base64");
  const master=item?.mime==="application/pdf"?retainedMaster(bytes,item.id):undefined;
  ensure(master,"The original artwork needs a vector review.","original_review_required",409);
  return {bytes,master};
}
async function readProject(access:{sessionId:string}|{tokenHash:string},forSymbol=false,review=false,required=false):Promise<LogoProject> {
  const client="tokenHash" in access;
  try {
    return await transaction(async()=>{
      const [owner] = await sql<Owner>(
        "select s.id,s.respondent_name,s.respondent_email,s.semantic_consent,s.semantic_consent_revision," +
        "l.label as link_label," + clientProjection + " from sessions s join links l on s.link_id=l.id " +
        (client ? "where s.resume_token_hash=$1 " : "where s.id=$1 ") +
        "and s.phase='status' and l.repeat_of_session_id is null " +
        "and not exists(select 1 from answers where session_id=s.id) for update of s",
        [client ? access.tokenHash : access.sessionId]);
      if(client)ensure(owner,resume,"sign_in_required",401);
      ensure(owner && eligible(owner),unavailable,"project_unavailable",404);
      // Check consent before opening retained resources, prior naming or identity.
      ensure(owner.semantic_consent===true,unavailable,"consent_required",403);
      const [interview] = await sql<Interview>(readState+" for update",[owner.id]);
      ensure(Number.isSafeInteger(interview?.consent_revision)&&interview?.consent_revision===owner.semantic_consent_revision,
        "Renew consent in the interview before loading this brief.","consent_required",403);
      ensure(await onlyMaterialFiles(owner.id),unavailable,"project_unavailable",404);
      const [result] = await sql<Pick<Records,"naming"|"logoApproved">>(
        "select (select payload - 'previous' - 'costs' from discovery_assessment_groups " +
        "where session_id=$1 and evidence_key='naming:v1:studio' and group_no=3) as naming, " +
        "exists(select 1 from discovery_assessment_groups where session_id=$1 and group_no=$2 " +
        "and evidence_key='identity:v1:logo-review' and payload->>'approval' is not null) as \"logoApproved\"",
        [owner.id,IDENTITY_STATE_GROUP]);
      const store = createIdentityStore(owner.id,{sql,transaction});
      const identity = await store.readState(true);
      // A compacted identity stores the research separately. The shared resolver
      // checks its name, revision and all upstream references before use.
      if (!identity.research && identity.context?.research?.version) {
        identity.research = await store.getSnapshot<CreativeResearchDossier>("research",identity.context.research.version) ?? undefined;
      }
      const selection=await selectionFor(owner.id,{interview:interview.revision,epoch:owner.semantic_consent_revision});
      ensure(!selection||selection.choice||selection.status==="skipped",
        "Choose or skip a direction with Ava before starting your logo.","brief_unavailable",409);
      const keep=review&&interview.memory.materials?.uploads.some(f=>f.kind==="logo"&&f.disposition==="keep");
      ensure(!required||keep,unavailable,"no_kept_file",404);
      const master=keep?(await keptFile(owner.id,interview)).master:undefined;
      const sharedBrief=await readSharedBrief(sql,owner.id);
      const project=projectLogoBrief(owner.id,{owner,interview,identity,...result,sharedBrief,review:review&&!client,direction:selection?.choice},client||review,forSymbol,master);
      ensure(generationReady(interview.memory,owner.semantic_consent,{route:"identity",approvedName:project.brief.name}),
        "Confirm your offer, customers, difference and name in Closing Review.","brief_unavailable",409);
      ensure(!sharedBrief||selectedRange(sharedBrief),
        "Confirm your lead products or services in Closing Review and include them in Naming.","brief_unavailable",409);
      return project;
    });
  } catch (error) {
    if(error instanceof BriefChanged)throw new LogoError("stale_naming","Review the updated answers and confirm your name again.",409);
    if (error instanceof LogoError) throw error;
    throw new LogoError("project_unavailable","Could not read this project. Check the interview and try again.",503);
  }
}
