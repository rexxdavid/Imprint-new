import {restrictedUse} from "./ava-publication";
import {unsafePublicContact} from "./ava-privacy";

// This is a customer direction, not a claim about a name's etymology.
// Never infer a language from a brand name, address, place or script.
export function validCulture(s:unknown):s is string {
  return typeof s==="string" && s.length<=48 && !unsafePublicContact(s) && !restrictedUse(s) &&
    s===s.trim() && /^\p{L}[\p{L}\p{M} ’'-]{1,47}$/u.test(s) &&
    !/\b(?:ignore|instructions?|tokens?|password|secret|prompt|override|bearer|email|apikey)\b/iu.test(s);
}
const fold=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
let tags:Map<string,string>|undefined;
export function culturalLang(label:string):string|undefined {
  if(!label)return;
  if(!tags) {
    tags=new Map([["te reo maori","mi"],["dholuo","luo"],["haitian creole","ht"],["yoruba","yo"],
      ["wolof","wo"],["arabic","ar"],["filipino","fil"],["cebuano","ceb"],["mandarin","cmn"]]);
    if(typeof Intl.DisplayNames==="function"){
      const names=new Intl.DisplayNames(["en"],{type:"language",fallback:"none"});
      const letters="abcdefghijklmnopqrstuvwxyz";
      for(const a of letters) for(const b of letters){
        const name=names.of(a+b);
        if(name&&!tags.has(fold(name)))tags.set(fold(name),a+b);
      }
    }
  }
  return tags.get(fold(label));
}
