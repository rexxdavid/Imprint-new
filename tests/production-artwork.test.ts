import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {proofSvg} from "../src/lib/identity-engine/production-formats";
import {productionFiles} from "../src/lib/identity-engine/production-files";
import {productionPaths,renderProduction,verifyProduction} from "../src/lib/studio-live/production-artwork";

const shape={width:80,height:20,paths:["M2 2H78V18H2Z M8 6V14H72V6Z"]};
const svg=proofSvg(shape,"#1D1916");
const colours=[{name:"Porcelain",role:"canvas",hex:"#F8F7F6"},{name:"Graphite",role:"ink",hex:"#1D1916"}];
const input={svg,colours,productionCount:51};
const mark=proofSvg({width:100,height:100,paths:["M5 5L95 5L50 95Z"]},"#1D1916");

test("the same approved logo plan produces 51 files for four inks and seven icons, with no count padding",()=>{
  const planned=productionFiles([{id:"logo",shape}],["#1D1916","#F8F7F6","#000000","#ffffff"].map(ink=>
    ({title:ink,ink,paper:"#fff"})),"logo");
  const paths=productionPaths(input);
  assert.equal(paths.length,51);
  assert.deepEqual(paths,planned.map(file=>"Production/"+file.name));
  const accent=[...colours,{name:"Blue",role:"accent",hex:"#0033EE"}];
  assert.equal(productionPaths({svg,colours:accent}).length,62);
  assert.throws(()=>productionPaths({...input,colours:accent}));
  const mono=[{...colours[0],hex:"#ffffff"},{...colours[1],hex:"#000000"}];
  assert.equal(productionPaths({svg:proofSvg(shape,"#000000"),colours:mono}).length,29);
  assert.throws(()=>productionPaths({...input,productionCount:50}));
  assert.throws(()=>productionPaths({...input,colours:[colours[1],colours[0]]}));
  assert.throws(()=>productionPaths({...input,svg:proofSvg(shape,"#123456")}));
});

test("layouts must be backed by the separate mark and the matching approved plan",()=>{
  const embedded=productionPaths({...input,mark,productionCount:95});
  assert.ok(embedded.some(p=>p.startsWith("Production/art-mark/")));
  assert.ok(!embedded.some(p=>p.includes("stacked")));
  const separate=productionPaths({...input,mark,productionCount:183});
  for(const layout of ["horizontal","stacked"])assert.ok(separate.some(p=>p.includes("art-"+layout+"/")));
  assert.throws(()=>productionPaths({...input,mark}));
  assert.throws(()=>productionPaths({...input,mark:mark.replace("#1D1916","#000000"),productionCount:95}));
  assert.throws(()=>productionPaths({...input,mark,productionCount:139}));
});

test("a signed production promise cannot silently downgrade to an empty or redrawn set",()=>{
  const legacy='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><rect width="20" height="20" fill="#1D1916"/></svg>';
  assert.deepEqual(productionPaths({svg:legacy,colours}),[]);
  for(const changed of [legacy,svg.replace("0 0 80","1 0 80"),svg.replace("evenodd","nonzero"),
    svg.replace(" d=",' transform="translate(4,0)" d='),svg.replace("</svg>","<script/></svg>")]){
    assert.throws(()=>productionPaths({...input,svg:changed}));
  }
});

test("all sealed bytes are rebuilt from approved paths, including real alpha, print vectors and three ICO frames",async()=>{
  const rendered=await renderProduction(input);
  const files=new Map(rendered.map(f=>[f.name,Buffer.from(f.data)]));
  const stem="Production/art-logo/logo-1d1916";
  assert.equal(files.size,51);
  assert.equal(files.get(stem+".svg")!.toString(),svg);
  assert.equal(files.get("Production/art-logo/logo-ffffff.svg")!.toString(),proofSvg(shape,"#ffffff"));
  assert.match(files.get(stem+".pdf")!.toString(),/^%PDF-1\.4[\s\S]*f\*[\s\S]*%%EOF\n$/);
  assert.match(files.get(stem+".eps")!.toString(),/^%!PS-Adobe-3\.0 EPSF-3\.0[\s\S]*eofill[\s\S]*%%EOF\n$/);
  for(const edge of [512,1024,2048,4096])for(const extension of ["png","webp"]){
    const meta=await sharp(files.get(stem+"-"+edge+"."+extension)!).metadata();
    assert.deepEqual([meta.width,meta.height,meta.format,meta.hasAlpha],[edge,edge/4,extension,true]);
  }
  const pixels=await sharp(files.get(stem+"-512.png")!).raw().toBuffer();
  assert.deepEqual([...pixels.subarray(4*(64*512+20),4*(64*512+20)+4)],[29,25,22,255]);
  assert.equal(pixels[4*(64*512+256)+3],0); // The counter stays transparent.
  const ico=files.get("Production/icons/favicon.ico")!;
  assert.deepEqual([...ico.subarray(0,6)],[0,0,1,0,3,0]);
  for(const [i,size] of [16,32,48].entries()){
    const pos=6+i*16,length=ico.readUInt32LE(pos+8),offset=ico.readUInt32LE(pos+12);
    assert.equal(ico[pos],size);
    assert.ok(ico.subarray(offset,offset+length).equals(files.get("Production/icons/icon-"+size+".png")!));
  }
  await verifyProduction(input,files);
  const first=files.get(stem+".svg")!;
  const missing=new Map(files);
  missing.delete(stem+".svg");
  await assert.rejects(verifyProduction(input,missing));
  await assert.rejects(verifyProduction(input,new Map(files).set("production/another.svg",first)));
  for(const suffix of [".svg",".pdf",".eps","-512.png","-512.webp"]){
    const changed=Buffer.from(files.get(stem+suffix)!);
    changed[changed.length-1]^=1;
    await assert.rejects(verifyProduction(input,new Map(files).set(stem+suffix,changed)));
  }
  await assert.rejects(verifyProduction(input,new Map(files).set("Production/icons/favicon.ico",ico.subarray(0,-1))));
});
