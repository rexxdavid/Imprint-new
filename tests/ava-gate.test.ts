import {mockProviderSettings} from "./provider-fixture";
import {runtimeAvaConsentScopes} from "../src/lib/ava-provider-consent";
import assert from "node:assert/strict";
import test from "node:test";
import { approvedClientRuntime, avaProviderKey } from "../src/lib/ava-runtime";
import { AVA_CLIENT_STREAM_SCOPE, clientStream, validClientContact, clientCode, clientIdentity, withinClientLimit, AVA_STREAM_SCOPE, AVA_AUDIO_SCOPE, audioGranted, qaEnabled } from "../src/lib/ava-gate";

const db = "postgresql://fake:synthetic@imprint-qa-db:5432/imprint_qa";
const approved = {
  NODE_ENV: "production" as const, DATABASE_URL: db, DATABASE_URL_UNPOOLED: db,
  IMPRINT_REQUIRE_DATABASE: "1", IMPRINT_ENABLE_CLIENT_AI: "1", IMPRINT_REALTIME_SEMANTIC: "1",
  IMPRINT_SEMANTIC_PROVIDER_CLEARED: "1", IMPRINT_ENABLE_FOLLOWUP: "1",
  IMPRINT_OPENROUTER_RETENTION: "approved_safety_retention", IMPRINT_OPENROUTER_MODELS: "openai/gpt-6.2-sol",
};

test("E439 namespace and policy are sufficient without reconfiguring text", () => {
  assert.ok(qaEnabled(approved));
  for (const key of Object.keys(approved).filter(k=>!["NODE_ENV","IMPRINT_OPENROUTER_RETENTION","IMPRINT_OPENROUTER_MODELS"].includes(k))) {
    assert.equal(qaEnabled({...approved, [key]: undefined}),false,key);
  }
  assert.equal(qaEnabled({...approved, IMPRINT_AVA_QA:"0"}),false);
  assert.equal(qaEnabled({...approved, IMPRINT_REALTIME_LOCAL:"1"}),false);
});

test("wrong client, credentials namespace and URL overrides cannot pass either gate", () => {
  for (const target of ["postgres://imprint-client-db/imprint_client",db+"?host=other",db+"#client",
    db.replace("5432","5433"),db.replace("imprint-qa-db","imprint-qa-db.invalid"),"http://imprint-qa-db/imprint_qa",
    "postgresql://127.0.0.1/ava_qa","not a database",""]) {
    for (const toggle of [undefined,"1"]) {
      const next = {...approved,IMPRINT_AVA_QA:toggle};
      assert.equal(qaEnabled({...next,DATABASE_URL:target}),false);
      assert.equal(qaEnabled({...next,DATABASE_URL_UNPOOLED:target}),false);
    }
  }
  assert.equal(qaEnabled({...approved,IMPRINT_DATABASE_URL:"postgresql://other/client"}),false);
});

test("synthetic CI requires the shared OpenRouter fixture key, exact disposable bindings and explicit gates", () => {
  const url = "postgresql://ava:synthetic@127.0.0.1:5432/ava_qa";
  const ci = {...approved, DATABASE_URL:url, DATABASE_URL_UNPOOLED:url, GITHUB_ACTIONS:"true",
    IMPRINT_AVA_QA:"1", IMPRINT_ACCEPTANCE_SYNTHETIC:"1",
    IMPRINT_OPENROUTER_API_KEY:"e441-fixture-only" };
  assert.ok(qaEnabled(ci));
  for (const key of ["GITHUB_ACTIONS","IMPRINT_AVA_QA","IMPRINT_ACCEPTANCE_SYNTHETIC",
    "IMPRINT_OPENROUTER_API_KEY"]) {
    assert.equal(qaEnabled({...ci,[key]:undefined}),false,key);
  }
  assert.equal(qaEnabled({...ci,DATABASE_URL:db}),false);
  assert.equal(qaEnabled({...ci,IMPRINT_OPENROUTER_API_KEY:"wrong-fixture"}),false);
  assert.equal(qaEnabled({...approved,IMPRINT_OPENROUTER_API_KEY:"e441-fixture-only"}),false);
});

test("audio requires the latest recorded consent to cover this gateway explicitly", () => {
  const old = { semantic:true, audio:true };
  const current = { ...old, audioScope:"openrouter-azure-mai-v2" };
  assert.equal(AVA_AUDIO_SCOPE, current.audioScope);
  assert.ok(audioGranted(true, [old,current]));
  assert.equal(audioGranted(false, [current]),false);
  for (const audit of [null, {}, [], [{ ...current, audioScope:"openrouter-azure-realtime-v1" }], [{ ...current, audioScope:"openrouter-realtime-v1" }], [old], [current,old], [{ ...current, audioScope:"direct" }],
    [current,{ ...current, audio:false }], [current,{ ...current, semantic:false }]]) {
    assert.equal(audioGranted(true,audit),false);
  }
});

const liveDb = "postgresql://fake:synthetic@imprint-test-db:5432/imprint_test";
const live = {
  ...approved, DATABASE_URL:liveDb, DATABASE_URL_UNPOOLED:liveDb,
  IMPRINT_ENABLE_FOLLOWUP:"0", IMPRINT_REALTIME_LOCAL:"0", IMPRINT_AVA_CLIENT:"1",
  IMPRINT_AVA_CLIENT_CAP_USD:"10", IMPRINT_AVA_CLIENT_KEY:"sk-or-v1-" + "0".repeat(64),
};

test("dedicated client route needs explicit server clearance and the two live bindings", () => {
  assert.ok(approvedClientRuntime(live));
  assert.ok(approvedClientRuntime({...live,IMPRINT_AVA_CLIENT_CAP_USD:"unlimited"}));
  assert.equal(qaEnabled(live),false);
  assert.equal(approvedClientRuntime(approved),false);
  for (const k of Object.keys(live).filter(k=>!["IMPRINT_ENABLE_FOLLOWUP","IMPRINT_OPENROUTER_RETENTION","IMPRINT_OPENROUTER_MODELS","IMPRINT_AVA_CLIENT_KEY"].includes(k))) {
    assert.equal(approvedClientRuntime({...live,[k]:undefined}),false,k);
  }
  for (const extra of [{IMPRINT_AVA_QA:"1"},{IMPRINT_ACCEPTANCE_SYNTHETIC:"1"},{GITHUB_ACTIONS:"true"},
    {IMPRINT_ENABLE_FOLLOWUP:"1"},{IMPRINT_AVA_CLIENT_CAP_USD:"11"},
    {IMPRINT_DATABASE_URL:db},{IMPRINT_DATABASE_URL_UNPOOLED:db}]) {
    assert.equal(avaProviderKey("text",{...live,...extra}),"");
  }
  for (const bad of [db,liveDb+"?host=other",liveDb+"#x",liveDb.replace("5432","5555"),liveDb+"/x"]) {
    assert.equal(approvedClientRuntime({...live,DATABASE_URL:bad}),false);
    assert.equal(approvedClientRuntime({...live,DATABASE_URL_UNPOOLED:bad}),false);
  }
  assert.equal(avaProviderKey("text",live),live.IMPRINT_AVA_CLIENT_KEY);
  assert.equal(avaProviderKey("voice",live),"");
  assert.equal(avaProviderKey("files",live),"");
  assert.equal(avaProviderKey("voice",{...live,IMPRINT_AVA_CLIENT_VOICE:"1"}),live.IMPRINT_AVA_CLIENT_KEY);
  assert.equal(avaProviderKey("files",{...live,IMPRINT_AVA_CLIENT_FILES:"1"}),live.IMPRINT_AVA_CLIENT_KEY);
});

test("a live client must have a high entropy marker and cannot be a repeat", () => {
  const code = "ava1" + "b".repeat(32);
  assert.ok(clientCode.test(code));
  for (const other of ["abcdefgh","a".repeat(36),code+"x",code.slice(1),"ava1"+"z".repeat(32)]) {
    assert.equal(clientCode.test(other),false);
  }
  const row = { id:"id",link_label:code,respondent_name:"",respondent_email:"" };
  assert.equal(clientIdentity(row),false);
  assert.equal(clientIdentity({...row,live_ava:true,repeat_of_session_id:"old"}),false);
  assert.ok(clientIdentity({...row,live_ava:true}));
});

test("dedicated live keys can draw on account credit and finite keys still cover pending work", () => {
  const meter = {limit:10,limit_reset:null,usage:9.84,limit_remaining:0.16,is_management_key:false};
  assert.ok(withinClientLimit(meter,0.16));
  for (const required of [NaN,0,0.17,Infinity]) assert.equal(withinClientLimit(meter,required),false);
  const shared = {...meter,limit:null,limit_remaining:null,usage:115};
  assert.ok(withinClientLimit(shared,10));
  assert.ok(withinClientLimit({...meter,limit:11},0.16));
  for (const change of [{usage:NaN},{usage:-1},{usage:Infinity},{limit:undefined},{limit_remaining:undefined},
      {is_management_key:true},{limit_reset:"daily"}]) assert.equal(withinClientLimit({...shared,...change},.1),false);
  for (const change of [{limit:null},{limit:Infinity},{limit_reset:"daily"},{limit_reset:undefined},
    {limit_remaining:"0.16"},{limit_remaining:Infinity},{usage:10},{is_management_key:true}]) {
    assert.equal(withinClientLimit({...meter,...change},0.16),false);
  }
  assert.equal(withinClientLimit(null,0.1),false);
});

test("contact details remain optional and malformed requests fail before an invitation is claimed", () => {
  assert.ok(validClientContact(undefined,undefined));
  assert.ok(validClientContact("",""));
  assert.ok(validClientContact("Adé O’Neil","ade+studio@example.org"));
  for (const bad of ["missing-domain@", "a@a", "a@@a.example", "a b@example.org", "a@a.example\n", {}, 1]) {
    assert.equal(validClientContact("Name",bad),false);
  }
  for (const bad of ["x".repeat(201), "two\nlines", false, []]) assert.equal(validClientContact(bad,""),false);
});

test("continuous client voice needs a fresh scope, eligible invitation and cleared dedicated key",()=>{
  const owner={id:"test",live_ava:true,respondent_name:"",respondent_email:"",link_label:null};
  const env={...live,IMPRINT_AVA_CLIENT_VOICE:"1"};
  assert.ok(clientStream(owner,env));
  assert.equal(clientStream(owner,live),false);
  assert.equal(clientStream(owner,approved),false);
  assert.equal(clientStream({...owner,live_ava:false},env),false);
  assert.equal(clientStream({...owner,repeat_of_session_id:"old"},env),false);
  const valid={semantic:true,audio:true,audioScope:AVA_CLIENT_STREAM_SCOPE};
  assert.equal(audioGranted(true,[valid],AVA_CLIENT_STREAM_SCOPE),true);
  assert.equal(audioGranted(true,[valid],AVA_STREAM_SCOPE),false);
  for (const audioScope of [AVA_STREAM_SCOPE,AVA_AUDIO_SCOPE,undefined])
    assert.equal(audioGranted(true,[{...valid,audioScope}],AVA_CLIENT_STREAM_SCOPE),false);
  assert.equal(audioGranted(true,[valid,{...valid,audio:false}],AVA_CLIENT_STREAM_SCOPE),false);
});

test("continuous QA audio requires the exact newest grant and cannot grant standard audio",()=>{
  const event={semantic:true,audio:true,audioScope:AVA_STREAM_SCOPE};
  const prior={...event,audioScope:AVA_AUDIO_SCOPE};
  assert.equal(audioGranted(true,[event]),false);
  assert.equal(audioGranted(true,[prior],AVA_STREAM_SCOPE),false);
  assert.equal(audioGranted(true,[prior,event],AVA_STREAM_SCOPE),true);
  assert.equal(audioGranted(true,[event,prior],AVA_STREAM_SCOPE),false);
  assert.equal(audioGranted(true,[event,{...event,audio:false}],AVA_STREAM_SCOPE),false);
});

test("public Ava creates one private resume credential, spends nothing before consent and fails closed", async () => {
  // Bind DB access to the in-memory test database before simulating the runtime.
  const { sql, resetLocalDbForTests } = await import("../src/lib/db");
  const { POST } = await import("../app/api/[...path]/route");
  const { listLinks, listSessions, getSession } = await import("../src/lib/sessions");
  await resetLocalDbForTests(); // refuses remote databases
  await sql("select 1");
  const env = process.env, previousFetch = globalThis.fetch;
  const calls: string[] = [];
  let remaining = 10;
  const start = { publicAva:true, linkCode:"", mode:"write" };
  const post = (body:unknown, token="") => {
    const path = token ? ["sessions","current","ava"] : ["sessions"];
    return POST(new Request("https://example.invalid/api/" + path.join("/"), {
      method:"POST", headers:{"sec-fetch-site":"same-origin", "content-type":"application/json",
        "x-real-ip":"127.0.0.1", ...(token ? {authorization:"Bearer "+token} : {})},
      body:JSON.stringify(body),
    }),{params:Promise.resolve({path})});
  };
  try {
    globalThis.fetch = async input => {
      calls.push(String(input));
      return Response.json({data:{ limit:10, limit_reset:null, is_management_key:false,
        limit_remaining:remaining, usage:10-remaining }});
    };
    process.env = {...approved};
    assert.equal((await post(start)).status,503);
    process.env = {...live, IMPRINT_AVA_CLIENT:"0"};
    assert.equal((await post(start)).status,503);
    process.env = {...live, IMPRINT_AVA_CLIENT_VOICE:"1", IMPRINT_CLIENT_TESTING:"0"};
    await mockProviderSettings("openrouter");
    assert.equal((await post({...start,linkCode:"ava1"+"e".repeat(32)})).status,400);
    assert.equal((await post({...start,email:"bad"})).status,400);
    assert.equal(calls.length,0);
    const result = await post({...start,semantic:true,audio:true});
    assert.equal(result.status,200);
    const {view,token} = await result.json();
    assert.equal(view.avaAvailable,true);
    assert.equal(view.semanticConsent,false);
    assert.equal((await getSession(token))?.id,view.id);
    const [marker] = await sql<{code:string; claimed:boolean}>(
      "select code, claimed_at is not null as claimed from links where id=$1",["public:"+view.id]);
    assert.equal(marker.claimed,true);
    assert.equal((await listSessions()).find(r=>r.id===view.id)?.linkLabel,"Public interview");
    assert.ok(clientCode.test(marker.code));
    assert.equal(JSON.stringify(view).includes(marker.code),false);
    assert.equal((await listLinks()).some(row=>row.code===marker.code),false);
    assert.equal((await post({linkCode:marker.code})).status,409);
    for (const action of ["answer","opening"]) {
      const body = {action, revision:0, id:"11111111-2222-4333-8444-555555555555"};
      assert.equal((await post(action==="answer" ? {...body,text:"Example"} : body,token)).status,403);
    }
    assert.deepEqual(calls,["https://openrouter.ai/api/v1/key"]);
    const grant=await post({action:"consent",revision:0,semantic:true,audio:false,providerScope:(await runtimeAvaConsentScopes()).providerScope},token);
    assert.equal(grant.status,200);
    const {state}=await grant.json();
    assert.equal(state.liveInterview,true);
    assert.ok(Math.abs(Date.parse(state.expiresAt)-Date.now()-300_000)<5000);
    assert.equal(Date.parse(state.hardEndsAt)-Date.parse(state.expiresAt),120_000);
    // At seven minutes no new live answer may spend, even on a fresh revision.
    await sql(`update discovery_assessment_groups set payload=payload ||
      jsonb_build_object('expires_at',now()-interval '121 seconds')
      where session_id=$1 and evidence_key='ava:v1:state' and group_no=1`,[view.id]);
    const late=await post({action:"answer",text:"We make hats",revision:state.revision,
      id:"11111111-2222-4333-8444-555555555557"},token);
    assert.equal(late.status,409);
    assert.equal((await late.json()).error,"time_limit");
    assert.equal(calls.length,1);
    // Minute six is available with unanswered topics, beyond QA test caps.
    await sql(`update discovery_assessment_groups set payload=payload ||
      jsonb_build_object('attempts',23,'voice_attempts',16,'expires_at',now()-interval '1 minute')
      where session_id=$1 and evidence_key='ava:v1:state' and group_no=1`,[view.id]);
    // The only denial should come from the finite provider key after a receipt.
    remaining=0.01;
    const answer=await post({action:"answer",text:"We make hats",revision:state.revision,
      id:"11111111-2222-4333-8444-555555555556"},token);
    assert.equal(answer.status,429);
    assert.equal((await answer.json()).error,"spend_limit");
    assert.equal(calls.length,2);
    const receipts=await sql<{outcome:string}>(`select payload->>'outcome' as outcome
      from discovery_assessment_groups where session_id=$1 and group_no=2`,[view.id]);
    assert.deepEqual(receipts.map(r=>r.outcome),["spend_limit"]);
    remaining=0.31;
    assert.equal((await post(start)).status,503);
    assert.equal((await sql("select 1 from links")).length,1);
    assert.equal((await sql("select 1 from sessions")).length,1);
  } finally {
    process.env=env;
    globalThis.fetch=previousFetch;
    await resetLocalDbForTests();
  }
});

test("old playback-exclusion grants cannot authorize speech during Ava's reply", () => {
  for (const [oldScope,scope] of [
    ["openrouter-azure-mai-continuous-client-v1",AVA_CLIENT_STREAM_SCOPE],
    ["openrouter-azure-mai-continuous-qa-v1",AVA_STREAM_SCOPE],
  ]) {
    const old = {semantic:true, audio:true, audioScope:oldScope};
    const fresh = {...old, audioScope:scope};
    assert.equal(audioGranted(true,[old],scope),false);
    assert.equal(audioGranted(true,[old,fresh],scope),true);
    assert.equal(audioGranted(true,[fresh,old],scope),false);
  }
});
