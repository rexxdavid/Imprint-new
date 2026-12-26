import assert from "node:assert/strict";
import test from "node:test";
import {paletteStudies} from "../src/lib/identity-engine/palette-study";
import {exactContrast} from "../src/lib/identity-engine/colour-math";
import {initialCase,type CaseRecord} from "../src/lib/identity-engine/logo-case";

function fixture(...colourSignals:string[]):CaseRecord{
  const brief={name:"River Press",business:"Small press",audience:"Collectors",personality:"Editorial",
    meaning:"Folding paper",positioning:"Independent books",research:"",avoid:"",use:"Printed covers",
    preference:"open" as const,format:"open" as const};
  const choice={index:0,version:0};
  const record=initialCase(brief,"binding",{nameSource:"kept",sourceRevision:"one",brief,publicTopic:"binding",sources:[],
    styleEvidence:{colourLock:"open",typeLock:"open",typeSignals:[],colourSignals,research:["Plant fibres"]}});
  return {...record,choice,study:{costUSD:0,explored:3,findings:["Sunlight and shadows"],
    sources:[{title:"Reference",url:"https://example.org",description:"Steel tooling. Private anecdote."}],
    directions:[{title:"Drawn taut",construction:"Pull the thread.",idea:"Stitched line",source:1,rationale:"Binding"}]},
    book:{0:[{image:"local sketch",model:"test",at:"today",costUSD:0}]},
    typography:{logo:choice,display:"Playfair Display",weight:700,body:"Instrument Sans",rationale:"Fine strokes",
      at:"today",optics:{sampled:true,aspect:3.8,ink:.29,roundness:.3}}};
}

test("three local alternatives use only the chosen study and report readable text pairs",()=>{
  const record=fixture(),before=structuredClone(record);
  const studies=paletteStudies(record);
  assert.equal(studies.length,3);
  assert.equal(new Set(studies.map(p=>p.id)).size,3);
  assert.equal(new Set(studies.map(p=>p.roles.map(r=>r.hex).join())).size,3);
  assert.deepEqual(record,before);
  assert.deepEqual(studies,paletteStudies({...record,id:"other"}));
  for(const {roles,rationale,contrast} of studies){
    assert.deepEqual(roles.slice(0,2).map(r=>r.role),["canvas","ink"]);
    assert.equal(roles.reduce((sum,r)=>sum+r.proportion,0),100);
    assert.equal(contrast,exactContrast(roles[0].hex,roles[1].hex));
    assert.ok(contrast>=4.5);
    assert.match(rationale,/River Press/);
    assert.doesNotMatch(rationale,/Private anecdote|https|Reference/);
    for(const role of roles){
      assert.ok(role.proportion>0&&Number.isInteger(role.proportion));
      assert.match(role.hex,/^#[0-9a-f]{6}$/i);
      assert.ok(roles.slice(0,2).some(r=>exactContrast(role.hex,r.hex)>=4.5));
    }
  }
  assert.match(studies[0].rationale,/thread/);
  assert.match(studies[1].rationale,/steel/);
  assert.match(studies[2].rationale,/leaf/);
});

test("the cited research, sketch measurements, type weights and character of the brief change the comparison",()=>{
  const record=fixture(),initial=paletteStudies(record);
  const updated=structuredClone(record);
  updated.study!.sources[0].description="Water and waves.";
  assert.notDeepEqual(paletteStudies(updated)[1].roles,initial[1].roles);
  updated.source!.styleEvidence!.research=["Coffee"];
  assert.notDeepEqual(paletteStudies(updated)[2].roles,initial[2].roles);
  for(const changes of [{optics:{sampled:true,ink:.5,aspect:1,roundness:.88}},
    {weight:500},{bodyWeight:600},{display:"Nunito Sans"}]){
    const changed=paletteStudies({...record,typography:{...record.typography!,...changes}});
    assert.notDeepEqual(changed.map(p=>p.roles),initial.map(p=>p.roles));
  }
  assert.ok(paletteStudies(fixture("restrained")).every(p=>p.roles.length===2));
  assert.ok(paletteStudies(fixture("bold")).some(p=>p.roles.length===4));
  for(const signals of [["monochrome"],["black","white"]]){
    assert.ok(paletteStudies(fixture(...signals)).every(p=>p.roles.every(r=>
      r.hex.slice(1,3)===r.hex.slice(3,5)&&r.hex.slice(3,5)===r.hex.slice(5))));
  }
});

test("preserve requested HEX values exactly, including midtones, and respect exclusions",()=>{
  for(const hex of ["#000000","#ffffff","#00Ed96","#767676","#777777","#AF0b21"]){
    for(const style of ["bright","quiet"]){
      const choices=paletteStudies(fixture(style,hex));
      assert.equal(new Set(choices.map(p=>p.roles.map(r=>r.hex).join())).size,3);
      for(const p of choices){
        assert.ok(p.roles.some(r=>r.hex===hex),hex);
        assert.ok(p.contrast>=4.5);
        assert.ok(p.roles.slice(0,2).some(r=>exactContrast(hex,r.hex)>=4.5));
      }
    }
  }
  const record=fixture("#A40e11","avoid red","avoid #1a2B33","#1A2b33");
  record.brief.avoid="blue";
  const studies=paletteStudies(record);
  assert.doesNotMatch(JSON.stringify(studies),/#a40e11|#1a2b33|dyed thread|steel/i);
  assert.notDeepEqual(paletteStudies(fixture("teal"))[0].roles,paletteStudies(fixture("yellow"))[0].roles);
});

test("never suggest replacements for protected colours, missing artwork or a stale type pairing",()=>{
  const record=fixture();
  for(const patch of [{clientStudy:undefined},{book:{}},{choice:null},{typography:undefined},
    {typography:{...record.typography!,logo:{index:0,version:1}}}])
    assert.deepEqual(paletteStudies({...record,...patch}),[]);
  for(const lock of ["keep","refine"] as const){
    record.source!.styleEvidence!.colourLock=lock;
    assert.deepEqual(paletteStudies(record),[]);
  }
});
