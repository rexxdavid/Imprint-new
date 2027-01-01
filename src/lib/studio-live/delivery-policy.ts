import {advanceStudio} from "./studio-flow";
import {clientTesting} from "../client-testing";
import {validProductRange,type ProductRange} from "../product-range";
import {deliveryCopyIssue,privateStudioText} from "./publication";
import type {PublicationCopyContext} from "./publication-copy";
import {digestOf} from "../identity-engine/digest";
import type {RunData,Project} from "./project";
import {briefPointer} from "../shared-brief-store";
import {isComposedEdition} from "./contract";

export type InspectionAsset={id:string;path:string;kind:"image"|"pdf"|"kit";role:"cover"|"reveal"|"scene"|"reference";
  photo?:{application:string;lead:string;original:boolean;
    editorial?:{slot:"cover"|"detail"|"application";shown:readonly string[]}}};
export type Scene={id:string;shown:string[];lead:string|null};
// Private review evidence. Each ID names a rendered page in this edition,
// never a source photograph or a shot number.
export type CreativeInspection={
  /** Set by the inspected manifest, never by the review submission. */
  publication?:3;
  moodboard?:{id:string;title:string;story:string};
  copyFields?:{key:string;text:string}[];
  changedPages?:number[];
  pages:string[]; colours:string[]; core:string;
  applications:{id:string;title:string;social:boolean}[];
};
export type CreativeReview={
  moodboard?:{id:string;continuity:string};
  pages:string[]; applications:string[]; recognition:string;
  colour:true; craft:true; pacing:true; verdict:"approve";
  social:{kind:"omitted";reason:string}|
    {kind:"included";flat:true;profile:string;posts:{page:string;job:string}[]};
};
export type DeliveryReview={
  version:string;reviewer:string;promised:string[];scenes:Scene[];checkedAssets:string[];
  facts:true;clean:true;master:true;typography:true;concepts:true;
  creative?:CreativeReview;
};
export type Inspection={assets:InspectionAsset[];issues:string[];version:string;paths:string[];
  fonts:string[];facts:string[];range:ProductRange;creative?:CreativeInspection};

const adaptive=(d:RunData)=>d.files?.spreads?.some(isComposedEdition)??false;
// Exclude lifecycle fields. Releasing a verified edition changes its stage,
// but never its approved source, artwork, ordering, captions or byte digests.
export function deliveryVersion(p:Project,d:RunData){
  const s=d.state;
  return digestOf({policy:d.files?.spreads?.some(s=>s.edition===3)?4:adaptive(d)?3:2,...(d.corrections?.length?{corrections:d.corrections}:{}),productionCount:p.productionCount,planning:p.planning,lock:p.lock,source:p.shared&&briefPointer(p.shared),name:p.name,
    svg:p.svg,mark:p.mark,fonts:p.fonts,colours:p.colours,core:p.core,story:d.reviewedStory,
    developedCore:d.developedCore,coreLead:d.coreLead,boards:s?.boards,chosen:s?.selectedBoardId,plan:s?.plan,applications:s?.applications,
    approval:s?.approvalRevision,pdf:s?.pdf,files:d.files,media:d.media,edition:d.edition,logo:d.logo,opening:d.openingArt,
    photography:d.photography,...(d.features?{features:d.features}:{})});
}

function creativeIssues(proof:CreativeInspection,c?:CreativeReview):string[]{
  const shape=(v:unknown,keys:string[])=>!!v&&typeof v==="object"&&!Array.isArray(v)&&
    Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
  const observation=(s:unknown)=>typeof s==="string"&&s.length<=320&&!privateStudioText(s)&&
    /\p{L}/u.test(s)&&!/^(?:yes|no|true|false|pass|approve[d]?|ok|on)$/i.test(normal(s));
  const same=(values:unknown,expected:string[])=>Array.isArray(values)&&values.length===expected.length&&
    expected.every((id,i)=>values[i]===id);
  if(!c||!shape(c,[...(proof.moodboard?["moodboard"]:[]),"pages","applications","recognition","colour","craft","pacing","verdict","social"])||
     !same(c.pages,proof.pages)||!same(c.applications,proof.applications.map(a=>a.id)))
    return ["Review the full sequence and every application in this edition."];
  const issues:string[]=[];
  if(proof.moodboard&&(!shape(c.moodboard,["id","continuity"])||c.moodboard?.id!==proof.moodboard.id||
    !observation(c.moodboard.continuity)||typeof c.recognition!=="string"||normal(c.moodboard.continuity)===normal(c.recognition)))
    issues.push("Compare the exact selected board to the opening, applications and close before sign-off.");
  if(c.verdict!=="approve"||c.craft!==true||c.pacing!==true||c.colour!==true||!observation(c.recognition))
    issues.push("Record how the work is recognisable without the logo. Check craft, pacing and colour before giving an editorial verdict.");
  const social=c.social,required=proof.applications.filter(a=>a.social);
  const native=proof.publication===3;
  if(social?.kind==="omitted"){
    if(required.length||!shape(social,["kind","reason"])||!observation(social.reason))
      issues.push("Review the approved social work or explain why this edition has none.");
  }else if(social?.kind!=="included"||!shape(social,["kind","flat","profile","posts"])||
    social.flat!==true||!(native&&social.profile===""||proof.pages.includes(social.profile))||!Array.isArray(social.posts)||
    (native?social.posts.length<1||social.posts.length>24:social.posts.length<1||social.posts.length>4)||
    !Array.from(social.posts).every(p=>shape(p,["page","job"])&&proof.pages.includes(p.page)&&observation(p.job))||
    new Set(social.posts.map(p=>normal(p.job))).size!==social.posts.length||
    required.some(a=>a.id!==social.profile&&!social.posts.some(p=>p.page===a.id))){
    issues.push(native?
      "Identify the independent social pieces on the reviewed pages and give each a distinct purpose. Include a profile only if one appears; cover every approved social application and check that no devices or frames appear.":
      "Identify one flat profile and exactly three distinct posts on the actual pages. Check that no devices or frames appear.");
  }
  return issues;
}

export function reviewIssues(proof:Inspection,raw:unknown):string[]{
  const errors=new Set(proof.issues);
  const decision=raw as DeliveryReview;
  if(!decision||decision.version!==proof.version)return ["The files have changed. Open the current version."];
  if(proof.creative)for(const issue of creativeIssues(proof.creative,decision.creative))errors.add(issue);
  if(![decision.facts,decision.clean,decision.master,decision.typography,decision.concepts].every(x=>x===true)||
     typeof decision.reviewer!=="string"||!decision.reviewer.trim()||decision.reviewer.length>100||
     deliveryCopyIssue(decision.reviewer))errors.add("Complete the reviewer and visual checks.");
  const {promised,scenes,checkedAssets}=decision;
  if(!Array.isArray(checkedAssets)||checkedAssets.length!==proof.assets.length||
     new Set(checkedAssets).size!==proof.assets.length||!proof.assets.every(({id})=>checkedAssets.includes(id)))
    errors.add("Inspect each image, PDF and ZIP for this edition.");
  if(!Array.isArray(promised)||!promised.length||promised.length!==proof.paths.length||
     new Set(promised).size!==promised.length||!proof.paths.every(name=>promised.includes(name)))
    errors.add("The archive differs from the promised file list.");
  if(!validProductRange(proof.range))errors.add("Confirm the lead offers and explain how each proposed extension fits.");
  if(!Array.isArray(scenes))return [...errors,"Review all artwork and rendered pages."];
  const images=proof.assets.filter(a=>a.kind==="image");
  const leads=new Set<string>(),extensions=new Set<string>();
  const heroes=proof.range.heroes,proposals=proof.range.proposals.map(p=>p.name);
  if(images.length!==scenes.length||!images.some(a=>a.role==="cover")||!images.some(a=>a.role==="reveal"))
    errors.add("Check the cover, first reveal and every other image.");
  for(const image of images){
    const scene=scenes.find(s=>s?.id===image.id);
    if(!scene||!Array.isArray(scene.shown)||scene.shown.some(name=>!heroes.includes(name)&&!proposals.includes(name))||
       new Set(scene.shown).size!==scene.shown.length){
      errors.add("An image is unchecked or contains an unrecorded offer.");
      continue;
    }
    for(const name of scene.shown)if(proposals.includes(name))extensions.add(name);
    if(scene.lead!==null && (!scene.shown.includes(scene.lead)||!heroes.includes(scene.lead)))
      errors.add("A proposed extension cannot lead.");
    if(image.photo){
      const source=images.find(a=>a.path===image.photo!.application);
      const original=source&&scenes.find(s=>s?.id===source.id);
      const shot=image.photo.editorial;
      if(shot){
        // A close-up can isolate one approved item. A full application must
        // preserve its entire range. Compare each image and page independently.
        if(scene.lead!==image.photo.lead||scene.shown.length!==shot.shown.length||
           !Array.isArray(original?.shown)||original.shown.some(name=>!heroes.includes(name))||
           scene.shown.some(name=>!shot.shown.includes(name)||!original.shown.includes(name))||
           shot.slot==="application"&&(original.lead!==scene.lead||original.shown.length!==scene.shown.length))
          errors.add("Check "+image.path+" against "+image.photo.application+". Confirm the planned products and lead.");
      }else if(scene.lead!==image.photo.lead||original?.lead!==scene.lead||!Array.isArray(original?.shown)||
        original.shown.length!==scene.shown.length||original.shown.some(name=>!scene.shown.includes(name)))
        errors.add("Check "+image.path+" against "+image.photo.application+". The products and the lead must match.");
    }
    if(!scene.lead && (image.role==="cover"||image.role==="reveal"||scene.shown.some(n=>proposals.includes(n))))
      errors.add("Keep a confirmed offer in the lead on the cover, first reveal and every extension scene.");
    if(scene.lead&&image.role!=="reference")leads.add(scene.lead);
  }
  if(extensions.size>heroes.length)errors.add("Too many distinct proposals across this delivery.");
  if(heroes.some(h=>!leads.has(h)))errors.add("Every confirmed offer must appear and lead in the final work.");
  return [...errors];
}

const normal=(s:string)=>s.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu," ").trim();
export function mentionsOffer(text:string,name:string){
  const singular=(s:string)=>normal(s).replace(/([a-z]{3,})s\b/g,"$1");
  return (" "+singular(text)+" ").includes(" "+singular(name)+" ");
}
// In "11¢ 2 left" the cent sign closes the first amount.
const amounts=(s:string)=>s.match(/[\d.,]*\d¢|\p{Sc}\s*[\d.,]*\d/gu)?.map(v=>v.replace(/\s+/g,""))??[];
export function copyConflicts(text:string,proof:Pick<Inspection,"range"|"facts">,context?:PublicationCopyContext){
  const issue=deliveryCopyIssue(text,context!==undefined,context);
  if(issue)return issue;
  const source=proof.facts.join(" ");
  if(/\bamber\b.{0,32}\bglass\b/i.test(source) && /\bfrosted white\b|\b(?:clear|white|frosted) (?:glass|bottles?|jars?)\b/i.test(text))
    return "packaging contradicts the approved amber glass";
  for(const fact of proof.facts.filter(line=>line.startsWith("Future reach · "))){
    const future=" "+normal(fact)+" ";
    const launch=" "+normal(proof.facts.filter(line=>line.startsWith("launch · ")).join(" "))+" ";
    const claims=text.matchAll(/\b(?:available (?:now )?in|(?:launch|opening|open|launching|on sale|now selling) in|stockists?(?: are| is)? in|now in)\s+([\p{L}\p{M}’-]+)/giu);
    for(const match of claims){
      // A plan applies only to the stockists immediately following it. Check
      // every later claim in the same sentence independently.
      if(/^stockists? in\b/i.test(match[0])&&/\b(?:plan(?:ning)?|intend)\s+to\s+add\s+$/i.test(text.slice(0,match.index)))continue;
      const word=" "+normal(match[1])+" ";
      if(future.includes(word)&&!launch.includes(word)&&![" the "," our "," a "].includes(word))
        return "a planned location is presented as a current market";
    }
  }
  if(amounts(text).some(a=>!amounts(source).includes(a)))return "unsupported price";
  for(const {name} of proof.range.proposals){
    if(!mentionsOffer(text,name))continue;
    if(!/\b(?:proposal|proposed|concept|exploration)\b/i.test(text)||
       /\b(?:now in stores|currently available|now available|available (?:now|in|from)|shop now|buy now|on sale|contains|clinically proven|in stock)\b/i.test(text)||amounts(text).length)
      return "an extension must be labelled as a proposal without unsupported claims";
  }
}

export function isTestingDelivery(data:RunData):boolean{
  return data.deliveryApproval?.mode==="client-testing";
}

// Only the verification worker supplies this inspection, after reading the
// actual files and running OCR. An admin preview skips OCR and cannot release.
// Record what the machine checked without attesting a human visual decision.
export function finalizeTestingDelivery(project:Project,data:RunData,proof:Inspection):RunData|undefined{
  if(!clientTesting()||proof.issues.length)return;
  const s=data.state;
  if(s?.stage!=="verifying"||!s.pdf||!data.files||data.repairHold||data.plannerRepair||
    !s.approvalRevision||s.pdf.approvalRevision!==s.approvalRevision||!s.selectedBoardId||
    s.applications?.length!==3||s.changes.length||s.applications.some(a=>a.reviewConflict)||
    proof.version!==deliveryVersion(project,data)||adaptive(data)!==!!proof.creative||
    !validProductRange(proof.range)||!project.shared?.range||digestOf(proof.range)!==digestOf(project.shared.range)||
    !proof.paths.length||new Set(proof.paths).size!==proof.paths.length||
    !proof.assets.some(a=>a.role==="cover")||!proof.assets.some(a=>a.role==="reveal")||
    !proof.assets.some(a=>a.kind==="kit")||!proof.assets.some(a=>a.kind==="pdf"))
    throw Error("invalid_testing_delivery");
  const state=advanceStudio(s,project.lock,s.revision,
    {type:"pdf_checked",digest:s.pdf.asset.digest,pages:data.files.pages.length,verified:true});
  if(state.stage!=="revealed")throw Error("invalid_testing_delivery");
  return {...data,state,deliveryIssues:[],deliveryApproval:{mode:"client-testing",version:proof.version,
    verifiedPaths:[...proof.paths],manifestDigest:digestOf(proof.paths),checkedAt:new Date().toISOString()}};
}

// Only the authenticated reviewer endpoint calls this transition, after rereading
// the current edition and its assets under the session lock.
export function finalizeDelivery(project:Project,data:RunData,proof:Inspection,body:unknown,actor:string){
  const s=data.state;
  const problems=reviewIssues(proof,body);
  if(!s?.pdf||!data.files||adaptive(data)!==!!proof.creative||proof.version!==deliveryVersion(project,data)||!actor||
    !(s.stage==="revealed"||s.stage==="failed"&&s.failure?.resume==="verifying"))
    return {problems:["Open the current delivery before signing."]};
  if(problems.length)return {problems};
  const {reviewer,scenes,creative}=body as DeliveryReview;
  // Retain the verified ZIP order even if the reviewer checked the same list in another order.
  const promised=[...proof.paths];
  const receipt={version:proof.version,actor,reviewer,scenes:scenes.map(({id,shown,lead})=>({id,shown,lead})),promised,
    checkedAssets:proof.assets.map(({id})=>id),
    facts:true,clean:true,master:true,typography:true,concepts:true,
    ...(proof.creative?{creative:structuredClone(creative)}:{}),
    checkedAt:new Date().toISOString(),manifestDigest:digestOf(proof.paths)};
  const verifying=s.stage==="revealed"?s:advanceStudio(s,project.lock,s.revision,{type:"retry"});
  const released=s.stage==="revealed"?s:advanceStudio(verifying,project.lock,verifying.revision,
    {type:"pdf_checked",digest:s.pdf.asset.digest,pages:data.files.pages.length,verified:true});
  return {data:{...data,state:released,deliveryIssues:[],deliveryApproval:receipt}};
}
