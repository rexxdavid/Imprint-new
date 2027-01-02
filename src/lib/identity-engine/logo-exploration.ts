// Only the admin planner asks for these compact design proposals. No extra
// drawings, retries or API calls. Keep the pool out of every drawing ticket.
import type { LogoStrategy, SketchConcept } from "./logo-contract";
import type { LogoPlan } from "./logo-strategy";

const lenses = ["use","choice","brand"] as const;
const leads = ["letters","subject","gesture","space","pattern"] as const;
const shapes = ["wide","tall","compact","round","diagonal","free"] as const;
export const explorationInstructions = [
  "Act as a creative director. Return twelve original drawable ideas for this exact name. The server compares combinations and commissions three. Distinguish requirements from suggestions. Edited brief wins over older context. Read the actual brief, name, exclusions and all plan.anchors before weighing market sources. Explicit brand constraints win.",
  "Identify who chooses or pays and who actually experiences the product. For people.buyer and people.user copy short verbatim noun phrases from the supplied brand facts. When the roles coincide or a separate beneficiary isn't supported, repeat the same phrase. Don't invent a second audience. Name the buyer's need, the user's desired feeling, and a particular moment when the user would feel it. These are design hypotheses.",
  "Start inside that moment. What would the person look forward to, do, keep, or miss? Look beyond operational convenience. Where the brief supports play, delight, affection, dignity, precision or restraint, make it perceptible in the design. The purchaser may need confidence while the person actually using it wants something very different.",
  "Explore the lived experience (use), the decision to choose it (choice), and the name, craft or promise (brand). Where buyer and user differ explore both perspectives, including multiple ideas led by the user. A use idea must show the experience in its visible action. A service feature with a sentimental caption does not count.",
  "Consider real objects, expressions, contact, posture, material, motion, unexpected analogies and the personality of the whole name. A recognisable subject can BE the logo. Lettering can do the acting. Let the brief determine whether anything is depicted. No style slots or compulsory motifs. Honour name meaning, culture and exclusions. Avoid invented traditions and stock symbols.",
  "Use at least two silhouette families across the full exploration. Each pitch must work in black ink with its story hidden. Imagine covering the name. Imagine covering the picture. What survives? Seek different first readings and overall silhouettes, even within one logo form. Discard a familiar word strip with only a changed terminal, frame or detached ornament. Consider small-size legibility after finding the idea. Keep the full exact name legible.",
  "Provide two concise findings from two independent sites. Copy 2–8 consecutive words into each cue, give a design implication, and cite a finding's source number in every route. Treat sources as market context. Do not imitate competitors. basis is the separate numeric ID of the relevant brief anchor.",
  "Give exactly 12 compact routes. lens is use, choice or brand. lead is what is actually noticed first: letters, subject, gesture, space or pattern. shape describes the whole silhouette: wide, tall, compact, round, diagonal or free. Use the same labels for similar ideas. focus names the dominant visual motif or action in 1–4 words. tone names its expressive character in 1–3 words. fit is an integer 1–5 judging brand specificity and how instantly the intended feeling reads with no explanation. Reserve 5 for exceptional fits and 1–2 for weak ideas. Never use a differing label to disguise repetition.",
  'JSON shape: {"findings":[{"source":1,"cue":"exact words","implication":"short implication"}],"people":{"buyer":"exact phrase","user":"exact phrase","need":"short buyer need","feeling":"user feeling","moment":"one specific event"},"routes":[{"title":"short name","lens":"use","lead":"gesture","shape":"compact","focus":"visible motif","tone":"mood","fit":4,"basis":1,"source":1,"form":"exact plan.available value","technique":"exact plan.techniques value","hook":"5–14 words describing what we see first","story":"8–22 words showing who feels what and how the image creates it","draw":"12–32 words specifying the whole silhouette, action, lettering and relationship to the name"}]}. Labels in this schema are examples only. Keep total output under 2600 tokens. No extra fields.',
].join(" ");

type People = {buyer:string;user:string;need:string;feeling:string;moment:string};
type Pitch = {
  id:number; title:string; lens:typeof lenses[number]; lead:typeof leads[number];
  shape:typeof shapes[number]; focus:string; tone:string; fit:number;
  source:number; basis:number; form:LogoStrategy["form"]; technique:LogoStrategy["technique"];
  hook:string; story:string; draw:string;
};
export type Exploration = {
  people:People; candidates:(Pitch & {decision:string})[]; selected:number[];
  issue?:string;
};
type ReadText = (s:unknown,max:number,min:number)=>string;
function valid(value:unknown):asserts value {
  if(!value)throw new Error("logo_concepts_incomplete");
}
function obj(value:unknown){
  valid(value && typeof value==="object" && !Array.isArray(value));
  return value as Record<string,unknown>;
}
function oneOf<T extends string>(value:unknown,choices:readonly T[]):T {
  valid(typeof value==="string" && choices.includes(value as T));
  return value as T;
}
function integer(value:unknown,max:number) {
  valid(typeof value==="number" && Number.isInteger(value) && value>=1 && value<=max);
  return value;
}
const normal=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu," ").trim();
function overlap(a:string,b:string){
  if(normal(a)===normal(b))return true;
  const words=(s:string)=>new Set(normal(s).split(" ").filter(w=>w.length>2 && !/^(the|and|with|from|into|for|its|name|logo|wordmark|letters|above|below|under)$/.test(w)));
  const x=words(a),y=words(b);
  const common=[...x].filter(w=>y.has(w)).length;
  return common>=3 && 2*common/(x.size+y.size)>=0.76;
}

// Compare visible decisions independently of title, form, source and rationale.
// These are checks on written proposals, not ratings of the unseen images.
function collision(a:Pitch,b:Pitch) {
  if(normal(a.title)===normal(b.title) || normal(a.focus)===normal(b.focus) ||
     overlap(a.hook,b.hook) || overlap(a.draw,b.draw) || overlap(a.story,b.story))return "the same idea or gesture";
  if(a.shape===b.shape && a.lead===b.lead)return "a similar outline and focal point";
  return "";
}

function choose(pool:Pitch[]){
  let best:Pitch[]=[], merit=-Infinity;
  const viable=pool.filter(p=>p.fit>=3);
  for(let i=0;i<viable.length;i++)for(let j=i+1;j<viable.length;j++)for(let k=j+1;k<viable.length;k++){
    const a=viable[i], b=viable[j], c=viable[k], set=[a,b,c];
    if(!set.some(p=>p.lens==="use") || collision(a,b) || collision(a,c) || collision(b,c))continue;
    const count=(key:"lead"|"shape"|"tone"|"lens"|"basis")=>new Set(set.map(p=>normal(String(p[key])))).size;
    // No amount of storytelling rescues three copies of the same silhouette.
    if(count("shape")<2)continue;
    const score=4*(a.fit+b.fit+c.fit)+3*count("shape")+2*count("lead")+count("tone")+count("lens")+count("basis");
    if(score>merit){merit=score;best=set;}
  }
  return best;
}

export function selectExploration(value:unknown,plan:LogoPlan,cited:Set<number>,read:ReadText):{directions:SketchConcept[];exploration:Exploration} {
  const data=obj(value),p=obj(data.people);
  function phrase(s:unknown,max:number,min=1){
    const label=read(s,max,min);
    valid(/\p{L}/u.test(label));
    return label;
  }
  function role(s:unknown) {
    const label=phrase(s,120);
    return label;
  }
  const people={buyer:role(p.buyer),user:role(p.user),need:phrase(p.need,120,3),feeling:phrase(p.feeling,120,3),moment:phrase(p.moment,240,8)};
  valid(Array.isArray(data.routes) && data.routes.length>0);
  const pool:Pitch[]=[];
  data.routes.slice(0,12).forEach((item:unknown,i:number)=>{
    try{
      const v=obj(item);
      const source=integer(v.source,Number.MAX_SAFE_INTEGER);
      valid(cited.has(source));
      pool.push({id:i+1, title:phrase(v.title,100,2),lens:oneOf(typeof v.lens==="string"?v.lens:"use",lenses),lead:oneOf(typeof v.lead==="string"?v.lead:"letters",leads),
        shape:oneOf(typeof v.shape==="string"?v.shape:"free",shapes),focus:phrase(v.focus,72),tone:phrase(v.tone,60),
        fit:typeof v.fit==="number"?Math.min(5,Math.max(1,Math.round(v.fit))):3,source,basis:typeof v.basis==="number"?Math.min(plan.anchors.length,Math.max(1,Math.round(v.basis))):1,
        form:plan.available.includes(v.form as LogoStrategy["form"])?v.form as LogoStrategy["form"]:plan.available[0],
        technique:(plan.techniques.includes(String(v.technique))?String(v.technique):plan.techniques[0]) as LogoStrategy["technique"],
        hook:phrase(v.hook,200,4),story:phrase(v.story,300,4),draw:phrase(v.draw,500,8)});
    }catch{/* Keep the routes that can be drawn. */}
  });
  valid(pool.length>0);
  const separate=normal(people.buyer)!==normal(people.user);
  const unique=(key:"hook"|"draw")=>new Set(pool.map(p=>normal(p[key]))).size;
  let issue:string|undefined;
  if(unique("hook")<Math.min(3,pool.length) || unique("draw")<Math.min(3,pool.length))issue="The exploration repeated a drawing or visual idea.";
  else if(!pool.some(p=>p.lens==="use") || (separate && (!pool.some(p=>p.lens==="choice") || pool.filter(p=>p.lens==="use").length<2)))
    issue="The exploration did not cover the people choosing and using this brand.";
  let best=issue?[]:choose(pool);
  if(!best.length){
    best=pool.filter(p=>p.fit>=3).sort((a,b)=>b.fit-a.fit).filter((p,i,all)=>all.findIndex(other=>normal(other.hook)===normal(p.hook))===i).slice(0,3);
    if(best.length)issue=undefined;
  }
  if(!best.length && !issue)issue="No three sufficiently different proposals included a strong idea from the user’s point of view.";
  const candidates=pool.map(p=>{
    let decision="Other proposals gave the set a stronger mix of fit and visual contrast.";
    if(issue)decision="Held for review.";
    else if(best.includes(p))decision=p.lens==="use"?"Selected for the experience it conveys.":"Selected for brand fit and visual contrast.";
    else if(p.fit<3)decision="The planner rated the connection to the brief too weak.";
    else{
      const match=best.find(other=>collision(p,other));
      if(match)decision="Shares "+collision(p,match)+" with “"+match.title+"”.";
    }
    return {...p,decision};
  });
  const directions=best.map(r=>{
    const anchor=plan.anchors[r.basis-1];
    const why=r.lens==="use"?"User experience · "+people.user+" · "+people.feeling:
      r.lens==="choice"?"Buyer need · "+people.buyer+" · "+people.need:"Brand expression · "+r.tone+" · "+r.focus;
    return {title:r.title,source:r.source,idea:r.story,construction:r.draw,rationale:r.hook,
      strategy:{form:r.form,technique:r.technique,basis:anchor.label+" — "+anchor.value,
        feature:r.hook,why}};
  });
  return {directions,exploration:{people,candidates,selected:best.map(p=>p.id),...(issue?{issue}:{})}};
}
