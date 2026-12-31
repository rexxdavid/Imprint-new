import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,rmSync,symlinkSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test,type TestContext} from "node:test";
import {openJournal,sha} from "../scripts/photography/live-store";
import {openPageJournal} from "../scripts/photography/page-journal";

const binding=sha("approved inputs and models"),usage={model:"offline"};
const steps=["plan","01","02","03","04","05","06","07","08","09","10","11","proof","review"]
  .map(s=>"case:pages:"+s);
function folder(t:TestContext){
  const dir=mkdtempSync(join(tmpdir(),"imprint-page-journal-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test("Only the next page can spend, once per slot including proof and review across restarts",async t=>{
  const dir=folder(t);
  const expected:{operation:string;status:string;cost_usd:number|null}[]=[];
  for(let i=0;i<=steps.length;i++){
    const {io,summary,close}=openPageJournal(dir,binding);
    try{
      assert.deepEqual(summary(),expected);
      for(const op of [...steps,"case:edit","case:pages:00","case:pages:1","case:pages:12","case:pages:01:repair"]){
        if(op!==steps[i])assert.equal(await io.reserve(op,sha("different "+op)),false);
      }
      for(const op of steps.slice(0,i)){
        const ref=await io.receipts!.recall(sha(op));
        assert(ref);
        assert.equal(Buffer.from(await io.read(ref)).toString(),"result "+op);
      }
      if(i===steps.length)break;
      const operation=steps[i],key=sha(operation),cost=i===0?undefined:0.25;
      if(i>0)assert.equal(await io.reserve(operation,sha(steps[i-1])),false);
      const contenders=await Promise.all([io.reserve(operation,key),io.reserve(operation,sha("changed "+key))]);
      assert.deepEqual(contenders,[true,false]);
      await io.received!(key,"validated",usage,cost);
      await io.save(i>0&&i<12?"application":"research",Buffer.from("result "+operation),key);
      expected.push({operation,status:"saved",cost_usd:cost??null});
      assert.deepEqual(summary(),expected);
    }finally{close();}
  }
  assert.equal(expected.length,14);
});

test("An invalid reply cannot be repurchased or skipped by advancing to a later page",async t=>{
  const dir=folder(t),key=sha("plan"),first=openPageJournal(dir,binding);
  try{
    assert(await first.io.reserve(steps[0],key));
    await first.io.received!(key,"invalid",usage,0.01);
  }finally{first.close();}
  assert.throws(()=>openPageJournal(dir,sha("different edition")),/mismatch/);
  const again=openPageJournal(dir,binding);
  try{
    assert.equal(await again.io.receipts!.recall(key),undefined);
    assert.deepEqual(again.summary(),[{operation:steps[0],status:"invalid",cost_usd:0.01}]);
    assert.equal(await again.io.reserve(steps[0],sha("retry")),false);
    assert.equal(await again.io.reserve(steps[1],sha("skip")),false);
  }finally{again.close();}
});

test("A lost dispatch, pending reply or unsaved validation blocks further spending",async t=>{
  for(const status of [undefined,"pending","validated"] as const){
    const dir=folder(t),key=sha("request"),journal=openPageJournal(dir,binding);
    try{
      assert(await journal.io.reserve(steps[0],key));
      if(status)await journal.io.received!(key,status,usage);
      assert.deepEqual(journal.summary(),[{operation:steps[0],status:status??"reserved",cost_usd:null}]);
      assert.equal(await journal.io.reserve(steps[1],sha("next")),false);
    }finally{journal.close();}
    assert.throws(()=>openPageJournal(dir,binding),/uncertain/);
  }
});

test("A page runner refuses a shoot journal or symlink without changing its contents",t=>{
  const dir=folder(t),shoot=openJournal(dir),file=join(dir,"run.sqlite");
  try{shoot.resume(binding,1,{reviewedStory:"Existing proof"});}finally{shoot.close();}
  const before=readFileSync(file);
  assert.throws(()=>openPageJournal(dir,binding),/mismatch/);
  const other=folder(t);
  symlinkSync(file,join(other,"run.sqlite"));
  assert.throws(()=>openPageJournal(other,binding),/mismatch/);
  assert.deepEqual(readFileSync(file),before);
});

test("Counting one lost plan preserves its receipt and trades the proof for one newly bound plan",async t=>{
  const dir=folder(t),lost=sha("interrupted planning request");
  assert.throws(()=>openPageJournal(dir,binding,lost),/mismatch/);
  const start=openPageJournal(dir,binding);
  try{
    assert.equal(start.combined,false);
    assert(await start.io.reserve(steps[0],lost));
  }finally{start.close();}
  assert.throws(()=>openPageJournal(dir,binding),/uncertain/);
  assert.throws(()=>openPageJournal(dir,sha("another project"),lost),/mismatch/);
  assert.throws(()=>openPageJournal(dir,binding,sha("wrong digest")),/mismatch/);
  assert.throws(()=>openPageJournal(dir,binding),/uncertain/);
  const counted=openPageJournal(dir,binding,lost);
  const receipt={operation:steps[0],status:"spent-unknown",cost_usd:null};
  try{
    assert.equal(counted.combined,true);
    assert.deepEqual(counted.summary(),[receipt]);
    assert.equal(await counted.io.reserve(steps[0],lost),false);
    assert.equal(await counted.io.reserve(steps[1],sha("skip the new plan")),false);
    await assert.rejects(counted.io.received!(lost,"validated",usage),/mismatch/);
    assert.deepEqual(counted.summary(),[receipt]);
  }finally{counted.close();}
  assert.throws(()=>openPageJournal(dir,binding,lost),/mismatch/);
  const remaining=[...steps.slice(0,12),"case:pages:review"];
  for(let i=0;i<=remaining.length;i++){
    const {io,summary,combined,close}=openPageJournal(dir,binding);
    try{
      assert.equal(combined,true);
      assert.deepEqual(summary(),[receipt,...remaining.slice(0,i).map(operation=>
        ({operation,status:"saved",cost_usd:0.05}))]);
      assert.equal(await io.receipts!.recall(lost),undefined);
      for(const operation of steps){
        if(operation!==remaining[i])assert.equal(await io.reserve(operation,sha("changed "+operation)),false);
      }
      if(i===remaining.length){
        assert.equal(summary().length,14);
        assert(await io.receipts!.recall(sha("new "+steps[0])));
        break;
      }
      const operation=remaining[i],key=sha("new "+operation);
      assert(await io.reserve(operation,key));
      await io.received!(key,"validated",usage,0.05);
      await io.save(i===0||i===12?"research":"application",Buffer.from(operation),key);
    }finally{close();}
  }
  assert.throws(()=>openPageJournal(dir,binding,lost),/mismatch/);
});

test("A second interrupted plan or an interrupted exposure cannot be reconciled as a lost first plan",async t=>{
  for(const secondPlan of [true,false]){
    const dir=folder(t),first=sha("first"),second=sha("second");
    const original=openPageJournal(dir,binding);
    try{
      assert(await original.io.reserve(steps[0],first));
      if(!secondPlan){
        await original.io.received!(first,"validated",usage);
        await original.io.save("research",Buffer.from("plan"),first);
      }
    }finally{original.close();}
    const next=openPageJournal(dir,binding,secondPlan?first:undefined);
    try{assert(await next.io.reserve(steps[secondPlan?0:1],second));}
    finally{next.close();}
    for(const key of [first,second])assert.throws(()=>openPageJournal(dir,binding,key),/mismatch/);
    assert.throws(()=>openPageJournal(dir,binding),/uncertain/);
  }
});

test("A known provider response cannot be counted as an interrupted planning dispatch",async t=>{
  for(const status of ["invalid","pending","validated","saved"] as const){
    const dir=folder(t),key=sha(status),journal=openPageJournal(dir,binding);
    try{
      assert(await journal.io.reserve(steps[0],key));
      await journal.io.received!(key,status==="saved"?"validated":status,usage);
      if(status==="saved")await journal.io.save("research",Buffer.from("plan"),key);
    }finally{journal.close();}
    assert.throws(()=>openPageJournal(dir,binding,key),/mismatch/);
  }
});
