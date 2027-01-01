import assert from "node:assert/strict";
import test from "node:test";
import {fullBoardPrompt,packageDirection} from "../src/lib/studio-live/artwork-direction";
import type {BoardArt} from "../src/lib/studio-live/moodboard";
import type {StudioBrief} from "../src/lib/studio-live/studio-director";

const colours=[{name:"Paper",role:"canvas",hex:"#FFF4D6"},{name:"Ink",role:"ink",hex:"#26211E"}];
const fonts=[{family:"Fraunces",role:"display",weight:700},{family:"DM Sans",role:"body",weight:400}];
function brief(heroes:string[],core:string):StudioBrief{
  return {name:"Near",core,publicTopic:"Independent makers",story:JSON.stringify({difference:"Folded paper."}),
    identity:JSON.stringify({fonts,colours}),logo:{id:"logo",digest:"a".repeat(64)},
    lock:{projectId:"p",sessionId:"s",identityDigest:"b".repeat(64),coreDigest:"c".repeat(64)},
    photoEvidence:{range:{heroes,proposals:[]},facts:[]}};
}
const art:BoardArt={
  evidence:"Folded paper",signature:"A change in scale.",light:"Early light.",headline:"Before eight",
  support:"Almost there.",composition:"A shared gesture connects two people.",
  moments:[
    {view:"action",job:"Recognise",subject:"At work",cue:"Time"},
    {view:"detail",job:"Inspect",subject:"The surface",cue:"Light"},
    {view:"context",job:"Locate",subject:"The neighbourhood",cue:"Place"}
  ],channel:"Public campaign.",posts:["First","Second","Third"].map(line=>({line,job:line,visual:line}))
};
const prompt=(b:StudioBrief,scene="Two hands meet.",a=art)=>fullBoardPrompt(b,scene,a,true);
const facts=(text:string)=>JSON.parse(text.split("\n").at(-1)!);

test("A service follows the work, with no inferred package, pair or social profile",()=>{
  for(const heroes of [[],["Piano tuning"]]){
    const b={...brief(heroes,"The box office at a rehearsal hall."),publicTopic:"Music lessons"};
    const text=prompt(b,"We tune upright pianos before auditions.");
    assert.equal(facts(text).box,false);
    assert.match(text,/tune upright pianos before auditions/);
    assert.match(text,/service/);
    assert.doesNotMatch(text,/triptych|avatar|closures|presentation box|package bands|the pair|\bwe\b/i);
  }
});

test("A single product, an assortment and separate coffee packs retain their actual scope",()=>{
  const single=prompt(brief(["Chocolate"],"A folding paper box."));
  assert.match(single,/single confirmed product once/);
  const several=prompt(brief(["Dark chocolate","Milk chocolate","White chocolate"],"A windowed carton."));
  const individual=prompt(brief(["Beans","Drip bags"],"A stripe crosses the pouch and filter box."));
  for(const text of [single,several,individual]){
    assert.equal(facts(text).box,true);
    assert.doesNotMatch(text,/the pair|fitted interior|rigid box|box and lid|triptych/i);
  }
  assert.match(individual,/every confirmed product once/);
  assert.match(prompt(brief(["Oil","Balm"],"A shared presentation box.")),/feature the pair/);
});

test("Negative packaging instructions and known closures override construction suggestions",()=>{
  for(const rule of ["No box.","Without any cartons.","Don't use a presentation box.","Boxes are forbidden."]){
    const text=prompt(brief(["Notebook"],rule));
    assert.equal(facts(text).box,false);
    assert.doesNotMatch(text,/package bands|fitted interior|UNPRINTED/);
  }
  const b=brief(["Body oils"],"Glass bottles with ceramic droppers.");
  assert.doesNotMatch(packageDirection(b)[0].construction,/pump/);
  assert.match(prompt(b),/ceramic droppers/);
});

test("A family bakery retains its own story and selected channels",()=>{
  const origin="My family kneads rye dough before sunrise.";
  const b={...brief(["Rye loaves"],"A band of flour."),boardContext:{origin,channels:["Instagram"]}};
  const text=prompt(b,origin);
  assert.match(facts(text).relationship,/family kneads rye dough before sunrise/);
  assert.doesNotMatch(text,/Care passing|between generations|\bmy\b/i);
  assert.match(text,/three independent/i);
  const offline=prompt({...b,boardContext:{origin,channels:["No social media"]}});
  assert.equal(facts(offline).social,false);
  assert.doesNotMatch(offline,/triptych|avatar/);
  const withheld=prompt({...b,boardContext:{channels:[]}});
  assert.doesNotMatch(withheld,/family kneads|triptych/);
});

test("First person wording cannot leak through scene, approved context or supporting rules",()=>{
  const b:StudioBrief={...brief(["Shirts"],"We stitch long cotton cuffs."),
    approvedContext:"Our cuffs use river blue. We never use white thread.",
    developedCore:{elements:["imagery"],idea:"I fold the sleeve over a bicycle handle."}};
  const text=prompt(b,"I sew in the evening. Our cyclists ride in the rain.",{
    ...art,signature:"My double stitch.",composition:"We follow the shoulder line.",light:"Our window at dusk."});
  assert.doesNotMatch(text,/\b(?:we|our|my|i)\b/i);
  for(const cue of ["cotton cuffs","river blue","never use white thread","bicycle handle","in the evening",
    "ride in the rain","double stitch","shoulder line","window at dusk"])assert.ok(text.includes(cue),cue);
  assert.throws(()=>prompt({...b,approvedContext:"Reach us at test@example.com."}),/unsafe_studio_request/);
});
