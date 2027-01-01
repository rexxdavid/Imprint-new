import {runtimeAvaConsentScopes} from "../src/lib/ava-provider-consent";
import assert from "node:assert/strict";
import test from "node:test";
import {saveClosingAnswers} from "../src/lib/ava-closing-review";
import {ensureState,setGrant} from "../src/lib/ava-store";
import {resetLocalDbForTests,sql} from "../src/lib/db";
import {sha256} from "../src/lib/http";
import {blank,changeNaming,fresh,namingInputs} from "../src/lib/naming-state";
import {createLink,createSession} from "../src/lib/sessions";
import {handleStrategy} from "../src/lib/strategy-service";
import {fixture,add} from "./naming-fixtures";

function marketFixture(){
  const {memory}=fixture();
  add(memory,"launch","corrected","Port Harcourt");
  add(memory,"reach","planned","We plan to add Calabar.");
  const topUp=saveClosingAnswers(memory,[{field:"launch",answer:"Lagos"}],true);
  assert.ok(topUp?.some(x=>x.field==="launch" && x.reviewed));
  return {before:memory,after:{...memory,topUp}};
}

test("QA-22 | a public Naming form cannot overwrite a launch or closing correction",()=>{
  const {before,after}=marketFixture();
  for(const [m,current,other] of [[before,"Port Harcourt","Lagos"],[after,"Lagos","Port Harcourt"]] as const){
    const state=fresh();
    const input=namingInputs(m);
    const start=(market:string)=>changeNaming(state,{
      action:"start",mode:"open",approval:true,consent:true,language:"",
      include:input.fields.map((_,i)=>i),
      scope:{...blank(),subcategory:"Coffee",market,job:"Stay awake",price:"Premium",
        businessModel:"Canteen orders",channels:"Canteens",character:"Warm"},
      preferences:{target:"product",styles:["Minimalist"],freedom:"inspired",notes:""},
    },m,1,2,true);
    for(const city of [other,"Calabar"]){
      assert.throws(()=>start(city),/launch_market_changed/);
      assert.deepEqual(state,fresh());
    }
    start(current);
    assert.equal(state.pending?.choices.market,current);
  }
});

for(const market of ["Lagos",""])test(`QA-22 | Foundation checks the saved correction before scheduling ${market||"category-only"} research`,async t=>{
  await resetLocalDbForTests();
  await sql("select 1");
  const env=process.env;
  t.after(async()=>{process.env=env;await resetLocalDbForTests();});
  const network=t.mock.method(globalThis,"fetch",async()=>{throw Error("No network in local tests");});
  const link=await createLink("E441 fictional market");
  const session=await createSession({name:"Fictional market",email:"test@example.invalid",mode:"write",linkCode:link.code});
  assert.ok(session);
  const [{id}]=await sql<{id:string}>("select id from sessions where resume_token_hash=$1",[sha256(session.token)]);
  const {after}=marketFixture();
  add(after,"brand","confirmed","Our supplier is Eastdell Printworks.");
  await ensureState(id,after);
  await sql("update sessions set semantic_consent=true,semantic_consent_revision=1 where id=$1",[id]);
  await setGrant(id,1,false,true,null,true,(await runtimeAvaConsentScopes()).providerScope);
  // db.ts is already using isolated in-memory PGlite. These environment
  // markers exercise only the existing strategy eligibility check.
  // Strategy is off in the synthetic HTTP journey. Model a fictional QA
  // runtime here without inheriting CI flags or provider credentials.
  process.env={NODE_ENV:"production",IMPRINT_AVA_QA:"1",IMPRINT_STRATEGY_ENABLED:"1",IMPRINT_STRATEGY_OPENAI_KEY:"sk-"+"x".repeat(30),
    IMPRINT_STRATEGY_MODEL:"fixture",IMPRINT_STRATEGY_SESSION_ID:id,
    DATABASE_URL:"postgresql://imprint-qa-db/imprint_qa",DATABASE_URL_UNPOOLED:"postgresql://imprint-qa-db/imprint_qa"};
  const origin="https://example.invalid";
  const headers={origin,authorization:"Bearer "+session.token,"content-type":"application/json"};
  let scheduled=0;
  const call=(body?:unknown)=>handleStrategy(new Request(origin+"/api/strategy",{headers,
    ...(body?{method:"POST",body:JSON.stringify(body)}:{})}),()=>{scheduled++});
  const view=await (await call()).json();
  assert.equal(view.status,"ready");
  const submit=(market:string)=>call({action:"research",interview:view.interview,revision:view.revision,scope:"Coffee "+market,
    consent:true,category:"Coffee",market});
  for(const city of ["Port Harcourt","Calabar"]){
    const response=await submit(city);
    assert.equal(response.status,400);
    assert.equal((await response.json()).error,"launch_market_changed");
    assert.equal(scheduled,0);
  }
  const request={action:"research",interview:view.interview,revision:view.revision,category:"Coffee",market,
    scope:market?"Coffee "+market:"Coffee",consent:true};
  const privateTopic=await call({...request,category:"Eastdell Printworks",scope:["Eastdell Printworks",market].filter(Boolean).join(" ")});
  assert.equal(privateTopic.status,400);
  assert.equal((await privateTopic.json()).error,"private_topic");
  assert.equal(scheduled,0);
  for(const invalid of [{...request,consent:false},{...request,scope:"Coffee Calabar"},{...request,market:undefined}]){
    assert.ok((await call(invalid)).status>=400);
    assert.equal(scheduled,0);
  }
  const response=await call(request);
  assert.equal(response.status,202);
  assert.equal((await response.json()).scope,request.scope);
  assert.equal(scheduled,1);
  assert.equal(network.mock.callCount(),0);
});
