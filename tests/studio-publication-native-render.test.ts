import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {PDFDocument,PDFHexString,PDFName,PDFArray,PDFDict,PDFRawStream,decodePDFRawStream} from "pdf-lib";
import {renderPublication,publicationTextMeasurer,approvePublicationFallbacks,inspectPublicationFontText,inspectApprovedPublicationFontText} from "../src/lib/studio-live/publication-render";
import {resourceDigest,stripControlledPublicationFallbacks,type PublicationDocument,type PublicationNode,type PublicationText} from "../src/lib/studio-live/publication-document";
import {FONT_CATALOGUE,lookupCatalogueFont} from "../src/lib/identity-engine/font-catalogue";
import {approvedFontFallbackFamily} from "../src/lib/identity-engine/font-fallback";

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
  (document.pages[0].nodes[1] as PublicationText).text="Ìlérí ẹ ṣ";
  const extended=await renderPublication(document,assets);
  const accented=await nativeText(extended.pdf);
  assert.equal(accented.text,"Ìlérí ẹ ṣDrop. Dab. Done.");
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

test("A pinned matching-weight fallback paints only unsupported graphemes and records actual use",async()=>{
  const {document,assets}=await fixture();
  const proof={purpose:"font-proof"} as const;
  (document.pages[0].nodes[1] as PublicationText).text="Ìlérí — ọ́ ẹ̀ ṣ";
  (document.pages[0].nodes[2] as PublicationText).text="Price ₦2,500 — ṣọ ọ́ ẹ̀. Done.";
  await assert.rejects(renderPublication(document,assets,undefined,proof),/publication_unsupported_shaping/);
  const approved=await approvePublicationFallbacks(document,undefined,proof);
  assert.deepEqual(stripControlledPublicationFallbacks(approved.fonts),document.fonts);
  assert.deepEqual(approved.fonts.slice(2).map(f=>[f.id,f.family,f.weight,f.sources!.length]),[
    ["display-fallback","Noto Serif",700,3],["body-fallback","Noto Sans",400,3],
  ]);
  assert.equal(approved.fonts[0].fallbackPolicy,"class-matched-v1");
  assert.equal(approved.fonts[1].fallbackPolicy,"class-matched-v1");
  const result=await renderPublication(approved,assets,undefined,proof);
  const svg=result.sources.find(file=>file.name.endsWith(".svg"))!.data as string;
  assert.match(svg,/<tspan font-family="display-[a-f\d]+"[^>]*>Ìlérí — <\/tspan>/);
  assert.match(svg,/<tspan font-family="body-[a-f\d]+"[^>]*>Price <\/tspan>/);
  assert.match(svg,/<tspan font-family="body-[a-f\d]+"[^>]*>\. Done\.<\/tspan>/);
  assert.match(svg,/<tspan font-family="display-fallback-[a-f\d]+" font-weight="700"[^>]*>ọ́<\/tspan>/);
  assert.match(svg,/<tspan font-family="body-fallback-[a-f\d]+" font-weight="400"[^>]*>₦<\/tspan>/);
  const display=result.fonts.find(f=>f.id==="display-fallback")!,body=result.fonts.find(f=>f.id==="body-fallback")!;
  assert.deepEqual(display.fallbackFor,{font:"display",graphemes:[
    {text:"ọ́",reason:"unsupported-shaping"},{text:"ẹ̀",reason:"unsupported-shaping"},
  ]});
  assert.deepEqual(body.fallbackFor,{font:"body",graphemes:[
    {text:"₦",reason:"missing-glyph"},{text:"ṣ",reason:"missing-glyph"},{text:"ọ",reason:"missing-glyph"},
    {text:"ọ́",reason:"missing-glyph"},{text:"ẹ̀",reason:"missing-glyph"},
  ]});
  assert.ok(result.fonts.find(f=>f.id==="display")?.embedded);
  assert.ok(result.fonts.find(f=>f.id==="body")?.embedded);
  const doc=await PDFDocument.load(result.pdf,{updateMetadata:false});
  const spans=[...content(doc).matchAll(/\/ActualText <([A-Fa-f\d]+)>/g)].map(match=>PDFHexString.of(match[1]).decodeText());
  assert.deepEqual(spans,["Ìlérí — ọ́ ẹ̀ ṣ","Price ₦2,500 — ṣọ ọ́ ẹ̀. Done."]);
  const pins=new Map(result.sources.filter(f=>/\.(woff2|ttf|otf)$/.test(f.name)).map(f=>[resourceDigest(f.data as Uint8Array),f.data as Uint8Array]));
  const replay=await renderPublication(result.document,assets,pins,proof);
  assert.deepEqual(replay.pdf,result.pdf);assert.deepEqual(replay.sources,result.sources);assert.deepEqual(replay.fonts,result.fonts);
  const unused=structuredClone(result.document);
  (unused.pages[0].nodes[1] as PublicationText).text="Ìlérí — Yorùbá";
  (unused.pages[0].nodes[2] as PublicationText).text="Drop. Dab. Done.";
  const noUse=await renderPublication(unused,assets,pins,proof);
  assert.ok(noUse.document.fonts.some(f=>f.id==="body-fallback"),"Explicit approval remains pinned");
  assert.ok(noUse.fonts.every(f=>!f.fallbackFor),"An approved but unused fallback is not reported as used");
  assert.ok(noUse.fonts.every(f=>!f.id.endsWith("-fallback")));
});

test("Coverage tests actual combining attachment without replacing valid primary clusters",async()=>{
  const choice={id:"display",family:"Fraunces",weight:700,role:"display"};
  assert.deepEqual((await inspectPublicationFontText(choice,"Ìlérí À é ṣ ọ ọ́ ẹ̀")).unsupported,[
    {text:"ọ́",reason:"unsupported-shaping"},{text:"ẹ̀",reason:"unsupported-shaping"},
  ]);
  assert.deepEqual((await inspectPublicationFontText({...choice,family:"Noto Sans"},"₦ ṣ ọ ọ́ ẹ̀")).unsupported,[]);
  const {document,assets}=await fixture();
  const noNeed=await approvePublicationFallbacks(document);
  assert.deepEqual(noNeed,document,"Supported original copy provisions nothing");
  (document.pages[0].nodes[2] as PublicationText).text="₦";
  const approved=await approvePublicationFallbacks(document);
  const bad=structuredClone(approved);bad.fonts.at(-1)!.weight=700;
  await assert.rejects(renderPublication(bad,assets),/publication_fallback_invalid/);
  const direct=structuredClone(approved);(direct.pages[0].nodes[2] as PublicationText).font="body-fallback";
  await assert.rejects(renderPublication(direct,assets),/invalid_publication_document/);
  const outside=structuredClone(document);(outside.pages[0].nodes[2] as PublicationText).text="😀";
  await assert.rejects(approvePublicationFallbacks(outside),/publication_missing_glyph/);
});

test("Controlled fallback uses the exact installed cut at every approved primary weight",async()=>{
  const weights=[...new Set(FONT_CATALOGUE.filter(f=>!f.commercial&&f.licence.verified).flatMap(f=>f.weights))].sort((a,b)=>a-b);
  for(const family of ["Noto Sans","Noto Serif"]){
    const approved=lookupCatalogueFont(family)!;
    for(const weight of weights){
      assert.ok(approved.weights.includes(weight));
      assert.deepEqual((await inspectPublicationFontText({id:"fallback",family,weight,role:"body fallback"},"₦18,000 Ìlérí Yorùbá ṣ ọ ọ́ ẹ̀")).unsupported,[]);
    }
  }
  const {document,assets}=await fixture();
  document.fonts[0]={id:"display",family:"Bricolage Grotesque",weight:800,role:"display"};
  (document.pages[0].nodes[1] as PublicationText).text="Everyday ṣ.";
  const result=await renderPublication(await approvePublicationFallbacks(document),assets);
  assert.equal(result.document.fonts.find(f=>f.id==="display-fallback")!.weight,800);
  assert.equal(result.fonts.find(f=>f.id==="display-fallback")!.weight,800);
  assert.equal(result.fonts.find(f=>f.id==="display")!.weight,800);
  assert.match(result.sources.find(f=>f.name.endsWith(".svg"))!.data as string,/font-family="display-fallback-[^"]+" font-weight="800"/);
});

test("Fallback classification and approval use the same pinned coverage as publication",async()=>{
  for(const font of FONT_CATALOGUE.filter(f=>!f.commercial))assert.ok(["Noto Sans","Noto Serif"].includes(approvedFontFallbackFamily(font.family)));
  for(const family of ["Fraunces","Lora","Newsreader","Playfair Display","Literata"])
    assert.equal(approvedFontFallbackFamily(family),"Noto Serif",family);
  for(const family of ["Atkinson Hyperlegible","Bricolage Grotesque","Recursive","Space Grotesk"])
    assert.equal(approvedFontFallbackFamily(family),"Noto Sans",family);
  const {document,assets}=await fixture(),text="₦18,000 Ìlérí Yorùbá ṣ ọ ọ́ ẹ̀";
  const proof={purpose:"font-proof"} as const;
  for(const node of document.pages[0].nodes)if(node.type==="text"){node.text=text;node.size=24;node.lineHeight=30;}
  const approved=await approvePublicationFallbacks(document,undefined,proof),result=await renderPublication(approved,assets,undefined,proof);
  for(const primary of document.fonts){
    const inspected=await inspectApprovedPublicationFontText(primary,text);
    assert.deepEqual(inspected.unsupported,[]);
    const fallback=result.document.fonts.find(font=>font.id===primary.id+"-fallback")!;
    assert.deepEqual(inspected.fallback,fallback);
    assert.equal(result.fonts.find(font=>font.id===fallback.id)!.fallbackFor!.font,primary.id);
  }
  const unsupported=await inspectApprovedPublicationFontText(document.fonts[1],"Hidden 🪐");
  assert.deepEqual(unsupported.unsupported,[{text:"🪐",reason:"missing-glyph"}]);
});

test("Pinned legacy sans fallbacks replay without being silently upgraded to a serif",async()=>{
  const {document,assets}=await fixture();
  (document.pages[0].nodes[1] as PublicationText).text="Ìlérí ọ́";
  const sans=await inspectApprovedPublicationFontText({id:"display",family:"Atkinson Hyperlegible",weight:700,role:"display"},"ọ́");
  assert.ok(sans.fallback);
  document.fonts[0].fallback=sans.fallback.id;
  document.fonts.push(sans.fallback);
  const old=await renderPublication(document,assets);
  const pins=new Map(old.sources.filter(f=>/\.(woff2|ttf|otf)$/.test(f.name)).map(f=>[resourceDigest(f.data as Uint8Array),f.data as Uint8Array]));
  const unchanged=await approvePublicationFallbacks(old.document,pins);
  assert.deepEqual(unchanged,old.document);
  const replay=await renderPublication(unchanged,assets,pins);
  assert.deepEqual(replay.pdf,old.pdf);assert.deepEqual(replay.sources,old.sources);
  assert.equal(replay.document.fonts[0].fallbackPolicy,undefined);
  assert.equal(replay.document.fonts.at(-1)!.family,"Noto Sans");
  const invalid=structuredClone(old.document);invalid.fonts[0].fallbackPolicy="class-matched-v1";
  await assert.rejects(renderPublication(invalid,assets,pins),/publication_fallback_invalid/,
    "A new class-matched serif role cannot claim the historical Sans fallback");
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
  const rotated:PublicationNode={id:"turn",type:"group",matrix:[0,1,-1,0,600,0],children:[mark]};
  const result=await renderPublication(variant(rotated),assets);
  assert.match(result.sources.find(file=>file.name.endsWith(".svg"))!.data as string,/transform="matrix\(0 1 -1 0 600 0\)"/);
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

test("A master must keep 95% of actual ink through near-total, path and near-opaque image occlusion",async()=>{
  const {document,assets}=await fixture();
  const field:PublicationNode={id:"field",type:"rect",x:20,y:20,width:196,height:80,fill:"#FFF3E2"};
  const sliver=structuredClone(document);sliver.pages[0].nodes.push(field);
  await assert.rejects(renderPublication(sliver,assets),/publication_evidence_occluded/,"Leaving 2% does not preserve a master");
  const path=structuredClone(document);path.pages[0].nodes.push({id:"path-cover",type:"path",fill:"#FFF3E2",d:"M 0 0 L 600 0 L 600 400 L 0 400 Z"});
  await assert.rejects(renderPublication(path,assets),/publication_evidence_occluded/,"Native filled paths occlude");
  const pixels=Buffer.alloc(600*400*4,254);
  const nearOpaque=await sharp(pixels,{raw:{width:600,height:400,channels:4}}).png().toBuffer();
  const image=structuredClone(document);
  image.resources.push({id:"near-opaque",kind:"visual",mime:"image/png",width:600,height:400,digest:resourceDigest(nearOpaque)});
  image.pages[0].nodes.push({id:"image-cover",type:"image",asset:"near-opaque",x:0,y:0,width:600,height:400,fit:"contain",focusX:.5,focusY:.5});
  await assert.rejects(renderPublication(image,new Map([...assets,["near-opaque",nearOpaque]])),/publication_evidence_occluded/,"99.6%-opaque imagery blocks the master");
  const small=structuredClone(document);small.pages[0].nodes.push({...field,width:4});
  await renderPublication(small,assets);
  const tooMuch=structuredClone(document);tooMuch.pages[0].nodes.push({...field,width:12});
  await assert.rejects(renderPublication(tooMuch,assets),/publication_evidence_occluded/,"Coverage uses a fixed 95% minimum");
});

test("Fragmented occlusion fails closed instead of restoring a fully visible master",async()=>{
  const {document,assets}=await fixture();
  for(let i=1;i<=10;i++)document.pages[0].nodes.push({id:`vertical-${i}`,type:"rect",x:20+i*17,y:22.5,width:.1,height:75,fill:"#FFF3E2"});
  for(let i=1;i<=25;i++)document.pages[0].nodes.push({id:`horizontal-${i}`,type:"rect",x:20,y:22.5+i*2.7,width:200,height:.1,fill:"#FFF3E2"});
  await assert.rejects(renderPublication(document,assets),/publication_visibility_complexity/);
});

test("Stacked below-threshold alpha is checked after composition",async()=>{
  const {document,assets}=await fixture();
  const overlay=await sharp({create:{width:600,height:400,channels:4,background:{r:20,g:30,b:40,alpha:.8}}}).png().toBuffer();
  document.resources.push({id:"translucent-overlay",kind:"visual",mime:"image/png",width:600,height:400,digest:resourceDigest(overlay)});
  const node:PublicationNode={id:"overlay-one",type:"image",asset:"translucent-overlay",x:0,y:0,width:600,height:400,fit:"contain",focusX:.5,focusY:.5};
  document.pages[0].nodes.push(node);
  const images=new Map([...assets,["translucent-overlay",overlay]]);
  await renderPublication(document,images);
  for(let i=2;i<=4;i++)document.pages[0].nodes.push({...node,id:`overlay-${i}`});
  await assert.rejects(renderPublication(document,images),/publication_evidence_occluded/,"Four .8 layers combine to .9984 opacity");
});
