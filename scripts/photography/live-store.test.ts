import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test,type TestContext} from "node:test";
import {openJournal,sha} from "./live-store";
import {checkReading} from "./proof";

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
