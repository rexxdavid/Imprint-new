import {lookupCatalogueFont} from "./font-catalogue";
import type {LogoBrief, SketchConcept} from "./logo-contract";

// Study previews use the open pairings in Engine 22. No identity approval or
// replacement of retained assets is implied by a preference in the sketchbook.
const options = [
  {display:"Nunito Sans",weight:800,body:"Figtree",
    cues:/\b(round(ed)?|warm|soft|friendly|curv(e|ed|es)|shoulders?|arches|playful|community)\b/i,
    reason:"Rounded headline strokes soften the opening line. Figtree keeps short descriptions clear at smaller sizes."},
  {display:"Playfair Display",weight:700,body:"Instrument Sans",
    cues:/\b(book(s|binding)?|editions?|editorial|elegant|restrained|fashion|contrast|serif|tactile|fold(ed)?)\b/i,
    reason:"Fine strokes and broad curves give titles a deliberate rhythm. The simpler text below leaves room for the lettering."},
  {display:"Libre Franklin",weight:700,body:"Source Sans 3",
    cues:/\b(geometric|straight|steps?|stepped|square|industrial|precise|bold|angular|technical|signage|blocks?)\b/i,
    reason:"Firm, compact headlines work in tight spaces. Open letterforms keep longer lines easy to scan."},
] as const;

export function typeSpecimens(brief:LogoBrief, direction:SketchConcept, feedback="") {
  const intent=[direction.construction,direction.idea].join(" ");
  const context=[brief.personality,brief.meaning,brief.use,brief.business].join(" ");
  return options.filter(pair=>[pair.display,pair.body].every((family,i)=>{
    const font=lookupCatalogueFont(family);
    return font?.availability==="catalogue_verified" && font.licence.redistribution_allowed &&
      font.weights.includes(i===0?pair.weight:400);
  })).map(({cues,...pair})=>({
    ...pair,
    score: (cues.test(feedback)?4:0)+(cues.test(intent)?2:0)+(cues.test(context)?1:0),
  })).sort((a,b)=>b.score-a.score);
}

// Brief fields are joined excerpts, clipped to fit the research request.
// Never display the clipped end as if it were a finished piece of copy.
export function typeSampleText(brief:LogoBrief, direction:SketchConcept) {
  const name=brief.name.toLocaleLowerCase();
  const passages=[brief.meaning,brief.positioning,brief.business,direction.idea].flatMap(value=>
    value.split(/\s+·\s+/).map(part=>part.trim()).filter(Boolean));
  const sentences=passages.flatMap(part=>{
    if(part.length<=180 && /[.!?。！？]["'’”)]?$/.test(part))return [part];
    if(typeof Intl.Segmenter==="undefined")return [];
    return Array.from(new Intl.Segmenter(undefined,{granularity:"sentence"}).segment(part),
      item=>item.segment.trim()).filter(item=>item.length<=180 && /[.!?。！？]["'’”)]?$/.test(item));
  });
  return sentences.find(item=>item.toLocaleLowerCase().includes(name)) ?? sentences[0] ?? brief.name;
}
