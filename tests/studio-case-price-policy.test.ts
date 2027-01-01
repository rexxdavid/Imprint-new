import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {assertPublicCopy,deliveryCopyIssue,PublicationCopyRejected} from "../src/lib/studio-live/publication";
import type {PublicationCopyContext,PublicationCopyLocation} from "../src/lib/studio-live/publication-copy";
import {readManuscript,type DesignNotes} from "../src/lib/studio-live/case-notes";
import {renderPublication} from "../src/lib/studio-live/publication-render";
import {resourceDigest,validatePublication,type PublicationDocument,type PublicationText} from "../src/lib/studio-live/publication-document";
import {produce,type JobIO} from "../src/lib/studio-live/jobs";
import type {DirectorConfig} from "../src/lib/studio-live/studio-director";
import type {CaseStoryboard} from "../src/lib/studio-live/case-storyboard";
import type {Project,RunData} from "../src/lib/studio-live/project";
import type {UsageEvent} from "../src/lib/ai-usage";

const prices=["₦18,000","$25","£40","from ₦…","N18,000","18k naira","Eighteen thousand naira","Price: 18,000"];
const location={pageId:"page-02",layerId:"caption"};
const cleanCopy="A small daily pleasure.";
const brief="Everyday clothing for neighbours. Positioning: ₦18,000; $25; £40.";
const caseContext:PublicationCopyContext={brandName:"Folio",brief,purpose:"case-study"};
const otherPurposes=["font-proof","brand-guidelines"] as const;

function rejectedAt(location:PublicationCopyLocation){
  return (error:unknown)=>{
    assert.ok(error instanceof PublicationCopyRejected);
    assert.equal(error.name,"PublicationCopyRejected");
    assert.equal(error.code,"publication_copy_rejected");
    assert.equal(error.message,"publication_copy_rejected");
    assert.equal(error.reason,"case study price");
    assert.equal(error.returnTo,"planner");
    assert.deepEqual(error.location,location);
    for(const price of prices)assert.ok(!JSON.stringify(error).includes(price),"Repair errors must not echo the rejected price");
    return true;
  };
}

function manuscript(applications:number[]=[]):DesignNotes{
  const essays=(["brief","mark","colour","type","core"] as const).map((kind,i)=>({kind,index:-1,
    title:["Everyday ease","The name","A warm contrast","Clear words","A quiet rhythm"][i],
    body:"Clothes for everyday life.",details:[] as string[]}));
  return {version:2,headline:cleanCopy,close:"Come as you are.",
    essays:[...essays,...applications.map(index=>({kind:"use" as const,index,title:"A daily detail "+index,
      body:"The name stays clear on the label.",details:[]}))],
    art:{subject:"Everyday clothing",specimen:["Come as you are.","Find your everyday fit."],lenses:[],contour:[]},
    layout:{version:1,pages:["headline","essay-0-body","close"].map(source=>({kind:"story",title:source,
      background:0,subject:"",full:false,nodes:[{type:"text",source,x:50,y:50,width:900,height:500,
        font:0,size:30,lineHeight:36,colour:1,align:"left"}]}))}};
}

async function nativeFixture(){
  const master=await sharp({create:{width:120,height:40,channels:4,background:"#173325"}}).png().toBuffer();
  const caption:PublicationText={id:"caption",type:"text",text:cleanCopy,font:"body",x:20,y:160,
    width:560,height:100,size:24,lineHeight:30,fill:"#173325",align:"left"};
  const document:PublicationDocument={version:1,publication:3,title:"Folio",width:600,height:400,
    sourceDigest:resourceDigest(Buffer.from("case-price-preflight")),colours:["#FFFFE2","#173325"],
    fonts:[{id:"body",family:"Fraunces",weight:700,role:"body"}],
    resources:[{id:"master",kind:"master",digest:resourceDigest(master),mime:"image/png",width:120,height:40}],
    pages:[{id:"page-02",kind:"story",title:"",background:"#FFFFE2",nodes:[
      {id:"logo",type:"image",asset:"master",x:20,y:20,width:240,height:80,fit:"contain",focusX:.5,focusY:.5},
      {id:"copy-group",type:"group",matrix:[1,0,0,1,0,0],children:[caption]}]}]};
  return {document,caption,assets:new Map([["master",master]])};
}

test("Currency amounts are rejected only in case-study public copy, even when the brief supplies them",()=>{
  for(const price of prices){
    assert.equal(deliveryCopyIssue(price,true,caseContext),"case study price");
    assert.throws(()=>assertPublicCopy(price,location,caseContext),rejectedAt(location),price);
    assert.equal(deliveryCopyIssue(price,true),undefined,price);
    assert.doesNotThrow(()=>assertPublicCopy(price),price);
    // Private metadata stays usable even when its enclosing job is a case study.
    assert.equal(deliveryCopyIssue(price,false,caseContext),undefined,price);
    for(const purpose of otherPurposes)
      assert.doesNotThrow(()=>assertPublicCopy(price,location,{...caseContext,purpose}),purpose+": "+price);
  }
  for(const text of ["Twelve photos, chosen together.","25 ml","Fraunces 700","Made in Lagos in 2024.","₦","150 ml","Est. 2024","No. 5","24/7"])
    assert.doesNotThrow(()=>assertPublicCopy(text,{},caseContext),text);
});

test("Case studies reject priced Naira spellings and keep expressive N-labels",()=>{
  for(const price of ["₦18,000","N18,000","N12k","from N5,000","18k naira","Eighteen thousand naira","Price: 18,000","NGN 18,000","$25"]){
    assert.equal(deliveryCopyIssue(price,true,caseContext),"case study price",price);
    assert.throws(()=>assertPublicCopy(price,location,caseContext),rejectedAt(location),price);
  }
  for(const text of ["N1 highway","N5","Route N7","Drop N3","150 ml","Est. 2024","No. 5","24/7","Drop 01","3 steps"]){
    assert.equal(deliveryCopyIssue(text,true,caseContext),undefined,text);
    assert.doesNotThrow(()=>assertPublicCopy(text,location,caseContext),text);
  }
});

test("A priced brief remains intact while manuscript copy is price-free and cannot choose a proof exemption",()=>{
  const original=manuscript(),before=JSON.stringify(original),contextBefore=JSON.stringify(caseContext);
  assert.deepEqual(readManuscript(original,[],caseContext),original);
  assert.equal(JSON.stringify(original),before);
  assert.equal(JSON.stringify(caseContext),contextBefore);
  for(const headline of ["<3","A < B"]){
    const design=manuscript();design.headline=headline;
    const accepted=readManuscript(design,[],caseContext);
    assert.equal(accepted.headline,headline);
    assert.deepEqual(accepted,design,"Expressive angle-bracket copy is preserved in the manuscript");
  }
  for(const purpose of ["case-study",...otherPurposes] as const)for(const price of prices){
    const design=manuscript();design.essays[0].body=price;
    assert.throws(()=>readManuscript(design,[],{...caseContext,purpose}),
      rejectedAt({source:"essay-0-body",pageId:"page-02",layerId:"layer-1"}),purpose+": "+price);
  }
});

test("Nested native prices fail with planner locations before fonts or providers, and the clean page renders",async t=>{
  const network=t.mock.method(globalThis,"fetch",async()=>{throw Error("unexpected provider call");});
  const {document,caption,assets}=await nativeFixture();
  document.fonts[0].family="Unavailable test font";
  for(const price of prices){
    caption.text=price;
    assert.throws(()=>validatePublication(document,assets),rejectedAt(location),price);
    assert.throws(()=>validatePublication(document,assets,{...caseContext,purpose:undefined}),rejectedAt(location),price);
    await assert.rejects(renderPublication(document,assets),rejectedAt(location),price);
  }
  document.fonts[0].family="Fraunces";caption.text=cleanCopy;
  const before=JSON.stringify(document);
  const rendered=await renderPublication(document,assets,undefined,caseContext);
  assert.ok(rendered.pdf.length>0);
  assert.equal(JSON.stringify(document),before,"A clean publication is not rewritten to remove brief information");
  assert.equal(network.mock.calls.length,0);
});

test("Explicit guideline and font-proof purposes retain currency amounts in real native text",async()=>{
  const {document,caption,assets}=await nativeFixture();
  caption.text=prices.join(" · ");caption.size=9;caption.lineHeight=14;
  for(const purpose of otherPurposes){
    const rendered=await renderPublication(document,assets,undefined,{...caseContext,purpose});
    assert.ok(rendered.pdf.length>0);
    const svg=rendered.sources.find(file=>file.name.endsWith(".svg"))?.data;
    assert.equal(typeof svg,"string");
    assert.match(svg as string,/<text\b/);
    // Local subsets can divide one amount across adjacent native tspans.
    // Compare their text content, not the incidental font-run boundaries.
    const text=[...(svg as string).matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)]
      .map(([,content])=>content.replace(/<[^>]*>/g,"")).join("");
    assert.equal(text,caption.text,purpose);
    assert.ok(rendered.fonts.every(font=>font.embedded));
  }
});

test("Imported native JSON cannot grant itself a guideline or proof price exemption",async()=>{
  const {document,caption,assets}=await nativeFixture();caption.text=prices[0];
  for(const purpose of otherPurposes){
    const imported=JSON.parse(JSON.stringify({...document,purpose}));
    assert.throws(()=>validatePublication(imported,assets),/invalid_publication_document/);
    await assert.rejects(renderPublication(imported,assets),/invalid_publication_document/);
  }
  await assert.rejects(renderPublication(document,assets),rejectedAt(location));
});

function workerFixture(price:string){
  const lock={projectId:"project",sessionId:"session",identityDigest:"a".repeat(64),coreDigest:"b".repeat(64)};
  const asset={id:"saved",digest:"c".repeat(64)};
  const project:Project={lock,name:"Folio",core:"A familiar curve",story:JSON.stringify({narrative:cleanCopy,positioning:brief}),
    svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0 H24 V24 H0Z"/></svg>',
    identity:"{}",fonts:[{family:"Fraunces",role:"display",weight:700}],
    colours:[{name:"Paper",role:"canvas",hex:"#FFFFE2"},{name:"Ink",role:"ink",hex:"#173325"}]};
  const design=manuscript([0,1,2]);design.essays[0].body=price;
  const storyboard:CaseStoryboard={design,alternative:"Begin with the label.",premise:"Everyday clothing",
    recognition:"The name stays clear",ending:"Come as you are",socialDecision:"Show everyday use",
    experience:0,phase:"during",pace:50,intimacy:50,
    beats:[0,1,2].map(index=>({asset:"application",index,source:index%2,job:"View "+index,
      change:"Read the label",transition:"Follow the name",core:index===1,anchor:30+index*20,
      focusX:50,focusY:50,weight:65,contrast:50}))};
  const source={lock,boardId:"chosen",boardDigest:asset.digest};
  const data:RunData={logo:asset,state:{lock,revision:6,stage:"building",changes:[],approvalRevision:5,selectedBoardId:"chosen",
    boards:[{lock,id:"chosen",asset,pixelDigest:asset.digest,title:"Everyday",story:cleanCopy}],
    applications:[0,1,2].map(i=>({...source,id:"app-"+i,title:"Use "+i,purpose:"Everyday use",asset})),
    plan:{...source,research:asset,media:[]}},
    edition:{research:asset,boardDigest:asset.digest,approvalRevision:5,applicationOrder:[0,1,2],mediaOrder:[],story:cleanCopy,storyboard},
    photography:{binding:"d".repeat(64),frames:[]},media:[asset],files:{guide:asset,kit:asset,pages:[asset]}};
  return {project,data};
}

test("A persisted case-study price enters the planner repair hold before I/O and cannot retry itself",async()=>{
  const calls:string[]=[];
  const usageEvents=new Map<string,UsageEvent>();
  const unexpected=(kind:string):never=>{calls.push(kind);throw Error("unexpected "+kind);};
  const io:JobIO={async usageSink(event){usageEvents.set(event.id,event);},
    async read(){return unexpected("read");},async save(){return unexpected("save");},
    async reserve(){return unexpected("reserve");},async received(){return unexpected("received");},
    async fetch(){return unexpected("fetch");}};
  const config:DirectorConfig={enabled:true,apiKey:"unused-test-key",textModel:"test-model",
    imageModel:"gpt-image-2.6-flare",quality:"high",photography:"protected"};
  for(const price of prices){
    usageEvents.clear();
    const {project,data}=workerFixture(price);
    const held=await produce(project,data,"Everyday clothing",config,io);
    assert.deepEqual(calls,[]);
    assert.deepEqual(held.state?.failure,{reason:"publication_copy_rejected",resume:"building"});
    assert.deepEqual(held.plannerRepair,{code:"publication_copy_rejected",returnTo:"planner",reason:"case study price",
      source:"essay-0-body",pageId:"page-02",layerId:"layer-1"});
    assert.ok(!JSON.stringify(held.plannerRepair).includes(price));
    for(const key of ["logo","edition","photography","media","files"] as const)assert.deepEqual(held[key],data[key]);
    assert.equal(project.story,JSON.stringify({narrative:cleanCopy,positioning:brief}));
    assert.equal(await produce(project,held,"Everyday clothing",config,io),held);
    assert.deepEqual(calls,[]);
    assert.equal(usageEvents.size,1,"reopening a priced edition must not record a new attempt");
    const [usage]=usageEvents.values();
    assert.equal(usage.status,"held");assert.equal(usage.step,"publication_copy_rejected");
    assert.equal(usage.engine,"studio");assert.equal(usage.provider,"local");assert.equal(usage.model,"publication");
    assert.equal(usage.sessionId,project.lock.sessionId);assert.equal(usage.runId,project.lock.identityDigest);
    assert.equal(usage.brandName,project.name);assert.equal(usage.usageKnown,true);
    assert.ok(!JSON.stringify(usage).includes(price),"cost metadata must not contain the rejected price");
    assert.doesNotMatch(JSON.stringify(usage),/essay-0-body|page-02|layer-1/);
  }
});
