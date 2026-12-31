import {advanceStudio} from "./studio-flow";
import {validProductRange,type ProductRange} from "../product-range";
import {deliveryCopyIssue} from "./publication";
import {digestOf} from "../identity-engine/digest";
import type {RunData,Project} from "./project";
import {briefPointer} from "../shared-brief-store";

export type InspectionAsset={id:string;path:string;kind:"image"|"pdf"|"kit";role:"cover"|"reveal"|"scene"|"reference";
  photo?:{application:string;lead:string;original:boolean;
    editorial?:{slot:"cover"|"detail"|"application";shown:readonly string[]}}};
export type Scene={id:string;shown:string[];lead:string|null};
export type DeliveryReview={
  version:string;reviewer:string;promised:string[];scenes:Scene[];checkedAssets:string[];
  facts:true;clean:true;master:true;typography:true;concepts:true;
};
export type Inspection={assets:InspectionAsset[];issues:string[];version:string;paths:string[];
  fonts:string[];facts:string[];range:ProductRange};

// Exclude lifecycle fields. Releasing a verified edition changes its stage,
// but never its approved source, artwork, ordering, captions or byte digests.
export function deliveryVersion(p:Project,d:RunData){
  const s=d.state;
  return digestOf({policy:2,productionCount:p.productionCount,planning:p.planning,lock:p.lock,source:p.shared&&briefPointer(p.shared),name:p.name,
    svg:p.svg,mark:p.mark,fonts:p.fonts,colours:p.colours,core:p.core,story:d.reviewedStory,
    developedCore:d.developedCore,coreLead:d.coreLead,boards:s?.boards,chosen:s?.selectedBoardId,plan:s?.plan,applications:s?.applications,
    approval:s?.approvalRevision,pdf:s?.pdf,files:d.files,media:d.media,edition:d.edition,logo:d.logo,opening:d.openingArt,
    photography:d.photography,...(d.features?{features:d.features}:{})});
}

export function reviewIssues(proof:Inspection,raw:unknown):string[]{
  const errors=new Set(proof.issues);
  const decision=raw as DeliveryReview;
  if(!decision||decision.version!==proof.version)return ["The files have changed. Open the current version."];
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
export function copyConflicts(text:string,proof:Pick<Inspection,"range"|"facts">){
  const issue=deliveryCopyIssue(text);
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

// Only the authenticated reviewer endpoint calls this transition, after rereading
// the current edition and its assets under the session lock.
export function finalizeDelivery(project:Project,data:RunData,proof:Inspection,body:unknown,actor:string){
  const s=data.state;
  const problems=reviewIssues(proof,body);
  if(!s?.pdf||!data.files||proof.version!==deliveryVersion(project,data)||!actor||
    !(s.stage==="revealed"||s.stage==="failed"&&s.failure?.resume==="verifying"))
    return {problems:["Open the current delivery before signing."]};
  if(problems.length)return {problems};
  const {reviewer,scenes}=body as DeliveryReview;
  // Retain the verified ZIP order even if the reviewer checked the same list in another order.
  const promised=[...proof.paths];
  const receipt={version:proof.version,actor,reviewer,scenes:scenes.map(({id,shown,lead})=>({id,shown,lead})),promised,
    checkedAssets:proof.assets.map(({id})=>id),
    facts:true,clean:true,master:true,typography:true,concepts:true,
    checkedAt:new Date().toISOString(),manifestDigest:digestOf(proof.paths)};
  const verifying=s.stage==="revealed"?s:advanceStudio(s,project.lock,s.revision,{type:"retry"});
  const released=s.stage==="revealed"?s:advanceStudio(verifying,project.lock,verifying.revision,
    {type:"pdf_checked",digest:s.pdf.asset.digest,pages:data.files.pages.length,verified:true});
  return {data:{...data,state:released,deliveryIssues:[],deliveryApproval:receipt}};
}
