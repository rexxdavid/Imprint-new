// Keep the private board, camera notes and critique out of customer copy.
// Only these bounded design choices can be stored alongside the manuscript.
import type {StudioExportInput} from "./studio-export";
import {assertPublicCopy} from "./publication";
import type {PublicationCopyLocation,PublicationCopyContext} from "./publication-copy";
import {publicationLayoutSchema,publicationLayoutBrief,readPublicationLayout,type PublicationLayout} from "./publication-plan";
const roles=["brief","mark","colour","type","core","use","experience","idea","variation"] as const;
const edges=["left","right","top","bottom"] as const;
const tones=["paper","ink","brand","carry"] as const;
const echoes=["none","detail","gesture"] as const;
export type Composition={
  edge:typeof edges[number];emphasis:number;focusX:number;focusY:number;
  tone:typeof tones[number];echo:typeof echoes[number]
};
export type Essay={kind:typeof roles[number];index:number;title:string;body:string;details:string[];composition?:Composition};
// A photo editor can mark details only after the real exposures exist.
export type DetailWindow={slot:"colour"|"core"|"use";index:number;x:number;y:number;zoom:number};
export type ArtNotes={subject:string;specimen:string[];lenses:{x:number;y:number;span:number}[];
  // Relative heights of a graphic gesture, sampled from left to right.
  contour:number[];windows?:DetailWindow[];opening?:Composition;closing?:Composition};
export type DesignNotes={version:1|2;headline:string;close:string;essays:Essay[];art?:ArtNotes;layout?:PublicationLayout};
const strict=(properties:Record<string,unknown>)=>({type:"object",properties,required:Object.keys(properties),additionalProperties:false});
const line=(maxLength:number)=>({type:"string",maxLength});
const list=(items:unknown,maxItems:number)=>({type:"array",items,maxItems});
const pc={type:"integer",minimum:0,maximum:100};
export const compositionSchema=strict({
  edge:{type:"string",enum:edges},emphasis:pc,focusX:pc,focusY:pc,
  tone:{type:"string",enum:tones},echo:{type:"string",enum:echoes}
});
export const compositionBrief=[
  "Compose each page from the chosen moodboard image. Compare its hierarchy, light, materials and framing. Plan the cut from its neighbour and the first thing a reader should notice. Preserve intentional repetition. Avoid a cycle of alternating panels.",
  "Place the main words at edge. Emphasis is the prominence of the words from 0 (quiet caption) to 100 (hero line). FocusX and focusY locate the significant detail, in integer percentages from the top left. Preserve the complete primary artwork.",
  "Tone sets the ground. Choose paper, ink, a brand colour, or carry the previous ground through the turn. Echo none leaves the surface clean, detail brings a real material or action closer, gesture repeats only an approved graphic contour. Choose none for a purely photographic or typographic treatment without a detail. Never infer ornament from the logo alone."
].join(" ");
export function readComposition(value:unknown):Composition{
  ok(exact(value,compositionSchema.required));
  const {edge,tone,echo}=value;
  ok(edges.some(x=>x===edge)&&tones.some(x=>x===tone)&&echoes.some(x=>x===echo));
  return {edge:edge as Composition["edge"],emphasis:pcValue(value.emphasis),
    focusX:pcValue(value.focusX),focusY:pcValue(value.focusY),
    tone:tone as Composition["tone"],echo:echo as Composition["echo"]};
}
export const legacyDesignSchema=strict({version:{type:"integer",enum:[1]},headline:line(65),close:line(100),
  essays:list(strict({kind:{type:"string",enum:roles},index:{type:"integer",minimum:-1,maximum:2},title:line(60),
    body:line(350),details:list(line(155),3),composition:compositionSchema}),14),
  art:strict({subject:line(46),specimen:{...list(line(60),3),minItems:2},opening:compositionSchema,closing:compositionSchema,
    lenses:list(strict({x:pc,y:pc,span:{...pc,minimum:5}}),3),contour:list(pc,9)})});
export const designSchema=strict({version:{type:"integer",enum:[2]},headline:line(65),close:line(100),
  essays:list(strict({kind:{type:"string",enum:roles},index:{type:"integer",minimum:-1,maximum:2},title:line(60),
    body:line(350),details:list(line(155),3)}),14),
  art:strict({subject:line(46),specimen:{...list(line(60),3),minItems:2},
    lenses:{type:"array",items:strict({x:pc,y:pc,span:{...pc,minimum:5}}),maxItems:0},
    contour:{type:"array",items:pc,maxItems:0}}),layout:publicationLayoutSchema});
export const designBrief=[
  "Inside design write an original, client-facing design case study. Its subject is how this particular identity works. The interview, launch announcement, guideline manual, search and production log are separate documents.",
  publicationLayoutBrief,
  "Use version 2. Direct layout.pages individually. Keep art.lenses and art.contour empty: approved graphics are shown through their existing artwork, never invented from a contour estimate. Resolve the opening in the final page. Let the two specimen lines do different jobs, as they would in a real application.",
  "Consider different treatments of the central idea before choosing. Use the actual supplied name, visible letterforms, approved designEvidence when available, typography and colour roles. Inspect the pixels. Explain a decision, the constraint behind it and where the audience sees the result. Never invent a name origin, sketch, type derivation, physical finish, claims, awards or customer results.",
  "Write essays in the strongest reading order for this brand. Give each a distinct short title and one or two precise sentences in a studio voice. No launch or expansion plans, slogans about timelessness, founder quotations, production instructions, comparisons to reference brands, placeholder captions or generic headings. Set headline and close as a pair that only this identity could own.",
  "Include one brief about the business and human need, mark about how the master is made, colour about the exact palette and its use, type about actual families in use, core about a recognisable graphic behaviour. Include exactly one use per original application index with an observation that can be checked against that example. Other indices must be -1. Optional idea, variation and experience must earn their space. Give one or two details per subject when useful, in order. For type, write one per family in display then body order. No price, URLs, research or private copy.",
  "Art.subject names the offer in a few words. Art.specimen contains a display line and a short practical line from the approved brand vocabulary. Never draw a replacement logo.",
  "Prices in the supplied brief inform positioning only. Never put a price or currency amount in any case-study headline, paragraph, caption, detail, specimen, closing line or text layer. Express the value without displaying the amount."
].join(" ");
function ok(condition:unknown):asserts condition{if(!condition)throw Error("invalid_design_notes");}
const exact=(value:unknown,keys:string[]):value is Record<string,unknown>=>!!value&&typeof value==="object"&&
  !Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
// The planner has shorter field targets. A revised manuscript and its
// correction history must carry the same complete wording through reprints.
export const manuscriptFieldLimit=500;
function copy(t:unknown,lineBreaks=false,location?:PublicationCopyLocation,context:PublicationCopyContext={}){
  if(typeof t==="string")assertPublicCopy(t,location,context);
  ok(typeof t==="string"&&t.trim().length>0&&t.length<=manuscriptFieldLimit);
  // A V2 text layer owns its line breaks. Preserve LF while applying the
  // same control-character and public-copy checks to everything else.
  const checked=lineBreaks?t.replace(/\n/g," "):t;
  ok(!/[\p{Cc}\p{Cf}]|https?:|www\.|[#][a-f\d]{6}/iu.test(checked));
  ok(!/\b(?:launch(?:ed|es|ing)?\s+(?:in|at|on|from|across)|future reach|stockists?|expan(?:d|ding|sion)\s+(?:to|in|into)|we (?:will|plan|intend) to|our next market|as an ai|AI[- ]generated|award[- ]winning)\b/iu.test(t));
  return t.trim();
}
function pcValue(x:unknown){
  ok(Number.isInteger(x)&&typeof x==="number"&&x>=0&&x<=100);
  return x;
}
export function readManuscript(v:unknown,applications:number[],context:PublicationCopyContext={}):DesignNotes{
  context={...context,purpose:"case-study"};
  const modern=!!v&&typeof v==="object"&&"version" in v&&v.version===2;
  ok(exact(v,["version","headline","close","essays",...(v&&typeof v==="object"&&"art" in v?["art"]:[]),...(modern?["layout"]:[])])&&(v.version===1||modern));
  const layout=modern?readPublicationLayout(v.layout):undefined;
  const publicCopy=(value:unknown,source:string)=>{
    const page=layout?.pages.findIndex(p=>p.nodes.some(n=>n.type==="text"&&n.source===source))??-1;
    const layer=page>=0?layout!.pages[page].nodes.findIndex(n=>n.type==="text"&&n.source===source):-1;
    return copy(value,modern,{source,...(page>=0?{pageId:`page-${String(page+1).padStart(2,"0")}`,layerId:`layer-${layer+1}`}:{})},context);
  };
  const headline=publicCopy(v.headline,"headline"),close=publicCopy(v.close,"close");
  ok(Array.isArray(v.essays)&&v.essays.length<=14);
  const required=new Set(["brief","mark","type","colour","core",...applications.map(i=>"use"+i)]);
  const seen=new Set<string>();
  // Pre-direction archives omit every composition. Reject partially lost
  // instructions instead of silently reverting one spread to the old layout.
  const directed=!modern&&!!v.art&&typeof v.art==="object"&&("opening" in v.art||"closing" in v.art);
  const essays=v.essays.map((item,i):Essay=>{
    ok(exact(item,["kind","title","body","details","index",...(directed?["composition"]:[])])&&roles.some(k=>k===item.kind));
    const kind=item.kind as Essay["kind"],index=item.index;
    ok(typeof index==="number"&&Number.isInteger(index)&&(kind==="use"?applications.includes(index):index===-1));
    const key=kind==="use"?kind+index:kind;
    ok(!seen.has(key)||kind==="variation");
    required.delete(key);seen.add(key);
    ok(Array.isArray(item.details)&&item.details.length<=3);
    return {kind,index,title:publicCopy(item.title,`essay-${i}-title`),body:publicCopy(item.body,`essay-${i}-body`),details:item.details.map((s,j)=>publicCopy(s,`essay-${i}-detail-${j}`)),
      ...(directed?{composition:readComposition(item.composition)}:{})};
  });
  ok(!required.size&&new Set(essays.map(e=>e.title.toLowerCase())).size===essays.length);
  const result:DesignNotes={version:modern?2:1,headline,close,essays};
  if(layout)result.layout=layout;
  if("art" in v){
    const a=v.art;
    const framed=!!a&&typeof a==="object"&&"windows" in a;
    ok(exact(a,["subject","specimen","lenses","contour",...(framed?["windows"]:[]),...(directed?["opening","closing"]:[])])&&Array.isArray(a.specimen)&&a.specimen.length>0&&
       a.specimen.length<=3&&Array.isArray(a.lenses)&&a.lenses.length<=essays.find(e=>e.kind==="mark")!.details.length&&
       Array.isArray(a.contour)&&(!a.contour.length||a.contour.length>=4&&a.contour.length<=9));
    if(modern)ok(!a.lenses.length&&!a.contour.length&&!framed);
    result.art={subject:publicCopy(a.subject,"subject"),specimen:a.specimen.map((s,i)=>publicCopy(s,`specimen-${i}`)),
      lenses:a.lenses.map(r=>{
        ok(exact(r,["x","y","span"]));
        const span=pcValue(r.span);ok(span>=5);
        return {x:pcValue(r.x),y:pcValue(r.y),span};
      }),contour:a.contour.map(pcValue)};
    if(directed){
      result.art.opening=readComposition(a.opening);
      result.art.closing=readComposition(a.closing);
      ok(new Set(result.art.specimen.map(s=>s.normalize("NFC").toLowerCase())).size>=2);
      if(!result.art.contour.length)ok([result.art.opening,result.art.closing,...essays.map(e=>e.composition)]
        .every(c=>c?.echo!=="gesture"));
    }
    if(framed){
      ok(Array.isArray(a.windows)&&a.windows.length<=6);
      const slots=new Set<string>();
      result.art.windows=a.windows.map((r):DetailWindow=>{
        ok(exact(r,["slot","index","x","y","zoom"]));
        const {slot,zoom}=r,index=pcValue(r.index);
        ok((slot==="colour"||slot==="core"||slot==="use")&&index<5&&
           (slot!=="use"||index>=2)&&typeof zoom==="number"&&Number.isInteger(zoom)&&zoom>=100&&zoom<=700);
        const key=slot==="colour"?slot:slot+index;
        ok(!slots.has(key));slots.add(key);
        return {slot,index,x:pcValue(r.x),y:pcValue(r.y),zoom};
      });
      ok(result.art.windows.filter(w=>w.slot==="core").length<=2);
    }
  }
  return result;
}
export function readDesignNotes(value:unknown,input:StudioExportInput){
  const apps=input.applications.map((a,i)=>a.layout??i);
  ok((input.publication===2||input.publication===3)&&new Set(apps).size===apps.length);
  const notes=readManuscript(value,apps,{brandName:input.name,brief:input.story});
  ok(input.publication===3?notes.version===2:notes.version===1);
  if(notes.art?.opening&&input.guideRules&&!input.guideRules.graphics.length)ok(!notes.art.contour.length);
  for(const w of notes.art?.windows??[])ok(input.casePhotos&&w.index<input.media.length);
  return notes;
}
