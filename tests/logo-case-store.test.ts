import assert from "node:assert/strict";
import test, {type TestContext} from "node:test";
import {crc32} from "node:zlib";
import type { CaseRecord } from "../src/lib/identity-engine/logo-case";
import { caseZip, listCases, loadCase, saveCase } from "../src/lib/identity-engine/logo-case-store";

type Row={id:string;revision:number;iv:Uint8Array;encrypted:ArrayBuffer};
type RequestStub={result?:unknown;onsuccess?:()=>void};

// A tiny asynchronous storage double. The app still uses real Web Crypto.
// The browser test exercises native IndexedDB transactions.
function fixture(t:TestContext) {
  const rows={index:new Map<string,Row>(),records:new Map<string,Row>()};
  const database={
    close(){},
    transaction(){
      const tx={
        onabort:undefined as undefined|(()=>void),
        oncomplete:undefined as undefined|(()=>void),
        aborted:false,
        abort(){this.aborted=true;this.onabort?.();},
        objectStore(name:keyof typeof rows){
          const table=rows[name];
          function read(value:()=>unknown) {
            const req:RequestStub={};
            queueMicrotask(()=>{
              req.result=structuredClone(value());
              req.onsuccess?.();
              if(!tx.aborted)tx.oncomplete?.();
            });
            return req;
          }
          return {
            get:(id:string)=>read(()=>table.get(id)),
            getAll:()=>read(()=>[...table.values()]),
            add:(row:Row)=>{assert.ok(!table.has(row.id));table.set(row.id,structuredClone(row));},
            put:(row:Row)=>table.set(row.id,structuredClone(row)),
          };
        },
      };
      return tx;
    },
  };
  const original=Object.getOwnPropertyDescriptor(globalThis,"indexedDB");
  Object.defineProperty(globalThis,"indexedDB",{configurable:true,value:{
    open(){
      const req:RequestStub={result:database};
      queueMicrotask(()=>req.onsuccess?.());
      return req;
    },
  }});
  t.after(()=>{
    if(original)Object.defineProperty(globalThis,"indexedDB",original);
    else Reflect.deleteProperty(globalThis,"indexedDB");
  });
  const access={key:"af".repeat(32),allowed:true};
  const send=t.mock.method(globalThis,"fetch",async(url:string,init:RequestInit)=>{
    assert.equal(url,"/api/identity/logo/test?archive=unlock");
    assert.equal(init.method,"GET");
    assert.equal(init.cache,"no-store");
    assert.equal(init.credentials,"same-origin");
    assert.equal(init.mode,"same-origin");
    assert.equal(init.redirect,"error");
    assert.equal(init.body,undefined);
    return Response.json(access.allowed?{key:access.key}:{authorized:false});
  });
  return {rows,access,send};
}

function example(revision=1){
  return {id:"case-2026",updated:"2026-12-26T09:45:00.000Z",brief:{name:"Folio Press"},revision,
    notes:"Private observation",book:{0:[{image:"data:image/png;base64,dGVzdA=="}]}} as unknown as CaseRecord;
}

test("the case archive protects both list and artwork and rechecks admin access on every operation",async t=>{
  const {rows,access,send}=fixture(t);
  const record=example();
  await saveCase(record);
  const info=rows.index.get(record.id)!,full=rows.records.get(record.id)!;
  for(const row of [info,full]){
    assert.deepEqual(Object.keys(row).sort(),["encrypted","id","iv","revision"]);
    assert.doesNotMatch(new TextDecoder().decode(row.encrypted),/Folio Press|Private observation|data:image|afafafafafaf/);
  }
  assert.notDeepEqual(info.iv,full.iv);
  assert.deepEqual(await listCases(),[{id:record.id,name:"Folio Press",updated:record.updated}]);
  assert.deepEqual(await loadCase(record.id),record);
  assert.equal(send.mock.callCount(),3);
  access.allowed=false;
  await assert.rejects(listCases(),/sign in/);
  await assert.rejects(loadCase(record.id),/sign in/);
  await assert.rejects(saveCase(example(2)),/sign in/);
  assert.equal(send.mock.callCount(),6);
  assert.equal(rows.records.get(record.id)?.revision,1);
  access.allowed=true;
  access.key="bc".repeat(32);
  await assert.rejects(loadCase(record.id),/unlocked/);
  await assert.rejects(saveCase(example(2)),/unlocked/);
  assert.equal(rows.records.get(record.id)?.revision,1);
});

test("only the next revision may commit and a damaged or substituted envelope stays locked",async t=>{
  const {rows}=fixture(t);
  const {id}=example();
  await saveCase(example());
  await assert.rejects(saveCase(example()),/newer version/);
  await assert.rejects(saveCase(example(3)),/newer version/);
  const race=await Promise.allSettled([saveCase(example(2)),saveCase(example(2))]);
  assert.equal(race.filter(x=>x.status==="fulfilled").length,1);
  assert.deepEqual(await loadCase(id),example(2));
  const last=rows.records.get(id)!;
  rows.records.set(id,rows.index.get(id)!);
  await assert.rejects(loadCase(id),/unlocked/);
  rows.records.set(id,{...last,revision:3});
  await assert.rejects(loadCase(id),/unlocked/);
  new Uint8Array(last.encrypted)[0]^=1;
  rows.records.set(id,last);
  await assert.rejects(loadCase(id),/unlocked/);
});

test("persistence refuses nested provider authority, cookies and request identifiers",async t=>{
  const {rows}=fixture(t);
  for(const part of [{ticket:"never"},{requestId:"never"},{api_key:"never"},{token:"never"},{key:"never"},
    {text:"Bearer secret"},{note:"imprint_admin=private"},{auth:{session:"secret"}}]){
    await assert.rejects(saveCase({...example(),unsafe:[part]} as CaseRecord),/credentials/);
  }
  assert.equal(rows.records.size,0);
});

test("ZIP32 exports preserve UTF-8 names, original image bytes, CRCs and directory offsets",async()=>{
  const files=[{name:"Àmì/study.json",data:'{"story":"Étoile"}'},
    {name:"sketches/03-v1.png",data:new Uint8Array([0x89,80,78,71,0,1,230,255])}];
  const zip=caseZip(files);
  assert.equal(zip.type,"application/zip");
  const raw=Buffer.from(await zip.arrayBuffer()),end=raw.length-22;
  assert.equal(raw.readUInt32LE(end),0x06054b50);
  assert.equal(raw.readUInt16LE(end+10),2);
  let central=raw.readUInt32LE(end+16),offset=0;
  assert.equal(central+raw.readUInt32LE(end+12),end);
  for(const file of files){
    const bytes=typeof file.data==="string"?Buffer.from(file.data,"utf8"):Buffer.from(file.data);
    const name=Buffer.from(file.name);
    assert.equal(raw.readUInt32LE(central),0x02014b50);
    assert.equal(raw.readUInt32LE(central+42),offset);
    assert.equal(raw.readUInt32LE(central+16),crc32(bytes));
    assert.equal(raw.readUInt32LE(offset),0x04034b50);
    assert.equal(raw.readUInt16LE(offset+6),0x800);
    assert.equal(raw.readUInt32LE(offset+14),crc32(bytes));
    assert.equal(raw.readUInt32LE(offset+18),bytes.length);
    assert.deepEqual(raw.subarray(offset+30,offset+30+name.length),name);
    assert.deepEqual(raw.subarray(offset+30+name.length,offset+30+name.length+bytes.length),bytes);
    offset+=30+name.length+bytes.length;
    central+=46+name.length;
  }
  assert.equal(central,end);
});

test("ZIPs reject ambiguous paths, traversal, device files and colliding names",()=>{
  for(const names of [["../test"],["foo/../bar"],["/home"],["c:/file"],["a\\b"],["file."],["CON.svg"],["x//y"],
    ["A.png","a.png"],["À.png","A\u0300.png"],["logo","logo/icon.png"],["a/b.svg","a"]]){
    assert.throws(()=>caseZip(names.map(name=>({name,data:"x"}))));
  }
});
