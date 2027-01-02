import { appearedInExperiments } from "../naming-archive";
import { studyNames } from "./studies";

export type GateOptions = {
  competitors:string[]; history:string[];
  language?:string; marksRequired?:boolean; lockedSpellings?:string[]; avoid?:string[];
  // An unspecified preference leaves questionable coinage for the critic.
  offer?:string; allowInvented?:boolean; coinedCandidates?:Set<string>;
};
export type GateResult = {name:string; reasons:string[]; warnings:string[]};

// Comparison only. Keep the original display spelling all the way to the critic.
export const identity=(s:string)=>s.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const words=(s:string)=>s.normalize("NFKD").toLowerCase().replace(/\p{M}/gu,"").replace(/[^\p{L}\p{N}]+/gu," ").trim();
const studies=new Set(studyNames.map(identity));

// Ava records a competitor answer as a quotation. Comparing a proposed name
// to the entire sentence would let even an exact match through. Keep named
// spans intact so "Blue Bottle Coffee" never vetoes "Blue" on its own.
const contextWords=new Set((
  "a an the i we our my me us it you they them their this those there someone some people customers others other "+
  "is are have has be would could can do does know think say maybe probably mostly mainly also just like "+
  "competitor competitors competition alternative alternatives rival rivals company companies business businesses "+
  "brand brands local nearby big bigger small major main similar direct online street down road area market "+
  "shop shops store stores supermarket supermarkets vendor vendors seller sellers restaurant restaurants cafe cafes "+
  "bakery bakeries bank banks fintech app apps food delivery service services chain chains and or of for in "+
  "no none nobody nothing anyone any unknown sure idea not yet really ones one tbd skip yes well honestly "+
  "actually from where when stuff elsewhere next door groceries retail retailers traders coffee studio studios "+
  "don t s ve d ll re m doesn haven isn names larger two three four few several"
).split(" "));
const rivalCue=/\b(?:(?:competitors?|competition|rivals?|alternatives?|brands?)\b.{0,40}?\s+(?:are|is|include[sd]?|would be)|compete[s]?\s+(?:directly\s+)?(?:with|against)|compared? (?:to|with)|(?:buy|order|shop|get it) from|up against|similar to|such as|called|like)\s+/iu;
const quotedName=/(“[^”\n]+”|"[^"\n]+"|‘[^\n]+?’(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])'[^\n]+?'(?![\p{L}\p{N}]))/gu;
const contextOnly=(s:string)=>words(s).split(" ").every(w=>contextWords.has(w));

export function ownerRivals(quotes:string[]):string[] {
  const found=new Map<string,string>();
  const add=(raw:string)=>{
    const name=raw.trim().normalize("NFC").replace(/\s+/g," ");
    const id=identity(name);
    if(!id||found.has(id)||name.length>64||name.split(" ").length>6||
      !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .’'&+-]*$/u.test(name)||!/\p{L}/u.test(name))return;
    if(contextOnly(name))return;
    found.set(id,name);
  };
  for(const quote of quotes){
    // Protect quoted phrases before splitting a spoken or written list.
    const pieces=quote.normalize("NFC").split(quotedName);
    for(const [n,piece] of pieces.entries()){
      const body=n%2?piece.slice(1,-1):piece;
      if(n%2&&!rivalCue.test(body)&&!/[;,]/.test(body)){add(body);continue}
      // A spaced ampersand may join two names in a list. Keep trade
      // suffixes, compact initials and quoted names together.
      const list=/[,;/|\n•]|\p{Ll}\p{Lu}/u.test(body)?
        body.replace(/\s+&\s+(?!(?:co|company|sons|partners|associates)\b)/gi,", "):body;
      for(const part of list.split(/[,;/|:!?\n•]+|\.(?=\s|$)|\s+[+–—-]\s+|\b(?:and|or|plus|versus|vs)\b/iu)){
        const clean=part.trim().replace(/^(?:\d+[.)]|[-*])\s*/,"");
        if(!clean||/[@<>]|www\.|^(?:but )?not\b|\b(?:is|are) not (?:a |our )?(?:rival|competitor)/i.test(clean))continue;
        const tail=clean.split(rivalCue).at(-1)?.trim()||clean;
        if(/^(?:in|near|around|across|from|based in)\s+/i.test(tail))continue;
        const text=tail.replace(/^(?:(?:also|maybe|probably|mainly|mostly|especially|the likes of)\s+)+/i,"")
          .split(/\s+(?:is|are|was|were|has|have|does|do|because|but|who|which|that|in|near|around|here|when|with|on|at|for the|for their)\b|\s*[(]/iu)[0];
        // Lowercase transcriptions can still supply a single unambiguous
        // name. In prose require actual capitalization, including iPhone.
        const tokens=text.trim().split(/\s+/);
        if(tokens.length===1||/^[\p{Ll}\p{M}\d'-]+ (?:bank|pay|mobile|foods?|kitchen|coffee|bakery|studios?)$/u.test(text)){add(text);continue}
        const title=(t:string)=>/[\p{Lu}\p{Lt}]/u.test(t);
        const start=tokens.findIndex((t,i)=>title(t)&&(!contextOnly(t)||
          (title(tokens[i+1]??"")&&!/^(?:our|my|we|i|they|other|also|like)$/i.test(t))));
        if(start<0)continue;
        let end=start+1;
        while(end<tokens.length&&(title(tokens[end])||
          (/^(?:&|of|for|de|la|the)$/.test(tokens[end])&&title(tokens[end+1]??""))))end++;
        add(tokens.slice(start,end).join(" "));
      }
    }
  }
  return [...found.values()];
}

// Port of palette-and-persona 8ad1fae0 src/lib/create.ts. The original
// deliberately matches whole words longer than three characters. A real word
// like "Family" or "Amplify" does not become generic because of its ending.
const filler=new Set([
  "brandify","nexa","nexus","lumina","lumen","nova","synergy","synergi","quantum","vertex","zenith",
  "apex","elevate","innov","optima","omni","aether","aura","evolve","infinit","sphere",
  "matrix","pulse","spark","fusion","vibe","hub","genius","smart","ai ","ly.","ify",
].filter(s=>s.trim().length>3));
export function isGenericName(name:string) {
  const tokens=words(name);
  return !tokens||/^(the )?(best|top|pro|global|digital)\b/.test(tokens)||
    tokens.split(" ").some(s=>filler.has(s))||
    /^(?:nexa|lumina|nexus|nova|synergi|synergy|quantum|smart|apex)(?:ai|pay|ify|tech|hub|labs?|bot|flow|app|genius)$/.test(identity(name));
}

// Ordinary English words that share the invented CVCVCV shape. Keep this
// list small: it only stops false gates, never supplies names.
const realCvWords=new Set([
  "banana","camera","cinema","tomato","potato","kimono","bikini","safari","salami",
  "wasabi","karate","pagoda","sonata","panini","casino","melody",
]);
// Empty invented salad: alternating consonant-vowel tokens with no English
// hook. Real compounds, surnames and dictionary words stay eligible.
export function isEmptyCoinage(name:string) {
  const tokens=words(name).split(" ").filter(Boolean);
  if(tokens.length!==1)return false;
  const key=identity(name);
  if(!/^[a-z]{6,8}$/.test(key)||realCvWords.has(key))return false;
  if(/^[bcdfghjklmnpqrstvwxyz][aeiou][bcdfghjklmnpqrstvwxyz][aeiou][bcdfghjklmnpqrstvwxyz][aeiou]$/.test(key))
    return true;
  return /(?:umi|umee|elo|avi|oru|avo|ivi)$/.test(key);
}

const moodboard=new Set([
  "linen","cotton","chambray","satin","porcelain","enamel","cashmere","velvet",
  "chiffon","organza","tulle","ceramic",
]);
function allowsMaterialOffer(offer:string) {
  return /\b(?:fashion|apparel|clothing|textile|fabric|linen|cotton|wear|beauty|skincare|cosmetic|fragrance|interior|furniture|ceramic|porcelain|homeware|decor|architecture|architect)\b/i.test(offer);
}
// Decor, textile and glaze vocabulary is filler unless the offer is actually
// in that category. Category-true material names remain available.
export function isOffCategoryFiller(name:string,offer="") {
  if(allowsMaterialOffer(offer))return false;
  return words(name).split(" ").some(token=>moodboard.has(token));
}

function campaign(name:string) {
  const normalized=words(name);
  return /[!?！？؟]/u.test(name)||normalized.split(" ").length>4||
    /^(?:in the meantime|have you eaten|you deserve|we (?:are|make|deliver|bring|do|build)|let s|lets|(?:have|did|do|can|are|would|will) you|(?:taste|feel|discover|try|find|unlock|own|order|keep|meet|make|get|enjoy|experience) (?:your|a|an|the|it|more|now|today)|(?:built|made|just) for you|buy now|order now|say hello to)\b/.test(normalized);
}

// Generic abstract Adjective + Noun poetry or band-name mashups are not
// wearable brands. Legitimate one-, two- and three-word names stay eligible.
const mashupMood=new Set([
  "velvet","quiet","dry","slant","tender","soft","pale","silent","hidden","distant",
  "faint","wild","gentle","hollow","lucid",
]);
const mashupMotion=new Set([
  "sprint","flash","lightning","rain","riot","current","orbit","arcade","thunder",
  "storm","echo","drift","haze","glow","pulse","flare",
]);
const mashupCraft=new Set(["pleat","seam","pocket","hem","cuff","dart","yoke"]);
export function isAbstractMashup(name:string) {
  const tokens=words(name).split(" ").filter(Boolean);
  if(tokens.length!==2)return false;
  const [left,right]=tokens;
  if(mashupMood.has(left)&&mashupMotion.has(right))return true;
  return mashupCraft.has(left)&&mashupMotion.has(right);
}

// Literal routine captions, desk instructions and ordering sentences are not
// brand names. One-, two- and three-word names with real brand world stay eligible.
export function isRoutineCaption(name:string) {
  const normalized=words(name);
  if(!normalized||normalized.split(" ").length<2)return false;
  if(/^(?:i ll have(?: one)?|i will have|make mine|save me(?: some)?|keep one(?: here)?|just add|give me|get me|nothing but|take five|ease into(?: it)?)\b/.test(normalized))
    return true;
  return /^(?:spoon then screen|mug before mail|kettle before calls|before the inbox|stir at eight|cup on cue|morning stock|workday refill|at the kettle|between calls|after the rush|nine sharp|the on switch|first stir|just add quiet)\b/.test(normalized);
}

// Deliberately narrow Latin-script sound key. This is a preliminary guard
// against obvious respellings. It does not establish pronunciation in a locale.
export function sound(key:string) {
  if(!/^[a-z]{4,}$/.test(key))return "";
  return key.replace(/^kn/,"n").replace(/^wr/,"r").replace(/ph/g,"f")
    .replace(/ck|kh|qu/g,"k").replace(/c(?=[iey])/g,"s").replace(/c/g,"k")
    .replace(/(?:oo|ou)/g,"u").replace(/(?:ee|ie)/g,"i").replace(/y$/,"i")
    .replace(/(.)\1+/g,"$1");
}

// Bounded edit distance, with adjacent transpositions. A single change in
// very short words is too broad to veto all of them.
export function near(a:string,b:string):boolean {
  const x=Array.from(a),y=Array.from(b);
  const shorter=Math.min(x.length,y.length), limit=shorter>=9?2:1;
  if(shorter<4||Math.abs(x.length-y.length)>limit)return false;
  let prev=y.map((_,i)=>i+1),prev2:number[]=[];
  prev.unshift(0);
  for(let i=1;i<=x.length;i++){
    const row=[i];
    let best=i;
    for(let j=1;j<=y.length;j++) {
      let d=Math.min(row[j-1]+1,prev[j]+1,prev[j-1]+Number(x[i-1]!==y[j-1]));
      if(i>1&&j>1&&x[i-1]===y[j-2]&&x[i-2]===y[j-1])d=Math.min(d,prev2[j-2]+1);
      row.push(d);
      best=Math.min(best,d);
    }
    if(best>limit)return false;
    prev2=prev;prev=row;
  }
  return prev[y.length]<=limit;
}

const compare=(name:string)=>{
  const key=identity(name);
  return {key,phone:sound(key)};
};
type Comparison=ReturnType<typeof compare>;
function overlap(a:Comparison,others:Comparison[],latinSound:boolean) {
  if(others.some(b=>a.key===b.key))return "exact";
  if(others.some(b=>near(a.key,b.key)))return "spelling";
  if(latinSound&&a.phone&&others.some(b=>a.phone===b.phone))return "sound";
  return "";
}

// If the candidate uses a locked term it must preserve the approved marks.
// Unrelated names need not incorporate the owner's term.
function changedMarks(name:string,locked:string) {
  const original=words(locked);
  if(!original)return false;
  const canonical=(s:string)=>s.normalize("NFD").toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu," ").trim();
  if(identity(name)===identity(locked))return canonical(name).replace(/ /g,"")!==canonical(locked).replace(/ /g,"");
  const n=canonical(name).split(" "), size=original.split(" ").length;
  for(let i=0;i+size<=n.length;i++) {
    const phrase=n.slice(i,i+size).join(" ");
    if(words(phrase)===original&&phrase!==canonical(locked))return true;
  }
  return false;
}

function affixes(name:string) {
  const key=identity(name.replace(/^the\s+/i,""));
  if(!/^[a-z]{4,}$/.test(key))return [];
  const parts=["first:"+key.slice(0,4),"last:"+key.slice(-4)];
  const prefix=/^(pay|moni|app|pro|neo|eco|cash|hub|tech)/.exec(key);
  const suffix=/(pay|app|hub|bot|ify|ly|ai|lab|co|pro)$/.exec(key);
  if(prefix)parts.push("prefix:"+prefix[0]);
  if(suffix)parts.push("suffix:"+suffix[0]);
  return parts;
}

// Trim only repeated structures past the cap. Re-check after trimming as
// the denominator is the surviving collection, not the raw batch.
function diversity(results:GateResult[]) {
  let active=results.filter(r=>!r.reasons.length);
  while(active.length>=4) {
    const counts=new Map<string,number>();
    const cap=Math.max(1,Math.floor(active.length*0.3));
    const kept=active.filter(r=>{
      const parts=affixes(r.name);
      if(parts.some(p=>(counts.get(p)??0)>=cap)){r.warnings.push("repeated_stem_or_suffix");}
      for(const p of parts)counts.set(p,(counts.get(p)??0)+1);
      return true;
    });
    if(kept.length===active.length)break;
    active=kept;
  }
}

export function excludesCoinage(avoid:string[]=[],instructions:string[]=[]) {
  return avoid.some(term=>/\b(?:invented|coined|made[- ]up|coinages?)\b/i.test(term))||
    instructions.some(text=>/\b(?:(?:no|avoid|without|exclude|never use|do not (?:use|want)|don['’]t (?:use|want)) (?:any )?(?:invented|coined|made[- ]up) (?:names?|words?)|real words only|only real words)\b/i.test(text));
}
export function gateNames(names:string[],opts:GateOptions):GateResult[] {
  const past=opts.history.map(compare).filter(x=>x.key);
  const rivals=opts.competitors.map(compare).filter(x=>x.key);
  const latinSound=!opts.language||/^english(?:\b|$)/i.test(opts.language);
  const avoids=(opts.avoid??[]).map(words).filter(Boolean);
  const noCoinage=opts.allowInvented===false||excludesCoinage(opts.avoid);
  const accepted:Comparison[]=[];
  const results:GateResult[]=names.map(name=>{
    const reasons:string[]=[],warnings:string[]=[];
    const fail=(reason:string)=>{if(!reasons.includes(reason))reasons.push(reason)};
    const item=compare(name);
    if(!item.key||name.length>48||name!==name.trim()||
      /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>@/\\]|www\.|https?:|\d{8}/iu.test(name)){
      fail("invalid_name");
      return {name,reasons,warnings};
    }
    if(isGenericName(name))fail("generic");
    const emptyCoinage=isEmptyCoinage(name);
    if(noCoinage&&(emptyCoinage||opts.coinedCandidates?.has(name)))fail("owner_exclusion");
    else if(!opts.allowInvented&&emptyCoinage)warnings.push("empty_coinage");
    if(isOffCategoryFiller(name,opts.offer??""))fail("off_category_filler");
    if(campaign(name))fail("campaign_phrase");
    if(isRoutineCaption(name))warnings.push("routine_caption");
    if(isAbstractMashup(name))warnings.push("abstract_mashup");
    if(studies.has(item.key)||appearedInExperiments(item.key))fail("research_reuse");
    // Preserve case boundaries before folding accents. "HarborFern" has
    // two words, while "Harborage" remains an unrelated complete token.
    const separated=words(name.replace(/([\p{Ll}\p{N}])(\p{Lu})|(\p{Lu})(\p{Lu}\p{Ll})/gu,"$1$3 $2$4"));
    if(avoids.some(word=>[words(name),separated].some(candidate=>(" "+candidate+" ").includes(" "+word+" "))||
      item.key===identity(word)))fail("owner_exclusion");
    if(opts.marksRequired&&!opts.language?.trim())fail("unconfirmed_language");
    if(opts.marksRequired&&!/\p{M}/u.test(name.normalize("NFD")))fail("missing_marks");
    if(opts.lockedSpellings?.some(term=>changedMarks(name,term)))fail("changed_spelling");
    if(opts.language)warnings.push("native_review");
    if(/(\p{L})\1{3,}/iu.test(name))fail("unstable_spelling");
    if(latinSound&&/^[a-z]+$/.test(item.key)) {
      if(!/[aeiouy]/.test(item.key)&&item.key.length>=5&&name!==name.toUpperCase())fail("opaque_cluster");
      else if(/[bcdfghjklmnpqrstvwxz]{5}/.test(item.key))warnings.push("check_pronunciation");
      if(/(?:ly|ify)$/.test(item.key))warnings.push("check_formulaic_ending");
    }
    for(const [tag,list] of [["history",past],["competitor",rivals],["batch",accepted]] as const){
      const hit=overlap(item,list,latinSound);
      if(hit)fail(tag+"_"+hit);
    }
    if(!reasons.length)accepted.push(item);
    return {name,reasons,warnings};
  });
  diversity(results);
  return results;
}
