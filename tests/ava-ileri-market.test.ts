import {before} from "node:test";
import {mockProviderSettings} from "./provider-fixture";
before(()=>mockProviderSettings("openrouter"));
import {test, type TestContext} from "node:test";
import assert from "node:assert/strict";
import {resolveLaunch} from "../src/lib/ava-current";
import {supportedValue, verifiedMarket} from "../src/lib/ava-extraction";
import {restrictedUse} from "../src/lib/ava-publication";
import {usableBuyingDetail} from "../src/lib/ava-refinement";
import {AVA_MODEL, initialMemory, supervise, type AvaMemory} from "../src/lib/ava-supervisor";
import {buildSharedIdentityContext} from "../src/lib/identity-engine/context";
import {namingInputs} from "../src/lib/naming-state";
import {validBuyer} from "../src/lib/naming-terms";
import {createResearch} from "../src/lib/naming-engine/research";
import {add} from "./naming-fixtures";

// C19, the two-market fixture used by the QA-22 investigation.
const first="Our first stockists are in Port Harcourt.";
const future="We plan to add stockists in Calabar after we finish the university trial.";
const answer=first+" "+future;
const slot=(value:string,quote=answer,status="confirmed")=>({field:"launch",intent:"place" as const,quote,value,status});
const identity=(memory:AvaMemory)=>buildSharedIdentityContext({session_id:"test",memory}).context;
function mock(t:TestContext){
  const env=process.env;
  t.after(()=>{process.env=env;});
  process.env={...env,IMPRINT_AVA_QA:"1",IMPRINT_ENABLE_CLIENT_AI:"1",IMPRINT_SEMANTIC_PROVIDER_CLEARED:"1",
    IMPRINT_REALTIME_SEMANTIC:"1",IMPRINT_OPENROUTER_MODELS:AVA_MODEL,IMPRINT_OPENROUTER_RETENTION:"approved_safety_retention",
    IMPRINT_OPENROUTER_API_KEY:"fake-local-only"};
  let updates:unknown[]=[];
  const request=t.mock.method(globalThis,"fetch",async()=>Response.json({
    model:AVA_MODEL,provider:"OpenAI",usage:{prompt_tokens:10,completion_tokens:20,cost:0},
    choices:[{finish_reason:"stop",message:{content:JSON.stringify({updates,questions:[],strategy:[],clarification:""})}}],
  }));
  const ask=(text:string,items:unknown[],prior?:AvaMemory,focus="launch")=>{
    updates=items;
    return supervise({...prior??initialMemory(undefined,undefined,true),done:false,dna:null,focus,question:"What can you tell me?"},
      text,"write",true,undefined,false,false,false,true);
  };
  return {ask,request};
}

test("QA-22 | legacy full answer keeps the first market, without forwarding the expansion clause",()=>{
  const memory={...initialMemory(),done:true};
  add(memory,"launch","confirmed",answer);
  const fields=namingInputs(memory);
  assert.deepEqual([resolveLaunch(answer)?.place,fields.suggested.market,identity(memory).launch?.value],
    ["Port Harcourt","Port Harcourt","Port Harcourt"]);
  assert.equal(memory.turns[0].answer,answer);
});

test("QA-22 | even a verbatim future or clipped place is not launch evidence",()=>{
  assert.equal(supportedValue(slot("Port Harcourt"),answer),true);
  for(const proposal of [slot("Calabar"),slot("Calabar","Calabar"),slot("Harcourt"),slot("Port")])
    assert.equal(supportedValue(proposal,answer),false,proposal.value);
  for(const line of [future,"We plan to add Calabar.","Later we will expand to Calabar.","Calabar is our second market."])
    assert.equal(supportedValue(slot("Calabar",line),line),false,line);
  assert.equal(supportedValue(slot("Calabar","We plan to launch in Calabar."),"We plan to launch in Calabar."),true);
});

test("QA-22 | a reversed proposal is separated into launch and reach before handover",async t=>{
  const {ask}=mock(t);
  for(const input of [[slot("Calabar")],[slot("Port Harcourt")],[]]){
    const memory=await ask(answer,input);
    const fields=namingInputs(memory);
    assert.equal(verifiedMarket(memory)?.place,"Port Harcourt");
    assert.equal(fields.suggested.market,"Port Harcourt");
    assert.equal(identity(memory).launch?.value,"Port Harcourt");
    assert.equal(memory.coverage.find(r=>r.field==="reach")?.status,"planned");
    assert.deepEqual(memory.coverage.find(r=>r.field==="reach")?.evidence,[{turn:1,quote:future}]);
    assert.equal(memory.turns[0].answer,answer);
    const corrected=await ask("Correction, Lagos instead of Port Harcourt.",[slot("Lagos","Lagos","corrected")],memory);
    assert.equal(identity(corrected).launch?.value,"Lagos");
    const facts=namingInputs(corrected);
    assert.equal(facts.suggested.market,"Lagos");
    assert.doesNotMatch(facts.evidence.join(" "),/Port Harcourt/);
    assert.match(facts.evidence.join(" "),/Calabar/);
    const search=createResearch();
    const study=await search.market({market:facts.suggested.market,subcategory:"Skincare",job:"Daily routine",price:"Premium"});
    assert.match(JSON.stringify(study.queries),/Lagos/);
    assert.doesNotMatch(JSON.stringify(study.queries),/Calabar|Port Harcourt/);
    assert.equal(search.usage.searches,0);
  }
});

test("QA-24 | no buyers or outlets yet is an absence, not a buyer or channel",()=>{
  assert.equal(usableBuyingDetail("channels","None yet",initialMemory()),false);
  assert.equal(validBuyer("None yet"),false);
  const m={...initialMemory(),done:true};
  add(m,"channels","confirmed","None yet");
  add(m,"audience","confirmed","None yet");
  assert.deepEqual(namingInputs(m).fields,[]);
});

test("QA-24 | a privacy instruction withdraws buyer evidence before any model call",async t=>{
  const {ask,request}=mock(t);
  const line="Keep our buyer list confidential.";
  assert.equal(restrictedUse(line),true);
  assert.equal(validBuyer(line),false);
  const m=initialMemory();
  add(m,"audience","confirmed","Nurses working night shifts");
  add(m,"offer","confirmed","We make body oil");
  const result=await ask(line,[],m,"offer");
  assert.equal(request.mock.callCount(),0);
  assert.equal(result.coverage.find(r=>r.field==="audience")?.status,"declined");
  assert.ok(!namingInputs(result).fields.includes("audience"));
  assert.ok(namingInputs(result).fields.includes("offer"));
  await ask("Lagos",[slot("Lagos","Lagos")],result);
  const context=JSON.stringify(request.mock.calls[0].arguments);
  assert.doesNotMatch(context,/Nurses working night shifts|Keep our buyer list/);
  assert.match(context,/We make body oil/);
});

test("QA-22 | a short reply can name two markets while other plans stay outside reach",async t=>{
  const {ask}=mock(t);
  const line="First stockists in Port Harcourt … plan to add Calabar";
  const resolved=await ask(line,[]);
  assert.equal(verifiedMarket(resolved)?.place,"Port Harcourt");
  assert.equal(resolved.coverage.find(r=>r.field==="reach")?.evidence[0]?.quote,"plan to add Calabar");
  for(const text of [first+" We plan to add hand balm.","First stockists in Accra or Tema. We plan to add Kumasi.",
    "First stockists in Lagos? We plan to add Aba.","First stockists in Uyo. We will add Kano if the pilot works."]){
    const m=await ask(text,[]);
    assert.equal(verifiedMarket(m),undefined,text);
    assert.equal(m.coverage.find(r=>r.field==="reach")?.status,"missing",text);
  }
});

test("QA-22 | clipped future names stay out of short launch replies in either order",async t=>{
  const {ask}=mock(t);
  for(const [line,later] of [
    ["Port Harcourt at launch, Calabar later.","Calabar later."],
    ["Port Harcourt first, then Calabar.","then Calabar."],
    ["We launch in Port Harcourt first and Calabar later.","Calabar later."],
    ["We launch in Port Harcourt, Calabar comes later.","Calabar comes later."],
    ["We will launch in Port Harcourt first, then add Calabar next year.","then add Calabar next year."],
    ["Calabar is later. We launch in Port Harcourt.","Calabar is later."],
    ["At launch, Port Harcourt. Calabar is next.","Calabar is next."],
  ]){
    assert.equal(supportedValue(slot("Calabar","Calabar"),line),false,line);
    assert.equal(resolveLaunch(line)?.place,"Port Harcourt",line);
    const m=await ask(line,[slot("Calabar","Calabar")]);
    assert.equal(verifiedMarket(m)?.place,"Port Harcourt",line);
    assert.equal(m.coverage.find(r=>r.field==="reach")?.evidence[0]?.quote,later,line);
    assert.equal(m.turns[0].answer,line);
  }
  const offer=await ask("Shampoo first, Hand Cream later.",[],undefined,"offer");
  assert.equal(verifiedMarket(offer),undefined);
  assert.equal(offer.coverage.find(r=>r.field==="reach")?.status,"missing");
});
