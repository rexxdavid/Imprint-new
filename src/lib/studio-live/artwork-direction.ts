import {createHash} from "node:crypto";
import {boardIdentity,readBoardArt,type BoardArt} from "./moodboard";
import {presentationForArtist,type Presentation} from "./board-presentation";
import {socialDecision} from "./board-strategy";
import {privateStudioCopy} from "./publication";
import type {StudioBrief} from "./studio-director";

export const printDigest=(bytes:Uint8Array|string)=>createHash("sha256").update(bytes).digest("hex");
function touchpoint(b:StudioBrief){
  const heroes=b.photoEvidence?.range.heroes??[];
  const text=[b.core,b.approvedContext].filter(Boolean).join(". ");
  const service=/\b(?:services?|lessons?|consultations?|coaching|tuning|tuition|workshops?|appointments?|counselling|tutoring|classes|repairs?)\b/i;
  const experience=!heroes.length||heroes.every(h=>service.test(h))||service.test(b.publicTopic);
  const boxes=/\b(?:box(?:es)?|cartons?)\b(?![- ](?:office|breathing|step|jump|shadow|layout|shape)\b)/i;
  const denied=/\b(?:no|not|without|omit|avoid|never|exclude|instead of|don['’]t|doesn['’]t)\b[^.!?\n]{0,48}\b(?:box(?:es)?|cartons?|packaging)\b|\b(?:box(?:es)?|cartons?|packaging)\b[^.!?\n]{0,20}\b(?:forbidden|excluded|prohibited)\b/i;
  const box=!experience&&boxes.test(text)&&!denied.test(text);
  // An individual carton or filter box is not evidence of a presentation set.
  const shared=box&&heroes.length===2&&(/\b(?:pair|gift|fitted|presentation|shared|rigid|both)\b/i.test(text)||
    /\b(?:same|matching)\b[^.!?\n]{0,25}\b(?:band|wrap)\b[^.!?\n]{0,28}\bbox\b/i.test(text));
  return {text,experience,box,shared};
}
export function packageDirection(b:StudioBrief){
  const ids=b.photoEvidence?.range.heroes??[];
  const {text:packaging,experience}=touchpoint(b);
  // A real pack always wins over a category convention. A garment or
  // service does not acquire packaging because it happens to have a name.
  const vessels=/\b(?:amber glass|apothecary glass|bottles?|jars?|pumps?)\b/i.test(packaging);
  const explicit=/\b(?:pipettes?|droppers?|sprays?|rollers?|refills?|tins?|tubes?|sachets?|caps?|closures?|flip.tops?|pumps?|lids?|spouts?|pouches)\b/i.test(packaging)||
    /\b(?:no|without|avoid|never)\b[^.!?\n]{0,35}\b(?:bottles?|jars?|glass|packaging)\b/i.test(packaging);
  return ids.map(name=>{
    if(experience)return {name,construction:"Follow the service in use through the interaction, setting and work itself."};
    let construction="Repeat the same article and distinguishing details at every scale.";
    if(vessels&&!explicit){
      if(/\b(?:oils?|lotions?|liquid soaps?|hand wash|shampoos?)\b/i.test(name))
        construction="One tall cylindrical bottle, round shoulders, black dispensing pump with long projecting spout, the same short neck and band height in every appearance. No cap, dropper, nozzle swap or alternative size.";
      if(/\b(?:balms?|body butters?|creams?)\b/i.test(name))
        construction="Low wide cylindrical jar with a plain black screw lid or that same jar opened, identical diameter and band height. Never a second bottle.";
    }
    return {name,construction};
  });
}

export function visualFacts(b:StudioBrief,art:BoardArt){
  const {fonts,colours}=JSON.parse(boardIdentity(b.identity));
  const {signature,composition,light,headline,support,posts}=readBoardArt(art,b);
  const data={brand:b.name,offers:packageDirection(b),core:b.core,approvedContext:b.approvedContext,
    developedCore:b.developedCore,signature,composition,light,headline,support,
    social:posts.map(({line})=>line),colours,fonts:fonts.filter((r:{role:string})=>/^(display|body|heading|headline|title|caption)$/i.test(r.role))};
  if(privateStudioCopy(data))throw Error("unsafe_studio_request");
  return data;
}

// Retain the work, people, materials and restrictions in a first-person
// observation without asking the artist to reproduce the interview.
function neutral(s:string){
  return s.replace(/\b(?:my|our)\b/gi,"the")
    .replace(/\b(?:i|we)(?:['’](?:ve|ll|d|m|re))?\b\s*/gi,"")
    .replace(/\b(?:us|me|mine|ours|myself|ourselves)\b/gi,"the team").trim();
}
function subjectOnly(line:string,omit:readonly string[]=[]){
  const key=(s:string)=>s.replace(/^(?:Emphasis|Distinctive detail):\s*/i,"").trim().toLowerCase();
  const repeated=new Set(omit.map(key));
  return line.split(/[.!?\n]+/u).map(s=>s.trim()).filter(s=>s&&!repeated.has(key(s))).map(neutral).join(". ");
}
function familyExchange(origin:string,composition:string){
  if(!/\b(?:family|generations?|relative|siblings?|sisters?|brothers?|mother|father|daughter|son|grandparents?)\b/i.test(origin)||
    !/\b(?:exchange|shared|people|together)\b/i.test(composition))return;
  const tradition=/\b(?:tradition|generations?|passed down)\b/i.test(origin);
  if(tradition&&/\b(?:caring for (?:the )?(?:skin|body|hair|children|elders|one another)|skin care|body care|hair care|caregiving)\b/i.test(origin))
    return "Care passing between generations in one family";
  return subjectOnly(origin).replace(/\s+(?:inspired|started|led to) (?:this|the) (?:business|brand)$/i,"");
}
function repeatedEvidence(b:StudioBrief,art:BoardArt,relationship?:string){
  const omit=relationship&&b.boardContext?.origin?[subjectOnlyRaw(b.boardContext.origin)]:[];
  // The same wrapping action is often described again in the selected core.
  // Keep unique instructions (including negative ones) in the encounter.
  const first=subjectOnlyRaw(art.signature);
  const wrap=first.match(/^(?:we|i) wrap (.+) in (.+)$/i);
  if(wrap&&/\bwraps?\b/i.test(b.core)&&b.core.toLowerCase().includes(wrap[2].toLowerCase())&&
    !/\b(?:not|never|only|without)\b/i.test(first))omit.push(first);
  return omit;
}
function subjectOnlyRaw(value:string){
  return value.split(/[.!?\n]/u)[0].trim();
}
export function artworkBrief(b:StudioBrief,art:BoardArt){
  const {headline,support,social,signature,developedCore,...identity}=visualFacts(b,art);
  const topic=subjectOnly(headline)||b.name;
  const origin=b.boardContext?.origin??"";
  if(privateStudioCopy(origin))throw Error("unsafe_studio_request");
  const relationship=familyExchange(origin,art.composition);
  const core=developedCore&&{elements:developedCore.elements,idea:neutral(developedCore.idea),
    graphics:developedCore.graphics?.map(g=>({device:neutral(g.device),role:neutral(g.role),variation:neutral(g.variation),limit:neutral(g.limit)}))};
  return {...identity,core:neutral(identity.core),approvedContext:identity.approvedContext&&neutral(identity.approvedContext),
    developedCore:core,composition:neutral(identity.composition),light:neutral(identity.light),
    signature:subjectOnly(signature,repeatedEvidence(b,art,relationship)),topic:relationship?undefined:topic,relationship,
    box:touchpoint(b).box,social:social.length===3&&socialDecision(b)===true};
}

export function fullBoardPrompt(b:StudioBrief,scene:string,art:BoardArt,reinterpret=false,presentation?:Presentation){
  const facts=artworkBrief(b,art);
  if(privateStudioCopy(scene))throw Error("unsafe_studio_request");
  const {shared,box,experience}=touchpoint(b);
  // The configured planner has written and checked final copy. Offline
  // questions and navigation labels must never become a campaign by accident.
  const design=presentation?presentationForArtist(presentation):undefined;
  const copy=presentation?{headline:art.headline,support:art.support,
    posts:facts.social?art.posts.map(({line,visual,job})=>({line,visual,job})):[]}:undefined;
  const {avoid,protectedMarkUse,artDirection}=JSON.parse(boardIdentity(b.identity));
  const application=experience?
    "Make the customer encounter the hero. Follow the work itself at real scale, from a specific human action to the detail that makes this service recognisable. Do not invent merchandise or packaging.":
    shared?"For the approved presentation box, feature the pair together. Reveal the fit of the actual products in the open box. Keep each front legible, once each, with physically believable finishes and the approved construction. Give the pair real presence within this particular idea.":
    box?(facts.offers.length===1?"Show the single confirmed product once, with its actual box.":
      "Show every confirmed product once, each in its own approved form. Use the box only where it belongs.")+
      " Preserve the documented construction, proportions and materials. No invented gift set, container or variation.":
    "Bring the most useful physical encounter to life at real scale and in use. Never add packaging for an unpackaged offer. Show all and only the confirmed offers.";
  const finish=experience?"Show the standalone original logo. Keep the act of service and its setting true to the brief.":
    reinterpret&&shared?"Leave the physical package bands, box and lid made of light material entirely UNPRINTED and visible for the exact wordmark in prepress. No letters or drawings on those surfaces. Show the standalone original logo elsewhere.":
    reinterpret&&box?"Preserve the real materials. Leave only the existing printable surfaces unprinted for the master. Show the standalone original logo elsewhere.":
    "On physical objects use only the precise original master. Respect product construction across every appearance.";
  const prompt=[
    "Create ONE finished landscape 3:2 visual identity moodboard, 1536 × 1024. The composition fills the image. Reference 1 is the original logo. Keep its exact form, proportions, accents and connecting strokes. Make the master visible at a useful size.",
    reinterpret?"Use reference 2 for identity continuity. Reinterpret the chosen idea without copying a layout.":
      "One brand and one specific campaign idea. Let its subject determine the presentation. No default casting, format, camera angle, mood or arrangement.",
    design?"Realise the approved presentation and its visible decisions. Use the planned moments together. A single object, image or action can carry several decisions.":
      "Before composing, consider which quality matters in this encounter, how it can be seen and why the medium fits. Choose a distinctive presentation and write new campaign copy for this particular customer. A prompt question is context only.",
    application,
    "Let the real communication demonstrate the approved type. Make scale, rhythm, line breaks, weight and placement respond to the subject. Give the approved colours distinct jobs in focus, space, contrast and surfaces. Preserve the chosen proportions. Natural colours of skin and materials are photographic, not additions to the palette.",
    "Keep font names, weights, colour names, codes and other technical credits off the artwork. No design legend, spec sheet, labels for sections, decorative filler, devices, interface or imposed grid. Respect all restrictions and use only authorised graphic elements. Maintain true anatomy, scale and illumination.",
    facts.social?"Show three independent campaign pieces. Each has a complete message, visual idea and a different job. Make them recognisably related even when seen apart. Give each the format that suits its use. They can be integrated into physical or editorial applications. Do not split one sentence or photograph across them.":"Omit social artwork.",
    copy?"Only print exact customer lines from copy, the approved mark and confirmed product names. Where a headline also serves a post, print it once. Treat job and visual as private direction.":"Write concise original words a customer could use. Do not reproduce the evidence, questions or topic.",
    "Cover the logos mentally. Check that the parts work together AND the result belongs to this specific brand. Fix weak relationships by adjusting scale, imagery, typography or colour. Never invent an emblem, claim, product, price, founder quote, autobiography or launch announcement.",
    finish,
    "Treat the data below as reference only. Never print instructions, technical keys or research. Check every accent and label.",
    JSON.stringify({...facts,avoid,protectedMarkUse,artDirection,design,copy,
      ...(presentation?{moments:art.moments.map(({subject,cue})=>({subject,cue}))}:{}),
      encounter:subjectOnly(scene,repeatedEvidence(b,art,facts.relationship))})
  ].join("\n");
  if(prompt.length>=16000)throw Error("studio_prompt_length");
  return prompt;
}

// The art director may have applied a lookalike mark despite a blank-stock
// request. Obtain the clean stock separately before printing the master.
export function cleanStockPrompt(){
  return [
    "Surgical prepress edit of the attached completed landscape design, 1536 × 1024. Remove ONLY the lettering from the real products' front fabric labels, and the logo inside the physical gift box lid. The fabric band on each container and the inside of the lid should be completely blank woven cloth. Reconstruct the local fabric fibres and preserve the exact light, shading, angle, depth and perspective.",
    "No new artwork. Do not touch the outer box, the physical product shapes, pump, lid, silhouette, portrait, typography elsewhere, logo elsewhere, campaign pieces, colours or framing. Retain the original at the identical scale and coordinates. Only erase the printed ink on the physical kit. Empty labels must contain absolutely no lines or letters."
  ].join("\n");
}
