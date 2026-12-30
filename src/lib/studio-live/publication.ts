import {privateAvaText} from "../ava-privacy";
import {restrictedUse} from "../ava-publication";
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

// Legacy runs can have no reviewedStory and no mobile spreads. Inspect every
// retained source independently, including the final PDF's own story.
export function unsafeStudioEdition(p:Project,data:RunData) {
  const {state,edition,files}=data;
  return privateStudioBrief(p.story)||privateStudioBrief(p.identity)||privateStudioCopy([
    p.name,p.core,p.coreOptions,data.developedCore,p.namingCulture,p.fonts,p.colours,p.storyDraft,data.reviewedStory,edition?.story,state?.pdf?.story,
    state?.boards.map(b=>[b.title,b.story,b.opening,b.feeling]),
    state?.applications?.map(a=>[a.title,a.purpose]),
    state?.plan?.media.map(m=>[m.medium,m.purpose]),
    state?.changes.map(c=>c.note),
    files?.spreads?.map(page=>["title" in page?page.title:null,"copy" in page?page.copy:null,
      "caption" in page?page.caption:null])
  ]);
}
