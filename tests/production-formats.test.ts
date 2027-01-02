import test from "node:test";
import assert from "node:assert/strict";
import {crc32,deflateSync} from "node:zlib";
import {proofSvg,proofEps,proofPdf,faviconIco} from "../src/lib/identity-engine/production-formats";

const shape={width:200,height:100,paths:[
  "M 0,0 H 100 V100 H0 Z M10 10 90 10 90 90 10 90Z",
  "M110 0 Q140 0 140 30 C 140 90 180 90 199.75 0Z",
]};
const ink="#ff0033";

test("SVG delivers editable outlines at the original aspect ratio with counters and detached shapes",()=>{
  const svg=proofSvg(shape,ink);
  assert.ok(svg.includes('width="200" height="100" viewBox="0 0 200 100"'));
  assert.equal(svg.match(/<path fill="#ff0033" fill-rule="evenodd"/g)?.length,2);
  assert.ok(svg.includes('d="M0 0L100 0L100 100L0 100ZM10 10L90 10L90 90L10 90Z"'));
  assert.ok(svg.includes('d="M110 0Q140 0 140 30C140 90 180 90 199.75 0Z"'));
  assert.doesNotMatch(svg,/<text|<image|<script|<style|href|url\(/i);
});

test("PDF and EPS share RGB ink, 50 mm long edge, top-left origin and exact quadratic conversion",()=>{
  const bytes=proofPdf(shape,ink);
  const pdf=new TextDecoder().decode(bytes);
  assert.equal(pdf.length,bytes.length);
  assert.ok(pdf.startsWith("%PDF-1.4\n"));
  assert.ok(pdf.includes("/TrimBox [0 0 141.73228346 70.86614173]"));
  assert.ok(pdf.includes("0.70866142 0 0 -0.70866142 0 70.86614173 cm\n1 0 0.2 rg"));
  assert.ok(pdf.includes("110 0 m\n130 0 140 10 140 30 c\n140 90 180 90 199.75 0 c"));
  assert.equal(pdf.match(/\nf\*\n/g)?.length,2);
  assert.doesNotMatch(pdf,/\/Image|\/Font|\/JavaScript|\/URI/);
  const stream=pdf.match(/\/Length (\d+) >>\nstream\n([\s\S]+)endstream/);
  assert.ok(stream);
  assert.equal(Number(stream[1]),stream[2].length);
  const xref=pdf.slice(Number(pdf.match(/startxref\n(\d+)\n%%EOF\n$/)?.[1])).split("\n");
  assert.deepEqual(xref.slice(0,3),["xref","0 5","0000000000 65535 f "]);
  for(let i=1;i<=4;i++){
    assert.match(xref[i+2],/^\d{10} 00000 n $/);
    assert.ok(pdf.slice(Number(xref[i+2].slice(0,10))).startsWith(i+" 0 obj\n"));
  }
  const eps=proofEps(shape,ink);
  assert.ok(eps.startsWith("%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 142 71\n"));
  assert.ok(eps.includes("0 70.86614173 translate\n0.70866142 -0.70866142 scale\n1 0 0.2 setrgbcolor"));
  assert.ok(eps.includes("130 0 140 10 140 30 curveto\n140 90 180 90 199.75 0 curveto"));
  assert.equal(eps.match(/\neofill\n/g)?.length,2);
  assert.ok(eps.endsWith("grestore\n%%EOF\n"));
  assert.doesNotMatch(eps,/colorimage|setcmykcolor|findfont|showpage/);
});

test("unsafe ink, out-of-bounds artwork, malformed contours and excessive complexity fail closed",()=>{
  for(const render of [proofSvg,proofPdf,proofEps]){
    for(const c of ["none","#000","#122344\n",'#123456" onload="x',"url(#foo)"])
      assert.throws(()=>render(shape,c),/invalid_proof_ink/);
    for(const p of ["M0 0Z","M1 1L2 2Z","M0 0L5 5L10 10Z","M0 0L1 2 3Z","M2 2H5V4",
      "M0 0H5V5ZL2 5Z","M0 0M2 2H5V5Z","M0 0H201V10Z","M0 0H1e2V3Z",
      "M0 0Q0 101 150 0Z","M0 0H5V3Z\"/><script>","M0 0L0 1 4 2Z\nshowpage",
      "M0 0"+"H1".repeat(60000)+"V1Z"," ".repeat(1000000)+"M0 0H5V5Z"])
      assert.throws(()=>render({...shape,paths:[p]},ink),/invalid_proof_geometry/);
    for(const width of [0,-1,Infinity,NaN,16385])assert.throws(()=>render({...shape,width},ink));
    assert.throws(()=>render({...shape,paths:[]},ink));
  }
});

function icon(size:number) {
  function chunk(type:string,body:Buffer) {
    const result=Buffer.alloc(12+body.length);
    result.writeUInt32BE(body.length);
    result.write(type,4,"ascii");
    body.copy(result,8);
    result.writeUInt32BE(crc32(result.subarray(4,-4)),result.length-4);
    return result;
  }
  const header=Buffer.alloc(13);
  header.writeUInt32BE(size);
  header.writeUInt32BE(size,4);
  header[8]=8;header[9]=6;
  const pixels=Buffer.alloc((4*size+1)*size);
  pixels[4]=255;
  const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",header),
    chunk("IDAT",deflateSync(pixels)),chunk("IEND",Buffer.alloc(0))]);
  return {size,png};
}

test("ICO offsets address the original RGBA images, including 256 px entries",()=>{
  const entries=[16,32,48,256].map(icon);
  const file=Buffer.from(faviconIco(entries));
  assert.deepEqual([...file.subarray(0,6)],[0,0,1,0,4,0]);
  let offset=6+entries.length*16;
  entries.forEach(({size,png},i)=>{
    const pos=6+i*16;
    assert.deepEqual([...file.subarray(pos,pos+8)],[size%256,size%256,0,0,1,0,32,0]);
    assert.equal(file.readUInt32LE(pos+8),png.length);
    assert.equal(file.readUInt32LE(pos+12),offset);
    assert.deepEqual(file.subarray(offset,offset+png.length),png);
    offset+=png.length;
  });
  assert.equal(file.length,offset);
  const a=entries[0];
  for(const list of [[],[a,a],[{...a,size:32}],[icon(257)],[{size:16,png:a.png.subarray(0,-1)}]])
    assert.throws(()=>faviconIco(list),/invalid_favicon/);
  a.png[42]^=1;
  assert.throws(()=>faviconIco([a]),/invalid_favicon/);
});
