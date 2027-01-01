import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {PDFDocument,PDFName,PDFArray,PDFDict,PDFRawStream,decodePDFRawStream} from "pdf-lib";
import {renderPublication,publicationTextMeasurer} from "../src/lib/studio-live/publication-render";
import {resourceDigest,type PublicationDocument,type PublicationNode,type PublicationText} from "../src/lib/studio-live/publication-document";

async function fixture(){
  // A small, asymmetric alpha image verifies original-byte and aspect handling;
  // no generated brand artwork or external services are needed by this test.
  const pixels=Buffer.alloc(160*60*4);
  for(let y=0;y<60;y++)for(let x=0;x<160;x++){
    const i=(y*160+x)*4;pixels[i]=x;pixels[i+1]=y*3;pixels[i+2]=40;pixels[i+3]=x<120?255:80;
  }
  const master=await sharp(pixels,{raw:{width:160,height:60,channels:4}}).png().toBuffer();
  const document:PublicationDocument={version:1,publication:3,title:"Native type specimen",width:600,height:400,
    sourceDigest:resourceDigest(Buffer.from("native-render-test")),colours:["#FFF3E2","#332211"],
    fonts:[{id:"display",family:"Fraunces",weight:700,role:"display"},
      {id:"body",family:"Atkinson Hyperlegible",weight:400,role:"body"}],
    resources:[{id:"master",kind:"master",digest:resourceDigest(master),mime:"image/png",width:160,height:60}],
    pages:[{id:"cover",kind:"cover",title:"Native type specimen",background:"#FFF3E2",nodes:[
      {id:"mark",type:"image",asset:"master",x:20,y:20,width:200,height:80,fit:"contain",focusX:.5,focusY:.5},
      {id:"heading",type:"text",text:"Ìlérí — Yorùbá",font:"display",x:20,y:120,width:560,height:100,
        size:44,lineHeight:50,fill:"#332211",align:"left"},
      {id:"caption",type:"text",text:"Drop. Dab. Done.",font:"body",x:20,y:250,width:560,height:80,
        size:24,lineHeight:30,fill:"#332211",align:"left"},
    ]}]};
  return {document,assets:new Map([["master",master]]),master};
}

function content(doc:PDFDocument,pageIndex=0){
  const contents=doc.getPage(pageIndex).node.Contents();
  assert.ok(contents instanceof PDFArray);
  return contents.asArray().map(ref=>{
    const stream=doc.context.lookup(ref);assert.ok(stream instanceof PDFRawStream);
    return Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1");
  }).join("\n");
}

async function nativeText(bytes:Uint8Array){
  const doc=await PDFDocument.load(bytes,{updateMetadata:false});
  const resources=doc.getPage(0).node.Resources()!.lookup(PDFName.of("Font"),PDFDict);
  const maps=new Map<string,Map<string,string>>(),names:string[]=[];
  for(const [name,ref] of resources.entries()){
    const font=doc.context.lookup(ref,PDFDict);
    names.push(font.lookup(PDFName.of("BaseFont"),PDFName).decodeText());
    const descendants=font.lookup(PDFName.of("DescendantFonts"),PDFArray);
    const descriptor=doc.context.lookup(descendants.get(0),PDFDict).lookup(PDFName.of("FontDescriptor"),PDFDict);
    assert.ok(descriptor.has(PDFName.of("FontFile2"))||descriptor.has(PDFName.of("FontFile3")),"Actual font program is embedded");
    const unicode=font.lookup(PDFName.of("ToUnicode"));assert.ok(unicode instanceof PDFRawStream);
    const cmap=Buffer.from(decodePDFRawStream(unicode).decode()).toString("ascii");
    const pairs=new Map<string,string>();
    for(const match of cmap.matchAll(/<([A-Fa-f\d]{4})>\s+<([A-Fa-f\d]+)>/g)){
      const units=match[2].match(/.{4}/g)!.map(part=>parseInt(part,16));pairs.set(match[1].toUpperCase(),String.fromCharCode(...units));
    }
    maps.set(name.decodeText(),pairs);
  }
  let current="",text="";
  for(const match of content(doc).matchAll(/\/(F\d+)\s+[.\d]+\s+Tf|<([A-Fa-f\d]+)>\s+Tj/g)){
    if(match[1])current=match[1];
    else for(const glyph of match[2].match(/.{4}/g)!)text+=maps.get(current)!.get(glyph.toUpperCase())??"�";
  }
  return {text,names,doc};
}

test("Native publication replay is byte deterministic and pins exact font bytes",async()=>{
  const {document,assets}=await fixture();
  const first=await renderPublication(document,assets),second=await renderPublication(document,assets);
  assert.deepEqual(first.pdf,second.pdf);assert.deepEqual(first.pages,second.pages);
  assert.deepEqual(first.sources,second.sources);assert.equal(first.digest,second.digest);
  assert.equal(document.fonts[0].sources,undefined,"Input composition is not mutated");
  assert.ok(first.document.fonts.every(font=>font.sources?.length));
  const pinned=new Map(first.sources.filter(file=>/\.(?:woff2|ttf|otf)$/.test(file.name))
    .map(file=>{assert.notEqual(typeof file.data,"string");const bytes=file.data as Uint8Array;return [resourceDigest(bytes),bytes];}));
  const replay=await renderPublication(first.document,assets,pinned);
  assert.deepEqual(first.pdf,replay.pdf);assert.deepEqual(first.sources,replay.sources);
});

test("PDF contains selectable diacritics in embedded approved weights, with no Helvetica",async()=>{
  const {document,assets}=await fixture();
  const result=await renderPublication(document,assets);
  const parsed=await nativeText(result.pdf);
  assert.equal(parsed.text,"Ìlérí — YorùbáDrop. Dab. Done.");
  assert.equal(parsed.names.length,2);
  assert.ok(parsed.names.some(name=>/^[A-Z]{6}\+fraunces-700-/.test(name)));
  assert.ok(parsed.names.some(name=>/^[A-Z]{6}\+atkinson-hyperlegible-400-/.test(name)));
  assert.ok(parsed.names.every(name=>!name.includes("Helvetica")));
  assert.deepEqual(result.fonts.map(f=>[f.family,f.weight,f.embedded]),[["Fraunces",700,true],["Atkinson Hyperlegible",400,true]]);
  (document.pages[0].nodes[1] as PublicationText).text="Ìlérí — Yorùbá".normalize("NFD");
  assert.deepEqual(result.pdf,(await renderPublication(document,assets)).pdf,"Canonical accent normalization is reproducible");
  (document.pages[0].nodes[1] as PublicationText).text="Ìlérí ẹ́ ṣ";
  const extended=await renderPublication(document,assets);
  const accented=await nativeText(extended.pdf);
  assert.equal(accented.text,"Ìlérí ẹ́ ṣDrop. Dab. Done.");
  assert.equal(extended.fonts[0].files.length,3,"Base, extended and combining-mark portions retain exact glyphs");
  assert.match(content(accented.doc),/\/ActualText <FEFF/i,"Unicode spans preserve spaces around combining glyphs");
});

test("Editable SVG keeps native text, exact images and portable approved fonts",async()=>{
  const {document,assets,master}=await fixture();
  const result=await renderPublication(document,assets);
  const svg=result.sources.find(file=>file.name.endsWith(".svg"))!.data as string;
  assert.match(svg,/<text id="heading"/);assert.match(svg,/Ìlérí — Yorùbá<\/tspan>/);
  assert.match(svg,/@font-face/);assert.match(svg,/font-weight:700/);
  assert.match(svg,/data:font\/woff2;base64,/);
  const embedded=svg.match(/xlink:href="data:image\/png;base64,([^\"]+)"/)![1];
  assert.deepEqual(Buffer.from(embedded,"base64"),master,"Original master bytes are untouched");
  assert.match(svg,/<image[^>]+x="20" y="22.5" width="200" height="75"/);
  assert.doesNotMatch(svg,/file:\/\/|https?:\/\/(?!www\.w3\.org)|\/workspace\//);
  const meta=await sharp(result.pages[0]).metadata();
  assert.deepEqual([meta.format,meta.width,meta.height],["jpeg",600,400]);
  const measure=await publicationTextMeasurer(document.fonts);
  const metrics=measure("display","Ìlérí — Yorùbá",44);
  const sourceBaseline=Number(svg.match(/font-family="display-[^\"]+"[^>]+y="([^\"]+)"/)![1]);
  assert.ok(Math.abs(sourceBaseline-(120+metrics.top))<1e-7,"Native source baseline uses the shared ink layout");
});

test("Missing cuts, unsupported characters, overflows and changed assets fail without fallback",async()=>{
  const {document,assets}=await fixture();
  const change=(fn:(doc:PublicationDocument)=>void)=>{const doc=structuredClone(document);fn(doc);return doc;};
  await assert.rejects(renderPublication(change(doc=>{doc.fonts[0].weight=500;}),assets),/publication_missing_approved_font/);
  await assert.rejects(renderPublication(change(doc=>{doc.fonts[0].family="Unapproved example";}),assets),/publication_missing_approved_font/);
  await assert.rejects(renderPublication(change(doc=>{(doc.pages[0].nodes[2] as PublicationText).text="ẹ́";}),assets),/publication_missing_glyph/);
  await assert.rejects(renderPublication(change(doc=>{(doc.pages[0].nodes[1] as PublicationText).width=10;}),assets),/publication_text_overflow/);
  await assert.rejects(renderPublication(change(doc=>{(doc.pages[0].nodes[2] as PublicationText).height=3;}),assets),/publication_text_overflow/);
  await assert.rejects(renderPublication(document,new Map([["master",Buffer.from("changed")]])),/publication_asset_changed/);
  const missing=change(doc=>{doc.fonts[0].sources=[{digest:"0".repeat(64),format:"truetype",licence:"OFL-1.1"}];});
  await assert.rejects(renderPublication(missing,assets),/publication_missing_approved_font/);
});

test("Master containment is enforced through page, clipping and rotation ancestors",async()=>{
  const {document,assets}=await fixture();
  const mark=structuredClone(document.pages[0].nodes[0]);
  assert.equal(mark.type,"image");if(mark.type!=="image")throw Error("fixture");
  const variant=(node:PublicationNode)=>{const doc=structuredClone(document);doc.pages[0].nodes[0]=node;return doc;};
  await assert.rejects(renderPublication(variant({...mark,fit:"cover"}),assets),/publication_master_distorted/);
  await assert.rejects(renderPublication(variant({...mark,x:-30}),assets),/publication_master_clipped/);
  await assert.rejects(renderPublication(variant({id:"crop",type:"group",matrix:[1,0,0,1,0,0],
    clip:{x:20,y:20,width:40,height:80},children:[mark]}),assets),/publication_master_clipped/);
  const rotated:PublicationNode={id:"turn",type:"group",matrix:[0,1,-1,0,300,0],children:[mark]};
  const result=await renderPublication(variant(rotated),assets);
  assert.match(result.sources.find(file=>file.name.endsWith(".svg"))!.data as string,/transform="matrix\(0 1 -1 0 300 0\)"/);
});

test("Existing vector details remain native and malformed path commands are rejected",async()=>{
  const {document,assets}=await fixture();
  document.pages[0].nodes.push({id:"detail",type:"path",d:"M 20 350 C 40 325 80 375 100 350 L 100 370 L 20 370 Z",fill:"#332211"});
  const result=await renderPublication(document,assets);
  assert.match(result.sources.find(file=>file.name.endsWith(".svg"))!.data as string,/<path id="detail"/);
  assert.match(content((await nativeText(result.pdf)).doc),/40 325 80 375 100 350 c/);
  const node=document.pages[0].nodes.at(-1)!;if(node.type!=="path")throw Error("fixture");node.d="M 20 C 30 40";
  await assert.rejects(renderPublication(document,assets),/publication_invalid_path/);
});

test("Required master and full-subject evidence cannot be painted over by opaque layers",async()=>{
  const {document,assets}=await fixture();
  const cover:PublicationNode={id:"opaque-field",type:"rect",x:0,y:0,width:600,height:400,fill:"#FFF3E2"};
  const covered=structuredClone(document);covered.pages[0].nodes.push(cover);
  await assert.rejects(renderPublication(covered,assets),/publication_evidence_occluded/);
  const halves=structuredClone(document);halves.pages[0].nodes.push(
    {...cover,id:"left-field",width:110},{...cover,id:"right-field",x:110,width:490});
  await assert.rejects(renderPublication(halves,assets),/publication_evidence_occluded/);

  const opaque=await sharp({create:{width:600,height:400,channels:4,background:{r:20,g:30,b:40,alpha:1}}}).png().toBuffer();
  const translucent=await sharp({create:{width:600,height:400,channels:4,background:{r:20,g:30,b:40,alpha:.4}}}).png().toBuffer();
  const imageDoc=structuredClone(document);
  imageDoc.resources.push({id:"overlay",kind:"visual",mime:"image/png",width:600,height:400,digest:resourceDigest(opaque)});
  imageDoc.pages[0].nodes.push({id:"overlay-image",type:"image",asset:"overlay",x:0,y:0,width:600,height:400,fit:"contain",focusX:.5,focusY:.5});
  await assert.rejects(renderPublication(imageDoc,new Map([...assets,["overlay",opaque]])),/publication_evidence_occluded/);
  imageDoc.resources[1].digest=resourceDigest(translucent);
  await renderPublication(imageDoc,new Map([...assets,["overlay",translucent]]));

  const clipped=structuredClone(document);
  const group:PublicationNode={id:"clipped-cover",type:"group",matrix:[0,1,-1,0,600,0],
    clip:{x:0,y:0,width:200,height:200},children:[{...cover,width:400,height:600}]};
  clipped.pages[0].nodes.push(group);
  await renderPublication(clipped,assets);
  group.clip={x:0,y:0,width:400,height:600};
  await assert.rejects(renderPublication(clipped,assets),/publication_evidence_occluded/);

  // The logo remains visible, but an opaque field hides the full primary photo.
  const primary=structuredClone(document);
  primary.resources.push({id:"primary",kind:"application",mime:"image/png",width:600,height:400,digest:resourceDigest(opaque)});
  primary.pages[0].subject="primary";primary.pages[0].full=true;
  primary.pages[0].nodes.unshift({id:"primary-photo",type:"image",asset:"primary",x:0,y:0,width:600,height:400,
    fit:"contain",focusX:.5,focusY:.5},cover);
  await assert.rejects(renderPublication(primary,new Map([...assets,["primary",opaque]])),/publication_evidence_occluded/);

  const invisible=await sharp({create:{width:160,height:60,channels:4,background:{r:0,g:0,b:0,alpha:0}}}).png().toBuffer();
  const empty=structuredClone(document);empty.resources[0].digest=resourceDigest(invisible);
  await assert.rejects(renderPublication(empty,new Map([["master",invisible]])),/publication_evidence_invisible/);
});
