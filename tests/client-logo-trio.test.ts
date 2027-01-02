import test from "node:test";
import assert from "node:assert/strict";
import {capture,initialCase,type CaseRecord,type Sketch,type Study} from "../src/lib/identity-engine/logo-case";
import {encodeCase} from "../src/lib/identity-engine/logo-case-store";
import {completeLogoSet} from "../src/lib/identity-engine/client-logo-set";
import {saveLogoGrant,readLogoGrant,clearLogoGrant,activeLogoStudy,setLogoStudyOpen,saveLogoWork,readLogoWork} from "../src/lib/identity-engine/logo-progress";

const brief={name:"Field",business:"Printing",audience:"Writers",positioning:"Stitched by hand",meaning:"Open pages",
  personality:"Curious",use:"Spines",avoid:"",research:"",preference:"open" as const,format:"open" as const};
const choice={index:0,version:0};
const png=(id:string)=>"data:image/png;base64,"+Buffer.from(id).toString("base64");
function ink(name:string):Sketch{
  return {image:png("sheet"+name),model:"fixture",costUSD:0,at:"now",
    development:{rough:png("rough"),master:png(name),chosen:"left",observation:"Corner",revision:"Broader",
      fidelity:"pass",creative:"pass",verdict:"ready",critique:"Clear",feature:name,reviewedAt:"now"}};
}
function fixture(n=3){
  const names=["Fold","Seam","Gap"];
  const study:Study={references:[{source:1,digest:"b".repeat(64),observation:"Sharp corner",avoid:"Birds"}],
    findings:[],sources:[{title:"Books",url:"https://example.com"}],explored:n,costUSD:0,
    directions:names.slice(0,n).map(title=>({title,source:1,idea:title+" is open",rationale:"Matches the brief",construction:"Draw the "+title}))};
  const record:CaseRecord={...initialCase(brief,"books"),clientStudy:true,study,
    source:{sourceRevision:"a".repeat(64),brief,nameSource:"naming",publicTopic:"books",sources:["Ava interview"]},
    book:Object.fromEntries(names.map((name,i)=>[i,[ink(name)]]))};
  return record;
}

test("A founder must have three usable concepts and three distinct drawings to choose",()=>{
  for(const n of [0,1,2,3]){
    const record=fixture(n);
    assert.equal(completeLogoSet(record.study,record.book),n===3);
    if(n<3)assert.throws(()=>capture(record,{choice},"select"),/three logos/);
    else assert.deepEqual(capture(record,{choice},"select").choice,choice);
  }
  const record=fixture(),{study,book}=record;
  assert.ok(study);
  delete book[2];
  assert.equal(completeLogoSet(study,book),false);
  book[2]=[ink("Gap")];
  book[2][0].development!.fidelity="rework";
  assert.equal(completeLogoSet(study,book),false);
  book[2].push({...ink("Fold"),image:png("different sheet, same artwork")});
  assert.equal(completeLogoSet(study,book),false);
  book[2].push(ink("Gap"));
  assert.equal(completeLogoSet(study,book),true);
  assert.equal(completeLogoSet(study,book,{index:2,version:1}),false);
  assert.equal(completeLogoSet(study,book,{index:2,version:2}),true);
  study.directions[2]={...study.directions[1],title:"Renamed"};
  assert.equal(completeLogoSet(study,book),false);
});

test("Tab fallback still requires a fresh unlock and an unchanged study",async t=>{
  const store=new Map<string,string>();
  const old=Object.getOwnPropertyDescriptor(globalThis,"sessionStorage");
  Object.defineProperty(globalThis,"sessionStorage",{configurable:true,value:{
    getItem:(id:string)=>store.get(id),setItem:(id:string,s:string)=>store.set(id,s),removeItem:(id:string)=>store.delete(id)}});
  t.after(()=>{if(old)Object.defineProperty(globalThis,"sessionStorage",old);else Reflect.deleteProperty(globalThis,"sessionStorage");});
  const key=await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
  let unlocks=0;
  const unlock=async()=>{unlocks++;return key;};
  for(const n of [0,1,2,3]){
    const record=fixture(n);
    const grant=n===3?{ticket:"drawing-authority"}:{completionTicket:"missing-only"};
    const revision=record.source!.sourceRevision;
    const open=()=>readLogoGrant(record,revision,"scope",unlock);
    await saveLogoGrant(record,"scope",grant,unlock);
    assert.equal(store.size,1);
    assert.doesNotMatch([...store.values()].join("")+encodeCase(record),/missing-only|drawing-authority/);
    assert.throws(()=>encodeCase({...record,...grant}),/credentials/i);
    assert.deepEqual(await open(),grant);
    assert.deepEqual(await readLogoGrant(record,"new","scope",unlock),{});
    await assert.rejects(readLogoGrant(record,revision,"changed",unlock));
    record.study!.costUSD=0.18;
    await assert.rejects(open());
    record.study!.costUSD=0;
    const [id,raw]=[...store.entries()][0];
    store.set(id,JSON.stringify({...JSON.parse(raw),until:Date.now()-1}));
    assert.deepEqual(await open(),{});
    clearLogoGrant(record.id);
    assert.equal(store.size,0);
  }
  assert.equal(unlocks,16);
});

function browser(t:import("node:test").TestContext){
  const storage=(name:"localStorage"|"sessionStorage")=>{
    const original=Object.getOwnPropertyDescriptor(globalThis,name),values=new Map<string,string>();
    Object.defineProperty(globalThis,name,{configurable:true,value:{
      get length(){return values.size;},key:(index:number)=>[...values.keys()][index]??null,
      getItem:(id:string)=>values.get(id)??null,setItem:(id:string,value:string)=>values.set(id,value),
      removeItem:(id:string)=>values.delete(id),
    }});
    t.after(()=>{if(original)Object.defineProperty(globalThis,name,original);else Reflect.deleteProperty(globalThis,name);});
    return values;
  };
  return {device:storage("localStorage"),tab:storage("sessionStorage")};
}
const makeKey=()=>crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
test("Both permissions survive a fresh tab but cannot move to another project, provider or study",async t=>{
  const {device,tab}=browser(t),record=fixture(1);
  const key=await makeKey(),unlock=async()=>key;
  const rev=record.source!.sourceRevision,scope="e".repeat(64);
  const grant={ticket:"drawing-only",completionTicket:"finish-only"};
  await saveLogoGrant(record,"provider",grant,unlock,scope);
  assert.equal(device.size,1);
  assert.equal(tab.size,0);
  const [[id,value]]=device;
  assert.doesNotMatch(value,/drawing-only|finish-only|Field|Fold|Printing/);
  assert.equal(activeLogoStudy(scope,[record]),record.id);
  setLogoStudyOpen(record.id,scope,false);
  assert.equal(activeLogoStudy(scope,[record]),undefined);
  setLogoStudyOpen(record.id,scope,true);
  assert.equal(activeLogoStudy(scope,[{id:"new"},record]),undefined);
  const reordered=JSON.parse(JSON.stringify(record,(_,v)=>v&&typeof v==="object"&&!Array.isArray(v)?
    Object.fromEntries(Object.entries(v).reverse()):v));
  assert.deepEqual(await readLogoGrant(reordered,rev,"provider",unlock,scope),grant);
  assert.deepEqual(await readLogoGrant(record,rev,"provider",unlock,"other"),{});
  await assert.rejects(readLogoGrant(record,rev,"provider",makeKey,scope));
  await assert.rejects(readLogoGrant(record,rev,"other",unlock,scope));
  const changed=structuredClone(record);
  changed.study!.directions[0].rationale="An unrelated story";
  await assert.rejects(readLogoGrant(changed,rev,"provider",unlock,scope));
  device.set(id,JSON.stringify({...JSON.parse(value),until:Date.now()+5000}));
  await assert.rejects(readLogoGrant(record,rev,"provider",unlock,scope));
  device.set(id,value);
  await saveLogoWork("pending-redraw",record,"provider",scope,{signed:"ink-1",id:"attempt-123"},unlock);
  assert.equal(device.size,2);
  assert.doesNotMatch([...device.values()].join(""),/ink-1|attempt-123/);
  assert.deepEqual(await readLogoWork("pending-redraw",record,"provider",scope,unlock),{signed:"ink-1",id:"attempt-123"});
  activeLogoStudy("other",[]);
  assert.equal(device.size,2);
  activeLogoStudy(scope,[]);
  assert.equal(device.size,0);
});

test("A legacy encrypted completion pass migrates on unlock without a new expiry",async t=>{
  const {device,tab}=browser(t),record=fixture(1),scope="f".repeat(64);
  const key=await makeKey(),unlock=async()=>key,revision=record.source!.sourceRevision;
  const id="imprint:logo-work:v1:"+record.id,until=Date.now()+300000;
  const iv=crypto.getRandomValues(new Uint8Array(12)),study=record.study!;
  const aad=new TextEncoder().encode(JSON.stringify([id,record.created,revision,"provider",until,study.costUSD,
    study.references?.map(r=>r.digest),study.directions.map(d=>[d.title,d.idea,d.construction,d.strategy?.feature])]));
  const bytes=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad},key,new TextEncoder().encode("previous-pass"));
  tab.set(id,JSON.stringify({iv:[...iv],bytes:[...new Uint8Array(bytes)],until}));
  assert.equal(activeLogoStudy(scope,[record]),record.id);
  assert.deepEqual(await readLogoGrant(record,revision,"provider",unlock,scope),{completionTicket:"previous-pass"});
  assert.equal(tab.size,0);
  const [[name,encrypted]]=device;
  assert.equal(JSON.parse(encrypted).until,until);
  assert.doesNotMatch(encrypted,/previous-pass/);
  assert.deepEqual(await readLogoGrant(record,revision,"provider",unlock,scope),{completionTicket:"previous-pass"});
  device.set(name,JSON.stringify({...JSON.parse(encrypted),until:Date.now()-1}));
  assert.deepEqual(await readLogoGrant(record,revision,"provider",unlock,scope),{});
  assert.equal(device.size,0);
});
