// Private review only. A new prompt digest is not a second allowance for a page.
import {lstatSync} from "node:fs";
import {join} from "node:path";
import {DatabaseSync} from "node:sqlite";
import type {JobIO} from "../../src/lib/studio-live/jobs";
import {openJournal,privateFolder,sha} from "./live-store";

const operations=["case:pages:plan",
  ...Array.from({length:11},(_,i)=>"case:pages:"+String(i+1).padStart(2,"0")),
  "case:pages:proof","case:pages:review"];

export function openPageJournal(directory:string,binding:string,reconcile?:string){
  if(typeof binding!=="string"||!binding.trim())throw Error("studio_journal_mismatch");
  const edition="pages-v1:"+sha(JSON.stringify([binding,operations]));
  privateFolder(directory);
  // Never open an older shoot for writing, even if given its original binding.
  const file=join(directory,"run.sqlite"),info=lstatSync(file,{throwIfNoEntry:false});
  if(reconcile&&!info)throw Error("studio_journal_mismatch");
  if(info){
    if(!info.isFile()||info.nlink!==1||info.uid!==process.getuid?.())throw Error("studio_journal_mismatch");
    const options={open:true,readOnly:true};
    const reader=new DatabaseSync(file,options);
    try{
      const jobs=reader.prepare("SELECT binding FROM jobs").all() as {binding:string}[];
      if(jobs.length!==1||jobs[0].binding!==edition)throw Error("studio_journal_mismatch");
    }finally{reader.close();}
  }
  const journal=openJournal(directory);
  try{
    if(reconcile){
      // An operator can count an interrupted plan as a full dispatch once.
      // Spend the remaining plan slot in place of the intermediate critique.
      const rows=journal.summary();
      if(rows.length!==1||rows[0].operation!==operations[0]||rows[0].status!=="reserved")
        throw Error("studio_journal_mismatch");
      journal.countLost(reconcile);
    }
    journal.resume(edition,operations.length,{});
    const {summary,close}=journal;
    const history=summary();
    const combined=history[0]?.status==="spent-unknown";
    const order=combined?[operations[0],...operations.slice(0,-2),operations.at(-1)!]:operations;
    const ok=(i:number,s:string)=>s===(combined&&i===0?"spent-unknown":"saved");
    if(history.some(({operation,status},i)=>operation!==order[i]||
      (i<history.length-1&&!ok(i,status))))throw Error("studio_journal_mismatch");
    const io:JobIO={
      ...journal.io,
      async reserve(operation,key){
        // Both this check and the insert run synchronously under one exclusive lock.
        // A failed or uncertain reply consumes its slot and stops the entire sequence.
        const rows=summary();
        if(rows.length>=operations.length||order[rows.length]!==operation||
          rows.some((r,i)=>!ok(i,r.status)))return false;
        return journal.io.reserve(operation,key);
      }
    };
    return {io,summary,close,combined};
  }catch(error){journal.close();throw error;}
}
