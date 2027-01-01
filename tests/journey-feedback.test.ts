import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test,type TestContext} from "node:test";
import {runtimeAvaConsentScopes} from "../src/lib/ava-provider-consent";
import {ensureState,setGrant} from "../src/lib/ava-store";
import {initialMemory} from "../src/lib/ava-supervisor";
import {resetLocalDbForTests,sql} from "../src/lib/db";
import {clientToken,sha256} from "../src/lib/http";
import {feedback} from "../src/lib/journey-feedback";
import {journeyPrefix} from "../src/lib/journey-log";
import {createSession} from "../src/lib/sessions";
import {clientTestingEnv} from "./helpers/client-testing";

const target={stage:"logo",item:"Logo 03 · Linework",version:"v1"};
const read={...target,action:"read"};
const rating={...target,action:"rate",score:8,comment:"  Keep the accents on Ìlérí.  ",requestId:randomUUID()};

async function localOnly(t:TestContext){
  await resetLocalDbForTests();
  const previous=process.env;
  const network=t.mock.method(globalThis,"fetch",async()=>{throw Error("No network in a feedback test");});
  t.after(async()=>{
    process.env=previous;
    await resetLocalDbForTests();
    assert.equal(network.mock.callCount(),0);
  });
  // db.ts was imported with local settings and refuses a remote reset. The
  // deployment markers activate the actual client flow on in-memory PGlite.
  process.env=clientTestingEnv({OPENAI_API_KEY:"synthetic-local-key"});
}
async function tester(label:string){
  const session=await createSession({name:"Fictional "+label,email:label+"@example.invalid",mode:"write",publicAva:true});
  assert.ok(session);
  const [{id}]=await sql<{id:string}>("select id from sessions where resume_token_hash=$1",[sha256(session.token)]);
  await ensureState(id,initialMemory());
  const grant=async(epoch:number)=>{
    await sql("update sessions set semantic_consent=true,semantic_consent_revision=$2 where id=$1",[id,epoch]);
    await setGrant(id,epoch,false,true,null,true,(await runtimeAvaConsentScopes()).providerScope);
  };
  await grant(1);
  return {id,token:session.token,grant};
}
function request(token:string,body:object,headers:Record<string,string>={}){
  const req=new Request("https://test.invalid/api/sessions/current/feedback",{method:"POST",
    headers:{"content-type":"application/json","sec-fetch-site":"same-origin",authorization:"Bearer "+token,...headers},
    body:JSON.stringify(body)});
  return feedback(req,clientToken(req));
}
const readRating=async(token:string,overrides:Partial<Record<string,string>>={})=>(await request(token,{...read,...overrides})).json();
const rows=(id:string)=>sql<{payload:{event:{rating:typeof rating};epoch:number}}>(
  "select payload from discovery_assessment_groups where session_id=$1 and evidence_key like $2 and group_no=4 order by created_at",
  [id,journeyPrefix+"rating:%"]);

test("Client ratings are opt-in, validate targets and accept only whole scores from one to ten",async t=>{
  await localOnly(t);
  const {token,id}=await tester("rating");
  process.env.IMPRINT_CLIENT_TESTING="0";
  assert.deepEqual(await (await request(token,rating)).json(),{enabled:false});
  process.env.IMPRINT_CLIENT_TESTING="1";
  assert.deepEqual(await readRating(token),{enabled:true,feedback:null});
  for(const score of [0,11,-1,"5",1.5,null]){
    assert.equal((await request(token,{...rating,score})).status,400);
  }
  for(const invalid of [{stage:"unrecognised"},{version:""},{item:" "},{comment:"x".repeat(1001)},{requestId:"abc"}]){
    assert.equal((await request(token,{...rating,...invalid})).status,400);
  }
  assert.equal((await request(token,rating,{"sec-fetch-site":"cross-site"})).status,403);
  assert.equal((await request(token,rating,{"content-type":"text/plain"})).status,403);
  assert.equal((await request(token,{...rating,comment:"x".repeat(9000)})).status,413);
  assert.equal((await rows(id)).length,0);
  for(const score of [1,10]){
    assert.equal((await request(token,{...rating,score,requestId:randomUUID(),version:"v"+score})).status,200);
  }
  assert.equal((await rows(id)).length,2);
});

test("A lost acknowledgement can be replayed exactly. A new edit keeps both ratings and reopens the latest one",async t=>{
  await localOnly(t);
  const {token,id}=await tester("edit");
  const saved=await Promise.all([request(token,rating),request(token,rating)]);
  for(const response of saved)assert.deepEqual(await response.json(),{saved:true});
  assert.equal((await rows(id)).length,1);
  const conflict=await request(token,{...rating,score:1});
  assert.equal(conflict.status,409);
  assert.deepEqual(await readRating(token),{enabled:true,feedback:{score:8,comment:rating.comment.trim()}});
  for(const other of [{stage:"studio"},{version:"v2"},{item:"Logo 02"}]){
    assert.deepEqual(await readRating(token,other),{enabled:true,feedback:null});
  }
  const comment="Keep the accents.\nTighten the spacing.";
  assert.equal((await request(token,{...rating,requestId:randomUUID(),score:9,comment})).status,200);
  assert.equal((await request(token,rating)).status,200);
  assert.deepEqual(await readRating(token),{enabled:true,feedback:{score:9,comment}});
  const history=await rows(id);
  assert.deepEqual(history.map(r=>r.payload.event.rating.score),[8,9]);
  assert.ok(history.every(r=>r.payload.epoch===1&&!JSON.stringify(r).includes(token)));
});

test("Ratings are private to an active interview and consent epoch. Deletion cascades to its history only",async t=>{
  await localOnly(t);
  const owner=await tester("owner"),other=await tester("other");
  assert.equal((await request("wrong-token",rating)).status,404);
  assert.equal((await request(owner.token,rating)).status,200);
  assert.deepEqual(await readRating(other.token,{sessionId:owner.id}),{enabled:true,feedback:null});
  assert.equal((await request(other.token,{...rating,sessionId:owner.id,score:3})).status,200);
  assert.equal((await readRating(owner.token)).feedback.score,8);
  assert.equal((await readRating(other.token)).feedback.score,3);
  await sql("update sessions set semantic_consent=false,semantic_consent_revision=2 where id=$1",[owner.id]);
  for(const body of [read,rating])assert.equal((await request(owner.token,body)).status,403);
  await sql("update sessions set semantic_consent=true,semantic_consent_revision=3 where id=$1",[owner.id]);
  assert.equal((await request(owner.token,read)).status,403);
  await owner.grant(3);
  assert.deepEqual(await readRating(owner.token),{enabled:true,feedback:null});
  assert.equal((await request(owner.token,rating)).status,200);
  assert.deepEqual((await rows(owner.id)).map(r=>r.payload.epoch),[1,3]);
  await sql("delete from sessions where id=$1",[owner.id]);
  assert.deepEqual(await rows(owner.id),[]);
  assert.equal((await request(owner.token,read)).status,404);
  assert.equal((await readRating(other.token)).feedback.score,3);
});
