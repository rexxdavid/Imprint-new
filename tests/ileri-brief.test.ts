import assert from "node:assert/strict";
import {test} from "node:test";
import {readFile} from "node:fs/promises";
import {sql,resetLocalDbForTests} from "../src/lib/db";
import {briefKey,briefPointer,commitBrief,readSharedBrief,BriefChanged,type SharedBrief} from "../src/lib/shared-brief-store";
import {saveFoundation,saveDirection,saveNamingResearch} from "../src/lib/shared-brief";
import {namingDossier,researchContext} from "../src/lib/brief-research";
import {initialMemory} from "../src/lib/ava-supervisor";
import {add} from "./naming-fixtures";

test("Postgres rejects JSON nulls and wrong types in stored brief and logo study versions",async t=>{
  await resetLocalDbForTests();
  t.after(resetLocalDbForTests);
  const id="fictional-ileri";
  await sql("insert into sessions(id,resume_token_hash) values($1,'test')",[id]);
  const brief={version:1,sessionId:id,revision:1,epoch:1,interview:2,foundation:{}};
  const saveBrief=(patch:Record<string,unknown>)=>sql(
    "insert into imprint_brief_versions(session_id,project_key,revision,epoch,interview,payload) values ($1,$2,1,1,2,$3)",
    [id,briefKey,JSON.stringify({...brief,...patch})]);
  for(const key of Object.keys(brief))await assert.rejects(saveBrief({[key]:null}),{code:"23514"});
  await assert.rejects(saveBrief({revision:"1"}),{code:"23514"});
  await saveBrief({});

  const sourceRevision="a".repeat(64);
  const study={schema:"imprint-logo-study/1",id:"study",revision:1,clientStudy:true,source:{sourceRevision},brief:{name:"Ìlérí"}};
  const saveStudy=(patch:Record<string,unknown>)=>sql(
    "insert into imprint_logo_studies(session_id,study_id,revision,source_revision,consent_revision,digest,payload) "+
    "values ($1,'study',1,$2,1,$2,$3)",[id,sourceRevision,JSON.stringify({...study,...patch})]);
  for(const key of Object.keys(study))await assert.rejects(saveStudy({[key]:null}),{code:"23514"});
  await assert.rejects(saveStudy({revision:"1"}),{code:"23514"});
  await assert.rejects(saveStudy({brief:{name:null}}),{code:"23514"});
  await saveStudy({});
});

test("Postgres • migrate a checkpoint once, preserve corrections and reject stale, foreign or revoked writes",async t=>{
  await resetLocalDbForTests();
  t.after(resetLocalDbForTests);
  const id="fictional-ileri";
  await sql("insert into sessions(id,resume_token_hash,semantic_consent,semantic_consent_revision) values($1,'mock',true,1)",[id]);
  const old:SharedBrief={version:1,sessionId:id,revision:4,epoch:1,interview:2,
    foundation:{evidence:["old"],fields:[],refs:[],language:"",unanswered:[]}};
  await sql("insert into discovery_assessment_groups(session_id,group_no,evidence_key,payload) values($1,3,$2,$3)",[id,briefKey,JSON.stringify(old)]);
  const migration=await readFile("migrations/20261231_brief_versions.sql","utf8");
  const db=(globalThis as unknown as {dbLocal:Promise<{exec:(s:string)=>Promise<unknown>}>}).dbLocal;
  for(let i=0;i<2;i++)await (await db).exec(migration);
  assert.deepEqual(await readSharedBrief(sql,id),old);
  assert.equal(await readSharedBrief(sql,"another-founder"),undefined);
  const m={...initialMemory(),done:true};
  add(m,"offer","confirmed","We sell body oils and shea-baobab balms.");
  add(m,"launch","confirmed","Port Harcourt");
  add(m,"difference","confirmed","We wrap amber apothecary glass in raw linen.");
  const first=await saveFoundation(sql,id,m,1,3);
  assert.equal(first.revision,5);
  const next=await saveFoundation(sql,id,{...m,topUp:[{field:"launch",answer:"Lagos",question:"Where?",reviewed:true}]},1,4);
  assert.match(JSON.stringify(next.provenance),/Lagos/);
  assert.doesNotMatch(JSON.stringify(next),/Port Harcourt/);
  assert.notEqual(briefPointer(first).source,briefPointer(next).source);
  await assert.rejects(commitBrief(sql,first),BriefChanged);
  const findings={summary:"Amber bottles recur.",sources:[{url:"https://example.org/oils?tracking=1",title:"Body oils"}]};
  const researched=await saveDirection(sql,id,{epoch:1,interview:4,status:"creating",scope:"Lagos skincare",revision:1,consentAt:1,
    model:"offline-fixture",findings,checkedAt:"2026-12-30T12:00:00Z"});
  assert.equal(researchContext(researched?.research),findings.summary);
  assert.doesNotMatch(JSON.stringify(researched?.research),/tracking/);
  const unavailable=namingDossier({status:"failed",queries:[],references:[],competitors:[],crowded:[]},"Lagos","offline");
  const final=await saveNamingResearch(sql,id,1,4,unavailable);
  assert.equal(final.research?.[1].status,"failed");
  const writers=await Promise.allSettled([commitBrief(sql,final),commitBrief(sql,final)]);
  assert.equal(writers.filter(w=>w.status==="fulfilled").length,1);
  const restored=await readSharedBrief(sql,id);
  assert.equal(restored?.revision,9);
  const history=await sql<{payload:SharedBrief}>("select payload from imprint_brief_versions where session_id=$1 order by revision",[id]);
  assert.equal(history.length,6);
  assert.match(JSON.stringify(history[1]),/Port Harcourt/);
  await sql("update sessions set semantic_consent=false where id=$1",[id]);
  await assert.rejects(commitBrief(sql,restored!),BriefChanged);
  await sql("delete from sessions where id=$1",[id]);
  assert.equal(await readSharedBrief(sql,id),undefined);
});
