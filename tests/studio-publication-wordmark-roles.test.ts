import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {PDFDocument,PDFDict,PDFName,PDFNumber} from "pdf-lib";
import {renderPublication} from "../src/lib/studio-live/publication-render";
import {publicationBytes,resourceDigest,validatePublication,type PublicationDocument,type PublicationImage,type PublicationNode} from "../src/lib/studio-live/publication-document";
import {nativePublicationRecord} from "../src/lib/studio-live/studio-kit";
import {checkLayoutSources,readPublicationLayout,type LayoutImage,type LayoutPage} from "../src/lib/studio-live/publication-plan";
import {compileNativeCase} from "../src/lib/studio-live/case-publication";
import type {StudioExportInput} from "../src/lib/studio-live/studio-export";

async function specimen(){
  const master=await sharp({create:{width:120,height:40,channels:4,background:{r:30,g:45,b:35,alpha:1}}}).png().toBuffer();
  const official:PublicationImage={id:"official",type:"image",asset:"master",x:20,y:20,width:180,height:60,
    fit:"contain",focusX:.5,focusY:.5,wordmarkRole:"official"};
  const document:PublicationDocument={version:1,publication:3,title:"Tori",width:600,height:400,
    sourceDigest:resourceDigest(Buffer.from("wordmark-roles")),colours:["#FFFFE2","#173325"],
    fonts:[{id:"body",family:"Atkinson Hyperlegible",weight:400,role:"body"}],
    resources:[{id:"master",kind:"master",digest:resourceDigest(master),mime:"image/png",width:120,height:40}],
    pages:[{id:"opening",kind:"logo",title:"",background:"#FFFFE2",nodes:[official]}]};
  return {document,official,master,assets:new Map<string,Uint8Array>([["master",master]])};
}

test("Graphic wordmarks may crop and bleed while the same official placement fails",async()=>{
  const {document,assets,master}=await specimen();
  const graphic:PublicationImage={id:"graphic",type:"image",asset:"master",x:-100,y:180,width:800,height:270,
    fit:"cover",focusX:.5,focusY:.5,wordmarkRole:"graphic",opacity:.35};
  document.pages[0].nodes.push(graphic);
  const result=await renderPublication(document,assets);
  const svg=result.sources.find(source=>source.name.endsWith(".svg"))!.data as string;
  assert.match(svg,/data-wordmark-role="graphic"/);assert.match(svg,/opacity="0.35"/);
  const images=[...svg.matchAll(/xlink:href="data:image\/png;base64,([^"]+)"/g)];
  assert.equal(images.length,2);
  for(const [,encoded] of images)assert.deepEqual(Buffer.from(encoded,"base64"),master,"Original approved source bytes remain exact");
  const pdf=await PDFDocument.load(result.pdf);
  const states=pdf.getPage(0).node.Resources()!.lookup(PDFName.of("ExtGState"),PDFDict);
  const state=pdf.context.lookup(states.values()[0],PDFDict);
  assert.equal(state.lookup(PDFName.of("ca"),PDFNumber).asNumber(),.35);
  const receipt=nativePublicationRecord(result);
  assert.deepEqual(receipt.wordmarks,[
    {page:"opening",layer:"official",asset:"master",role:"official",opacity:1},
    {page:"opening",layer:"graphic",asset:"master",role:"graphic",opacity:.35},
  ]);
  const official=structuredClone(document),changed=official.pages[0].nodes[1] as PublicationImage;
  changed.wordmarkRole="official";delete changed.opacity;
  await assert.rejects(renderPublication(official,assets),/publication_master_distorted/);
  changed.fit="contain";
  await assert.rejects(renderPublication(official,assets),/publication_master_clipped/);
});

test("Graphic roles do not bypass the official primary master or uniform-proportion requirements",async()=>{
  const {document,assets}=await specimen();
  const alone=structuredClone(document);(alone.pages[0].nodes[0] as PublicationImage).wordmarkRole="graphic";
  await assert.rejects(renderPublication(alone,assets),/publication_official_master_missing/);
  const secondary=structuredClone(alone);
  secondary.resources.push({...secondary.resources[0],id:"mark",kind:"mark"});
  secondary.pages[0].nodes.push({...document.pages[0].nodes[0],id:"secondary",asset:"mark",x:300} as PublicationImage);
  await assert.rejects(renderPublication(secondary,new Map([...assets,["mark",assets.get("master")!]])),/publication_official_master_missing/);
  const stretched=structuredClone(document);
  stretched.pages[0].nodes.push({id:"stretched",type:"group",matrix:[1,0,0,2,0,0],children:[
    {...document.pages[0].nodes[0],id:"graphic",wordmarkRole:"graphic",y:100} as PublicationImage,
  ]});
  await assert.rejects(renderPublication(stretched,assets),/invalid_publication_document/);
  const cropped=structuredClone(document);
  const child:PublicationImage={...(document.pages[0].nodes[0] as PublicationImage),id:"cropped-graphic",wordmarkRole:"graphic",y:200};
  cropped.pages[0].nodes.push({id:"crop",type:"group",matrix:[1,0,0,1,0,0],clip:{x:20,y:200,width:80,height:60},children:[child]});
  await renderPublication(cropped,assets);
  child.wordmarkRole="official";
  await assert.rejects(renderPublication(cropped,assets),/publication_master_clipped/);
});

test("Official visibility blocks 229/255 alpha and uses the 0.85 aggregate boundary",async()=>{
  const {document,assets}=await specimen();
  for(const [alpha,blocked] of [[216,false],[217,true],[229,true]] as const){
    const pixels=Buffer.alloc(600*400*4);
    for(let i=0;i<pixels.length;i+=4){pixels[i]=pixels[i+1]=pixels[i+2]=80;pixels[i+3]=alpha;}
    const cover=await sharp(pixels,{raw:{width:600,height:400,channels:4}}).png().toBuffer();
    const doc=structuredClone(document);
    doc.resources.push({id:"overlay",kind:"visual",digest:resourceDigest(cover),mime:"image/png",width:600,height:400});
    doc.pages[0].nodes.push({id:"cover",type:"image",asset:"overlay",x:0,y:0,width:600,height:400,fit:"contain",focusX:.5,focusY:.5});
    const render=()=>renderPublication(doc,new Map([...assets,["overlay",cover]]));
    if(blocked)await assert.rejects(render(),/publication_evidence_occluded/);else await render();
  }
  const cover=await sharp({create:{width:600,height:400,channels:4,background:{r:80,g:80,b:80,alpha:.6}}}).png().toBuffer();
  const stacked=structuredClone(document);
  stacked.resources.push({id:"overlay",kind:"visual",digest:resourceDigest(cover),mime:"image/png",width:600,height:400});
  const layer:PublicationImage={id:"cover-a",type:"image",asset:"overlay",x:0,y:0,width:600,height:400,fit:"contain",focusX:.5,focusY:.5};
  stacked.pages[0].nodes.push(layer,{...layer,id:"cover-b"});
  const images=new Map([...assets,["overlay",cover]]);
  await renderPublication(stacked,images);
  stacked.pages[0].nodes.push({...layer,id:"cover-c"});
  await assert.rejects(renderPublication(stacked,images),/publication_evidence_occluded/);
});

test("Omitted legacy roles remain implicit official placements without mutating source or pixels",async()=>{
  const {document,assets}=await specimen();
  delete (document.pages[0].nodes[0] as PublicationImage).wordmarkRole;
  const before=publicationBytes(document);
  validatePublication(document,assets);
  assert.deepEqual(publicationBytes(document),before);
  const rendered=await renderPublication(document,assets);
  assert.equal((rendered.document.pages[0].nodes[0] as PublicationImage).wordmarkRole,undefined);
  assert.doesNotMatch(rendered.sources.find(s=>s.name.endsWith(".svg"))!.data as string,/data-wordmark-role/);
  assert.equal(nativePublicationRecord(rendered,false).wordmarks,undefined);
  assert.equal(nativePublicationRecord(rendered).wordmarks![0].role,"official");
  const explicit=structuredClone(document);(explicit.pages[0].nodes[0] as PublicationImage).wordmarkRole="official";
  const current=await renderPublication(explicit,assets);
  assert.deepEqual(current.pdf,rendered.pdf);assert.deepEqual(current.pages,rendered.pages);
});

test("Planner and compiler preserve graphic intent and convert only an existing approved derived mark",async()=>{
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><path fill="#173325" d="M0 0 L120 0 L120 40 L0 40 Z"/></svg>';
  const mark='<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><path fill="#173325" d="M20 0 L40 40 L0 40 Z"/></svg>';
  const logo=await sharp(Buffer.from(svg)).png().toBuffer();
  const image=(source:string,role:LayoutImage["wordmarkRole"],x=20,y=20):LayoutImage=>
    ({type:"image",source,x,y,width:300,height:100,fit:"contain",focusX:500,focusY:500,wordmarkRole:role,opacity:1000});
  const pages:LayoutPage[]=[
    {kind:"cover",title:"",background:0,subject:"master",full:true,nodes:[image("master","official")]},
    {kind:"type",title:"",background:0,subject:"",full:false,nodes:[]},
    {kind:"logo",title:"",background:0,subject:"",full:false,nodes:[{...image("master","graphic",-500,300),width:2500,height:700,fit:"cover",opacity:400},image("mark","graphic")]},
  ];
  const kinds=["brief","mark","colour","type","core"] as const;
  const titles=["An evening together","A clear impression","Green against paper","Room for words","A familiar rhythm"];
  for(let i=0;i<kinds.length;i++)pages[1].nodes.push({type:"text",source:`essay-${i}-title`,font:0,x:50,y:50+i*150,width:900,height:100,size:32,lineHeight:40,colour:1,align:"left"});
  const design={version:2 as const,headline:"Come together",close:"See you soon",
    essays:kinds.map((kind,i)=>({kind,index:-1,title:titles[i],body:"Neighbours gather here after work.",details:[]})),
    art:{subject:"Neighbourhood workshops",specimen:["Bring your people","Doors open at six"],lenses:[],contour:[]},layout:{version:1 as const,pages}};
  const parsed=readPublicationLayout(design.layout);
  assert.deepEqual(parsed,design.layout);
  checkLayoutSources(design,[],0,1,2,true);
  assert.throws(()=>checkLayoutSources(design,[],0,1,2,false),/invalid_publication_layout/);
  const input:StudioExportInput={name:"Tori",story:"Neighbours gather for evening workshops.",core:"A clear impression.",publication:3,
    svg,mark,logo,design,colours:[{name:"Paper",hex:"#FFFFE2",role:"canvas"},{name:"Green",hex:"#173325",role:"ink"}],
    fonts:[{family:"Atkinson Hyperlegible",weight:400,role:"body"}],board:{image:logo,title:"A shared evening",story:"Neighbours spend time together."},applications:[],media:[]};
  const compiled=await compileNativeCase(input);
  const derived=compiled.document.resources.find(resource=>resource.id==="mark")!;
  assert.equal(derived.kind,"mark");
  assert.deepEqual(compiled.assets.get("mark"),await sharp(Buffer.from(mark)).png().toBuffer());
  const rendered=await renderPublication(compiled.document,compiled.assets);
  assert.deepEqual(nativePublicationRecord(rendered).wordmarks!.map(item=>[item.asset,item.role,item.opacity]),[
    ["master","official",1],["master","graphic",.4],["mark","graphic",1],
  ]);
  const oversizedOfficial=structuredClone(compiled.document),oversized=oversizedOfficial.pages[2].nodes[0] as PublicationImage;
  oversized.wordmarkRole="official";oversized.fit="contain";delete oversized.opacity;
  await assert.rejects(renderPublication(oversizedOfficial,compiled.assets),/publication_master_clipped/);
  await assert.rejects(compileNativeCase({...input,mark:undefined}),/native_approved_mark_missing/);
  const onlyGraphic=structuredClone(design);(onlyGraphic.layout.pages[0].nodes[0] as LayoutImage).wordmarkRole="graphic";
  onlyGraphic.layout.pages[0].full=false;
  assert.throws(()=>checkLayoutSources(onlyGraphic,[],0,1,2,true),/invalid_publication_layout/);
  await assert.rejects(compileNativeCase({...input,design:onlyGraphic}),/native_master_missing|publication_official_master_missing/);
});
