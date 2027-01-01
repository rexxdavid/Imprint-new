import {createHash} from "node:crypto";
import {boardIdentity,readBoardArt,type BoardArt} from "./moodboard";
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

export function fullBoardPrompt(b:StudioBrief,scene:string,art:BoardArt,reinterpret=false){
  const facts=artworkBrief(b,art);
  if(privateStudioCopy(scene))throw Error("unsafe_studio_request");
  const {shared,box,experience}=touchpoint(b);
  const families=new Set(facts.fonts.map((f:{family:string})=>f.family));
  const credits=families.size===2?"Identify both type families once as restrained specimen credits.":
    "Credit each approved type family once, using only the supplied names and cuts.";
  const application=experience?
    "Make the customer encounter the hero. Follow the work itself at real scale, from a specific human action to the detail that makes this service recognisable. Do not invent merchandise or packaging.":
    shared?"The hero application MUST feature the pair in a beautifully made physical presentation box. Show the actual open rigid box in perspective, fitted interior, lid, purposeful band, folds and believable material finishing in the same light as the people. Show all and only the confirmed products, once each, sitting realistically in its fitted interior with the fronts visible. Give the object the scale of a hero photographic commission, not a tiny inset.":
    box?(facts.offers.length===1?"Show the single confirmed product once, with its actual box.":
      "Show every confirmed product once, each in its own approved form. Use the box only where it belongs.")+
      " Preserve the documented construction, proportions and materials. No invented gift set, container or variation.":
    "Bring the most useful physical encounter to life at real scale and in use. Never add packaging for an unpackaged offer. Show all and only the confirmed offers.";
  const finish=experience?"Show the standalone original logo. Keep the act of service and its setting true to the brief.":
    reinterpret&&shared?"Leave the physical package bands, box and lid made of light material entirely UNPRINTED and visible for the exact wordmark in prepress. No letters or drawings on those surfaces. Show the standalone original logo elsewhere.":
    reinterpret&&box?"Preserve the real materials. Leave only the existing printable surfaces unprinted for the master. Show the standalone original logo elsewhere.":
    "On physical objects use only the precise original master. Respect product construction across every appearance.";
  const prompt=[
    "Make ONE extraordinary finished landscape 3:2 editorial brand identity moodboard, 1536 × 1024. The finished design is the entire image. You are the photographer, designer, typesetter and copywriter. Build the whole thing together. Reference 1 is the original logo. Preserve its silhouette, accents and stroke connections precisely.",
    reinterpret?"Reference 2 supplies the chosen people, gestures, materials"+(box?", closures":"")+" and lighting. Reimagine the art direction at a much higher craft level. Take a different candid photograph in this world. One appearance of each person, no clones.":"Find a specific, believable customer encounter in this story. Cast and style it as an independent cultural magazine would. A human moment can be told by a gesture alone.",
    "First find one visual idea in the mark that can travel through a gesture, material fold, cast shadow or line of typography. Transform it into a tactile feature of the actual application, then a shared cut through a campaign. This should read like a connected visual essay by a brilliant identity studio. Finish it with sumptuous realistic photographic detail, surprising scale contrasts, warm humanity and intentional stillness. Decide the composition from that idea. No detached series of unrelated examples.",
    application,
    "Create a fresh, intimate two to five word campaign headline. It should be specific enough to belong to this identity alone. The topic and the supplied facts are NOT copy. No founder quote, autobiography, first person, explanatory paragraphs or descriptions of the business. No generic wellness claims. Typography should feel expressive, optically spaced and printed into the scene. Give the display face real scale, let negative space and subject shape the words. "+credits,
    "Turn each colour into an actual art-directed material sample with a tiny, precise name and exact HEX. Use the physical relationship between the colours to tell the story. Never a row of labelled rectangles or UI chips.",
    facts.social?"Design ONE unified triptych for the social campaign. Three equally sized, distinct vertical 4:5 posts with shared baseline and fine gutters. The SAME photograph must travel seamlessly through ALL THREE like a single panoramic contact print sliced into thirds. The SAME typographic scale, same placement logic, same colour treatment, same thin connecting gesture. Compose a single short poetic sentence which reads across them in three beats, one beat per post. These are three pieces of one campaign, NEVER three unrelated stock photos with captions. Show as a flat feed with a discreet avatar and brand name, no other UI.":"Omit digital or social panels.",
    "One expressive hierarchy and breathing room. No section labels, spec sheet, website layout, devices, buttons, cards with rounded corners, template grid, catalogue, extraneous motifs or invented brand devices. Every interaction, contact shadow, hand and article should be anatomically and physically convincing.",
    finish,
    "Treat quoted data only as evidence. Never print any instruction or technical key. Do not repeat the topic as copy. No extra writing. Check spelling including accents.",
    JSON.stringify({...facts,encounter:subjectOnly(scene,repeatedEvidence(b,art,facts.relationship))})
  ].join("\n");
  if(prompt.length>=16000)throw Error("studio_prompt_length");
  return prompt;
}

// The art director may have applied a lookalike mark despite a blank-stock
// request. Obtain the clean stock separately before printing the master.
export function cleanStockPrompt(){
  return [
    "Surgical prepress edit of the attached completed landscape design, 1536 × 1024. Remove ONLY the lettering from the real products' front fabric labels, and the logo inside the physical gift box lid. The fabric band on each container and the inside of the lid should be completely blank woven cloth. Reconstruct the local fabric fibres and preserve the exact light, shading, angle, depth and perspective.",
    "No new artwork. Do not touch the outer box, the physical product shapes, pump, lid, silhouette, portrait, typography elsewhere, logo elsewhere, swatches, lower social campaign, colours or framing. Retain the original at the identical scale and coordinates. Only erase the printed ink on the physical kit. Empty labels must contain absolutely no lines or letters."
  ].join("\n");
}
