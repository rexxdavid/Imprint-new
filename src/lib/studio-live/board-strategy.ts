// No model, client choices, previous boards or brand IDs. Rank what can be
// shown from the current brief. Every visual contrast needs a source.
import type {StudioBrief} from "./studio-director";
import type {BoardArt} from "./moodboard";
import {boardCopy} from "./moodboard";
import type {SharedBrief} from "../shared-brief-store";
import {validPublicTerm} from "../naming-terms";
import {publicFact} from "./story";
import {mentionsOffer} from "./delivery-policy";
import type {CoreDesign,CoreLead} from "./contract";

const words=(v:string):string[]=>v.normalize("NFC").toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu)??[];
const clean=(s:string)=>s.trim().replace(/[.!?,]+$/u,"").trim();
const title=(s:string)=>clean(s).replace(/^\p{Ll}/u,c=>c.toUpperCase());
const phrase=(s:string,n:number)=>s.length<=n?s:s.slice(0,n+1).replace(/\s+\S*$/u,"").slice(0,n);
const key=(s:string)=>words(s).join(" ");
const unique=(values:string[])=>[...new Map(values.filter(Boolean).map(s=>[key(s),s])).values()];
function record(raw:string){
  try{const o=JSON.parse(raw);if(o&&typeof o==="object"&&!Array.isArray(o))return o;}catch{/* earlier briefs use prose */}
  return {offer:raw};
}
function parts(value:unknown):string[]{
  return typeof value==="string"?value.split(/[.!?\n·]+/).map(clean).filter(Boolean):[];
}
function present(value:string,b:StudioBrief){
  if(!publicFact(value,true)||/\b(?:launch(?:ing)?|future|plan(?:s|ned|ning)?|later|propos\w+|coming soon|next year|might|contact|ignore|prompt|instructions?)\b/i.test(value)||
    b.photoEvidence?.range.proposals.some(p=>mentionsOffer(value,p.name)))return false;
  try{boardCopy(value,b);return true;}catch{return false;}
}
// Never promote a raw note, a future channel or an answer withheld at Naming.
// A public origin is distinct from a personal founder biography.
export function boardContext(shared:SharedBrief|undefined):StudioBrief["boardContext"]{
  if(!shared?.naming)return;
  const {selection,search}=shared.naming;
  const selected=(field:string)=>shared.provenance?.flatMap((row,i)=>{
    if(!selection.includes(i)||row.field!==field||shared.foundation.fields[i]!==field||
        shared.foundation.evidence[i]?.split(" · ").slice(2).join(" · ")!==row.value)return [];
    const direct=row.note===undefined&&["confirmed","corrected"].includes(row.status);
    const reviewed=field==="channels"&&row.status==="reviewed";
    const clean=publicFact(row.value);
    return (direct||reviewed)&&clean?[clean]:[];
  })??[];
  return {origin:selected("origin")[0],channels:selected("channels"),
    job:search?.job&&validPublicTerm("job",search.job)?search.job:undefined};
}
function channels(b:StudioBrief){
  if(b.boardContext?.channels)return b.boardContext.channels;
  const rows=record(b.identity).decision?.facts;
  if(Array.isArray(rows))return rows.flatMap(r=>r?.field==="channels"&&
    ["confirmed","corrected","reviewed"].includes(r.status)&&typeof r.value==="string"?[r.value]:[]);
  return (b.photoEvidence?.facts??[]).filter(s=>/^channels\s*·/i.test(s));
}
export function socialDecision(b:StudioBrief){
  const notes=channels(b).join(" ");
  if(/\b(?:no|without|avoid|not on|stopped using)\s+(?:social|instagram|facebook|tiktok)|\boffline only\b/i.test(notes))return false;
  return /\b(?:instagram|facebook|tiktok|pinterest|social media|linkedin)\b/i.test(notes)?true:undefined;
}

// Each reading defines a different encounter, optical behaviour and transition.
// None specifies a panel count, coordinates, graphic or packaging format.
const lenses={
  need:["Show the moment the customer's constraint matters, with the actual offer already in use. Let the environment be felt in the light and behaviour.",
    "Follow a gesture across different distances. Match the curve or contour in motion to the closest physical detail. Keep the surroundings expansive where the subject needs air.",
    "Directional available light shaped by the real conditions, with held highlights and honest colour.",
    "The setting changes how the eye reads the smallest detail."],
  surface:["Catch the instant two surfaces meet, separate or change under use. Reveal what a customer can feel.",
    "Let the most tactile surface grow beyond life size. Carry its edge into the real scale of the object or interaction and change focus sharply at contact.",
    "Raking side light catches texture. Reflected light opens the darkest surface without flattening it.",
    "A close look reveals what the fingers notice first."],
  movement:["Start in the middle of the defining action, with its cause and its consequence visible.",
    "Follow the direction of travel. Break the motion with one perfectly still detail, then resolve it in the full silhouette.",
    "Lateral light, a crisp focal plane and a short trace of movement at the edge.",
    "The action holds together a sequence of changing distances."],
  relationship:["Make a real exchange between people the subject. Keep the action candid, close and unposed.",
    "Use a shared sightline or gesture to cross between scales. Let the quiet interval between people hold the composition.",
    "Window light at face height with soft falloff, true skin tones and natural expression.",
    "One gesture carries from one person to another."],
  range:["Make the customer's choice clear through the way the confirmed offers differ in use, scale or construction.",
    "Use the difference in proportions to set the rhythm. Give each offer its own point of focus and join them through actual use.",
    "Clean directional light separates the silhouettes and lets their shadows meet.",
    "Seen together, the differences are easier to read."],
  craft:["Observe the precise work behind the offer. Show what only a practitioner would notice.",
    "Start at working distance, follow the line of attention down to one precise adjustment and back out to the result.",
    "A narrow pool of task light with the working space still visible beyond it.",
    "A small adjustment comes into focus."],
  context:["Show where the customer first encounters the offer, at the distance they would actually see it.",
    "Use depth and an interrupted foreground to draw attention from the surroundings to one sharp point of recognition.",
    "Light from the setting itself with a distinct foreground shadow and clear open midtones.",
    "A familiar place makes the details easier to recognise."],
  result:["Focus on what changes for the customer immediately after the encounter, without promising an outcome.",
    "Open out from a trace of use to the surrounding activity. Give the trace and the whole a single continuous visual axis.",
    "Broad indirect light with a single hard-edged reflection left in the frame.",
    "A trace of use remains after the moment has passed."]
} as const;
type Lens=keyof typeof lenses;
type Reading={lens:Lens;source:string;weight:number;line:string};

function unpack(b:StudioBrief){
  const story=record(b.story);
  const safe=(v:unknown)=>parts(v).filter(s=>present(s,b));
  const choice=b.planning?.decisions;
  const signals=(choice?.signals??[]).filter(x=>x.status==="confirmed"||x.status==="corrected");
  const heroes=b.photoEvidence?.range.heroes??[];
  if(heroes.some(h=>!present(h,b)))throw Error("invalid_board_hero");
  const offer=safe(story.offer)[0]??safe(story.business)[0]??heroes[0]??safe(story.narrative)[0]??safe(story.positioning)[0];
  if(!offer)throw Error("missing_board_offer");
  // Instructions about the identity can inform a shot, but never count as
  // usable customer copy. This also applies to an approved design example.
  const facts=unique([offer,...safe(story.audience),...safe(story.difference),...safe(story.narrative),
    ...safe(b.boardContext?.origin),...signals.flatMap(s=>safe(s.value))]);
  const detail=safe(story.difference)[0]??
    signals.filter(s=>s.field==="difference").flatMap(s=>safe(s.value))[0]??offer;
  const direction=safe(choice?.direction?.example)[0];
  const audience=safe(story.audience)[0]??"";
  const subject=heroes.length?heroes.join(" and "):offer.replace(/^(?:we|i) (?:sell|offer|make|provide|run) /i,"");
  const need=facts.map(s=>s.match(/\b(?:want|need|seek|prefer|looking for|care about)\s+(.+)/i)?.[1]).find(Boolean);
  const demand=need?.split(/\s+(?=in |when |on |during |before |after |without |while )/i);
  const setting=demand?.slice(1).join(" ")||facts.map(s=>s.match(/\b((?:before|after|during|while|on the way to)\s+.{3,39})$/i)?.[1]).find(Boolean);
  const materials=unique((detail.match(/(?:[\p{L}-]+\s+)?(?:wood|glass|clay|silk|denim|paper|linen|wool|cotton|brass|steel|leather|canvas|ceramic|stone|metal|rubber|thread|fabric|wax)\b/giu)??[])
    .map(s=>s.replace(/^(?:in|on|from|with|by|of|and|a|the|over|for|to|use|wrap) /i,"")));
  const active=facts.find(s=>/\b(walk|run|drive|ride|brew|move|dance|commut|cycl|skat|wear|fold|pour|wrap|turn|cut|stretch|sew|tun[ei]|adjust)\w*\b/i.test(s));
  const human=facts.find(s=>/\b(family|friends|together|siblings?|sisters?|parents?|neighbou?rs?|shared|community|generations?)\b/i.test(s));
  const uniqueOffers=heroes.length>1;
  // A phrase is an eligible anchor only when it occurs in approved evidence.
  const entries:Reading[]=[];
  const add=(lens:Lens,source:string|undefined,score:number,line?:string)=>{
    if(!source||!present(source,b))return;
    const weight=score+(direction&&words(source).some(w=>w.length>=5&&words(direction).includes(w))?3:0);
    entries.push({lens,source:phrase(source,170),weight,line:title(phrase(line||source,65))});
  };
  add("need",need,setting?10:8,setting??need);
  if(materials.length||detail!==offer)add("surface",detail,materials.length>1?10:materials.length?8:detail!==offer?5:1,materials.at(-1)??detail);
  add("movement",active,7,setting??active);
  add("relationship",human,8,human?.match(/\b(?:of |about )?((?:caring|looking|working|learning|growing|meeting)\b.+?)(?: inspired| led| made|$)/i)?.[1]??human);
  if(uniqueOffers)add("range",offer,7,subject);
  add("craft",offer,4,subject);
  add("context",audience||detail,3,setting||audience||detail);
  add("result",offer,2,subject);
  const ranked=entries.sort((a,b)=>b.weight-a.weight);
  // Prefer unrelated evidence over cosmetic rewrites of the first idea.
  const diverse=ranked.filter((r,i)=>ranked.findIndex(t=>key(t.source)===key(r.source))===i);
  const routes=[...new Set([...diverse,...ranked])].slice(0,3);
  if(routes.length!==3)throw Error("insufficient_board_evidence");
  return {routes,heroes,subject,offer,detail,audience,materials,need,demand,direction};
}

export function directFromBrief(b:StudioBrief){
  const {routes,heroes,subject,offer,detail,audience,materials,need,demand,direction}=unpack(b);
  // Prefer the founder's own sentence case over joining inventory labels.
  const named=offer.replace(/^(?:we|i) (?:sell|offer|make|provide|run) /i,"");
  const short=title(phrase(key(named)===key(subject)?named:subject,72));
  const social=socialDecision(b)===true;
  const used=new Set<string>(),purposes=new Set<string>();
  const concepts=routes.map(({lens,source,line})=>{
    const [encounter,composition,light,feeling]=lenses[lens];
    const point=phrase(source,86);
    const cue=phrase(detail.replace(/^(?:we|i) (?:use|wrap|make|weave|sell|print|offer|deliver|wear) /i,""),70);
    const frame=phrase(subject,75);
    const headline=lens==="need"&&demand?.length===2?title(phrase(demand[0],72)):title(phrase(line,72));
    const name=used.has(key(line))?title(phrase(source,66)):line;
    const route=used.has(key(name))?title(lens)+" · "+name:name;
    used.add(key(route));
    // Keep the complete public sentence behind a material or relationship.
    // Don't print fragments clipped for use as private evidence.
    const voice=lens==="surface"&&source===detail||lens==="relationship"&&parts(b.boardContext?.origin).includes(source)
      ?source:"";
    const second=unique([voice,lens==="need"?demand?.[1]?.replace(/^in /i,"For ")??short:short,need??"",short,...materials,detail,b.name])
      .find(s=>key(s)!==key(headline)&&s.length<=108);
    if(!second)throw Error("insufficient_board_copy");
    const support=title(second)+".";
    const signature=phrase((direction??detail)+". Carry its defining contour, spacing or change of light into the action and its aftermath. Never add an emblem.",218);
    const scene=[encounter,"Subject: "+subject,"Emphasis: "+source,audience?"Cast for: "+audience:"",
      "Distinctive detail: "+detail].filter(Boolean).join("\n");
    const moments:BoardArt["moments"]=[
      {view:"action",job:"Recognise the need",subject:phrase(encounter,186),cue:"Body language and timing reflect "+point},
      {view:"detail",job:"See how it works",subject:"Close study of "+cue,cue:phrase("A change of scale makes the detail legible: "+cue,128)},
      {view:"application",job:"Identify the offer",subject:"In use: "+frame,cue:"Repeat the same visual rhythm in "+frame}
    ];
    if(audience)moments.push({view:"context",job:"Recognise the setting",subject:phrase(audience,160),
      cue:"Let the environment echo the gesture in the main encounter."});
    const job=parts(b.boardContext?.job??record(b.story).job).find(s=>present(s,b));
    const options=unique([line,job??"",...(lens==="relationship"?[demand?.[0]??"",short]:[]),
      ...materials.slice().reverse(),headline,second,...heroes,short,b.name,
      detail,need??"",b.name+" · "+short]).filter(s=>s.length<50);
    // A one-off service may have no product family. Reuse approved campaign
    // copy in its profile before making up additional offers or product claims.
    const lines=[...options.filter(s=>key(s)!==key(headline)&&key(s)!==key(second)),
      ...options.filter(s=>key(s)===key(headline)||key(s)===key(second))];
    if(social&&lines.length<3)throw Error("insufficient_board_social_copy");
    const posts=social?["Recognise","Experience","Remember"].map((job,i)=>({
      job,line:title(lines[i]),visual:phrase(i===2?moments[1].subject:i===1?moments[2].subject:point,118)
    })):[];
    const art:BoardArt={evidence:source,headline,support,signature,composition,light,moments,posts,
      channel:social?"Confirmed social discovery.":"No public social channel established."};
    const purpose=purposes.has(key(source))?title(route)+". "+feeling:title(source)+".";
    purposes.add(key(source));
    return {title:route,purpose,scene,feeling,art};
  });
  let developedCore:CoreDesign|undefined;
  if(!b.developedCore&&b.availableElements?.length){
    const order:CoreLead[]=materials.length?["imagery","type","colour","none"]:["type","imagery","none","colour"];
    const id=order.find(lead=>b.availableElements!.some(c=>c.id===lead));
    if(!id)throw Error("missing_board_core");
    developedCore={elements:[id],idea:concepts[0].art.signature,graphics:[]};
  }
  return {opening:phrase(concepts[0].art.support.split(" ").slice(0,11).join(" "),82),concepts,media:[],...(developedCore?{developedCore}:{})};
}
