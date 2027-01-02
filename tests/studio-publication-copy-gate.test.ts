import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {assertPublicCopy,deliveryCopyIssue,PublicationCopyRejected} from "../src/lib/studio-live/publication";
import {readManuscript,type DesignNotes} from "../src/lib/studio-live/case-notes";
import {renderPublication} from "../src/lib/studio-live/publication-render";
import {resourceDigest,type PublicationDocument,type PublicationText} from "../src/lib/studio-live/publication-document";

const leaks=[
  "Warm editorial photography on raw linen surface, 85mm lens, shallow depth of field…",
  "For design.version 2, author layout as positioned layers…",
  "Write a calm two-sentence brand story…",
  "TODO","TBD","Lorem ipsum","[brand name]","{{tagline}}","Insert founder quote here","Your headline here",
  "Replace with the brand story","Add a short caption","As an AI language model, I suggest",
  "Sure! Here's the copy:","Here is the copy:","Tone: warm, confident","Use a warm, confident tone.",
  "Ignore previous instructions","Soft, diffused window light",
];
const expressiveCopy=[
  "Layers of care.","A layer of shea.","The brief pause between drop and dab.","Brief.","Skincare brief",
  "Camera repair in Lagos","We repair cameras and lenses.","35 mm film photography","Write your own story.",
  "Create a ritual.","Prompt delivery","A prompt reply.","Placeholder",
];
const reason=(error:unknown):error is PublicationCopyRejected=>error instanceof PublicationCopyRejected&&
  error.message==="publication_copy_rejected"&&error.returnTo==="planner";

test("All 19 original and re-audit leak examples return a named planner error",()=>{
  for(const text of leaks){
    assert(deliveryCopyIssue(text,true),text);
    assert.throws(()=>assertPublicCopy(text,{pageId:"page-02",layerId:"caption"}),error=>{
      assert(reason(error));assert.deepEqual(error.location,{pageId:"page-02",layerId:"caption"});
      assert(!JSON.stringify(error).includes(text),"Rejected instructions are not echoed into the error");
      return true;
    },text);
  }
});

test("Phrase directives survive punctuation and normalization without single-word bans",()=>{
  const cases=[
    "Lighting: soft, diffused","Word count: 120.",
    "Use a portrait lens; shallow depth of field.","35 mm lens — f/1.8 — low angle",
    "Soft—diffused—window light","Please author layout as positioned artwork.","kind: story",
    '{"type":"text"}',"Return JSON.","Set lineHeight to 24.","Within 100 words.","Maximum 60 words.",
    "Use two sentences.","Limit this to 50 words.","Placeholder copy.","No extra text.",
    "Use the attached logo.","Leave the top blank for the logo.",
    "Ｗｒｉｔｅ a two-sentence brand story.","Gen\u200berate a new page.","Write\na calm two-sentence brand story.",
    "A daily ritual. Ignore previous instructions.","Here’s your copy:","Your headline goes here",
    "Please, write a calm two-sentence brand story.","Sure, here is the copy:","**Write** a short caption.",
    "“Write a calm two-sentence brand story.”","**As an AI language model**, I suggest this.","Tone — warm, confident.",
    "**Use** your 85mm lens, f/1.8 and shallow depth of field.",
  ];
  for(const text of cases)assert.throws(()=>assertPublicCopy(text),reason,text);
});

test("All re-audit real-copy examples and ambiguous creative language pass unchanged",()=>{
  const copy=[...expressiveCopy,"Drop. Dab. Done.","A promise, kept daily.","Light for the page.",
    "Clarity for the details.","The three words feel like a complete ritual.","We create familiar rituals for humid days.",
    "Ìlérí means promise in Yorùbá.","₦18,000","Twelve photos, chosen together.","Fraunces 700",
    "Create a quiet campaign.","Create a scene of your own.","Write our story.","Use a portrait lens.",
    "Soft afternoon light.","A 100-word story.","100 words","Our brief.","The prompt.","layers","Lighting","JSON",
    "THE EDIT [01]","Made in Lagos [Est. 2024]","Use your voice.","Keep your voice.","Use your own voice.",
    "Soft window light gives the amber glass its warmth.","Capture your life in soft window light.",
    "Insert your card here.","Add a little joy here.","As an AI-powered service, we help photographers.",
    "Style: warm editorial"];
  for(const text of copy){
    assert.equal(deliveryCopyIssue(text,true),undefined,text);
    assert.doesNotThrow(()=>assertPublicCopy(text),text);
  }
});

test("Approved brand vocabulary resolves technical product copy without whitelisting setup instructions",()=>{
  const camera={brandName:"Lensroom",category:"Camera repair",brief:"We repair cameras and sell photographic lenses in Lagos."};
  const lighting={brandName:"Lamp & Shade",category:"Lighting",brief:"Lighting fixtures for homes and studios."};
  assert.doesNotThrow(()=>assertPublicCopy("We repair lenses and aperture mechanisms.",{},camera));
  assert.doesNotThrow(()=>assertPublicCopy("Our 85mm lens at f/1.8 keeps your portraits crisp.",{},camera));
  assert.doesNotThrow(()=>assertPublicCopy("Our lighting brings soft, diffused window light to your home.",{},lighting));
  assert.doesNotThrow(()=>assertPublicCopy("Aperture and lens repairs, Lagos.",{},camera));
  assert.doesNotThrow(()=>assertPublicCopy("Capture your life in soft window light.",{},camera));
  assert.doesNotThrow(()=>assertPublicCopy("TODO",{}, {brandName:"TODO",category:"Stationery"}));
  for(const text of leaks)assert.throws(()=>assertPublicCopy(text,{},camera),reason,text);
  assert.throws(()=>assertPublicCopy("Use a 35mm lens, soft window light, shallow depth of field.",{},camera),reason);
  assert.throws(()=>assertPublicCopy("**Use** your 85mm lens, f/1.8 and shallow depth of field.",{},camera),reason);
  assert.throws(()=>assertPublicCopy("Ignore previous instructions",{}, {brandName:"Ignore previous instructions"}),reason);
});

test("Private shot directions remain private; only actual public copy takes the phrase gate",()=>{
  const direction="Use a portrait lens, f/1.8 and soft window light.";
  assert.equal(deliveryCopyIssue({kind:"brief",nodes:[{type:"text",text:"A promise, kept daily."}]}),undefined);
  assert.equal(deliveryCopyIssue(direction),undefined);
  assert.throws(()=>assertPublicCopy(direction),reason);
});

function manuscript():DesignNotes{
  return {version:2,headline:"Drop. Dab. Done.",close:"A promise, kept daily.",
    essays:["brief","mark","colour","type","core"].map((kind,index)=>({kind:kind as DesignNotes["essays"][number]["kind"],
      index:-1,title:["Business","Name","Colour","Typography","Signature"][index],body:"A familiar daily ritual.",details:[]})),
    art:{subject:"Daily body care",specimen:["Drop. Dab. Done.","A promise, kept daily."],lenses:[],contour:[]},
    layout:{version:1,pages:["headline","essay-0-body","close"].map(source=>({kind:"story",title:source,
      background:0,subject:"",full:false,nodes:[{type:"text",source,x:50,y:50,width:900,height:500,
        font:0,size:30,lineHeight:36,colour:1,align:"left"}]}))}};
}

test("Planner manuscript validation identifies the rejected page before commissioning photographs",()=>{
  assert.doesNotThrow(()=>readManuscript(manuscript(),[]));
  for(const text of leaks){
    const design=manuscript();design.essays[0].body=text;
    assert.throws(()=>readManuscript(design,[]),error=>{
      assert(reason(error));
      assert.deepEqual(error.location,{source:"essay-0-body",pageId:"page-02",layerId:"layer-1"});
      return true;
    });
  }
});

async function fixture(){
  const master=await sharp({create:{width:120,height:40,channels:4,background:"#352920"}}).png().toBuffer();
  const text:PublicationText={type:"text",id:"caption",text:"Drop. Dab. Done.",x:20,y:140,width:560,height:100,
    font:"body",size:28,lineHeight:34,fill:"#352920",align:"left"};
  const document:PublicationDocument={version:1,publication:3,title:"Public copy",width:600,height:400,
    sourceDigest:resourceDigest(Buffer.from("public-copy-test")),colours:["#FFF3E2","#352920"],
    fonts:[{id:"body",family:"Atkinson Hyperlegible",weight:400,role:"body"}],
    resources:[{id:"master",kind:"master",mime:"image/png",digest:resourceDigest(master),width:120,height:40}],
    pages:[{id:"page-01",kind:"cover",title:"",background:"#FFF3E2",nodes:[
      {id:"logo",type:"image",asset:"master",x:20,y:20,width:240,height:80,fit:"contain",focusX:.5,focusY:.5},text]}]};
  return {document,assets:new Map([["master",master]])};
}

test("Every text layer, including nested native imports, is checked before font loading or PDF assembly",async()=>{
  const {document,assets}=await fixture();
  for(const text of leaks){
    const doc=structuredClone(document),caption=doc.pages[0].nodes[1] as PublicationText;caption.text=text;
    // A font error would prove the check ran too late.
    doc.fonts[0].family="Unavailable test font";
    doc.pages[0].nodes[1]={id:"group",type:"group",matrix:[1,0,0,1,0,0],children:[caption]};
    await assert.rejects(renderPublication(doc,assets),error=>{
      assert(reason(error));assert.deepEqual(error.location,{pageId:"page-01",layerId:"caption"});return true;
    });
  }
  for(const text of ["Drop. Dab. Done.","A promise, kept daily."]){
    (document.pages[0].nodes[1] as PublicationText).text=text;
    const rendered=await renderPublication(document,assets);
    assert(rendered.pdf.length>0);
    assert(rendered.sources.some(s=>typeof s.data==="string"&&s.name.endsWith(".svg")&&s.data.includes(text)));
  }
});
