// The writer supplies design decisions in reading order. These are independent
// of the interview, internal board and camera descriptions, and page geometry.
import type {StudioExportInput} from "./studio-export";
import {deliveryCopyIssue} from "./publication";
const roles=["brief","mark","colour","type","core","use","experience","idea","variation"] as const;
export type Essay={kind:typeof roles[number];index:number;title:string;body:string;details:string[]};
// A photo editor can mark details only after the real exposures exist.
export type DetailWindow={slot:"colour"|"core"|"use";index:number;x:number;y:number;zoom:number};
export type ArtNotes={subject:string;specimen:string[];lenses:{x:number;y:number;span:number}[];
  // Relative heights of a graphic gesture, sampled from left to right.
  contour:number[];windows?:DetailWindow[]};
export type DesignNotes={version:1;headline:string;close:string;essays:Essay[];art?:ArtNotes};
const strict=(properties:Record<string,unknown>)=>({type:"object",properties,required:Object.keys(properties),additionalProperties:false});
const line=(maxLength:number)=>({type:"string",maxLength});
const list=(items:unknown,maxItems:number)=>({type:"array",items,maxItems});
const pc={type:"integer",minimum:0,maximum:100};
export const designSchema=strict({version:{type:"integer",enum:[1]},headline:line(65),close:line(100),
  essays:list(strict({kind:{type:"string",enum:roles},index:{type:"integer",minimum:-1,maximum:2},title:line(60),
    body:line(350),details:list(line(155),3)}),14),
  art:strict({subject:line(46),specimen:list(line(60),3),
    lenses:list(strict({x:pc,y:pc,span:{...pc,minimum:5}}),3),contour:list(pc,9)})});
export const designBrief=[
  "Inside design write an original, client-facing design case study. Its subject is how this particular identity works. The interview, launch announcement, guideline manual, search and production log are separate documents.",
  "Consider different treatments of the central idea before choosing. Use the actual supplied name, visible letterforms, approved designEvidence when available, typography and colour roles. Inspect the pixels. Explain a decision, the constraint behind it and where the audience sees the result. Never invent a name origin, sketch, type derivation, physical finish, claims, awards or customer results.",
  "Write essays in the strongest reading order for this brand. Give each a distinct short title and one or two precise sentences in a studio voice. No launch or expansion plans, slogans about timelessness, founder quotations, production instructions, comparisons to reference brands, placeholder captions or generic headings. Set headline and close as a pair that only this identity could own.",
  "Include one brief about the business and human need, mark about how the master is made, colour about the exact palette and its use, type about actual families in use, core about a recognisable graphic behaviour. Include exactly one use per original application index with an observation that can be checked against that example. Other indices must be -1. Optional idea, variation and experience must earn their space. Give one or two details per subject when useful, in order. For type, write one per family in display then body order. No price, URLs, research or private copy.",
  "Art.subject names the offer in a few words. Art.specimen contains a display line and a short practical line from the approved brand vocabulary. For mark details, supply lens centres x,y as percentages of the tightly trimmed complete master, and span as percentage of master width. One lens per detail in reading order, or no lenses if not justified. For a confirmed repeating line or edge only, describe it as 4 to 9 evenly spaced relative heights (0 top, 100 bottom) in contour. Otherwise return []. Never draw a replacement logo."
].join(" ");
function ok(condition:unknown):asserts condition{if(!condition)throw Error("invalid_design_notes");}
const exact=(value:unknown,keys:string[]):value is Record<string,unknown>=>!!value&&typeof value==="object"&&
  !Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
function copy(t:unknown,n:number){
  ok(typeof t==="string"&&t.trim().length>0&&t.length<=n&&!/[\p{Cc}\p{Cf}<>]|https?:|www\.|[#][a-f\d]{6}/iu.test(t)&&!deliveryCopyIssue(t));
  ok(!/\b(?:launch(?:ed|es|ing)?\s+(?:in|at|on|from|across)|future reach|stockists?|expan(?:d|ding|sion)\s+(?:to|in|into)|we (?:will|plan|intend) to|our next market|the approved|the selected|as an ai|moodboard|prompt|our benchmark|AI[- ]generated|rejected|retry|proofing|mock[- ]?up|award[- ]winning|logo option|brand reveal|page \d+|colour palette \d+)\b|^(?:add|show|draw|insert|generate|enlarge|replace|render|place|position|remove|increase|decrease|avoid|ensure|depict|preserve)\s/iu.test(t));
  return t.trim();
}
function pcValue(x:unknown){
  ok(Number.isInteger(x)&&typeof x==="number"&&x>=0&&x<=100);
  return x;
}
export function readManuscript(v:unknown,applications:number[]):DesignNotes{
  ok(exact(v,["version","headline","close","essays",...(v&&typeof v==="object"&&"art" in v?["art"]:[])])&&v.version===1);
  const headline=copy(v.headline,65),close=copy(v.close,100);
  ok(Array.isArray(v.essays)&&v.essays.length<=14);
  const required=new Set(["brief","mark","type","colour","core",...applications.map(i=>"use"+i)]);
  const seen=new Set<string>();
  const essays=v.essays.map((item):Essay=>{
    ok(exact(item,["kind","title","body","details","index"])&&roles.some(k=>k===item.kind));
    const kind=item.kind as Essay["kind"],index=item.index;
    ok(typeof index==="number"&&Number.isInteger(index)&&(kind==="use"?applications.includes(index):index===-1));
    const key=kind==="use"?kind+index:kind;
    ok(!seen.has(key)||kind==="variation");
    required.delete(key);seen.add(key);
    ok(Array.isArray(item.details)&&item.details.length<=3);
    return {kind,index,title:copy(item.title,60),body:copy(item.body,350),details:item.details.map(s=>copy(s,155))};
  });
  ok(!required.size&&new Set(essays.map(e=>e.title.toLowerCase())).size===essays.length);
  const result:DesignNotes={version:1,headline,close,essays};
  if("art" in v){
    const a=v.art;
    const framed=!!a&&typeof a==="object"&&"windows" in a;
    ok(exact(a,["subject","specimen","lenses","contour",...(framed?["windows"]:[])])&&Array.isArray(a.specimen)&&a.specimen.length>0&&
       a.specimen.length<=3&&Array.isArray(a.lenses)&&a.lenses.length<=essays.find(e=>e.kind==="mark")!.details.length&&
       Array.isArray(a.contour)&&(!a.contour.length||a.contour.length>=4&&a.contour.length<=9));
    result.art={subject:copy(a.subject,46),specimen:a.specimen.map(s=>copy(s,60)),
      lenses:a.lenses.map(r=>{
        ok(exact(r,["x","y","span"]));
        const span=pcValue(r.span);ok(span>=5);
        return {x:pcValue(r.x),y:pcValue(r.y),span};
      }),contour:a.contour.map(pcValue)};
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
  ok(input.publication===2&&new Set(apps).size===apps.length);
  const notes=readManuscript(value,apps);
  for(const w of notes.art?.windows??[])ok(input.casePhotos&&w.index<input.media.length);
  return notes;
}
