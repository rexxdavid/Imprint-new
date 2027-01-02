import test from "node:test";
import {clientTestingEnv} from "./helpers/client-testing";
import assert from "node:assert/strict";
import {studioOperatorSteps} from "../src/lib/studio-operator-status";
import type {IdentityState} from "../src/lib/identity-engine/types";
import {GET} from "../app/api/studio/status/route";
import {resetLocalDbForTests,sql} from "../src/lib/db";
import {sha256} from "../src/lib/http";
test("The four operator dependencies are visible, truthful and do not grant access",()=>{
 const empty=studioOperatorSteps({} as IdentityState,false,null);
 assert.equal(empty.length,4);assert.deepEqual(empty.map(s=>s.key),["artwork","fonts","access","delivery"]);
 assert.equal(empty[2].status,"waiting");assert.match(empty[2].detail,/payment/i);
 const approved={registration:{inspected:true,fontsChecked:true},reconstruction:{human_inspection:{approved:true}}} as IdentityState;
 const rows=studioOperatorSteps(approved,true,{stage:"verifying",files:true,approved:false});
 assert.equal(rows[0].status,"complete");assert.equal(rows[1].status,"complete");assert.equal(rows[2].status,"complete");
 assert.equal(rows[3].status,"waiting");assert.equal(rows[3].owner,"IMPRINT");
 assert.equal(studioOperatorSteps(approved,true,{stage:"revealed",files:true,approved:true})[3].status,"complete");
});
test("Expired, stopped and repair-held Studio runs are not advertised as ready; approved readable files stay available",()=>{
 const state={} as IdentityState;
 const run={stage:"planning",files:false,approved:false,active:true};
 for(const flags of [{active:false},{stopped:true},{held:true}]){
  const access=studioOperatorSteps(state,true,{...run,...flags})[2];
  assert.equal(access.status,"waiting");assert.doesNotMatch(access.detail,/Studio is ready/);
 }
 const delivered=studioOperatorSteps(state,true,{...run,active:false,stage:"revealed",files:true,approved:true,readable:true});
 assert.equal(delivered[2].status,"complete");assert.match(delivered[2].detail,/files are available/);
});
test("Founder progress reads only its authenticated session, before payment, with no private content",async()=>{
 await resetLocalDbForTests();
 const url="https://imprint.studio/api/studio/status";
 assert.equal((await GET(new Request(url))).status,401);
 await sql("insert into sessions(id,resume_token_hash,semantic_consent,respondent_name) values('own-status',$1,true,'Private founder')",[sha256("own-token")]);
 await sql("insert into sessions(id,resume_token_hash,semantic_consent) values('other-status',$1,true)",[sha256("other-token")]);
 await sql("insert into imprint_studio_payments(session_id,status,reference,confirmed_by) values('other-status','confirmed','other-receipt','test-admin')");
 const response=await GET(new Request(url+"?session=other-status",{headers:{authorization:"Bearer own-token"}}));assert.equal(response.status,200);
 const body=await response.json();assert.equal(body.steps.length,4);assert.match(body.steps[2].detail,/not been confirmed/);
 assert.doesNotMatch(JSON.stringify(body),/Private founder|other-receipt|other-status|own-token/);
});

test("The client test profile describes automated checks without paid access or a human sign-off",async t=>{
 await resetLocalDbForTests();
 await sql("insert into sessions(id,resume_token_hash,semantic_consent) values('test-status',$1,true)",[sha256("test-token")]);
 const saved=process.env;t.after(()=>{process.env=saved;});
 process.env=clientTestingEnv();
 const url="https://imprint.studio/api/studio/status";
 assert.equal((await GET(new Request(url))).status,401);
 const response=await GET(new Request(url,{headers:{authorization:"Bearer test-token"}}));
 assert.equal(response.status,200);
 assert.doesNotMatch(JSON.stringify(await response.json()),/paid|payment|reviewer|test-token/i);
 const run={stage:"revealed",files:true,approved:false,tested:true,active:false,readable:true};
 const view=studioOperatorSteps({} as IdentityState,false,run);
 assert.equal(view[2].status,"complete");assert.equal(view[3].status,"complete");
 assert.match(view[3].detail,/automated checks/);
 assert.equal(studioOperatorSteps({} as IdentityState,false,{...run,readable:false})[3].status,"waiting");
 process.env.IMPRINT_CLIENT_TESTING="0";
 assert.equal(studioOperatorSteps({} as IdentityState,false,run)[3].status,"waiting");
});
