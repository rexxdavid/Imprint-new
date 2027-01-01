import assert from "node:assert/strict";
import test from "node:test";
import {createRequire} from "node:module";
import sharp from "sharp";
import {inspectProof,revisedDescription,checkArtworkPalette,hasProofReader,readProofText} from "../src/lib/studio-live/proof-inspection";
import {approvedStory} from "../src/lib/studio-live/studio-director";
import {readChoice} from "../src/lib/studio-live/contract";
import {advanceStudio,type StudioState} from "../src/lib/studio-live/studio-flow";

const brand={name:"Tide Works",core:"Keep the wave",identity:"{}"};
const library={...brand,name:"Little Loop",core:"Toy library"};
const reminder={title:"Reminder",purpose:"Due 12 January"};
const sign={title:"Shop sign",purpose:"Find the workshop"};
const mini={title:"Mini bar",purpose:"20 g sea salt"};
const bytes=Buffer.from("test");

test("approved passages retain paragraphs, audience and provenance across both case passes",()=>{
  const narrative="The morning begins.\n\nA customer arrives.";
  const audience="Hospital staff working overnight.";
  const brief=JSON.stringify({narrative,audience,positioning:"The best cup."});
  const story=approvedStory(brief,narrative.replace("\n\n"," "));
  assert.equal(story,narrative+"\n\n"+audience);
  assert.equal(approvedStory(brief,story),story);
  const chosen=approvedStory(brief,"The best cup.");
  assert.equal(approvedStory(brief,chosen),"The best cup.\n\n"+audience);
  assert.equal(approvedStory(JSON.stringify({narrative:story,audience}),"made up"),story);
  assert.equal(approvedStory(JSON.stringify({narrative,audience:"private contact me@domain.test"}),"made up"),narrative);
});

test("quantity changes revise only matching values and never infer a weight from a layout dimension",()=>{
  assert.deepEqual(revisedDescription(mini,"Replace 20 g with 25 g on this mini only."),{...mini,purpose:"25 g sea salt"});
  assert.deepEqual(revisedDescription(mini,"Move flavour to 50 pixels below seal."),mini);
  assert.deepEqual(revisedDescription(mini,"Do not change this to 25g."),mini);
  const two={title:"120 g family",purpose:"Include a 20g mini and 120 g family pack"};
  assert.deepEqual(revisedDescription(two,"20 g → 25 g"),{...two,purpose:"Include a 25 g mini and 120 g family pack"});
  assert.deepEqual(revisedDescription(two,"Change to 25g."),two);
});

test("corrections require a matching source, compatible units and an explicit direction",()=>{
  for(const note of ["Add a comparison with the 80 g bar","Move the mini next to the 80 g pack",
    "Use 20 g instead of 25 g","Change to 25 ml","Replace 20 g with 25 ml","Replace 10 g with 25 g",
    "Do not replace 20 g with 25 g","Add 25 g of protein","Change to 25 g or 30 g"]){
    assert.deepEqual(revisedDescription(mini,note),mini,note);
  }
  for(const note of ["Use 25 g instead of 20 g","Change from 20 g to 25 g","Set the net weight to 25 g",
    "Please replace 20.00 g with 25 g.", "Change to 25 g"]){
    assert.deepEqual(revisedDescription(mini,note),{...mini,purpose:"25 g sea salt"},note);
  }
  const juice={title:"Bottle 200ml",purpose:"200 mL berry juice"};
  assert.deepEqual(revisedDescription(juice,"200 ml -> 25 cl"),{title:"Bottle 25 cl",purpose:"25 cl berry juice"});
});

test("equivalent decimals and nutrition rows still need visual inspection without blocking valid net weights",async()=>{
  for(const text of ["20 g · 2 g protein","20.0 g","20,00 g","Net wt 20 g\nProtein 2 g",
    "20 g net. Sugars 2 g","Net weight 20g\nNutrition per 100 g\nFat: 3.5 g"]){
    const flags=await inspectProof(brand,mini,bytes,async()=>text);
    assert.ok(!flags.reviewConflict,text);
    assert.match(flags.reviewCheck!,/printed amount/,text);
  }
  for(const text of ["Sea salt 80 g","20 g · 80 g","Net wt. 25 g · 20 g protein",
    "Net: 25 g protein · 20 g","20 g\nNet weight 20.5 g","20 g protein · 80 g net","20 ml"]){
    const flags=await inspectProof(brand,mini,bytes,async()=>text);
    assert.match(flags.reviewConflict!,/amount/,text);
  }
});

test("visible conflicts block mismatched signage, sale offers, due dates and weights",async()=>{
  assert.match((await inspectProof(brand,sign,bytes,async()=>"Old Wave\nShop sign")).reviewConflict!,/sign/);
  assert.match((await inspectProof(library,reminder,bytes,async()=>"Buy a train today")).reviewConflict!,/sales/);
  assert.match((await inspectProof(library,reminder,bytes,async()=>"Due 13 January")).reviewConflict!,/date/);
  assert.match((await inspectProof(brand,mini,bytes,async()=>"120g sea salt")).reviewConflict!,/amount/);
  assert.ok(!(await inspectProof(brand,mini,bytes,async()=>"Mini 20g")).reviewConflict);
  assert.ok(!(await inspectProof(brand,sign,bytes,async()=>"Tide Works\nShop sign")).reviewConflict);
  assert.ok(!(await inspectProof(library,reminder,bytes,async()=>"Due 12 January")).reviewConflict);
  assert.match((await inspectProof({...brand,core:"Keep product name below the seal"},{title:"Pouch",purpose:"Tea"},bytes,async()=>"")).reviewCheck!,/clearance/);
});

test("an unavailable image reader requires explicit inspection and cannot override a known mismatch",async()=>{
  const lock={projectId:"p",sessionId:"s",identityDigest:"d".repeat(64),coreDigest:"c".repeat(64)};
  const flags=await inspectProof(brand,sign,bytes,async()=>"");
  assert.ok(flags.reviewCheck);
  const applications=[1,2,3].map(id=>({...flags,lock,id:String(id),title:"View "+id,purpose:"Show "+id,
    boardId:"B",boardDigest:"b".repeat(64),asset:{id:String(id),digest:String(id).repeat(64)}}));
  const review:StudioState={lock,stage:"review",revision:5,boards:[],changes:[],applications};
  const action=(inspected:unknown)=>readChoice({version:lock.identityDigest,revision:5,event:{type:"approve",inspected}})!.event;
  assert.deepEqual(action("true"),{type:"approve"});
  assert.deepEqual(action(true),{type:"approve",inspected:true});
  assert.throws(()=>advanceStudio(review,lock,5,{type:"approve"}),/inspection_required/);
  assert.equal(advanceStudio(review,lock,5,{type:"approve",inspected:true}).stage,"building");
  const conflict={...review,applications:applications.map(a=>({...a,reviewConflict:"Incorrect sign."}))};
  assert.throws(()=>advanceStudio(conflict,lock,5,{type:"approve",inspected:true}),/proof_conflict/);
});

test("a broad extra ink in a restricted two-colour direction cannot reach selection",async()=>{
  const palette={...brand,identity:JSON.stringify({avoid:["third colour"],colours:[{hex:"#112e43"},{hex:"#fffaf0"}]})};
  const image=await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#fffaf0"/><circle cx="260" cy="160" r="88" fill="#ff2211"/></svg>')).removeAlpha().raw().toBuffer();
  assert.throws(()=>checkArtworkPalette(image,palette),/unapproved_flat_ink/);
  assert.doesNotThrow(()=>checkArtworkPalette(image,brand));
});

test("An ambiguous cent suffix requires a clearer isolated reading before replacing it",async()=>{
  const {recheckCents}=createRequire(import.meta.url)("../scripts/local-proof-ocr.cjs");
  const text="BODY OIL\n\n11¢ 2:\n\nSHEA-BAOBAB BALM";
  const line={text:"11¢ 2:\n\n",words:[
    {text:"11¢",confidence:62,bbox:{x0:573,y0:817,x1:649,y1:890}},{text:"2:",confidence:54}]};
  const original={text,blocks:[{paragraphs:[{lines:[line]}]}]};
  const letters=async()=>({text:"ler\n",confidence:75});
  assert.equal(await recheckCents(original,letters),text.replace("11¢","ler"));
  for(const second of [{text:"11¢",confidence:99},{text:"11",confidence:97},{text:"oil",confidence:60},
    {text:"",confidence:99},{text:"$12",confidence:85}])
    assert.equal(await recheckCents(original,async()=>second),text);
  assert.equal(await recheckCents(original,async()=>{throw Error("read failed");}),text);
  for(const price of ["11¢","11¢ 2: remaining","₦19,000","11¢ 2:\n\n11¢"])
    assert.equal(await recheckCents({...original,text:price},letters),price);
  line.words[0].confidence=90;
  assert.equal(await recheckCents(original,letters),text);
});

test("A split accent and detached colon can trigger a crop, never erase an actual price",async()=>{
  const {recheckCents}=createRequire(import.meta.url)("../scripts/local-proof-ocr.cjs");
  // Sparse text output on the smaller label in the Ìlérí case-study cover.
  const text="BODY OIL\n\n11¢ 2 :\n\nSHEA-BAOBAB BALM";
  const words=[
    {text:"11¢",confidence:0,bbox:{x0:745,y0:573,x1:795,y1:622}},
    {text:"2",confidence:27,bbox:{x0:819,y0:586,x1:831,y1:596}},
    {text:":",confidence:43,bbox:{x0:916,y0:593,x1:918,y1:614}},
  ];
  const scan=(tokens=words)=>({text,blocks:[{paragraphs:[{lines:[{text:"11¢ 2 :\n",words:tokens}]}]}]});
  const letters=async(rectangle:unknown)=>{
    assert.deepEqual(rectangle,{left:721,top:544,width:98,height:107});
    return {text:"ler",confidence:76};
  };
  assert.equal(await recheckCents(scan(),letters),text.replace("11¢","ler"));
  for(const result of [{text:"11¢",confidence:98},{text:"11",confidence:91},{text:"ler",confidence:69}]){
    assert.equal(await recheckCents(scan(),async()=>result),text);
  }
  for(const change of [
    (copy:typeof words)=>{copy[0].confidence=80;},
    (copy:typeof words)=>{copy[1].bbox.y1=622;},
    (copy:typeof words)=>{copy[2].bbox.x0=835;},
    (copy:typeof words)=>{copy[2].text="left";},
  ]){
    const copy=structuredClone(words);
    change(copy);
    let attempts=0;
    assert.equal(await recheckCents(scan(copy),async()=>{attempts++;return {text:"ler",confidence:76};}),text);
    assert.equal(attempts,0);
  }
});

test("installed worker OCR reads a mismatched sign and sales text from real proof pixels",
  {skip:!hasProofReader()},async()=>{
    const picture=(text:string)=>sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1536" height="1024"><rect width="100%" height="100%" fill="white"/><text x="100" y="350" font-family="sans-serif" font-size="105" fill="black">'+text+'</text></svg>')).png().toBuffer();
    assert.ok((await inspectProof(brand,sign,await picture("Old Wave"))).reviewConflict);
    assert.ok((await inspectProof(library,reminder,await picture("Buy a train today"))).reviewConflict);
    assert.ok(!(await inspectProof(brand,sign,await picture("Tide Works"))).reviewConflict);
    assert.match(await readProofText(await picture("Tide Works")),/Tide Works/);
    assert.match((await inspectProof(brand,mini,await picture("Net weight 80 g"))).reviewConflict??"",/amount/);
  });


test("A suspected colour code needs a matching second reading and never clears a neighbouring price",async()=>{
  const {recheckSwatch}=createRequire(import.meta.url)("../scripts/local-proof-ocr.cjs");
  const token="#1C1€1C",text="Ink\n\n"+token+"\n\nDelivery €12";
  const scan=(value=text,confidence=42)=>{
    const word={text:token,confidence,bbox:{x0:669,y0:1074,x1:781,y1:1095}};
    return {text:value,blocks:[{paragraphs:[{lines:[{text:token,words:[word]}]}]}]};
  };
  const agree=async(rect:unknown)=>{
    assert.deepEqual(rect,{left:661,top:1066,width:128,height:37});
    return {text:"#1C1C1C\n",confidence:89};
  };
  assert.equal(await recheckSwatch(scan(),agree),"Ink\n\n#1C1C1C\n\nDelivery €12");
  for(const result of [{text:"#1C1C1C",confidence:84},{text:"#1C1C2C",confidence:99},
    {text:"€12",confidence:100},{text:token,confidence:98}]){
    assert.equal(await recheckSwatch(scan(),async()=>result),text);
  }
  assert.equal(await recheckSwatch(scan(),async()=>{throw Error("offline");}),text);
  for(const sample of [scan(text,88),scan("€12"),scan("Price "+token),scan(token+"\n"+token)]){
    let calls=0;
    assert.equal(await recheckSwatch(sample,async()=>{calls++;return {text:"#1C1C1C",confidence:96};}),sample.text);
    assert.equal(calls,0);
  }
});
