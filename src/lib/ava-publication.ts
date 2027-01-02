// A quote may omit a restriction in the same answer. Test the complete turn
// before extracting anything that might become public-facing copy.
export function restrictedUse(answer:string):boolean {
  const instruction=/\b(?:do not|don['’]?t|never|please (?:do )?not|not to|must not|cannot|can['’]?t)\s+(?:ever\s+)?(?:publish|share|repeat|disclose|mention|quote|tell anyone|make (?:it|this|that) public|(?:include|display|use|print) (?:my|our|this|that|it|what I|the story|these details|anything I))\b/i;
  const confidence=/\b(?:keep (?:it|that|this|(?:my|our|the) [^.!?;\n]{1,64}?) (?:private|confidential|between us)|off the record|not for (?:publication|sharing|public use)|for your eyes only|strictly confidential|just between us|this is (?:private|confidential))\b/i;
  return instruction.test(answer)||confidence.test(answer);
}

// A founder can withdraw a detail while answering an unrelated question.
// Route explicit subjects locally, using the current field only for an
// unspecified boundary such as “Keep this private”.
export function restrictedFields(answer:string,focus:string) {
  const fields:string[]=[];
  const instruction=answer.split(/[.!?;\n]/).filter(restrictedUse).join(" ");
  if(/\b(?:audience|buyers?|customers?|clients?|purchasers?)\b/i.test(instruction))fields.push("audience");
  if(/\b(?:price|prices|pricing)\b/i.test(instruction))fields.push("price");
  if(/\b(?:location|city|launch market|first market)\b/i.test(instruction))fields.push("launch");
  if(/\b(?:distribution|stockists?|sales channels?|outlets?)\b/i.test(instruction))fields.push("channels");
  return fields.length ? fields : [focus];
}

// A direction may paraphrase any approved answer, so a narrower approval
// invalidates it. Treat withdrawal commands as private even when they name
// an individual or a place without using words like "story" or "origin".
const instructions=/\b(?:(?:do not|don['’]?t|never|must not|cannot|can['’]?t)\s+(?:ever\s+)?(?:use|include|print|display|mention|publish|share|repeat|quote|disclose|send)|remove|withdraw|forget|leave out|exclude|drop|omit|keep(?=[^.!?;\n]*\b(?:private|confidential|between us|out of)\b))\s+/gi;
const normal=(s:string)=>s.normalize("NFKD").toLowerCase().replace(/\p{M}/gu,"").replace(/[^\p{L}\p{N}]+/gu," ").trim();
function namingRestrictions(note:string){
  const targets:string[]=[];
  for(const m of note.matchAll(instructions)){
    // Ordinary naming preferences are useful direction for the generator.
    const phrase=note.slice((m.index??0)+m[0].length).split(/[.!?;\n]/,1)[0].replace(/\s+(?:private|confidential|between us|out of|from (?:the |my |our )?(?:brief|request|search|name)|in (?:the |my |our )?(?:name|brief|search))\b.*$/i,"");
    for(const part of phrase.split(/,|\b(?:and|or)\b/i)){
      if(/^(?:(?:a|the|any|generic|long|short|invented|common|overused|hard to pronounce) )*(?:puns?|acronyms?|names?|clich[eé]s?|numbers?|rhymes?|hyphens?|symbols?|initials?|abbreviations?|wordplay|slogans?|suffixes?|prefixes?|jargon)$/i.test(part.trim()))continue;
      const target=normal(part).replace(/^(?:(?:the|my|our|a|an|name|mention|anything|about|word|words|details|of|use|include|that|this) )+/,"").trim();
      if(target)targets.push(target);
    }
  }
  return targets;
}
export function privateNamingNote(note:string) {
  return restrictedUse(note)||namingRestrictions(note).length>0;
}
export function withholdStrategy(total:number,selected:number,note=""){
  return total!==selected||privateNamingNote(note);
}

// Run the same check against the actual selection on both sides. The
// customer can remove a matching answer or edit a public term before paying.
export function namingPrivacyConflicts(note:string,source:{fields:string[];evidence:string[]},
  include:number[],scope:Record<string,string|boolean>,language:string,spellings:string[]){
  const targets=namingRestrictions(note);
  const restricted=targets.length>0||restrictedUse(note);
  const family=restricted&&/\b(?:family|origin|story|past|background|history|aunt|uncle|mother|father|sister|brother|parents?|grandparents?)\b/i.test(note);
  const matches=(value:string)=>{
    const text=" "+normal(value)+" ";
    return targets.some(t=>{
      if(text.includes(" "+t+" "))return true;
      // “Forget the workshop at Copper Pier” can still conflict with a
      // separate “Copper Pier” market or spelling entry.
      const tail=t.split(/\s+(?:at|from|in|about|of)\s+/).at(-1)!;
      return tail!==t && text.includes(" "+tail+" ");
    });
  };
  const answers=include.filter(i=>(family&&source.fields[i]==="origin")||
    matches(source.evidence[i].split(" · ").slice(2).join(" ")));
  const fields=Object.keys(scope).filter(key=>{
    const value=scope[key];
    return key!=="balance"&&typeof value==="string"&&matches(value);
  });
  if(matches(language))fields.push("language");
  if(spellings.some(matches))fields.push("spelling");
  return {answers,fields,blocked:!!(answers.length||fields.length)};
}

