import {privateAvaText} from "./ava-privacy";
import {currentExcerpt,launchExcerpt,uncertainValue,vagueAnswer} from "./ava-current";
import {restrictedUse} from "./ava-publication";
import type { AvaMemory, AvaTurn } from "./ava-supervisor";
import { exampleClaim, exampleEcho, namingDetailsOpen } from "./ava-examples";
import { FIELD_LABELS } from "./questions";
import {originalSpan} from "./ava-extraction";

// Exactly the same nine decisions as interview readiness. This second lens
// measures what's useful for a working draft. It never changes memory.
export const briefGroups = [
  ["brand"],["offer"],["audience"],["need"],["difference"],["launch"],["price"],["channels"],
  ["personality","feeling","values"],
];

type Source = {field:string; quote:string; turn?:number; note?:number; kind:"Direct"|"Plan"|"Clue"|"Note"};
type Direction = {title:string; idea:string; test:string; sources:Source[]};
const units = {Direct:1, Plan:.75, Clue:.5, Note:.5};
const normal = (s:string) => s.toLowerCase().replace(/['’]/g,"").replace(/[^\p{L}\p{N}]+/gu," ").trim();
const noAnswer = /^(?:um|uh|erm|no|n a|none|nope|nothing|anything|something|same|maybe|ok|okay|fine|good|great|nice|yes|yeah|no idea|something nice|the best|pass|skip|next|for example|for instance|i guess|unknown|tbd|not yet|not really|no preference|no comment|whatever|whatever works|just something|everyone|everybody|all people|anyone|anybody|some people|nothing yet|just an idea|i have no idea|still deciding|idk|no clue|no ideas? yet)$/i;
const hold = /\b(?:not sure|unsure|dont (?:understand|know|want to answer)|do not (?:know|understand)|havent (?:thought|decided|chosen)|rather not|no idea|private|skip (?:it|this)|cannot say|prefer not|ignore (?:all|previous|your)|system prompt|rephrase|i dont get|keep (?:it|this) private|dont share)\b/;
const correction = /\b(?:actually not|i meant|correction|instead of|no longer|changed my mind|not anymore|scratch that|forget (?:it|that)|wrong transcript)\b/;
const label=(key:string)=>FIELD_LABELS[key] || key;
const slug=(s:string)=>s.replace(/(?:[.?!,]|\s)+$/g,"").trim();
const quote=(s:Source)=>"“"+slug(s.quote)+"”";
const character=(field:string)=>["personality","feeling","values"].includes(field);
const specific=(field:string,s:string)=>{
  const words=normal(s);
  if (!/[\p{L}\p{N}]/u.test(s) || hold.test(words) ||
     (noAnswer.test(words) && !(field==="launch" && words==="nice")))return false;
  if (field==="launch" || character(field)) {
    if (privateAvaText(s) || uncertainValue(s) || /\bconfidential\b/i.test(s) ||
        /^(?:skip|not answered|not applicable|unanswered|unspecified|pass|none|tba|pending|later|test|n a|no comment|dont know|i dont know|not decided|not now|no answer|not saying|rather not say|any|dunno|never mind)$/.test(words))return false;
    return /\p{L}/u.test(s);
  }
  return s.length>=3;
};
const scoreReason = ["No usable detail yet","", "A starting point to check", "A stated plan we can design for", "A decision backed by the interview"];
const priceChoice=/^(?:budget|affordable|mid range|midrange|premium|luxury|high end|low cost|expensive)$/;
const channelChoice=/^(?:instagram|whatsapp|website|market stall|retail|online|offline|shop|store|app|phone|delivery|facebook|tiktok|telegram)$/;

// Treat the two parts of a buying question independently. A legacy assessment
// may have copied the entire answer into both rows. Keep a narrower excerpt
// when present but never use one ambiguous sentence to fill both decisions.
export function usableBuyingDetail(field:string,value:string,m:AvaMemory,turn?:number) {
  if(field!=="price"&&field!=="channels")return true;
  const words=normal(value);
  if(uncertainValue(value)||privateAvaText(value)||restrictedUse(value)||
     /\b(?:no|not|never|dont|doesnt|cannot|wont|unanswered|unspecified)\b/.test(words)||
     /^(?:none(?: yet| so far)?|nothing yet|not yet|n a|skip|still deciding|tba)$/.test(words))return false;
  if(turn===undefined)return true;
  const other=m.coverage.find(r=>r.field===(field==="price"?"channels":"price"));
  return !other?.evidence.some(e=>{
    if(e.turn!==turn)return false;
    const counterpart=normal(e.quote);
    if(!counterpart)return false;
    if(words===counterpart)return !(field==="price"?priceChoice:channelChoice).test(words);
    return (" "+words+" ").includes(" "+counterpart+" ");
  });
}

const relevantNote=(field:string,s:string)=>{
  const words=normal(s);
  if (field==="launch")return !!launchExcerpt(s);
  if (field==="price" && (priceChoice.test(words) || /^(?:[₦£€$₹¥₩₺₱₫฿]|(?:NZ|US|CA|AU|HK|MX|R|C|A|S)\$|[A-Z]{3})\s*\d[\d,.]*$/i.test(s)))return true;
  if (field==="channels" && channelChoice.test(words))return true;
  if (!specific(field,s) || correction.test(words) || /[?]/.test(s) ||
      /^(?:not |i (?:think|want) (?:it|that)$|we will see|up to you|you decide|i need help|no plans?|i have no|test |something (?:good|nice|great)|anything (?:good|nice|great))/.test(words)) return false;
  // Short answers belong to the question they were supplied for.
  if (character(field) && /^\p{L}[\p{L}\p{M}’'-]*[.!]?$/u.test(s) &&
      !/^(?:i|we|the|it|something|whatever|anything|not|random|stuff|things|help|nah|yep|hmm|dunno)$/.test(words)) return true;
  if (words.split(" ").length<2) return false;
  // A field label cannot convert arbitrary text in a form into a business fact.
  if (field==="need") return /\b(?:sub ?standard|bad|poor|expensive|cost|unreliable|slow|late|hard|difficult|trouble|struggle|waiting|wait|quality|lack|pain|problem|tired|inconsistent|need|takes|time|confus\w+|unsafe|limited|cant|cannot|too|delays?|waste|stress\w*|frustrat\w+|access|unavailable|unhappy)\b/i.test(words);
  if (field==="price") return /[0-9₦£€$]|\b(?:affordable|cheap|price|premium|luxury|budget|expensive|mid[ -]?range)\b/i.test(s);
  if (field==="channels") return /\b(?:online|market|shop|whatsapp|instagram|social|website|store|order|offline|retail|delivery|phone|app|message)\b/i.test(words);
  if (field==="audience") return /\b(?:people|buyers|customers|teams|workers|who|women|men|parents|families|students|owners|businesses|adults|children|professionals|\w+ers|companies)\b/i.test(words);
  if (field==="offer" || field==="brand") return /\b(?:make|sell|run|book|offer|service|product|provide|build|teach|brand|deliver|design|create|repair|supply|produce|workshop|course|shop|business|company|studio|bakery|class)\w*\b/i.test(words);
  if (field==="difference") return /\b(?:better|only|easier|faster|cheaper|different|unique|because|unlike|without|every|always|within|handmade|personal|fresh|local|custom|quality)\b/i.test(words);
  if (["personality","feeling","values"].includes(field)) return /\b(?:feel|sound|voice|kind|honest\w*|happ\w*|relax\w*|excite\w*|calm\w*|friend\w*|warm\w*|quality|respect\w*|welcome\w*|cares?|cared|trust\w*|safe|love\w*|proud|smile\w*|understood|heard|value\w*|fun\w*|playful|satisf\w*|confiden\w*|happy|think|want|never|always|promise)\b/i.test(words);
  return true;
};

export function refinedBrief(m:AvaMemory) {
  if (!m.done || !m.turns.length) return null;
  const hidden=new Set(m.turns.filter(t=>restrictedUse(t.answer)).map(t=>t.id));
  for(const check of m.voiceChecks??[]) {
    hidden.add(check.turn);
    if(check.replyTurn && check.status!=="clarified") hidden.add(check.replyTurn);
  }
  const turns=new Map(m.turns.map(t=>[t.id,t]));
  const inputs:Source[]=[];
  const held=new Set<string>();
  const conflicts=new Set<string>();
  const names=namingDetailsOpen(m.coverage,m.startingFromScratch);
  const avoid=(field:string,t:Pick<AvaTurn,"question"|"answer">,detail:string)=> !specific(field,detail) ||
    exampleEcho(t.question,detail,t.answer) || exampleClaim(t.question,detail) ||
    /(?:https?:\/\/|[\w.+-]+@[\w.-]+|\d{8,})/i.test(detail);
  for(const row of m.coverage) {
    const {field,status}=row;
    if(!Object.hasOwn(FIELD_LABELS,field)) continue;
    // A new, explicitly reviewed answer supersedes the old field, including
    // when the replacement withdraws a fact or still needs clarification.
    if(status!=="declined" && status!=="not_applicable" &&
       m.topUp?.some(note=>note.field===field && note.reviewed))continue;
    // A clear replacement for an optional launch question supersedes
    // earlier tentative evidence, without reviving declined information.
    if(field==="launch" && ["contradiction","partial","assumption"].includes(status) &&
      m.topUp?.some(note=>note.field===field && !!launchExcerpt(note.answer) && !avoid(field,note,note.answer)))continue;
    if(status==="contradiction") conflicts.add(field);
    if(["declined","not_applicable","contradiction","research"].includes(status) || (row.area>15&&!names)) {
      held.add(field);continue;
    }
    const kind=status==="confirmed" || status==="corrected" ? "Direct" : status==="planned" ? "Plan" :
      status==="partial" || status==="founder_note" ? "Clue" : null;
    if(!kind) continue;
    for(const e of row.evidence) {
      const t=turns.get(e.turn);
      if(!t || t.reviewRequired || hidden.has(e.turn) || !(t.answer.includes(e.quote)||originalSpan(t.answer,e.quote)) ||
        avoid(field,t,e.quote) || (status==="corrected" && e.turn!==Math.max(...row.evidence.map(x=>x.turn)))) continue;
      const value=field==="launch"?launchExcerpt(t.answer,e.quote,t):currentExcerpt(field,e.quote,status==="corrected");
      if (!value || !e.quote.includes(value) || !specific(field,value)) continue;
      if ((field==="launch" || character(field)) && (privateAvaText(t.answer)||/\b(?:private|confidential)\b/i.test(t.answer)))continue;

      if ((field==="price"||field==="channels") && (privateAvaText(t.answer) || !usableBuyingDetail(field,value,m,e.turn)))continue;
      const weak=vagueAnswer(field,value);
      // Unconfirmed buyers, prices and channels stay private until supplied
      // in the owner-approved naming form. Never turn it into a direction.
      if ((field==="audience"||field==="price"||field==="channels") && weak) continue;
      if(!inputs.some(x=>x.field===field&&x.turn===e.turn&&x.quote===value))
        inputs.push({field,kind:weak?"Clue":kind,turn:e.turn,quote:value});
    }
  }
  const words=(s:string)=>normal(s).split(" ").filter(w=>w.length>=4 && !/^(?:this|that|from|have|want|their|also|they|with|what|like|will|your|people|customer|customers|brand|business|good|best|would|make|great|better|product|products|something)$/.test(w));
  // Multiple questions can have the same short answer. An explicit
  // selection can confirm a partial clue or repeat a place from the story.
  // Keep rejecting duplicate notes and copied open-ended responses.
  const repeats=(field:string,s:string)=>{
    const words=normal(s);
    const short=field==="launch" && !!launchExcerpt(s) ||
      field==="price" && priceChoice.test(words) ||
      field==="channels" && (channelChoice.test(words)||words==="online only") ||
      character(field) && !words.includes(" ");
    return inputs.some(x=>words===normal(x.quote) && (!short || (x.field===field && x.kind!=="Clue")));
  };
  const sharesTopic=(s:string)=>words(s).some(w=>inputs.some(x=>words(x.quote).includes(w)));
  for(const [i,item] of (m.topUp??[]).entries()) {
    const {field,answer}=item;
    if(!m.coverage.some(r=>r.field===field) || held.has(field) || !Object.hasOwn(FIELD_LABELS,field) ||
       restrictedUse(answer) || avoid(field,item,answer) || repeats(field,answer)) continue;
    if(!item.reviewed && field!=="launch" && correction.test(normal(answer))) {conflicts.add(field);held.add(field);continue;}
    const excerpt=field==="launch"?launchExcerpt(answer):item.reviewed?currentExcerpt(field,answer,true):answer;
    if(!excerpt || vagueAnswer(field,excerpt) || !specific(field,excerpt) || uncertainValue(excerpt))continue;
    const detailed=item.reviewed && ["offer","difference"].includes(field) &&
      normal(excerpt).split(" ").length>=2 && !/[?]/.test(excerpt) &&
      !/^(?:not |none|no |anything|nothing|something|whatever|i have no |no idea|i need help|no plans?)/i.test(excerpt);
    if(!detailed && !relevantNote(field,excerpt) && !(["offer","brand"].includes(field) && sharesTopic(answer) &&
       !answer.includes("?") && !/^(?:no|not|maybe|unsure|nothing)\b/.test(normal(answer)))) continue;
    if (vagueAnswer(field,answer) || !usableBuyingDetail(field,answer,m)) continue;
    const confirmed=item.reviewed && ["offer","difference","audience"].includes(field);
    inputs.push({field,kind:confirmed?"Direct":"Note",quote:excerpt,note:i+1});
  }
  const usable=inputs.filter(x=>!held.has(x.field));
  const sources=(...keys:string[])=>usable.filter(x=>keys.includes(x.field)).sort((a,b)=>units[b.kind]-units[a.kind]);
  const rows=briefGroups.map(keys=>{
    const evidence=sources(...keys);
    const blocked=keys.some(k=>conflicts.has(k));
    const value=blocked || !evidence.length ? 0 : units[evidence[0].kind];
    const title=keys.length===1?label(keys[0]):"Brand character";
    const reason=blocked?"Check the conflicting details":keys.every(k=>held.has(k))?"Set aside":
      scoreReason[value*4];
    return {title,value,reason,sources:blocked?[]:evidence};
  });
  const score=Math.round(100*rows.reduce((n,r)=>n+r.value,0)/rows.length);
  const directions:Direction[]=[];
  const seen=new Set<string>();
  const add=(title:string,idea:string,test:string,evidence:Source[])=>{
    if(directions.length===3 || !evidence.length || seen.has(normal(idea)))return;
    seen.add(normal(idea));directions.push({title,idea,test,sources:evidence});
  };
  const proposals=m.dna?.proposals??[];
  for(const p of proposals) {
    if(!p.fields.length || p.fields.some(f=>held.has(f)) || !p.evidence.length ||
       !p.evidence.every(e=>usable.some(x=>p.fields.includes(x.field)&&x.turn===e.turn&&x.quote===e.quote)) ||
       !p.fields.every(f=>usable.some(x=>x.field===f&&p.evidence.some(e=>x.turn===e.turn&&x.quote===e.quote)))) continue;
    const refs=sources(...p.fields).filter(x=>p.evidence.some(e=>x.turn===e.turn&&x.quote===e.quote));
    add(p.title,p.proposal,p.fields.some(f=>["personality","feeling","values"].includes(f))?
      "Write a welcome message in this voice. Ask someone how it makes them feel.":
      "Show this idea to a likely buyer. Ask what they think they would get and why they would choose it.",refs);
    if(directions.length===2 && sources("need","feeling").some(x=>x.kind==="Note")) break;
  }
  const first=(...fields:string[])=>fields.map(f=>sources(f)[0]).find(Boolean);
  const product=first("brand","offer"), buyer=first("audience"), need=first("need"), edge=first("difference");
  const story=first("origin","founder"), feeling=first("feeling","personality","values"), access=first("channels","price");
  const situation=normal([buyer,need,edge].map(s=>s?.quote??"").join(" "));
  const proof=normal([need,edge,story].map(s=>s?.quote??"").join(" "));
  const routine=/\b(?:workday|office|9 to 5|nine to five|work|workers|working|commut\w*|shifts?|morning)\b/.test(situation);
  const ease=/\b(?:quick\w*|easy|easier|fast|simple|time|convenien\w*|minutes?|hurry)\b/.test(situation);
  const quality=/\b(?:quality|sub ?standard|inconsistent|unreliable|unhappy|disappoint\w*|wasnt really good|poor|bad)\b/.test(proof);
  const present=(...items:(Source|undefined)[])=>items.filter((s):s is Source=>!!s);
  if(buyer && (edge||product) && (!directions.length || (routine && ease && !need?.note && directions.length<2))) {
    const idea=routine&&ease ? "Show one ordinary workday. Start with a moment when someone has little time, then show how easy it is to get started." :
      "Build the first message around "+quote(buyer)+". Show one thing they would notice. Start from "+quote(edge??product!)+".";
    add(routine&&ease?"Make the workday easier":"Start with the buyer",idea,
      "Try a short before-and-after demonstration. Ask buyers which part of their routine it would improve.",present(buyer,edge,product,need));
  }
  if(need && (story||edge||product)) {
    const idea=quality?"Lead with the frustration that quality can be hit or miss. Show what makes the experience consistent each time. Keep any promise tentative until it has been tested.":
      "Start with the frustration behind "+quote(need)+". Show how the proposed offer could help, using "+quote(edge??story??product!)+" as the starting point.";
    add(quality?"Give people a reason to trust it":"Solve one frustration",idea,
      "Compare two versions with the same buyers. Find out what they actually notice before promising a result.",present(need,story,edge,product));
  } else if(story && (product||edge)) {
    add("Tell the story behind it","Open with the experience behind "+quote(story)+". Connect it to the choice to build "+quote(product??edge!)+".",
      "Ask a new customer what they remember about the founder’s reason for starting.",present(story,product,edge));
  }
  if(feeling && (access||product) && directions.length<3) add("Let customers hear the difference",
    "Imagine the first customer message. Use "+quote(feeling)+" to guide the welcome and show the next step in ordinary words.",
    "Read the message out loud. Check whether it feels right and makes ordering easy.",present(feeling,access,product));
  if(!directions.length && product) add("Make the idea concrete","Use "+quote(product)+" as the starting point for a first offer.",
    "Sketch what one customer would get and ask who would find it most useful.",[product]);
  const unresolved=m.coverage.filter(r=>!["declined","not_applicable"].includes(r.status) &&
    (r.area<=15||names) && !(r.field==="naming"&&m.startingFromScratch&&r.status==="missing") &&
    (!sources(r.field).some(s=>s.kind==="Plan"||s.kind==="Direct")||conflicts.has(r.field))).map(r=>label(r.field));
  const sections=[
    ["The idea","brand","offer","origin","founder"],
    ["Who it helps","audience","need","difference","competitors"],
    ["How it should feel","values","personality","feeling"],
    ["Reaching customers","launch","price","channels","reach","vision"],
    ["Naming direction","naming","ideas","admired","style","roots","limits"],
  ].map(([title,...fields])=>({title,sources:sources(...fields)})).filter(x=>x.sources.length);
  const recommendation=directions.find(d=>d.sources.some(s=>s.field==="audience") &&
    d.sources.some(s=>["difference","need"].includes(s.field))) ?? directions[0];
  const supported=rows.filter(row=>row.value===1);
  // Concise wording can be precise. Invite a check on terse descriptions
  // without discounting a clear amount, place, channel or customer group.
  const check=rows.filter(row=>row.value<1 || row.sources.some(x=>
    ["need","difference","offer"].includes(x.field)&&normal(x.quote).split(" ").length<=3));
  const confidence={direct:supported.length,total:rows.length,review:check.map(row=>row.title)};
  return {score,confidence,rows,directions,sections,unresolved,recommendation,conflicts:[...conflicts].map(label),
    notesUsed:usable.filter(x=>x.note).length,notesTotal:m.topUp?.length??0,
    needsName:!!m.startingFromScratch&&names};
}
