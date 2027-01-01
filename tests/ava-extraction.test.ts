import assert from "node:assert/strict";
import test from "node:test";
import {initialMemory,type AvaMemory} from "../src/lib/ava-supervisor";
import {namingInputs} from "../src/lib/naming-state";
import {suggestNamingField} from "../src/lib/naming-fill";
import {add} from "./naming-fixtures";
import {replies,type Reply} from "./ava-extraction-fixtures";

// Measure a specific boundary. The assessor already supplied a field and
// status. Its quote is the entire English reply, never the expected answer.
// No live model, speech recognition, owner edits or external services.
function extract([field,answer,,correction]:Reply){
  const m:AvaMemory={...initialMemory(),done:true,focus:"",question:"",startingFromScratch:true};
  add(m,"brand","confirmed","We supply small businesses.");
  if(correction)add(m,field,"confirmed",{
    launch:"Old Town",price:"Premium",channels:"Resellers",audience:"Retired teachers",
  }[field]);
  add(m,field,correction??"confirmed",answer);
  const n=namingInputs(m);
  return suggestNamingField(field==="launch"?"market":field,{...n,include:n.fields.map((_,i)=>i)});
}

// Preserve casing, accents, currency, prices and internal punctuation.
const compare=(s:string)=>s.normalize("NFC").trim().replace(/[.!]+$/u,"");

test("English field extraction benchmark with explicit labels and abstentions",()=>{
  const totals=new Map<string,{count:number,missed:number}>();
  const misses:string[]=[];
  const samples=new Set<string>();
  for(const [setting,rows] of Object.entries(replies)){
    assert.equal(rows.length,50,setting);
    for(const [i,row] of rows.entries()){
      const [field,answer,expected,correction]=row;
      const actual=extract(row);
      const missed=compare(actual)!==compare(expected);
      assert.ok(!samples.has(answer),"Duplicate reply "+answer);
      samples.add(answer);
      for(const key of ["Overall",setting,field,correction??"confirmed",expected?"positive":"abstain"]){
        const stat=totals.get(key)??{count:0,missed:0};
        stat.count++;
        if(missed)stat.missed++;
        totals.set(key,stat);
      }
      if(missed)misses.push(JSON.stringify({id:setting+"-"+(i+1),field,correction,answer,expected,actual}));
    }
  }
  for(const [label,{count,missed}] of totals){
    const matched=count-missed;
    console.info(`Saved field extraction · ${label} · ${matched}/${count} (${(100*matched/count).toFixed(1)}%) · ${missed} missed`);
  }
  for(const row of misses)console.info("Missed · "+row);
  assert.equal(samples.size,250);
  assert.deepEqual(misses,[]);
});

