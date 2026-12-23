import test from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { readFile } from "node:fs/promises";
import { createLedger, type LedgerDb } from "../src/lib/naming-engine/ledger";

const hit={url:"https://example.com/study",title:"A shelf study",description:"A public market observation"};
const stamp=new Date().toISOString();
const value=JSON.stringify({checkedAt:stamp,results:[hit]});
const key="b".repeat(64);

test("Ledger validates feedback, IDs and public cache envelopes before storage and ignores unknown lessons",async()=>{
  const disabled:LedgerDb={
    sql:async()=>{throw Error("Unexpected SQL")},
    transaction:async()=>{throw Error("Unexpected transaction")}
  };
  assert.throws(()=>createLedger("",disabled),/invalid_naming_record/);
  const store=createLedger("test",disabled);
  assert.deepEqual(await store.lessons(["not_a_lesson"]),[]);
  await assert.rejects(store.decision("run","Sable","rate",11),/invalid_naming_record/);
  await assert.rejects(store.decision("run","Sable","save",4),/invalid_naming_record/);
  await assert.rejects(store.reserve(["!"]),/invalid_naming_record/);
  await assert.rejects(store.cache.set("private keyword",value,1),/invalid_naming_record/);
  await assert.rejects(store.cache.set(key,value.replace("https:","http:"),1),/invalid_naming_record/);
  await assert.rejects(store.cache.set(key,value,0),/invalid_naming_record/);
});

test("016 ledger isolates run events and market cache, serialises aliases, expires hits and erases with its owner",async t=>{
  // This is an isolated in-memory instance. Never connect using DATABASE_URL.
  const mod=await import("@electric-sql/pglite").catch((e:NodeJS.ErrnoException)=>{
    if(!process.env.CI && e.code==="ERR_MODULE_NOT_FOUND")return;
    throw e;
  });
  if(!mod)return t.skip("PGlite is only available with the project dependencies");
  const db=new mod.PGlite();
  t.after(async()=>{await db.close()});
  await db.exec("create table sessions(id text primary key); insert into sessions values ('alpha'),('bravo')");
  await db.exec(await readFile("migrations/016_assessment_groups.sql","utf8"));
  const scope=new AsyncLocalStorage<LedgerDb["sql"]>();
  const adapter:LedgerDb={
    sql:async<T>(query:string,args:unknown[]=[])=>{
      const current=scope.getStore();
      return current?current<T>(query,args):(await db.query<T>(query,args)).rows;
    },
    transaction:work=>db.transaction(tx=>scope.run(async<T>(q:string,a:unknown[]=[])=>(await tx.query<T>(q,a)).rows,work)),
  };
  const a=createLedger("alpha",adapter),b=createLedger("bravo",adapter);
  await a.start("one",{idea:"private draft"});
  await assert.rejects(a.start("one",{}),/duplicate_naming_run/);
  await assert.rejects(b.event("one","study",{}),/naming_run_unavailable/);
  await b.start("one",{});
  await a.event("one","study",{iteration:1});
  await a.event("one","study",{iteration:2});
  await assert.rejects(a.decision("one","Ferry","rate",8),/naming_run_unavailable/);
  await a.event("one","published",{names:["Ferry","Ṣíbí"]});
  await assert.rejects(a.event("one","published",{names:["Changed"]}),/naming_run_unavailable/);
  await assert.rejects(a.decision("one","Ferrý","rate",7),/naming_run_unavailable/);
  await assert.rejects(b.decision("one","Ferry","save"),/naming_run_unavailable/);
  await a.decision("one","Ferry","rate",8,"Easy to say");
  const rows=await adapter.sql<{payload:unknown}>("select payload from discovery_assessment_groups where session_id='alpha' and group_no=4");
  assert.equal(rows.length,5);
  const lessons=await a.lessons(["11C","11C","not_a_lesson"]);
  assert.equal(lessons.length,1);
  assert.equal(lessons[0].id,"11C");
  lessons[0].trap="overwritten";
  assert.notEqual((await a.lessons(["11C"]))[0].trap,"overwritten");
  const seeds=await adapter.sql("select 1 from discovery_assessment_groups where evidence_key like 'naming:engine:v1:lesson:%'");
  assert.equal(seeds.length,1);
  await adapter.sql("update discovery_assessment_groups set payload='{}'::jsonb where evidence_key like 'naming:engine:v1:lesson:%'");
  await assert.rejects(a.lessons(["11C"]),/invalid_naming_record/);

  const [x,y]=await Promise.all([a.reserve(["Ferry","Ferrý","The Pier"]),b.reserve(["Fer-ry","Sea Gate"])]);
  assert.equal(Number(x[0])+Number(y[0]),1);
  assert.equal(x[1],false);
  assert.ok(x[2]&&y[1]);
  assert.deepEqual(await a.reserve(["Phone","Fone","Ṣíbí","Sibi"]),[true,false,true,false]);
  const claims=await adapter.sql("select evidence_key,payload from discovery_assessment_groups where evidence_key ~ ':(claim|sound):'");
  assert.ok(claims.length);
  assert.doesNotMatch(JSON.stringify(claims),/ferry|fer-ry|phone|sibi|ṣíbí|private draft/i);
  await a.cache.set(key,JSON.stringify({checkedAt:stamp,results:[{...hit,private:"secret"}],query:"private"}),864001);
  assert.deepEqual(JSON.parse((await a.cache.get(key))!),JSON.parse(value));
  assert.equal(await b.cache.get(key),null);
  await adapter.sql("update discovery_assessment_groups set payload=payload||jsonb_build_object('expires',now()-interval '1 second') where evidence_key like 'naming:engine:v1:cache:%'");
  assert.equal(await a.cache.get(key),null);
  await adapter.sql("delete from sessions where id='alpha'");
  assert.deepEqual(await adapter.sql("select 1 from discovery_assessment_groups where session_id='alpha'"),[]);
  assert.deepEqual(await b.reserve(["Sibi","Sea Gate"]),[true,false]);
});
