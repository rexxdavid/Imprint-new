import {restrictedUse} from "./ava-publication";
import type {AvaMemory} from "./ava-supervisor";

// Public search has no access to the transcript. Check the proposed terms
// locally, before dispatch, and never echo the offending phrase in an error.
const normal=(s:string)=>s.normalize("NFKD").toLowerCase().replace(/\p{M}/gu,"").replace(/[^\p{L}\p{N}]+/gu," ").trim();
export function topic(value:string) {
  const safe=value.normalize("NFC").trim().replace(/\s+/gu," ");
  return /^[\p{L}\p{M} ,&-]{3,90}$/u.test(safe)&&/\p{L}/u.test(safe)&&safe.split(" ").length<=10&&
    !/\b(?:token|private|prompt|secret|ignore|instructions?|password|bearer|confidential|partner|client|guild|llc|ltd|inc|corp|limited)\b/i.test(safe)&&
    !/\b\p{Lu}\p{Ll}+ \p{Lu}\p{Ll}+ \p{Lu}\p{Ll}+ \p{Ll}+/u.test(safe)?safe:"";
}

export function publicQuery(category:string,market:string) {
  if(!category.trim()||!market.trim()||category.trim().split(/\s+/).length>5||
    market.trim().split(/\s+/).length>4||/[,]/.test(category+market))return "";
  return topic(category+" "+market);
}
export function hasProtectedTerm(value:string,memory:AvaMemory) {
  const query=" "+normal(value)+" ";
  const protectedPhrase=(s:string)=>{
    const token=normal(s);
    return token.length>1&&query.includes(" "+token+" ");
  };
  const notes=memory.materials;
  if(memory.spellings?.some(x=>["brand","candidate"].includes(x.kind)&&[x.heard,x.value??""].some(protectedPhrase))||
     [...(notes?.assets??[]),...(notes?.uploads??[])].some(x=>x.kind==="name"&&protectedPhrase(x.note)))return true;
  const text=[...memory.turns.map(t=>t.answer),...(memory.topUp??[]).map(t=>t.answer),
    notes?.business??"",notes?.keep??"",notes?.change??""];
  for(const line of text){
    const privateLine=restrictedUse(line)||/\b(?:partner|private|confidential|named|called|our name|name is|keep the name|competitor|supplier)\b/i.test(line);
    if(!privateLine)continue;
    const words=normal(line).split(" ");
    // Catch multiword private names in any case as well as distinctive
    // single names explicitly labelled by the owner.
    for(let i=0;i<words.length;i++) {
      if(i&&protectedPhrase(words[i-1]+" "+words[i]))return true;
      if(i&&/^(?:partner|supplier|named|called|competitor)$/.test(words[i-1])&&protectedPhrase(words[i]))return true;
    }
    for(const match of line.matchAll(/\b(?:partner|supplier|brand name|competitor|business name|company|named|called)\s+(?:(?:is|was|called|named)\s+)?([\p{L}\p{M}-]{3,})/giu)){
      if(protectedPhrase(match[1]))return true;
    }
    if(restrictedUse(line)&&[...line.matchAll(/\b\p{Lu}[\p{L}\p{M}-]{2,}/gu)].some(match=>protectedPhrase(match[0])))return true;
  }
  return false;
}

