import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {resetLocalDbForTests,sql} from "../src/lib/db";
import {createSession} from "../src/lib/sessions";
import {ensureState,setGrant} from "../src/lib/ava-store";
import {sha256} from "../src/lib/http";
import {loginAdmin,signAdminSession} from "../src/lib/auth";
import {runtimeAvaConsentScopes} from "../src/lib/ava-provider-consent";
import {clientTestingEnv} from "./helpers/client-testing";
import {fixture} from "./naming-fixtures";
import {GET} from "../app/api/[...path]/route";
import {mockProviderSettings} from "./provider-fixture";
import {captureLogoReply,finishLogoDiagnostics,noteLogoDecision,withLogoDiagnostics,
  type LogoReview} from "../src/lib/identity-engine/logo-diagnostics";

test("Admin can diagnose short logo runs without saving private model traffic or exposing proposals to founders",async t=>{
  const previous=process.env;
  await resetLocalDbForTests();
  const network=t.mock.method(globalThis,"fetch",async()=>{throw Error("No external calls")});
  t.after(async()=>{process.env=previous;await resetLocalDbForTests();assert.equal(network.mock.callCount(),0)});
  process.env=clientTestingEnv({OPENAI_API_KEY:"fixture",IMPRINT_ADMIN_KEY:randomUUID(),IMPRINT_AVA_CLIENT_KEY:"fixture"});
  await mockProviderSettings("openai",false);
  async function setup(){
    const s=await createSession({name:"Demo",email:"owner@example.invalid",mode:"write",publicAva:true});
    assert.ok(s?.view);
    const id=s.view.id;
    await ensureState(id,fixture().memory);
    await sql("update sessions set semantic_consent=true,semantic_consent_revision=1 where id=$1",[id]);
    await setGrant(id,1,false,true,null,true,(await runtimeAvaConsentScopes()).providerScope);
    return {id,token:s.token};
  }
  const a=await setup(),b=await setup();
  const records=(id:string)=>sql<{e:LogoReview}>(`select payload->'event' as e from discovery_assessment_groups
    where session_id=$1 and group_no=4 and evidence_key like 'journey:v1:logo_review:%' order by created_at`,[id]);
  const scope=(sessionId:string)=>({sessionId,enabled:true,runId:sha256(randomUUID()),completion:false,checkProject:async()=>{}});
  const ask=scope(a.id),finish={...scope(b.id),completion:true};
  const first={title:"Twin arches",source:7,idea:"Mirror two identical arcs",rationale:"Balanced counters",
    construction:"Cut a seam into the lower arch",strategy:{form:"emblem",presentation:"lockup",technique:"direct",
      feature:"Two linked counters",insight:"Keep the outline open",why:"Echo the handle",basis:3}};
  const privateText="Team note about private factory changes";
  const result=await Promise.all([
    withLogoDiagnostics(ask,async()=>{
      captureLogoReply({concepts:[first,{source:"2",title:"owner@example.invalid",idea:"https://private.invalid/secret",
        construction:"data:image/png;base64,ABC",rationale:"The team note about private factory changes informed this.",
        strategy:{form:"wordmark",technique:"sk-proj-hiddentestkey",why:"Call +234 800 400 1200",
          feature:"password=hiddentestkey",insight:a.token,studies:{left:"x".repeat(500),right:"<script>"}}},
        null,{title:"The access code is keyphrase",idea:"Use our pass phrase: bright turtle",
          construction:"Use a pin 3284 and launch",rationale:"A p_i-K\u200Bey is leakHere",
          strategy:{feature:"Use A token here",insight:"bearer leaked",why:"Contact demo [at] brand dot invalid"}},
        {title:"safe",source:23,idea:"proof",construction:"x".repeat(99)+"😀",strategy:{feature:"Just \uD800 here"}}],
        prompt:"invented prompt",messages:["provider traffic"]},[7],[{kind:"Wordmark"},{kind:"Badge"},{kind:"Icon + name"}],
        {plan:{anchors:[{value:privateText}]}});
      await Promise.resolve();
      noteLogoDecision(0,"retained");
      noteLogoDecision(1,"omitted_citation");
      noteLogoDecision(1,"blocked_drawing");
      noteLogoDecision(2,"invalid_record");
      noteLogoDecision(2,"untrusted error string");
      finishLogoDiagnostics([{...first,strategy:{...first.strategy,basis:"Offer",form:"emblem",technique:"direct",presentation:"lockup"}}]);
      return {ok:true};
    }),
    withLogoDiagnostics(finish,async()=>{
      noteLogoDecision(-1,"invalid_naming_result");
      throw Error("malformed raw model text");
    }).catch(e=>e.message),
  ]);
  assert.deepEqual(result,[{ok:true},"malformed raw model text"]);
  const [{e:event}]=await records(a.id);
  assert.equal(event.run,ask.runId);
  assert.deepEqual(event.references,[7]);
  assert.deepEqual(event.requested,["Wordmark","Badge","Icon + name"]);
  assert.deepEqual(event.selected,["emblem"]);
  assert.equal(event.proposals[0].construction,first.construction);
  assert.equal(event.proposals[1].source,"2 (text)");
  assert.deepEqual(event.proposals[1].decisions,["omitted_citation","blocked_drawing"]);
  assert.deepEqual(event.proposals[2].decisions,["invalid_record","other"]);
  assert.equal(event.proposals[4].feature,"[redacted]");
  for(const key of ["title","idea","construction","rationale","feature","insight","why"] as const)
    assert.equal(event.proposals[3][key],"[redacted]",key);
  const [{e:malformed}]=await records(b.id);
  assert.equal(malformed.completion,true);
  assert.deepEqual(malformed.decisions,["invalid_naming_result"]);
  assert.equal(malformed.proposals.length,0);
  assert.ok(!JSON.stringify(malformed).includes("malformed raw model text"));

  const login=await loginAdmin(process.env.IMPRINT_ADMIN_KEY!);assert.ok(login.ok);
  const request=(auth:string,suffix="")=>{
    const path=["admin","sessions",a.id,"journey"];
    return GET(new Request("https://test.invalid/api/"+path.join("/")+suffix,
      {headers:auth==="admin"?{cookie:"imprint_admin="+signAdminSession(login.token)}:{authorization:"Bearer "+a.token}}),
      {params:Promise.resolve({path})});
  };
  for(const suffix of ["","?format=md"]){
    assert.equal((await request("founder",suffix)).status,401);
    const response=await request("admin",suffix);
    assert.equal(response.status,200);
    assert.match(response.headers.get("cache-control")!,/no-store/);
    const content=await response.text();
    for(const value of ["Twin arches","omitted citation","blocked drawing","Saved 1 of 3","Source 7"])
      assert.ok(content.includes(value),value);
    for(const value of ["invented prompt","provider traffic","untrusted error string",a.token,"owner@example.invalid",
      "private.invalid","data:image","hiddentestkey","234 800","private factory","<script>","x".repeat(128)])
      assert.ok(!(JSON.stringify(event)+content).includes(value),value);
  }
  const failure=async()=>noteLogoDecision(-1,"incomplete_naming_result");
  await withLogoDiagnostics({...scope(a.id),enabled:false},failure);
  await withLogoDiagnostics({...scope(a.id),checkProject:async()=>{throw Error("changed project")}},failure);
  await withLogoDiagnostics(ask,failure); // Replaying the request cannot overwrite its evidence.
  assert.equal((await records(a.id)).length,1);
  await sql("update sessions set semantic_consent=false, semantic_consent_revision=2 where id=$1",[a.id]);
  await withLogoDiagnostics(scope(a.id),failure);
  assert.equal((await records(a.id)).length,1);
  assert.equal((await request("admin")).status,403);
  await sql("update sessions set semantic_consent=true, semantic_consent_revision=3 where id=$1",[a.id]);
  await setGrant(a.id,3,false,true,null,true,(await runtimeAvaConsentScopes()).providerScope);
  const renewed=await request("admin");
  assert.equal(renewed.status,200);
  assert.doesNotMatch(await renewed.text(),/Twin arches/);
  await sql("delete from sessions where id=$1",[a.id]);
  assert.deepEqual(await records(a.id),[]);
  assert.equal((await records(b.id)).length,1);
});
