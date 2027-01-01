import {clientTestingEnv} from "./helpers/client-testing";
import {test} from "node:test";
import assert from "node:assert/strict";
import {resetLocalDbForTests,sql} from "../src/lib/db";
import {commitBrief,briefPointer,type SharedBrief} from "../src/lib/shared-brief-store";
import {ensureStudioAccess} from "../src/lib/studio-live/access";
import type {Project} from "../src/lib/studio-live/project";
import type {IdentityState} from "../src/lib/identity-engine/types";

test("Studio setup needs current Track C and founder approvals and cannot refill a prior grant",async t=>{
  await resetLocalDbForTests();t.after(resetLocalDbForTests);
  const id="test-ileri-access";
  await sql("insert into sessions(id,resume_token_hash,semantic_consent,semantic_consent_revision) values($1,'local',true,1)",[id]);
  const b=await commitBrief(sql,{sessionId:id,revision:0,version:1,epoch:1,interview:2,
    foundation:{fields:[],evidence:[],refs:[],language:"",unanswered:[]},
    provenance:[{field:"offer",value:"Body oils and shea-baobab balms",original:"Body oils and shea-baobab balms",status:"confirmed"}],
    range:{heroes:["Body oils","shea-baobab balms"],proposals:[]},
    identity:{revision:3,stage:"approved",context:"ref",receipt:"receipt"},
    naming:{name:"Ìlérí",route:"open",culture:null,selection:[0],review:{},search:{market:"Lagos",category:"Skincare",price:null,job:"Body care"}}} as SharedBrief);
  const p={name:"Ìlérí",shared:b,lock:{sessionId:id,identityDigest:"b".repeat(64)}} as Project;
  const state={revision:3,registration:{inspected:true,fontsChecked:true,proof:"d".repeat(64),lettering:p.name,brief:briefPointer(b)},
    approvals:{customer:[{kind:"identity_system"},{kind:"logo_direction"}]},
    reconstruction:{track:"C",human_inspection:{approved:true}}} as IdentityState;
  assert.equal(await ensureStudioAccess(sql,p,{...state,reconstruction:undefined},"15"),false);
  assert.equal(await ensureStudioAccess(sql,p,{...state,approvals:undefined},"15"),false);
  assert.equal(await ensureStudioAccess(sql,p,state,"21"),false);
  assert.equal(await ensureStudioAccess(sql,p,state,""),false);
  assert.equal(await ensureStudioAccess(sql,p,state,"15"),false,"unpaid identity stays out of Studio");
  const saved=process.env;
  process.env=clientTestingEnv();
  try{
    const tester={...p,lock:{...p.lock,identityDigest:"f".repeat(64)}};
    assert.equal(await ensureStudioAccess(sql,tester,{...state,approvals:undefined},""),false);
    assert.equal(await ensureStudioAccess(sql,tester,{...state,registration:{...state.registration!,inspected:false}},""),false);
    assert.equal(await ensureStudioAccess(sql,tester,state,""),true,"no payment, preset allowance or manual grant");
    assert.equal(await ensureStudioAccess(sql,tester,state,"13"),false);
    assert.deepEqual(await sql("select remaining_calls,expires_at<=now() as no_grant from imprint_studio_runs where session_id=$1",[id]),
      [{remaining_calls:0,no_grant:true}]);
    assert.deepEqual(await sql("select 1 from imprint_studio_payments where session_id=$1",[id]),[]);
    await sql("update sessions set semantic_consent_revision=2 where id=$1",[id]);
    assert.equal(await ensureStudioAccess(sql,p,state,""),false);
    await sql("update sessions set semantic_consent_revision=1 where id=$1",[id]);
    await sql("delete from imprint_studio_runs where session_id=$1 and identity_digest=$2",[id,tester.lock.identityDigest]);
  }finally{process.env=saved;}
  await sql("insert into imprint_studio_payments(session_id,status,reference,confirmed_by) values($1,'confirmed','test-ileri-payment','admin-session:test')",[id]);
  const withheld={...b,naming:{...b.naming!,selection:[]}};
  assert.equal(await ensureStudioAccess(sql,{...p,shared:withheld},{...state,registration:{...state.registration!,brief:briefPointer(withheld)}},"15"),false);
  const attempts=await Promise.all([ensureStudioAccess(sql,p,state,"15"),ensureStudioAccess(sql,p,state,"15")]);
  assert.equal(attempts.filter(Boolean).length,1);
  await sql("update imprint_studio_runs set remaining_calls=2 where session_id=$1",[id]);
  assert.equal(await ensureStudioAccess(sql,p,state,"20"),false);
  assert.deepEqual(await sql("select remaining_calls,public_topic from imprint_studio_runs where session_id=$1",[id]),
    [{remaining_calls:2,public_topic:"Skincare Lagos"}]);
  await sql("update sessions set semantic_consent=false where id=$1",[id]);
  assert.equal(await ensureStudioAccess(sql,{...p,lock:{...p.lock,identityDigest:"c".repeat(64)}},state,"15"),false);
});
