import assert from "node:assert/strict";
import test from "node:test";
import {rankType,studyFonts,typeSampleText,type FontMeasure} from "../src/lib/identity-engine/type-specimens";
import {initialCase,type CaseRecord} from "../src/lib/identity-engine/logo-case";

const choice={index:0,version:0};
const optics={sampled:true,aspect:4,roundness:.75,ink:.3};
function study(typeSignals:string[]=[]):CaseRecord{
  const brief={name:"Àmì",business:"Independent editions.",audience:"Readers",personality:"Quiet",
    meaning:"Àmì starts with a mark. · A clipped excer",positioning:"Book design",research:"",avoid:"",use:"Printed covers",
    preference:"open" as const,format:"open" as const};
  const record=initialCase(brief,"press",{nameSource:"kept",sourceRevision:"test",brief,publicTopic:"press",sources:[],
    styleEvidence:{colourLock:"open",typeLock:"open",typeSignals,colourSignals:[],research:["editorial"]}});
  return {...record,choice,study:{costUSD:0,explored:3,findings:["Folded paper"],sources:[],
    directions:[{title:"The fold",construction:"A line.",idea:"A single page.",source:1,rationale:"Print"}]},
    book:{0:[{image:"local",model:"fixture",at:"today",costUSD:0}]}};
}
const measured:FontMeasure[]=studyFonts.map((f,i)=>({family:f.family,weight:700,nameAspect:2+i*.2,xHeight:.52,
  copyWidth:.5,stroke:.27}));
test("a full open catalogue yields 756 ordered pairs, six different families and an intact accented sample",()=>{
  const record=study(),before=structuredClone(record);
  const result=rankType(record,choice,measured,optics);
  assert.equal(result.families,28);
  assert.equal(result.pairs,756);
  assert.equal(new Set(result.options.flatMap(p=>[p.display,p.body])).size,6);
  assert.equal(typeSampleText(record.brief,record.study!.directions[0]),"Àmì starts with a mark.");
  assert.deepEqual(record,before);
});
test("use actual measurements, exclusions and available licensed faces only",()=>{
  const record=study(["avoid Inter","avoid Playfair Display"]);
  const result=rankType(record,choice,[...measured,{...measured[0],family:"Unapproved"}],optics);
  assert.equal(result.families,26);
  assert.deepEqual(rankType(record,choice,[measured[0]],optics).options,[]);
  assert.equal(rankType(study(["avoid international clichés"]),choice,measured,optics).families,28);
  assert.notDeepEqual(rankType(study(),choice,measured,{...optics,aspect:2}).options,
    rankType(study(),choice,measured,{...optics,aspect:7}).options);
});
test("reopen a still-available pairing without silently replacing a missing font",()=>{
  const record=study();
  record.typography={logo:choice,display:"Figtree",body:"Lora",weight:700,rationale:"Headline",at:"today"};
  const ranked=rankType(record,choice,measured,optics);
  assert.ok(ranked.options.some(p=>p.display==="Figtree"&&p.body==="Lora"));
  const missing=rankType(record,choice,measured.filter(m=>m.family!=="Lora"),optics);
  assert.ok(missing.options.every(p=>p.body!=="Lora"));
  assert.equal(record.typography.body,"Lora");
});
