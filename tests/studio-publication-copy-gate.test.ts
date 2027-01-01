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
];
const reason=(error:unknown):error is PublicationCopyRejected=>error instanceof PublicationCopyRejected&&
  error.message==="publication_copy_rejected"&&error.returnTo==="planner";

test("Public copy gate blocks the three independently reported leaks and returns a named planner error",()=>{
  for(const text of leaks){
    assert(deliveryCopyIssue(text,true));
    assert.throws(()=>assertPublicCopy(text,{pageId:"page-02",layerId:"caption"}),error=>{
      assert(reason(error));
      assert.deepEqual(error.location,{pageId:"page-02",layerId:"caption"});
      assert(!JSON.stringify(error).includes(text),"Rejected instructions are not echoed into the error");
      return true;
    });
  }
});

test("Camera, model directions, schemas, length instructions and internal wording fail closed",()=>{
  const cases=["Use a portrait lens.","Camera: low angle.","Lighting from above.","Soft afternoon light.",
    "Shot at f/1.8.","Generate a new page.","Create a quiet campaign.","A new ritual. Write two lines about it.",
    "Please author layout as positioned artwork.","design.version 2","layers","kind: story",'{"type":"text"}',
    "Return JSON.","Set lineHeight to 24.","Within 100 words.","A 100-word story.","Word count: 120.","100 words","A caption of 80 words.",
    "Maximum 60 words.","Use two sentences.","Limit this to 50 words.","The prompt.","Our brief.","Placeholder copy.",
    "Ｗｒｉｔｅ a story.","Gen\u200berate a story.","Warm editorial\n85mm lens", "Write\na calm story."];
  for(const text of cases)assert.throws(()=>assertPublicCopy(text),reason,text);
});

test("Actual brand communication remains public copy; schema enum values are not copy",()=>{
  const copy=["Drop. Dab. Done.","A promise, kept daily.","Light for the page.","Clarity for the details.",
    "The three words feel like a complete ritual.","We create familiar rituals for humid days.",
    "Ìlérí means promise in Yorùbá.","₦18,000", "Twelve photos, chosen together.","Fraunces 700"];
  for(const text of copy)assert.doesNotThrow(()=>assertPublicCopy(text));
  assert.equal(deliveryCopyIssue({kind:"brief",nodes:[{type:"text",text:"A promise, kept daily."}]}),undefined);
  assert.equal(deliveryCopyIssue("Use a portrait lens."),undefined,"Private shot/revision notes retain their existing checks");
  assert.throws(()=>assertPublicCopy("Use a portrait lens."),reason,"The same directions cannot be displayed as copy");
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
