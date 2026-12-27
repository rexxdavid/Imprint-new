import test from "node:test";
import assert from "node:assert/strict";
import {crc32,deflateSync} from "node:zlib";
import {productionFiles,productionProofZip} from "../src/lib/identity-engine/production-files";

const logo={id:"logo",shape:{width:200,height:100,paths:["M0 0H200V100H0Z M10 10V90H190V10Z"]}};
const mark={id:"mark",shape:{width:50,height:100,paths:["M0 0H50V100Z"]}};
const chosen={title:"Selected",ink:"#00BBBB",paper:"#111111"};
const colours=[chosen,{...chosen,ink:"#00bbbb",paper:"#000000"},{...chosen,ink:"#000000"},{...chosen,ink:"#ffffff"}];

test("planning is offline, uses one variant per ink and snapshots editable artwork",async()=>{
  const copy=structuredClone(logo);
  const all=productionFiles([copy,mark],colours,"mark");
  assert.equal(all.length,2*3*11+7);
  assert.equal(new Set(all.map(f=>f.name)).size,all.length);
  const read=async(name:string)=>new TextDecoder().decode(await all.find(file=>file.name===name)!.render());
  copy.shape.paths[0]="invalid";
  assert.match(await read("art-logo/logo-00bbbb.svg"),/fill="#00bbbb" fill-rule="evenodd" d="M0 0L200/);
  assert.match(await read("art-logo/logo-ffffff.pdf"),/^%PDF/);
  assert.match(await read("art-mark/mark-000000.eps"),/^%!PS-Adobe/);
  for(const edge of [512,1024,2048,4096])for(const ext of ["png","webp"])
    assert.ok(all.some(file=>file.name==="art-logo/logo-ffffff-"+edge+"."+ext));
  assert.deepEqual(all.slice(-7).map(f=>f.name),[
    "icons/icon-16.png","icons/icon-32.png","icons/icon-48.png","icons/icon-180.png",
    "icons/icon-192.png","icons/icon-512.png","icons/favicon.ico",
  ]);
});

test("invalid art, missing mark, unsafe paths and ambiguous originals are rejected before rendering",async()=>{
  assert.throws(()=>productionFiles([logo],colours,"mark"),/missing_favicon/);
  assert.throws(()=>productionFiles([logo],[],"logo"),/invalid_proof_set/);
  assert.throws(()=>productionFiles([logo,logo],colours,"logo"),/invalid_proof_design/);
  assert.throws(()=>productionFiles([{...logo,id:"../foo"}],colours,"logo"),/invalid_proof_design/);
  assert.throws(()=>productionFiles([logo],[{...chosen,ink:"url(file)"}],"logo"),/invalid_proof_ink/);
  assert.throws(()=>productionFiles([{...logo,shape:{...logo.shape,paths:["foo"]}}],colours,"logo"),/geometry/);
  for(const names of [[],["../logo.png"],["NUL.PNG"],["foo.js"],["a.svg","A.SVG"]]){
    const input=names.map(name=>({name,data:Uint8Array.of(1)}));
    await assert.rejects(productionProofZip([logo],colours,"logo",input),/invalid_proof_original/);
  }
  await assert.rejects(productionProofZip([logo],colours,"logo",[{name:"logo.png",data:new Uint8Array()}]),/size/);
});

// A tiny encoder fixture for the ICO directory. The canvas double checks
// sizing, ordering and MIME handling, not visual fidelity or browser codecs.
function png(size:number){
  function chunk(type:string,body:Buffer){
    const result=Buffer.alloc(12+body.length);
    result.writeUInt32BE(body.length);
    result.write(type,4,"ascii");
    body.copy(result,8);
    result.writeUInt32BE(crc32(result.subarray(4,-4)),result.length-4);
    return result;
  }
  const header=Buffer.alloc(13);
  header.writeUInt32BE(size);header.writeUInt32BE(size,4);
  header[8]=8;header[9]=6;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",header),
    chunk("IDAT",deflateSync(Buffer.alloc((4*size+1)*size))),chunk("IEND",Buffer.alloc(0))]);
}

test("sequential ZIP, transparent raster geometry, padded favicon and unsupported codec failure",async(t)=>{
  const calls:{w:number;h:number;ink:string;path:string;matrix:number[];mime:string}[]=[];
  let active=0,fallback=false;
  class Path {d:string;constructor(d:string){this.d=d;}}
  function createElement(tag:string){
    assert.equal(tag,"canvas");
    assert.equal(active++,0);
    let width=0;
    const ctx={
      fillStyle:"",path:"",matrix:[] as number[],
      setTransform(...args:number[]){this.matrix=args;},
      fill(path:Path,mode:string){assert.equal(mode,"evenodd");this.path=path.d;},
    };
    return {
      height:0,
      set width(value:number){if(value===0)active--;width=value;},
      get width(){return width;},
      getContext(name:string,opts:object){
        assert.equal(name,"2d");assert.deepEqual(opts,{alpha:true});return ctx;
      },
      toBlob(cb:(blob:Blob)=>void,mime:string){
        calls.push({w:width,h:this.height,ink:ctx.fillStyle,path:ctx.path,matrix:ctx.matrix,mime});
        const data=width<=48?new Uint8Array(png(width)):Uint8Array.of(1,2,3);
        queueMicrotask(()=>cb(new Blob([data],{type:fallback?"image/png":mime})));
      },
    };
  }
  for(const [name,value] of Object.entries({document:{createElement},Path2D:Path})){
    const prior=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{configurable:true,value});
    t.after(()=>{if(prior)Object.defineProperty(globalThis,name,prior);else Reflect.deleteProperty(globalThis,name);});
  }
  const original=png(32);
  const pending=productionProofZip([logo,mark],[chosen],"mark",[{name:"source.png",data:original}]);
  original.fill(0);
  const zip=await pending;
  assert.equal(zip.type,"application/zip");
  const bytes=Buffer.from(await zip.arrayBuffer());
  assert.equal(bytes.readUInt16LE(bytes.length-12),1+2*11+7);
  const offset=30+bytes.readUInt16LE(26);
  assert.equal(bytes.toString("ascii",30,offset),"originals/source.png");
  assert.deepEqual(bytes.subarray(offset,offset+original.length),png(32));
  assert.ok(bytes.includes("icons/favicon.ico"));
  assert.equal(calls.length,8*2+6+3);
  assert.deepEqual(calls[7],{w:4096,h:2048,ink:"#00bbbb",path:logo.shape.paths[0],
    matrix:[20.48,0,0,20.48,0,0],mime:"image/webp"});
  assert.deepEqual(calls[16],{w:16,h:16,ink:"#00bbbb",path:mark.shape.paths[0],
    matrix:[.14,0,0,.14,4.5,0.9999999999999991],mime:"image/png"});
  assert.deepEqual(calls.slice(-3).map(c=>c.w),[16,32,48]);
  fallback=true;
  const file=productionFiles([logo],colours,"logo").find(f=>f.name.endsWith(".webp"))!;
  await assert.rejects(file.render(),/unsupported_proof_webp/);
  assert.equal(active,0);
});
