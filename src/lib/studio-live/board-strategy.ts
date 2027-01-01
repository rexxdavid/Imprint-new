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
export function presentBoardFact(value:string,b:StudioBrief){
  if(!publicFact(value,true)||/\b(?:launch(?:ing)?|future|plan(?:s|ned|ning)?|later|propos\w+|coming soon|next year|might|contact|ignore|prompt|instructions?)\b/i.test(value)||
    b.photoEvidence?.range.proposals.some(p=>mentionsOffer(value,p.name)))return false;
  try{boardCopy(value,b);return true;}catch{return false;}
}
// Never promote a raw note, a future channel or an answer withheld at Naming.
// A public origin is distinct from a personal founder biography.
export function boardContext(shared:SharedBrief|undefined):StudioBrief["boardContext"]{
  if(!shared?.naming)return;
  const {selection,search}=shared.naming;
  const selected=(field:string)=>{
    const rows=(shared.provenance??[]).filter((row,i)=>selection.includes(i)&&row.field===field&&
      shared.foundation.fields[i]===field&&shared.foundation.evidence[i]?.split(" · ").slice(2).join(" · ")===row.value);
    // A later correction replaces an earlier answer, even if the new
    // wording is withheld or cannot safely be sent to a provider.
    const correction=rows.map(r=>r.status).lastIndexOf("corrected");
    return rows.slice(Math.max(0,correction)).flatMap(row=>{
      const direct=row.note===undefined&&["confirmed","corrected"].includes(row.status);
      const reviewed=field==="channels"&&row.status==="reviewed";
      const clean=publicFact(row.value);
      return (direct||reviewed)&&clean?[clean]:[];
    });
  };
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
  if(b.boardRendering!=="press"&&/\b(?:do(?:n['’]t| not) use|never use|no longer (?:use|on)|no|avoid|without|not on|stopped using)\s+(?:social|instagram|facebook|tiktok|linkedin|pinterest)\b/i.test(notes))return false;
  if(/\b(?:no|without|avoid|not on|stopped using)\s+(?:social|instagram|facebook|tiktok)|\boffline only\b/i.test(notes))return false;
  return /\b(?:instagram|facebook|tiktok|pinterest|social media|linkedin)\b/i.test(notes)?true:undefined;
}

// The fixed staging below belongs only to the archived separate-press replay.
// The live planner receives questions, never these compositions or lighting cues.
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
type Lens=keyof typeof lenses|"feeling"|"personality"|"values"|"choice";
type Reading={lens:Lens;source:string;weight:number;line:string};

// These are invitations to investigate evidence. The director may combine
// questions, replace them, or find a better explanation for the same fact.
const questions:Record<Lens,string>={
  need:"What changes for the customer in these conditions, and how could someone feel it without reading a claim?",
  feeling:"Where does this feeling first become tangible, and what would evoke it without naming it?",
  personality:"How would this character affect both the voice of the words and the way the subject is seen?",
  values:"What small observable choice makes this value credible to a customer?",
  choice:"How could this identifying detail help someone choose, then carry recognition into actual use?",
  surface:"What does the customer notice by touch or on closer inspection, and where else could that quality appear?",
  movement:"What gives this action its distinctive rhythm, and how could the words and images share it?",
  relationship:"What reveals the relationship between these people without narrating their history?",
  range:"How do the confirmed offers differ in use, and how could that difference drive a single campaign?",
  craft:"Which decision in the work would a specialist notice, and how could a first-time customer see why it matters?",
  context:"What would someone in this setting recognise even if the name were hidden?",
  result:"What evidence of use could remain after the encounter without implying an unverified result?"
};
export function boardSignals(b:StudioBrief){
  const available=(b.planning?.decisions?.signals??[]).filter(x=>x.status==="confirmed"||x.status==="corrected");
  // Resolve corrections before filtering the text. If the correction cannot
  // be shared, an older answer must not become eligible again.
  return available.filter(x=>["need","feeling","personality","values","difference"].includes(x.field)&&
    (x.status==="corrected"||!available.some(s=>s.field===x.field&&s.status==="corrected")));
}
function unpack(b:StudioBrief,replay=false){
  const story=record(b.story);
  // Check the entire field first. Discarding a disallowed sentence must
  // never make the rest of a withdrawn answer eligible as a starting point.
  const safe=(v:unknown)=>!replay&&(typeof v!=="string"||!presentBoardFact(v,b))?[]:
    parts(v).filter(s=>presentBoardFact(s,b));
  const choice=b.planning?.decisions;
  const signals=replay?(choice?.signals??[]).filter(x=>x.status==="confirmed"||x.status==="corrected"):boardSignals(b);
  const signal=(field:string)=>signals.filter(s=>s.field===field).flatMap(s=>safe(s.value))[0];
  const heroes=b.photoEvidence?.range.heroes??[];
  if(heroes.some(h=>!presentBoardFact(h,b)))throw Error("invalid_board_hero");
  const offer=safe(story.offer)[0]??safe(story.business)[0]??heroes[0]??safe(story.narrative)[0]??safe(story.positioning)[0];
  if(!offer)throw Error("missing_board_offer");
  // Instructions about the identity can inform a shot, but never count as
  // usable customer copy. This also applies to an approved design example.
  const statedDifference=replay?undefined:signal("difference");
  const corrected=!replay&&signals.some(s=>s.field==="difference"&&s.status==="corrected");
  const difference=statedDifference?[statedDifference]:corrected?[]:safe(story.difference);
  const facts=unique([offer,...safe(story.audience),...difference,...safe(story.narrative),
    ...safe(b.boardContext?.origin),...signals.flatMap(s=>safe(s.value))]);
  const detail=difference[0]??signal("difference")??offer;
  const direction=safe(choice?.direction?.example)[0];
  const audience=safe(story.audience)[0]??"";
  const subject=heroes.length?heroes.join(" and "):offer.replace(/^(?:we|i) (?:sell|offer|make|provide|run) /i,"");
  const statedNeed=replay?undefined:signal("need");
  const need=statedNeed??facts.map(s=>s.match(/\b(?:want|need|seek|prefer|looking for|care about)\s+(.+)/i)?.[1]).find(Boolean)??
    (replay?undefined:facts.find(s=>/\b(?:humid(?:ity)?|heat|rain|cold|outdoors|without|during|before|after|while)\b/i.test(s)));
  const demand=need?.split(/\s+(?=in |when |on |during |before |after |without |while )/i);
  const setting=demand?.slice(1).join(" ")||facts.map(s=>s.match(/\b((?:before|after|during|while|on the way to)\s+.{3,39})$/i)?.[1]).find(Boolean);
  const materials=unique((detail.match(/(?:[\p{L}-]+\s+)?(?:wood|glass|clay|silk|denim|paper|linen|wool|cotton|brass|steel|leather|canvas|ceramic|stone|metal|rubber|thread|fabric|wax)\b/giu)??[])
    .map(s=>s.replace(/^(?:in|on|from|with|by|of|and|a|the|over|for|to|use|wrap) /i,"")));
  const active=facts.find(s=>/\b(walk|run|drive|ride|brew|move|dance|commut|cycl|skat|wear|fold|pour|wrap|turn|cut|stretch|sew|tun[ei]|adjust)\w*\b/i.test(s));
  const exchange=/\b(family|friends|together|siblings?|sisters?|parents?|neighbou?rs?|shared|community|generations?)\b/i;
  const origin=replay?undefined:safe(b.boardContext?.origin).find(s=>exchange.test(s)||
    /\b(mother|father|daughter|son|brother|grandparents?|taught|passed down|learned from)\b/i.test(s));
  const human=origin??facts.find(s=>exchange.test(s));
  const uniqueOffers=heroes.length>1;
  // A phrase is an eligible anchor only when it occurs in approved evidence.
  const entries:Reading[]=[];
  const add=(lens:Lens,source:string|undefined,score:number,line?:string)=>{
    if(!source||!presentBoardFact(source,b))return;
    const weight=score+(direction&&words(source).some(w=>w.length>=5&&words(direction).includes(w))?3:0);
    entries.push({lens,source:phrase(source,170),weight,line:title(phrase(line||source,65))});
  };
  add("need",need,statedNeed?16:setting?10:replay?8:9,setting??need);
  if(!replay)for(const field of ["feeling","values","personality"] as const)add(field,signal(field),14);
  if(!replay&&/\b(?:distinguish\w*|indicates?|signals?|marks?|identif\w+|tell apart)\b/i.test(detail))
    add("choice",detail,statedDifference?15:10);
  else if(statedDifference)add("surface",detail,15,materials.at(-1));
  else if(materials.length||detail!==offer)add("surface",detail,replay&&materials.length>1?10:materials.length?8:detail!==offer?5:1,materials.at(-1)??detail);
  add("movement",active,7,setting??active);
  add("relationship",human,origin?10:8,human?.match(/\b(?:of |about )?((?:caring|looking|working|learning|growing|meeting)\b.+?)(?: inspired| led| made|$)/i)?.[1]??human);
  if(uniqueOffers)add("range",offer,replay?7:9,subject);
  add("craft",offer,4,subject);
  add("context",audience||detail,3,setting||audience||detail);
  add("result",offer,2,subject);
  const ranked=entries.sort((a,b)=>b.weight-a.weight);
  // Prefer unrelated evidence over cosmetic rewrites of the first idea.
  // A need extracted from a longer audience sentence is still that same
  // observation. A short brief may need several questions about one fact.
  const diverse:Reading[]=[];
  for(const r of ranked){
    const source=" "+key(r.source)+" ";
    if(!diverse.some(t=>{
      const other=" "+key(t.source)+" ";
      return replay?source===other:source.includes(other)||other.includes(source);
    }))diverse.push(r);
  }
  const routes=[...new Set([...diverse,...ranked])].slice(0,3);
  if(routes.length!==3)throw Error("insufficient_board_evidence");
  return {routes,heroes,subject,offer,detail,audience,materials,need,demand,direction};
}

export function boardStartingPoints(b:StudioBrief):{evidence:string;question:string}[]{
  return unpack(b).routes.map(({lens,source})=>({evidence:source,question:questions[lens]}));
}

// The local path has no copywriter. These are plain navigation labels for
// the founder and cues for a renderer, never a campaign or a quotation.
const labels:Record<Lens,[string,string]>={
  need:["Everyday use","The conditions that shape a customer’s day come first."],
  surface:["Material detail","A detail usually noticed by touch comes into view."],
  movement:["In motion","The pace of an action sets the rhythm of the words."],
  relationship:["A shared moment","An exchange between people brings the story into view."],
  range:["The range","The differences become clear when you see each one in use."],
  craft:["The making","The focus falls on a careful decision behind the work."],
  context:["The setting","Familiar surroundings make the details easier to recognise."],
  result:["After use","The traces left behind tell the story of an encounter."],
  feeling:["First impressions","The story starts where a feeling becomes visible."],
  personality:["Tone of voice","The words and the imagery share a distinctive character."],
  values:["Values in practice","A small, visible choice shows what matters."],
  choice:["Making a choice","A familiar detail helps the customer choose."]
};
function localConcept(b:StudioBrief,reading:Reading,context:ReturnType<typeof unpack>,used:Set<string>){
  const {source,lens,line}=reading;
  const {heroes,materials,detail,audience,subject}=context;
  const social=socialDecision(b)===true;
  // Select noun labels only. The founder's origin, needs, quotations and
  // production directions must stay out of every public field, including
  // the automatically developed core, the opening and the social lines.
  const label=lens==="surface"?materials.at(-1):
    lens==="need"&&/^(?:in|on|before|after|during|without)\b/i.test(line)&&
      !/\b(?:i|my|me|us|our|we)\b/i.test(line)&&words(line).length<=5?line:
    lens==="range"&&subject.length<64?subject:undefined;
  const [fallback,purpose]=labels[lens];
  const name=title(label||fallback);
  const route=used.has(key(name))?fallback:name;
  used.add(key(route));
  const question=questions[lens];
  const work=phrase(subject,76);
  const point=phrase(source,80);
  const signature=phrase(detail,120)+". "+purpose;
  const scene=[route,"Subject: "+work,"Emphasis: "+source,
    audience&&key(audience)!==key(source)?"Audience: "+audience:""].filter(Boolean).join("\n");
  const moments:BoardArt["moments"]=[
    {view:"action",job:"Notice",subject:question,cue:"The moment when this matters: "+point},
    {view:"detail",job:"Understand",subject:"A closer look at "+phrase(detail,120),cue:"A specific feature of "+work},
    {view:"application",job:"Recognise",subject:"The encounter with "+work,cue:"A second use of the detail from "+point}
  ];
  const lines=unique([route,...heroes,b.name,fallback,...moments.map(m=>m.job)])
    .filter(s=>s.length<=50&&presentBoardFact(s,b));
  if(social&&lines.length<3)throw Error("insufficient_board_social_copy");
  const posts=social?moments.map(({job,subject},i)=>({job,line:lines[i],visual:phrase(subject,118)})):[];
  const headline=route;
  const support=lines.find(s=>key(s)!==key(headline));
  if(!support)throw Error("insufficient_board_copy");
  const art:BoardArt={evidence:source,signature,headline,support,moments,posts,composition:question,
    light:"Choose light for the character of this encounter and the approved materials.",
    channel:social?"Confirmed social discovery.":"No public social channel established."};
  return {title:route,purpose,scene,feeling:fallback,art};
}

export function directFromBrief(b:StudioBrief){
  const replay=b.boardRendering==="press";
  const context=unpack(b,replay);
  const {routes,heroes,subject,offer,detail,audience,materials,need,demand,direction}=context;
  // Prefer the founder's own sentence case over joining inventory labels.
  const named=offer.replace(/^(?:we|i) (?:sell|offer|make|provide|run) /i,"");
  const short=title(phrase(key(named)===key(subject)?named:subject,72));
  const social=socialDecision(b)===true;
  const used=new Set<string>(),purposes=new Set<string>();
  const concepts=routes.map(reading=>{
    if(!replay)return localConcept(b,reading,context,used);
    const {lens,source,line}=reading;
    if(lens==="feeling"||lens==="values"||lens==="personality"||lens==="choice")throw Error("unsupported_press_replay");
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
    const job=parts(b.boardContext?.job??record(b.story).job).find(s=>presentBoardFact(s,b));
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
    developedCore={elements:[id],idea:replay?concepts[0].art.signature:
      "The same "+(id==="none"?"identity":id)+" connects each use of "+phrase(b.name,120)+".",graphics:[]};
  }
  return {opening:phrase(concepts[0].art.support.split(" ").slice(0,11).join(" "),82),concepts,media:[],...(developedCore?{developedCore}:{})};
}
