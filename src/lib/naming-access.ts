import type { AvaMemory } from "./ava-supervisor";
import { fixedName, namingDetailsOpen, namingInScope } from "./ava-examples";

// An explicit existing-name confirmation is separate from permission to
// research alternatives. Neither a transcript nor a spelling check is approval.
export function canConfirmExistingName(memory:AvaMemory) {
  const m=memory.materials;
  return memory.done&&!!memory.turns.length&&namingEntry(memory)==="closed"&&
    !memory.coverage.some(row=>row.field==="naming"&&row.status==="contradiction")&&
    ![...(m?.assets??[]),...(m?.uploads??[])].some(a=>a.kind==="name"||(a.kind==="logo"&&a.disposition==="keep"));
}

export type NamingEntry = "requested" | "optional" | "closed";

// A missing interview answer leaves the decision to the participant.
// An invitation to open a brief grants neither research nor billing consent.
export function namingEntry(memory:AvaMemory):NamingEntry {
  if(!memory.done||!memory.turns.length)return "closed";
  const {coverage,materials}=memory;
  const naming=coverage.find(r=>r.field==="naming");
  if(!naming||["declined","contradiction","not_applicable","founder_note"].includes(naming.status)||
     coverage.some(r=>r.area>15&&r.status==="not_applicable")||
     materials?.assets.some(a=>a.kind==="name"&&a.disposition==="keep")||
     /\bname\b/i.test(materials?.keep??""))return "closed";
  const withheld=(answer:string)=>fixedName.test(answer)||
    /\b(?:keep|retain|preserve|stick with)\b[^.!?]{0,30}\bname\b|\b(?:no need to|do not|don['’]?t|won['’]?t|not looking to)\b[^.!?]{0,28}\b(?:rename|renaming|naming|change (?:my |our |the )?name|new name)\b/i.test(answer)||
    /^(?:no|none|nothing|no thanks|nothing at all|skip|pass|not interested|not applicable|no change|n\/a)[.!\s]*$/i.test(answer.trim());
  if(naming.evidence.some(e=>withheld(e.quote))||
     memory.topUp?.some(item=>item.field==="naming"&&withheld(item.answer)))return "closed";
  const request=memory.topUp?.find(item=>item.field==="naming" && item.reviewed);
  if(request && namingInScope({...naming,status:"confirmed",evidence:[{turn:0,quote:request.answer}]}))
    return "requested";
  return namingDetailsOpen(coverage,memory.startingFromScratch)?"requested":"optional";
}
