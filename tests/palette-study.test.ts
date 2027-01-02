import assert from "node:assert/strict";
import test from "node:test";
import {logoColourOptions} from "../src/lib/identity-engine/logo-colour";
import {customPalette,paletteStudies} from "../src/lib/identity-engine/palette-study";
import {exactContrast} from "../src/lib/identity-engine/colour-math";
import {capture,initialCase,type CaseRecord} from "../src/lib/identity-engine/logo-case";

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

test("primary alone makes a readable logo proof and optional colours remain exact",()=>{
  const record=fixture(),base=paletteStudies(record)[0].id;
  for(const primary of ["#fff","#F00","#777777","#767676","#000000","a40E11"]){
    const {palette}=customPalette(record,{base,primary,secondary:"",accent:""});
    assert.ok(palette);
    assert.ok(palette.contrast>=4.5);
    assert.equal(palette.roles.reduce((acc,r)=>acc+r.proportion,0),100);
    assert.equal(logoColourOptions(palette)[0].ink,palette.custom!.primary);
    assert.ok(palette.roles.every(c=>palette.roles.slice(0,2).some(bg=>exactContrast(c.hex,bg.hex)>=4.5)));
  }
  const {palette}=customPalette(record,{base,primary:"#a40E11",secondary:"fff",accent:"#1C334E"});
  assert.ok(palette);
  assert.deepEqual(palette.roles.map(c=>c.hex),["#ffffff","#a40E11","#1C334E"]);
  assert.deepEqual(customPalette(record,palette.custom!).palette,palette);
  assert.ok(customPalette(record,{base,primary:"#001",secondary:"",accent:"#b02"}).palette);
});

test("custom colours cannot bypass protected choices, stale artwork or contrast",()=>{
  const record=fixture(),base=paletteStudies(record)[0].id;
  const values={base,primary:"#123",secondary:"",accent:""};
  for(const patch of [{primary:""},{primary:"#FFZZFF"},{secondary:"#122232"},{accent:"12345"},
    {accent:"#112233"},{secondary:"#fff",primary:"#777777"},{base:"missing"}]){
    assert.ok(customPalette(record,{...values,...patch}).error);
  }
  assert.ok(customPalette({...record,book:{}},values).error);
  for(const lock of ["keep","refine"] as const){
    record.source!.styleEvidence!.colourLock=lock;
    assert.ok(customPalette(record,values).error);
  }
});

test("saving a custom palette archives the selected values and clears downstream approvals",()=>{
  const record=fixture(),base=paletteStudies(record)[0];
  const link={logo:record.choice!,typeAt:record.typography!.at,at:"now"};
  const prior=capture(record,{palette:{...base,...link}},"Selected");
  const old={...prior,logoColour:{...logoColourOptions(base)[0],logo:link.logo,paletteAt:link.at,at:"now"},
    review:{...link,paletteAt:link.at},production:{} as NonNullable<CaseRecord["production"]>};
  const next=customPalette(old,{base:base.id,primary:"#123",secondary:"",accent:""});
  assert.ok(next.palette);
  const saved=capture(old,{palette:{...next.palette,...link}},"Changed");
  assert.equal(saved.events.at(-2)?.palette?.id,base.id);
  assert.equal(saved.events.at(-1)?.palette?.custom?.primary,"#112233");
  assert.equal(saved.logoColour,undefined);
  assert.equal(saved.production,undefined);
  assert.equal(saved.review,undefined);
});

test("TC04 keep both requested pigments or ask for a decision when no readable assignment fits",()=>{
  const set=paletteStudies(fixture("#853244","#33865A"));
  assert.equal(set.length,3);
  for(const option of set){
    assert.ok(["#853244","#33865A"].every(c=>option.roles.some(r=>r.hex===c)));
    assert.equal(option.roles.reduce((sum,r)=>sum+r.proportion,0),100);
    assert.ok(option.contrast>=4.5&&option.roles.length<=4);
    assert.ok(!option.conflict);
  }
  assert.ok(paletteStudies(fixture("#223344","#192839","#234567","#101215")).every(p=>p.conflict));
});

test("TC08 the owner must confirm the exact excluded pigment and that decision survives saving",()=>{
  const record=fixture("avoid #AA4400","avoid green");
  const input={base:paletteStudies(record)[0].id,primary:"#aa4400",secondary:"#FFFFFF",accent:""};
  const blocked=customPalette(record,input);
  assert.equal(blocked.palette,undefined);
  assert.equal(blocked.field,"primary");
  const confirmed=customPalette(record,{...input,confirmedColours:["#AA4400"]});
  assert.equal(confirmed.palette?.roles[1].hex,"#aa4400");
  assert.deepEqual(customPalette(record,confirmed.palette!.custom!),confirmed);
  assert.equal(customPalette(record,{...confirmed.palette!.custom!,primary:"#008800"}).field,"primary");
});

test("TC09 two inks and automatic accent are independent choices",()=>{
  for(const brief of ["restrained","bold"]){
    const record=fixture(brief);
    const input={base:paletteStudies(record)[0].id,primary:"#221144",secondary:"#FFFFFF",accent:""};
    const two=customPalette(record,{...input,accentMode:"none"}).palette!;
    assert.deepEqual(two.roles.map(r=>r.role),["canvas","ink"]);
    assert.equal(two.roles.reduce((sum,r)=>sum+r.proportion,0),100);
    assert.equal(customPalette(record,{...input,accentMode:"auto"}).palette?.roles.length,3);
    assert.equal(customPalette(record,input).palette?.roles.length,brief==="restrained"?2:3);
  }
});
