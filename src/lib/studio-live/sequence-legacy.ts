// Only approved text is eligible for display. The founder's narrative stays
// local. A benchmark can determine a cut or a composition, never the wording.
import type {StudioExportInput} from "./studio-export";

type Source=Pick<StudioExportInput,"name"|"story"|"core"|"board"|"applications"|"media"|"fonts"|"colours">;
export function families(fonts:Source["fonts"]){
  return [...new Set(fonts.map(f=>f.family))].map(family=>({
    family,roles:fonts.filter(f=>f.family===family).map(f=>f.role)
  }));
}
export function caseLength(x:{story:string;core:string;fonts:Source["fonts"];colours:Source["colours"];visuals:unknown[]},
  passages:(s:string)=>string[]){
  // Cover, introduction, wordmark, colour, type, core, three uses, closing.
  return 6+passages(x.story).length+passages(x.core).length+Math.ceil(x.colours.length/6)+
    Math.ceil(families(x.fonts).length/4)+(x.visuals.length-5);
}

const compact=(s:string)=>s.replace(/\s+/gu," ").trim();
const sentences=(s:string)=>compact(s).split(/(?<=[.?!])\s+(?=[\p{Lu}\p{Lt}])/u);
export function directCase(input:Source){
  const {media,core,board,story}=input;
  const opening=story.split(/\n\s*\n/u)[0];
  const memories=sentences(opening);
  // Pull a complete first-person memory forward. Never convert generated
  // design rationale into a quotation or rephrase a founder's words.
  const quote=memories.filter(s=>/\b(I|my|we|our)\b/i.test(s)&&s.length>=22&&s.length<=144)
    .sort((a,b)=>b.length-a.length)[0];
  const detail=sentences(core)[0];
  const surface=compact(core+" "+board.story+" "+media[1].purpose).toLowerCase();
  const graphic=/\b(?:stripe|stripes|arc|arcs|parallel|checker|graphic|grid|curve|rhythm|repeat|wave|waves|pattern|linework|letterforms?)\b/.test(surface);
  const material=/\b(?:linen|cotton|cloth|fiber|fibre|weave|flax|wood|fabric|metal|texture|grain|silk|glass|leather|thread)\b/.test(surface);
  const print=graphic&&(!material||/\b(?:stripe|curve|checker|linework|pattern)\b/i.test(core));
  const subject=board.title.trim();
  const display=subject.length<=55?subject:input.name;
  const note=sentences(board.story).find(x=>x.length<=132)??display;
  // Printed systems benefit from seeing the mark in isolation first. A
  // material-led system starts with the physical detail adjacent to the ink.
  const sequence=print?["wordmark","type","colour"]:["wordmark","colour","type"];
  const captions=media.slice(2,5).map((_,i)=>input.applications[i].purpose);
  const roles=print?["headline","side","foot"]:["side","foot","headline"];
  return {print,sequence,quote,display,note,captions,roles,detail:detail.length<=140?detail:media[1].purpose};
}
