import test from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { readFile } from "node:fs/promises";
import { createLedger, type LedgerDb } from "../src/lib/naming-engine/ledger";
import { createResearch, type Search } from "../src/lib/naming-engine/research";

const hit={url:"https://example.com/study",title:"A shelf study",description:"A public market observation"};
const stamp=new Date().toISOString();
const value=JSON.stringify({checkedAt:stamp,results:[hit]});
const key="b".repeat(64);
const scopeForStudy={subcategory:"packaged snacks",market:"Lagos",price:"affordable",job:"comfort"};
let sampleSeq=0;
const sampleSearch:Search=async()=>({status:"completed",results:[{...hit,url:hit.url+"/n"+(++sampleSeq).toString(36).replace(/\d/g,d=>"abcdefghij"[Number(d)])}]});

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
  await assert.rejects(store.available(["!"]),/invalid_naming_record/);
  await assert.rejects(store.cache.set("private keyword",value,1),/invalid_naming_record/);
  await assert.rejects(store.cache.set(key,value.replace("https:","http:"),1),/invalid_naming_record/);
  await assert.rejects(store.cache.set(key,value,0),/invalid_naming_record/);
  await assert.rejects(store.cache.set(key,value,90,{purpose:"category"}),/invalid_naming_record/);
  await assert.rejects(store.cache.get(key,{purpose:"market"}),/invalid_naming_record/);
});

test("Only signed public studies cross sessions. Forgery, copied seals and candidate searches cannot seed them",async()=>{
  type Row={owner:string;id:string;payload:{value:string;seal:string;expires:string}};
  const rows:Row[]=[];
  const adapter:LedgerDb={
    sql:async<T>(query:string,args:unknown[]=[])=>{
      const [owner,id,param]=args;
      if(query.startsWith("select session_id as owner")){
        return rows.filter(r=>r.id===id&&(r.owner===owner||param===true)) as T[];
      }
      if(query.startsWith("insert into discovery_assessment_groups")){
        rows.push({owner:String(owner),id:String(id),payload:JSON.parse(String(param))});
      }else assert.match(query,/^delete from discovery_assessment_groups where session_id=/);
      return [];
    },
    transaction:async()=>{throw Error("Unexpected transaction")},
  };
  const a=createLedger("private-owner-a",adapter).cache,b=createLedger("private-owner-b",adapter).cache;
  const study=createResearch({cache:a,search:sampleSearch});
  const original=await study.market({...scopeForStudy,...{feedback:["hidden rating"],prior:["Secret Name"]}});
  await study.screen(scopeForStudy,["Secret Name"]);
  assert.equal(rows.length,4);
  assert.ok(rows.every(r=>/^naming:engine:v1:study:v2:(category|market|analogue):[a-f0-9]{64}$/.test(r.id)));
  assert.doesNotMatch(JSON.stringify(rows),/hidden rating|secret name|packaged snacks|lagos/i);
  const peer=createResearch({cache:b});
  const fetched=await peer.market(scopeForStudy);
  assert.equal(fetched.status,"completed");
  assert.equal(peer.usage.cached,4);
  assert.ok(fetched.queries.every(q=>q.checkedAt.endsWith("T00:00:00.000Z")&&q.results[0].checkedAt===q.checkedAt));
  assert.deepEqual(fetched.competitors,original.competitors);
  assert.doesNotMatch(JSON.stringify(fetched),/private-owner-|seal|expires/);
  const [check]=await peer.screen(scopeForStudy,["Secret Name"]);
  assert.equal(check.status,"unavailable");
  assert.equal(peer.usage.cached,4);

  // The backing table is not itself a trust boundary.
  const clean=JSON.stringify(rows);
  for(const edit of [
    (r:Row)=>{r.payload.value=r.payload.value.replace("shelf","forged")},
    (r:Row)=>{r.owner="private-owner-b"},
    (r:Row)=>{r.payload.seal="0".repeat(64)},
    (r:Row)=>{r.payload.expires=new Date(Date.now()+20000).toISOString()},
    (r:Row)=>{r.payload.value="invalid JSON"},
    (r:Row)=>{r.payload={...r.payload,seal:""}},
  ]){
    rows.splice(0,rows.length,...JSON.parse(clean));
    rows.forEach(edit);
    const unusable=createResearch({cache:b});
    assert.equal((await unusable.market(scopeForStudy)).status,"unavailable");
    assert.equal(unusable.usage.cached,0);
  }
  rows.splice(0);
  for(const entry of [
    {...hit,url:"https://example.com/study?tracking=private"},
    {...hit,title:"Client feedback"}, {...hit,description:"Person@example.com"},
    {...hit,description:"Call 08012345678"}, {...hit,title:"Candidate check"},
  ]){
    const study=createResearch({cache:a,search:async()=>({status:"completed",results:[entry]})});
    assert.equal((await study.market(scopeForStudy)).status,"completed");
  }
  assert.equal(rows.length,0);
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
  const collection=(first:string[],prefix:string)=>[...first,...[
    "Linen","Willow","Basket","Maple","Storm","Glass","Sprocket","Berry","Copper",
    "Friend","Blue","Pine","Tidal","Hearth","Valley",
  ].slice(0,5).map(name=>prefix+name)];
  const published=collection(["Ferry","Ṣíbí","Phone","Garden","The Pier"],"North");
  assert.deepEqual(await a.available([...published.slice(0,5),"Fone","Sibi"]),[true,true,true,true,true,false,false]);
  assert.equal((await adapter.sql("select 1 from discovery_assessment_groups where evidence_key ~ ':(claim|sound):'")).length,0);
  await assert.rejects(a.event("one","published",{names:published}),/invalid_naming_record/);
  await assert.rejects(a.publish("one",["Ferry"]),/invalid_naming_record/);
  for(const n of [5,9,11]){
    await assert.rejects(a.publish("one",[...published,"Spare"].slice(0,n)),/invalid_naming_record/);
  }
  assert.equal(await a.publish("one",published),true);
  await assert.rejects(a.publish("one",collection(["Changed","New","Extra","Other","Yet Another"],"Red")),/naming_run_unavailable/);
  await assert.rejects(a.decision("one","Ferrý","rate",7),/naming_run_unavailable/);
  await assert.rejects(b.decision("one","Ferry","save"),/naming_run_unavailable/);
  await a.decision("one","Ferry","rate",8,"Easy to say");
  const rows=await adapter.sql<{payload:unknown}>("select payload from discovery_assessment_groups where session_id='alpha' and group_no=4");
  assert.equal(rows.length,5+published.length*2);
  const lessons=await a.lessons(["11C","11C","not_a_lesson"]);
  assert.equal(lessons.length,1);
  assert.equal(lessons[0].id,"11C");
  lessons[0].trap="overwritten";
  assert.notEqual((await a.lessons(["11C"]))[0].trap,"overwritten");
  const seeds=await adapter.sql("select 1 from discovery_assessment_groups where evidence_key like 'naming:engine:v1:lesson:%'");
  assert.equal(seeds.length,1);
  await adapter.sql("update discovery_assessment_groups set payload='{}'::jsonb where evidence_key like 'naming:engine:v1:lesson:%'");
  await assert.rejects(a.lessons(["11C"]),/invalid_naming_record/);

  assert.deepEqual(await b.available(["Phone","Fone","Sibi","The pier","Changed","New"]),[false,false,false,false,true,true]);
  assert.deepEqual(await b.available(["Fone","Sibi"],"Yorùbá"),[true,false]);
  assert.equal(await b.publish("one",collection(["Fone","Sea Gate","Candle","Band","Honey"],"Silver"),"Yorùbá"),true);
  assert.equal((await adapter.sql("select 1 from discovery_assessment_groups where session_id='bravo' and evidence_key like 'naming:engine:v1:sound:%'")).length,0);
  await a.start("two",{});
  await b.start("two",{});
  const left=collection(["Trellis","Dune","Larch","Thimble","Well"],"East");
  const right=collection(["Trel-lis","Queen","Sand","North","Box"],"West");
  // Both pass the early read, only one publication may commit. Nothing
  // else from the losing collection can acquire a claim or accept ratings.
  assert.ok((await a.available(left)).every(Boolean));
  assert.ok((await b.available(right)).every(Boolean));
  const [x,y]=await Promise.all([a.publish("two",left),b.publish("two",right)]);
  assert.equal(Number(x)+Number(y),1);
  assert.ok((await a.available((x?right:left).slice(1))).every(Boolean));
  await assert.rejects((x?b:a).decision("two",x?"Queen":"Dune","save"),/naming_run_unavailable/);
  await assert.rejects(a.publish("missing",collection(["Novel","Double","Fifth","Room","Walnut"],"Green")),/naming_run_unavailable/);
  assert.deepEqual(await a.available(["Novel","Double","Fifth","Room","Walnut"]),[true,true,true,true,true]);
  const claims=await adapter.sql("select evidence_key,payload from discovery_assessment_groups where evidence_key ~ ':(claim|sound):'");
  assert.ok(claims.length);
  assert.doesNotMatch(JSON.stringify(claims),/ferry|fer-ry|phone|sibi|ṣíbí|private draft/i);
  await a.cache.set(key,JSON.stringify({checkedAt:stamp,results:[{...hit,private:"secret"}],query:"private"}),864001);
  assert.deepEqual(JSON.parse((await a.cache.get(key))!),JSON.parse(value));
  assert.equal(await b.cache.get(key),null);
  await adapter.sql("update discovery_assessment_groups set payload=payload||jsonb_build_object('expires',now()-interval '1 second') where evidence_key like 'naming:engine:v1:cache:%'");
  assert.equal(await a.cache.get(key),null);
  const aStudy=createResearch({cache:a.cache,search:sampleSearch});
  await aStudy.market(scopeForStudy);
  await aStudy.screen(scopeForStudy,["Dandelion"]);
  const bStudy=createResearch({cache:b.cache});
  assert.equal((await bStudy.market(scopeForStudy)).status,"completed");
  assert.equal(bStudy.usage.cached,4);
  const owners=await adapter.sql<{session_id:string}>("select session_id from discovery_assessment_groups where evidence_key like 'naming:engine:v1:study:v2:%'");
  assert.deepEqual(owners.map(r=>r.session_id),["alpha","alpha","alpha","alpha"]);
  await adapter.sql("delete from sessions where id='alpha'");
  assert.deepEqual(await adapter.sql("select 1 from discovery_assessment_groups where session_id='alpha'"),[]);
  assert.equal((await bStudy.market(scopeForStudy)).status,"unavailable");
  assert.equal(bStudy.usage.cached,4);
  assert.deepEqual(await b.available(["Sibi","Sea Gate"]),[true,false]);
});
