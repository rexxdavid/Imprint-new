import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test,type TestContext} from "node:test";
import {openJournal,sha} from "./live-store";
import {checkReading} from "./proof";
import {digestOf} from "../../src/lib/identity-engine/digest";
import type {RunData} from "../../src/lib/studio-live/project";

test("A second offline reader must identify a real offer and cannot confirm a price or a claim",()=>{
  const proof={range:{heroes:["Body oils","Whole beans"],proposals:[]},facts:["Future reach · Jos"]};
  for(const text of ["","background only","Whole beans £5","Body oils 11¢","Whole beans now in Jos"]){
    assert.throws(()=>checkReading(text,proof));
  }
  checkReading("Whole beans",proof);
});

function folder(t:TestContext){
  const dir=mkdtempSync(join(tmpdir(),"imprint-journal-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}
const key=sha("request"),other=sha("other"),usage={model:"local-test"};

test("Explicit reconciliation charges an interrupted request and forbids a duplicate",async t=>{
  const path=folder(t),first=openJournal(path);
  first.resume("approved",2,{});
  assert(await first.io.reserve("case:edit",key));
  first.close();
  const second=openJournal(path);
  try{
    assert.throws(()=>second.countLost(other),/mismatch/);
    second.countLost(key);
    second.resume("approved",2,{});
    assert.equal(await second.io.reserve("case:edit",key),false);
    assert.equal(await second.io.reserve("case:edit",other),true);
    await second.io.received!(other,"invalid",usage);
    assert.equal(await second.io.reserve("case:edit",sha("third")),false);
  }finally{second.close();}
});

test("Validated image and paid receipt survive a crash before checkpointing the worker step",async t=>{
  const dir=folder(t),first=openJournal(dir);
  try{
    first.resume("approval",2,{});
    assert.throws(()=>openJournal(dir),/locked/);
    first.persist({reviewedStory:"Local review"});
    assert(await first.io.reserve("photo",key));
    await first.io.received!(key,"validated",usage,0.25);
    await first.io.save("application",Buffer.from("image"),key);
    // Process dies before receipts.remember and before saving the next payload.
  }finally{first.close();}
  const again=openJournal(dir);
  try{
    assert.throws(()=>again.resume("other approval",2,{}),/mismatch/);
    assert.deepEqual(again.resume("approval",2,{}),{reviewedStory:"Local review"});
    const asset=await again.io.receipts!.recall(key);
    assert(asset&&await again.hasOutput(asset.digest));
    assert.equal(sha(await again.io.read(asset)),sha("image"));
    assert.equal(await again.io.reserve("photo",key),false);
    assert(await again.io.reserve("correction",other));
    await again.io.received!(other,"invalid",usage);
    assert.equal(await again.io.reserve("extra",sha("extra")),false);
  }finally{again.close();}
});

test("Unknown, queued and validated-but-unsaved replies stop further spend across restarts",async t=>{
  for(const outcome of [undefined,"pending","validated"] as const){
    const dir=folder(t),store=openJournal(dir);
    try{
      store.resume("approved",10,{});
      assert(await store.io.reserve("photo",key));
      if(outcome)await store.io.received!(key,outcome,usage);
      await assert.rejects(store.io.reserve("other",other),/uncertain/);
      assert.throws(()=>store.persist({}),/mismatch/);
    }finally{store.close();}
    const reopened=openJournal(dir);
    try{assert.throws(()=>reopened.resume("approved",10,{}),/uncertain/);}
    finally{reopened.close();}
  }
});

test("Retouch authorization cannot start a shoot, repeat a correction or fund other work",async t=>{
  const dir=folder(t),first=openJournal(dir);
  try{
    assert.throws(()=>first.resume("approved",21,{},true),/mismatch/);
    first.resume("approved",10,{});
    assert.equal(await first.io.reserve("case:photo:1:retouch",key),false);
  }finally{first.close();}
  const edits=openJournal(dir);
  try{
    assert.throws(()=>edits.resume("approved",22,{},true),/mismatch/);
    edits.resume("approved",21,{},true);
    assert.equal(await edits.io.reserve("case:edit",key),false);
    assert.equal(await edits.io.reserve("case:photo:5:retouch",key),false);
    assert(await edits.io.reserve("case:photo:1:retouch",key));
    await edits.io.received!(key,"invalid",usage);
    assert.equal(await edits.io.reserve("case:photo:1:retouch",other),false);
    assert(await edits.io.reserve("case:retouch-review",other));
    await edits.io.received!(other,"invalid",usage);
    assert.equal(await edits.io.reserve("case:retouch-review",sha("redo")),false);
  }finally{edits.close();}
});

test("An invalid response never becomes an asset or a free second request",async t=>{
  const store=openJournal(folder(t));
  try{
    assert.throws(()=>store.resume("approved",16,{}),/mismatch/);
    store.resume("approved",2,{});
    assert(await store.io.reserve("photo",key));
    await store.io.received!(key,"invalid",usage);
    await assert.rejects(store.io.save("application",Buffer.from("bad"),key),/mismatch/);
    assert.equal(await store.io.receipts!.recall(key),undefined);
    assert.equal(await store.io.reserve("photo",key),false);
    assert(await store.io.reserve("repair",other));
  }finally{store.close();}
});

test("A reshoot can never buy a second edition, third replacement, duplicate frame or repeated review",async t=>{
  const dir=folder(t),first=openJournal(dir);
  try{
    assert.throws(()=>first.resume("approved",24,{},"reshoot"),/mismatch/);
    first.resume("approved",10,{});
    assert.equal(await first.io.reserve("case:photo:0:reshoot",key),false);
  }finally{first.close();}
  const version=openJournal(dir);
  try{
    assert.throws(()=>version.resume("approved",25,{},"reshoot"),/mismatch/);
    version.resume("approved",24,{},"reshoot");
    for(const op of ["case:edit","case:reshoot-review","case:photo:5:reshoot","case:photo:0:repair"])
      assert.equal(await version.io.reserve(op,key),false);
    for(const i of [0,3]){
      const id=sha("replacement"+i),op="case:photo:"+i+":reshoot";
      assert(await version.io.reserve(op,id));
      await version.io.received!(id,"validated",usage);
      await version.io.save("application",Buffer.from(id),id);
      assert.equal(await version.io.reserve(op,other),false);
    }
  }finally{version.close();}
  const next=openJournal(dir);
  try{
    next.resume("approved",24,{},"reshoot");
    assert.equal(await next.io.reserve("case:photo:4:reshoot",other),false);
    assert(await next.io.reserve("case:reshoot-review",other));
    await next.io.received!(other,"validated",usage);
    await next.io.save("research",Buffer.from("evaluation"),other);
    assert.equal(await next.io.reserve("case:reshoot-review",key),false);
    assert.equal(await next.io.reserve("case:photo:3:reshoot",key),false);
  }finally{next.close();}
});

test("A local allowance for the full shoot still counts every earlier dispatch",async t=>{
  const path=folder(t),store=openJournal(path);
  try{
    store.resume("approved",10,{});
    for(let i=0;i<10;i++){
      const id=sha(String(i));
      assert(await store.io.reserve("photo",id));
      await store.io.received!(id,"invalid",usage);
    }
    assert.equal(await store.io.reserve("next",key),false);
  }finally{store.close();}
  const next=openJournal(path);
  try{
    next.resume("approved",15,{});
    for(let i=10;i<15;i++){
      const id=sha(String(i));
      assert(await next.io.reserve("correction",id));
      await next.io.received!(id,"invalid",usage);
    }
    assert.equal(await next.io.reserve("extra",key),false);
  }finally{next.close();}
});

test("Offline assembly requires a bound, existing journal and cannot reserve calls",async t=>{
  const dir=folder(t),first=openJournal(dir);
  try{
    assert.throws(()=>first.resume("approved",0,{},"offline"),/mismatch/);
    first.resume("approved",10,{reviewedStory:"Preserve my story"});
  }finally{first.close();}
  const assembly=openJournal(dir);
  try{
    assert.throws(()=>assembly.resume("approved",1,{},"offline"),/mismatch/);
    assert.throws(()=>assembly.resume("different",0,{},"offline"),/mismatch/);
    assert.deepEqual(assembly.resume("approved",0,{},"offline"),{reviewedStory:"Preserve my story"});
    assert.equal(await assembly.io.reserve("case:photo:1",key),false);
  }finally{assembly.close();}
});

test("Story work reserves only the two ordered views and one review, across restarts",async t=>{
  const dir=folder(t),first=openJournal(dir);
  try{
    assert.throws(()=>first.resume("approved",27,{},"story"),/mismatch/);
    first.resume("approved",10,{});
    assert.equal(await first.io.reserve("case:story:0",key),false);
  }finally{first.close();}
  const allowed=["case:story:0","case:story:1","case:story-review"];
  for(let i=0;i<=allowed.length;i++){
    const step=openJournal(dir);
    try{
      assert.throws(()=>step.resume("approved",29,{},"story"),/mismatch/);
      step.resume("approved",27,{},"story");
      for(const denied of ["case:edit","case:photo:0:reshoot","case:story:2",...allowed.filter(op=>op!==allowed[i])]){
        assert.equal(await step.io.reserve(denied,other),false);
      }
      if(i===allowed.length)break;
      const id=sha("story"+i);
      assert(await step.io.reserve(allowed[i],id));
      await step.io.received!(id,"validated",usage);
      await step.io.save(i===2?"research":"application",Buffer.from(id),id);
      assert.equal(await step.io.reserve(allowed[i],other),false);
    }finally{step.close();}
  }
});

test("A story fit check requires the original mismatch and can only assess those same two outputs once",async t=>{
  const dir=folder(t),first=openJournal(dir),binding=sha("edition");
  try{
    first.resume("approved",10,{});
    assert.equal(await first.io.reserve("case:story-fit",key),false);
  }finally{first.close();}
  const story=openJournal(dir);
  try{
    story.resume("approved",28,{},"story");
    const photos=[];
    for(const i of [0,1]){
      const id=sha("story"+i);
      assert(await story.io.reserve("case:story:"+i,id));
      await story.io.received!(id,"validated",usage);
      photos.push(await story.io.save("application",Buffer.from(id),id));
    }
    const edition={approvalRevision:5,boardDigest:sha("board"),research:photos[0],story:"Morning",
      applicationOrder:[0,1,2],mediaOrder:[0,1,2,3,4],binding};
    story.persist({edition,features:{photos}});
    const report={distinct:true,frames:[0,1].map(index=>({index,photographic:true,fitsOccasion:index===0,
      natural:true,unbranded:true,noLettering:true,noMerchandise:true,composition:true}))};
    const prior={binding,outputs:photos.map(p=>p.digest),report};
    assert(await story.io.reserve("case:story-review",key));
    await story.io.received!(key,"validated",{...usage,requestId:"first",outputTokens:100});
    await story.io.save("research",Buffer.from(JSON.stringify(prior)),key);
    assert.equal(await story.io.reserve("case:story-fit",other),false);
  }finally{story.close();}
  const check=openJournal(dir);
  try{
    assert.throws(()=>check.resume("approved",30,{},"fit"),/mismatch/);
    const data=check.resume("approved",29,{},"fit");
    assert.equal(await check.io.reserve("case:story-fit",other),false);
    await assert.rejects(check.sceneSource(data,"different-model"),/mismatch/);
    const photos=data.features!.photos.slice().reverse();
    await assert.rejects(check.sceneSource({...data,features:{photos}},usage.model),/mismatch/);
    assert(await check.sceneSource(data,usage.model));
    assert.equal(await check.io.reserve("case:story:1",other),false);
    assert.equal(await check.io.reserve("case:story-review",other),false);
    assert(await check.io.reserve("case:story-fit",other));
    await check.io.received!(other,"invalid",usage);
    assert.equal(await check.io.reserve("case:story-fit",sha("repeat")),false);
  }finally{check.close();}
});

test("A print inspection can never pay for another exposure or a second opinion twice",async t=>{
  const dir=folder(t),first=openJournal(dir);
  const media=[];
  try{
    first.resume("approved",10,{});
    for(const i of [0,1,2,3,4]){
      const id=sha("original"+i);
      assert(await first.io.reserve("case:photo:"+i,id));
      await first.io.received!(id,"validated",usage);
      media.push(await first.io.save("application",Buffer.from(id),id));
    }
    assert.equal(await first.io.reserve("case:print-review",other),false);
  }finally{first.close();}
  const second=openJournal(dir);
  try{
    second.resume("approved",24,{},"reshoot");
    for(const i of [0,2]){
      const id=sha("replacement"+i);
      assert(await second.io.reserve("case:photo:"+i+":reshoot",id));
      await second.io.received!(id,"validated",usage);
      media[i]=await second.io.save("application",Buffer.from(id),id);
    }
    const snapshot:RunData={media,photography:{frames:[],binding:"local",reshoot:{
      version:2,parent:digestOf({}),inspection:media[0],attempts:[1,1,1,1,1]}}};
    second.persist(snapshot);
    assert(await second.io.reserve("case:reshoot-review",key));
    await second.io.received!(key,"invalid",{...usage,requestId:"r",outputTokens:100});
  }finally{second.close();}
  const check=openJournal(dir);
  try{
    const data=check.resume("approved",28,{},"review");
    assert.equal(await check.io.reserve("case:print-review",other),false);
    await assert.rejects(check.reviewSource(data,"different-model"),/mismatch/);
    await assert.rejects(check.reviewSource({...data,media:media.slice().reverse()},usage.model),/mismatch/);
    assert.deepEqual(await check.reviewSource(data,usage.model),{request:key,status:"invalid"});
    assert.equal(await check.io.reserve("case:photo:3:reshoot",other),false);
    assert(await check.io.reserve("case:print-review",other));
    await check.io.received!(other,"invalid",usage);
    assert.equal(await check.io.reserve("case:print-review",sha("again")),false);
  }finally{check.close();}
});
