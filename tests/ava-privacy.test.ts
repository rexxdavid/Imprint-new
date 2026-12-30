import assert from "node:assert/strict";
import test from "node:test";
import { privateAvaText } from "../src/lib/ava-privacy";
import { parseMaterials, safeMaterialText } from "../src/lib/ava-materials";
import { AVA_MODEL, AvaSupervisorError, initialMemory, ordinarySpeech, retainUnverifiedAnswer, supervise, topUpQuestions, validateTopUp } from "../src/lib/ava-supervisor";
import { spellingHeader } from "../src/lib/ava-spelling";

// Reserved example domains, fictional numbers and deliberately synthetic tokens only.
const blocked = [
  "We make bags. Reply to first.last+design@example.invalid.",
  "Use hello @ example . invalid", "Contact hello at example dot com",
  "Sales＠example.invalid", "a\u200b@exam\u200bple.invalid",
  "Call +1 (202) 555-0123", "202.555.0123", "WhatsApp 0801 234 5678",
  "08012345678", "Phone ٠٨٠١٢٣٤٥٦٧٨", "My number is zero eight zero one two three four five six seven eight",
  "API_KEY=simulated", "TEST_API_KEY=simulated", "DEMO_SECRET_ACCESS_KEY=fictional", "password: hypothetical", "my access token is sample", "Bearer example-only",
  "sk-proj-"+"x".repeat(24), "sk_live_"+"x".repeat(18), "ghp_"+"x".repeat(16),
  "github_pat_"+"x".repeat(20), "AKIA"+"X".repeat(16), "AIza"+"X".repeat(28),
  "xoxb-"+"x".repeat(18), "-----BEGIN PRIVATE KEY-----", "eyJabc123.abcdefghi.example",
];
const acceptable = [
  "I sell one 25 g bar and a pack of 12 for ₦6,500.", "Plan for $1,000,000.00 next year.",
  "The budget is ₦1200000000.", "One item @ 3 per pack.", "The return token is free.", "2026-12-31 10:30", "We produced 1000000000 units.", "Delivery starts 2026-12-31.",
  "Studio 54", "O’Neill & Sons", "Ékó Drum", "Lagos 2025", "B2B", "The password manager is for teams.",
  "We charge customers a return token for bottles.", "Sales by phone or email only.", "A call on Friday at 5 pm.",
];
test("Ava recognizes common contacts and credentials while preserving prices, quantities and trading names",()=>{
  for(const [i,s] of blocked.entries())assert.equal(privateAvaText(s),true,"private fixture "+i);
  for(const s of acceptable)assert.equal(privateAvaText(s),false,s);
  assert.equal(spellingHeader("Hello at Example dot com",true),undefined);
  assert.ok(spellingHeader("Ékó Drum",true));
});
test("a private reply cannot reach an assessment, bypass screening in local navigation or be retained on failure",async t=>{
  const original=globalThis.fetch, prior=process.env;
  t.after(()=>{globalThis.fetch=original;process.env=prior});
  process.env={...prior,IMPRINT_AVA_QA:"1",IMPRINT_ENABLE_CLIENT_AI:"1",IMPRINT_SEMANTIC_PROVIDER_CLEARED:"1",
    IMPRINT_REALTIME_SEMANTIC:"1",IMPRINT_OPENROUTER_MODELS:AVA_MODEL,IMPRINT_OPENROUTER_API_KEY:"fixture-no-network"};
  let calls=0;
  globalThis.fetch=async()=>{calls++;throw new Error("unexpected provider")};
  const start=initialMemory(), before=JSON.stringify(start);
  const failure=new AvaSupervisorError("invalid_assessment",{provider:"openrouter",model:AVA_MODEL,latencyMs:4,
    inputTokens:20,outputTokens:3,costUSD:0,formatIssue:"invalid_json"});
  for(const text of [...blocked,"Keep this private. "+blocked[0],"Skip this. "+blocked[7]]){
    for(const mode of ["voice","write"] as const){
      await assert.rejects(supervise(start,text,mode),e=>e instanceof AvaSupervisorError && e.code==="private_answer" &&
        e.message==="private_answer" && !e.usage && !e.validation);
      assert.equal(retainUnverifiedAnswer(start,text,mode,failure),undefined);
    }
    assert.equal(ordinarySpeech(start,text),false);
  }
  assert.equal(calls,0);
  assert.equal(JSON.stringify(start),before);
});
test("materials and optional follow-ups reject whole batches without saving a partial note",()=>{
  const materials={stage:"new",business:"Independent coffee roaster",references:[],assets:[]};
  assert.throws(()=>parseMaterials({...materials,references:[{url:"https://example.invalid/hello%40example.invalid",admire:"Layout"}]}));
  const start=initialMemory();
  const closed={...start,done:true,turns:[{id:1,mode:"write" as const,answer:"We sell coffee.",question:start.question,focus:start.focus,assessment:[]}]};
  const [first,second]=topUpQuestions(closed);
  assert.ok(first&&second);
  const valid={field:first.field,answer:"We deliver coffee for ₦6,500 per bag."};
  assert.equal(validateTopUp(closed,[valid])?.length,1);
  assert.equal(validateTopUp(closed,[{...valid,answer:"The budget is ₦1200000000."}])?.length,1);
  for(const text of blocked){
    assert.equal(safeMaterialText(text),false);
    assert.throws(()=>parseMaterials({...materials,business:text}));
    assert.throws(()=>parseMaterials({...materials,assets:[{kind:"name",note:text,disposition:"keep"}]}));
    assert.equal(validateTopUp(closed,[valid,{field:second.field,answer:text}]),undefined);
  }
  assert.equal(closed.topUp,undefined);
});
