// Server only. Only the separately validated design manuscript goes to print.
import {designSchema,readManuscript,type DesignNotes} from "./case-notes";
import {privateStudioCopy} from "./publication";
import type {PublicationCopyContext} from "./publication-copy";

type Beat={
  asset:"application"|"visual";index:number;source:number;
  job:string;change:string;transition:string;core:boolean;
  anchor:number;focusX:number;focusY:number;weight:number;contrast:number;
};
export type CaseStoryboard={
  design?:DesignNotes;
  alternative?:string;
  premise:string;recognition:string;ending:string;socialDecision:string;
  experience:number;phase:"before"|"during"|"after";
  pace:number;intimacy:number;beats:Beat[];
};
const paragraph={type:"string",maxLength:280};
const index={type:"integer",minimum:0};
const scale={...index,maximum:100};
const strict=(properties:Record<string,object>)=>({
  type:"object",additionalProperties:false,required:Object.keys(properties),properties
});
export const storyboardSchema=strict({
  design:designSchema,alternative:paragraph,
  premise:paragraph,recognition:paragraph,ending:paragraph,socialDecision:paragraph,
  experience:index,phase:{type:"string",enum:["before","during","after"]},
  pace:scale,intimacy:scale,beats:{type:"array",items:strict({
    asset:{type:"string",enum:["application","visual"]},index,source:index,
    job:paragraph,change:paragraph,transition:paragraph,core:{type:"boolean"},
    anchor:scale,focusX:scale,focusY:scale,weight:scale,contrast:scale
  })}
});
export const storyboardBrief=[
  "Describe another credible editorial route in alternative and give the concrete reason for the one chosen. Do not send that comparison to the customer.",
  "Before deciding on any photographs, prepare a private storyboard. Read the approved material and research. Decide which customer moment, unmet need and differentiating idea the work can actually prove. State this in premise.",
  "In recognition, describe what makes the applications a family with the logo covered. State how the ending resolves the opening. Give socialDecision a concrete reason to show or omit genuine approved social work. Choose its presentation and number of examples from the approved work and its purpose; no mandatory profile, triptych or equal cards. Never invent a device, campaign, price, quote or artwork.",
  "Plan beats for assets, not pages. Each beat names the business job, specifies in change how one cited source changes this composition, and describes the cut, copy hierarchy and scale in transition. Omit optional visuals with no distinct job. Avoid a page quota, explanatory labels, repeated product shots and preview grids.",
  "Give one application beat for each original approved application index, even when photographed. Use source as a zero-based index into sources. Use at least two sources across the applications. Flag core when the asset visibly demonstrates a specific approved core element.",
  "For experience, choose the original application index that best demonstrates an everyday customer benefit of a confirmed offer. Choose phase for the human portrait before, during or after that experience. A close gesture will show the moment of use. Do not cast the founder.",
  "All scales are integers from 0 to 100. Set pace from contemplative to urgent and intimacy from object-led to people-led. For each beat choose anchor for preferred position from opening to ending, weight for visual prominence, contrast for quiet to dramatic, and focusX and focusY as the intended focal point from the top left. Never crop an application.",
  "Keep each note under 280 characters. No URLs or private information. The narrative, source titles and notes stay separate from the artwork."
].join(" ");

function check(value:unknown):asserts value {
  if(!value)throw Error("invalid_case_storyboard");
}
const row=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
function note(v:unknown){
  check(typeof v==="string"&&v.trim().length&&v.length<=280&&!/[\p{Cc}\p{Cf}<>]/u.test(v)&&!privateStudioCopy(v));
  return v.trim();
}
function integer(v:unknown,max:number){
  check(typeof v==="number"&&Number.isSafeInteger(v)&&v>=0&&v<=max);
  return v;
}
export function readStoryboard(value:unknown,apps:number[],visuals:number[],sourceCount:number,context:PublicationCopyContext={}):CaseStoryboard{
  check(row(value)&&Array.isArray(value.beats)&&Number.isSafeInteger(sourceCount)&&sourceCount>=2);
  const experience=integer(value.experience,apps.length-1),phase=value.phase;
  check(apps.includes(experience)&&(phase==="before"||phase==="during"||phase==="after"));
  const pending=new Set([...apps.map(i=>"application"+i),...visuals.map(i=>"visual"+i)]);
  check(value.beats.length===pending.size);
  const sources=new Set<number>(),jobs=new Set<string>();
  const beats=value.beats.map((b):Beat=>{
    check(row(b)&&(b.asset==="application"||b.asset==="visual")&&typeof b.core==="boolean");
    const index=integer(b.index,Number.MAX_SAFE_INTEGER);
    check(pending.delete(b.asset+index));
    const source=integer(b.source,sourceCount-1),job=note(b.job);
    if(b.asset==="application")sources.add(source);
    jobs.add(job.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]/gu,""));
    return {asset:b.asset,index,source,job,change:note(b.change),transition:note(b.transition),core:b.core,
      anchor:integer(b.anchor,100),focusX:integer(b.focusX,100),focusY:integer(b.focusY,100),
      weight:integer(b.weight,100),contrast:integer(b.contrast,100)};
  });
  check(sources.size>=2&&jobs.size===beats.length&&!jobs.has("")&&!pending.size);
  return {...(value.design===undefined?{}:{design:readManuscript(value.design,apps,context),alternative:note(value.alternative)}),
    experience,phase,premise:note(value.premise),recognition:note(value.recognition),ending:note(value.ending),
    socialDecision:note(value.socialDecision),pace:integer(value.pace,100),intimacy:integer(value.intimacy,100),beats};
}
