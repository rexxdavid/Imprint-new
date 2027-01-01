import {privateAvaText} from "../ava-privacy";
import {restrictedUse} from "../ava-publication";
import {productionCopyIssue,PublicationCopyRejected,type PublicationCopyLocation,type PublicationCopyContext} from "./publication-copy";
import {caseStudyPriceIssue} from "./publication-pricing";
export {PublicationCopyRejected} from "./publication-copy";
import type {Project,RunData} from "./project";

// One publication policy for the editor, worker, archive and saved editions.
// Inspect a normalized copy, never redact or rewrite a customer's signed text.
export function privateStudioText(value:string):boolean {
  const text=value.normalize("NFKC").replace(/\p{Cf}/gu,"");
  return privateAvaText(text) || restrictedUse(text) ||
    /@|(?:https?|javascript|data):|www\.|(?:\p{Nd}[ ().+-]*){7}/iu.test(text);
}

// Callers pass copy, not serialized documents. In particular, a digest or a
// path command can contain runs of digits that are not contact information.
export function privateStudioCopy(value:unknown):boolean {
  if(typeof value==="string")return privateStudioText(value);
  if(!value||typeof value!=="object"||ArrayBuffer.isView(value))return false;
  return Object.values(value).some(privateStudioCopy);
}

export function privateStudioBrief(value:string) {
  let fields:unknown;
  try{fields=JSON.parse(value);}catch{fields=value;}
  return privateStudioCopy(fields);
}

// Legacy callers also inspect mixed review metadata, including private camera
// notes. Strict instruction vocabulary is opt-in for actual publication text;
// assertPublicCopy is mandatory at every manuscript/native text boundary.
export function deliveryCopyIssue(value:unknown,publicationText=false,context:PublicationCopyContext={}):string|undefined {
  if(typeof value==="string"){
    const price=publicationText&&context.purpose==="case-study"?caseStudyPriceIssue(value):undefined;
    if(price)return price;
    if(privateStudioText(value))return "private copy";
    const production=publicationText?productionCopyIssue(value,context):undefined;
    if(production)return production;
    const source=value.normalize("NFKC").replace(/\p{Cf}/gu,"");
    // Check imperatives at a caption or sentence boundary. A founder can
    // still describe what the pictures show, or tell buyers to show a receipt.
    if(!publicationText&&/(?:^|[.!?\r\n])\s*show\s+(?:the|a|an)\s+(?:[\p{L}\p{N}-]+\s+){0,6}(?:moment|scene|unboxing|packaging|page|website|screen)\s+(?:in\s+(?:a|an)\s+(?:realistic|photorealistic|natural)\b|as\s+(?:a|an)\s+(?:functional|digital|realistic)\b)/iu.test(source))
      return "production instructions";
    const text=source.replace(/\p{Cc}/gu," ").replace(/\s+/gu," ");
    // Privacy is unconditional; production language has one public policy.
    // Mixed metadata can still include private camera notes and keeps its
    // narrower compatibility checks, without treating "create" as a ban.
    if(/\b(?:api[_ -]?key|bearer\s+[\w.-]+|sk-(?:or|proj)-)\b/i.test(text))return "private copy";
    if(!publicationText&&/\b(?:system prompt|negative prompt|prompt instructions?|(?:generate|render) (?:a |an |the )?(?:photorealistic |realistic )?(?:image|mockup|scene|illustration) of|(?:use|edit|match) (?:the |this )?(?:attached|provided|reference|supplied|last) (?:reference )?(?:image|logo|artwork)|no (?:other|additional|extra) text|leave (?:the )?.{0,25}blank for (?:the )?logo)\b/i.test(text))return "production instructions";
    if(/\b(?:(?:phone|smartphone|mobile|device|screen|tablet|laptop|iphone) (?:screen|frame|bezel|prop|mock[ -]?up)|(?:inside|on) (?:an? |the )?(?:smartphone|iphone|mobile device)|mock[ -]?up of (?:an? )?(?:phone|device))\b/i.test(text))return "device frame";
    if(/\b(?:specimen unavailable|font (?:missing|unavailable))\b/i.test(text))return "missing type specimen";
  }
  if(value&&typeof value==="object"&&!ArrayBuffer.isView(value)){
    for(const child of Object.values(value)){
      const issue=deliveryCopyIssue(child,publicationText,context);
      if(issue)return issue;
    }
  }
}

// Every displayed text layer passes here, including imported native documents
// and text introduced by a correction. Location is structural metadata only;
// never echo rejected wording into a founder-facing error or repair receipt.
export function assertPublicCopy(value:string,location:PublicationCopyLocation={},context:PublicationCopyContext={}){
  const issue=deliveryCopyIssue(value,true,context);
  if(issue)throw new PublicationCopyRejected(issue,location);
}

// An approved icon can carry a short placement rule into the public guide.
// Never send private annotations or image-generation directions as mark copy.
export function validMarkUse(value:unknown):value is string{
  return typeof value==="string"&&!!value.trim()&&value.length<=500&&!deliveryCopyIssue(value)&&
    !/[<>]|\b(?:ignore previous|system instructions?|private|confidential|credentials?)\b/iu.test(value.normalize("NFKC").replace(/\p{Cf}/gu,""));
}

// Legacy runs can have no reviewedStory and no mobile spreads. Inspect every
// retained source independently, including the final PDF's own story.
export function unsafeStudioEdition(p:Project,data:RunData) {
  const {state,edition,files}=data;
  const context={brandName:p.name,brief:p.story,purpose:"case-study" as const};
  const publicCopy=[p.name,p.storyDraft,data.reviewedStory,edition?.story,state?.pdf?.story,
    files?.spreads?.map(page=>["title" in page?page.title:null,"copy" in page?page.copy:null,
      "caption" in page?page.caption:null])];
  return privateStudioBrief(p.story)||privateStudioBrief(p.identity)||!!deliveryCopyIssue([
    p.core,p.coreOptions,data.developedCore,p.namingCulture,p.fonts,p.colours,
    state?.boards.map(b=>[b.title,b.story,b.opening,b.feeling]),
    state?.applications?.map(a=>[a.title,a.purpose]),
    state?.plan?.media.map(m=>[m.medium,m.purpose]),
    state?.changes.map(c=>c.note)
  ])||!!deliveryCopyIssue(publicCopy,true,context);
}
