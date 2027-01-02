// Repair notes are warnings, never failures. They record an automatic correction
// so admin and the journey log can show what was accepted.
import {AsyncLocalStorage} from "node:async_hooks";
export type RepairNote={step:string;detail:string};
// Each run owns its queue, including across awaits. An aborted run must
// never leave notes for a different session or a subsequent request.
const queues=new AsyncLocalStorage<RepairNote[]>();
export function withRepairs<T>(work:()=>T):T {
  return queues.run([],work);
}

export function noteRepair(step:string,detail:string){
  const notes=queues.getStore();
  if(!notes)return;
  const clean=detail.replace(/\s+/gu," ").trim().slice(0,180);
  if(!step||!clean)return;
  notes.push({step:step.slice(0,48),detail:clean});
}

export function takeRepairs(){
  return queues.getStore()?.splice(0)??[];
}

export function trimText(value:string,max:number){
  const clean=value.normalize("NFC").trim().replace(/\s+/gu," ");
  if(clean.length<=max)return clean;
  const slice=clean.slice(0,max);
  const sentence=Math.max(slice.lastIndexOf(". "),slice.lastIndexOf("? "),slice.lastIndexOf("! "));
  if(sentence>=Math.floor(max*0.6))return slice.slice(0,sentence+1).trim();
  const word=slice.lastIndexOf(" ");
  return (word>=Math.floor(max*0.5)?slice.slice(0,word):slice).trim();
}

export function nearestChoice<T extends string>(raw:unknown,choices:readonly T[],fallback:T):{value:T;repaired:boolean}{
  if(typeof raw!=="string"||!raw.trim())return {value:fallback,repaired:true};
  const key=raw.normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g,"");
  const exact=choices.find(choice=>choice.toLowerCase().replace(/[^a-z0-9]+/g,"")===key);
  if(exact)return {value:exact,repaired:exact!==raw};
  const partial=choices.find(choice=>{
    const token=choice.toLowerCase().replace(/[^a-z0-9]+/g,"");
    return key.includes(token)||token.includes(key);
  });
  if(partial)return {value:partial,repaired:true};
  return {value:fallback,repaired:true};
}
