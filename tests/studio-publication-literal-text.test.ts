import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {PDFDocument,PDFArray,PDFRawStream,PDFHexString,decodePDFRawStream} from "pdf-lib";
import {PublicationCopyRejected} from "../src/lib/studio-live/publication";
import {renderPublication} from "../src/lib/studio-live/publication-render";
import {resourceDigest,validatePublication,type PublicationDocument,type PublicationText} from "../src/lib/studio-live/publication-document";

async function fixture(){
  const master=await sharp({create:{width:120,height:40,channels:4,background:"#173325"}}).png().toBuffer();
  const lines=["<3","A < B","B > A",'<3 & "care"'];
  const document:PublicationDocument={version:1,publication:3,title:"<3",width:600,height:400,
    sourceDigest:resourceDigest(Buffer.from("literal-publication-text")),colours:["#FFF3E2","#173325"],
    fonts:[{id:"body",family:"Atkinson Hyperlegible",weight:400,role:"body"}],
    resources:[{id:"master",kind:"master",digest:resourceDigest(master),mime:"image/png",width:120,height:40}],
    pages:[{id:"page-01",kind:"story",title:"A < B",background:"#FFF3E2",nodes:[
      {id:"logo",type:"image",asset:"master",x:20,y:20,width:240,height:80,fit:"contain",focusX:.5,focusY:.5},
      ...lines.map((text,index):PublicationText=>({id:"copy-"+index,type:"text",text,font:"body",
        x:20,y:140+index*45,width:560,height:38,size:24,lineHeight:30,fill:"#173325",align:"left"})),
    ]}]};
  return {document,assets:new Map([["master",master]]),lines};
}

async function extractedText(bytes:Uint8Array){
  const pdf=await PDFDocument.load(bytes,{updateMetadata:false});
  const contents=pdf.getPage(0).node.Contents();
  assert(contents instanceof PDFArray);
  const operators=contents.asArray().map(ref=>{
    const stream=pdf.context.lookup(ref);assert(stream instanceof PDFRawStream);
    return Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1");
  }).join("\n");
  const text=[...operators.matchAll(/\/ActualText <([A-Fa-f\d]+)>/g)]
    .map(match=>PDFHexString.of(match[1]).decodeText());
  return {title:pdf.getTitle(),text,operators};
}

test("Literal angle brackets publish as selectable PDF text and escaped editable SVG",async t=>{
  const network=t.mock.method(globalThis,"fetch",async()=>{throw Error("unexpected provider call");});
  const {document,assets,lines}=await fixture();
  const before=JSON.stringify(document);
  assert.equal(validatePublication(document,assets),document);
  const rendered=await renderPublication(document,assets);
  assert.equal(JSON.stringify(document),before,"Literal copy is not rewritten or stripped");
  const extracted=await extractedText(rendered.pdf);
  assert.equal(extracted.title,"<3");
  assert.deepEqual(extracted.text,lines,"The PDF's selectable Unicode spans retain the literal symbols");
  assert.match(extracted.operators,/<[A-Fa-f\d]+>\s+Tj/,"Visible glyphs are encoded PDF text operators");
  const svg=rendered.sources.find(file=>file.name.endsWith(".svg"))!.data as string;
  assert.match(svg,/<title>A &lt; B<\/title>/);
  assert.match(svg,/>&lt;3<\/tspan>/);
  assert.match(svg,/>A &lt; B<\/tspan>/);
  assert.match(svg,/>B &gt; A<\/tspan>/);
  assert.match(svg,/>&lt;3 &amp; &quot;care&quot;<\/tspan>/);
  assert.doesNotMatch(svg,/<3|>A < B<|<script\b/i,"Copy cannot become raw SVG markup");
  assert.equal(network.mock.calls.length,0);
});

test("Angle-bracket template slots still return the named repair hold before font loading",async()=>{
  const {document,assets}=await fixture();
  document.fonts[0].family="Unavailable test font";
  for(const text of ["<insert …>","<tagline>","<insert founder quote here>","<script>alert(1)</script>"]){
    (document.pages[0].nodes[1] as PublicationText).text=text;
    await assert.rejects(renderPublication(document,assets),error=>{
      assert(error instanceof PublicationCopyRejected);
      assert.equal(error.code,"publication_copy_rejected");
      assert.equal(error.returnTo,"planner");
      assert.deepEqual(error.location,{pageId:"page-01",layerId:"copy-0"});
      return true;
    },text);
  }
});
