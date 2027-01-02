import assert from "node:assert/strict";
import test from "node:test";
import {markPdf,markPng,markSvg,parseMarkArt} from "../src/lib/identity-engine/mark-art";

const ring="M5 5H95V95H5ZM25 25V75H75V25Z";
const art={paths:[ring,"M40 40Q55 40 55 55C50 65 40 55 40 40Z"]};

test("mark geometry accepts direct silhouettes, implied lines, repeated coordinates and counters",()=>{
  const clean=parseMarkArt({paths:[
    " M 05,5 H95 V95 H 5 Z\nM25,25V75H75V25 Z ",
    "M.5 1 10 2.500 10,10 L 2 10 1 2 Z",
    "M50 0 Q100 0 100 50 100 100 50 100 C0 100 0 0 50 0 Z",
  ],other:"do not echo"});
  assert.deepEqual(clean.paths,[ring,"M0.5 1L10 2.5L10 10L2 10L1 2Z","M50 0Q100 0 100 50Q100 100 50 100C0 100 0 0 50 0Z"]);
  assert.deepEqual(Object.keys(clean),["paths"]);
  assert.deepEqual(parseMarkArt(clean),clean);
  const svg=markSvg(art,"#A3102e");
  assert.match(svg,/viewBox="0 0 100 100"/);
  assert.ok(svg.includes('<path fill="#A3102e" fill-rule="evenodd" d="'+ring+'"/>'));
  assert.equal(svg.match(/<path /g)?.length,2);
  assert.doesNotMatch(svg,/<text|<image|<script|<style|href|url\(/i);
});

test("invalid, active, degenerate and oversized path data never reach any vector exporter",()=>{
  for(const value of [undefined,null,[],1,"",{}, {paths:[]},{paths:[null]},{paths:[42]}, {paths:new Array(2)},
    {paths:Array(9).fill(ring)},{paths:[ring," ".repeat(2190)+ring]}]) {
    assert.throws(()=>parseMarkArt(value),/invalid_mark_art/);
  }
  for(const path of [
    "", " ", "M1 1Z", "M2 2L3 3Z", "M1 1L2 2L3 3Z", ring+ring,
    "M-5 0H100V20Z", "M0 0H101V20Z", "M0 0H1e1V20Z","M0 0H20.0001V20Z",
    "m0 0H80V40Z", "H5V5Z", "M0 0H80V40", "M0 0H80V40M0 30Z",
    "M0 0, H50V50Z", "M0,,0H50V50Z", "M0 0L10 20 30Z", "M0 0Q55 10 50Z",
    "M0 0C20 10 30 20 0Z","M0 0A1 1 1 1 1 1 1Z","M0 0H90V90ZL20 20Z",
    ring+'"/><script>alert(1)</script>',ring+' onload="x',ring+"\nendstream",ring+"\u0000",
  ]){
    assert.throws(()=>parseMarkArt({paths:[path]}),/invalid_mark_art/,path);
    assert.throws(()=>markSvg({paths:[path]},"#000000"),/invalid_mark_art/);
    assert.throws(()=>markPdf({paths:[path]},"#000000"),/invalid_mark_art/);
  }
});

test("all exports have strict ink and pixel bounds",async()=>{
  for(const ink of ["#fff","red","url(https://example.invalid)","#12345678",'#123456" onload="bad',"#ABCDEF\n"]) {
    assert.throws(()=>markSvg(art,ink),/invalid_mark_ink/);
    assert.throws(()=>markPdf(art,ink),/invalid_mark_ink/);
    await assert.rejects(markPng(art,ink),/invalid_mark_ink/);
  }
  for(const size of [0,-1,1.1,4097,NaN,Infinity]) {
    await assert.rejects(markPng(art,"#ffffff",size),/invalid_mark_size/);
  }
});

test("standalone PDF draws editable vector geometry with a 50 mm trim, matching orientation, ink and counters",()=>{
  const bytes=markPdf(art,"#FF0033");
  const pdf=new TextDecoder().decode(bytes);
  assert.ok(pdf.startsWith("%PDF-1.4\n"));
  assert.equal(pdf.length,bytes.length);
  assert.match(pdf,/\/TrimBox \[0 0 141\.73228346 141\.73228346\]/);
  assert.match(pdf,/1\.41732283 0 0 -1\.41732283 0 141\.73228346 cm/);
  assert.ok(pdf.includes("1 0 0.2 rg\n5 5 m\n95 5 l\n95 95 l\n5 95 l\nh\n25 25 m"));
  assert.ok(pdf.includes("40 40 m\n50 40 55 45 55 55 c\n50 65 40 55 40 40 c"));
  assert.equal(pdf.match(/\nf\*\n/g)?.length,2);
  assert.doesNotMatch(pdf,/\/Image|\/Font|\/JavaScript|\/URI/);
  const stream=pdf.match(/\/Length (\d+) >>\nstream\n([\s\S]+)endstream/);
  assert.ok(stream);
  assert.equal(stream[2].length,Number(stream[1]));
  const pointer=pdf.match(/startxref\n(\d+)\n%%EOF\n$/);
  assert.ok(pointer);
  const xref=pdf.slice(Number(pointer[1])).split("\n");
  assert.deepEqual(xref.slice(0,3),["xref","0 5","0000000000 65535 f "]);
  for(let id=1;id<=4;id++) {
    const row=xref[id+2];
    assert.match(row,/^\d{10} 00000 n $/);
    assert.ok(pdf.slice(Number(row.slice(0,10))).startsWith(id+" 0 obj\n"));
  }
});
