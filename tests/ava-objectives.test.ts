import {before,test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {finalizeReviewedAva,initialMemory,paceInterview,reviewAvaEvidence,supervise,type AvaMemory,type AvaTurn} from "../src/lib/ava-supervisor";
import {verifiedMarket} from "../src/lib/ava-extraction";
import {groupQuestions,withoutExample} from "../src/lib/ava-examples";
import {mockProviderSettings} from "./provider-fixture";

before(()=>mockProviderSettings("openai",false));
const row=(m:AvaMemory,field:string)=>m.coverage.find(c=>c.field===field)!;
const fact=(field:string,quote:string,status="confirmed",intent="other",value=quote)=>({field,quote,status,intent,value});
const answer=(m:AvaMemory,text:string):AvaTurn=>({id:m.turns.length+1,question:m.question,
  focus:m.focus,answer:text,mode:"write",assessment:[]});

function offline(t:TestContext) {
  const env=process.env;
  process.env={...env,IMPRINT_AVA_QA:"1",IMPRINT_ENABLE_CLIENT_AI:"1",IMPRINT_SEMANTIC_PROVIDER_CLEARED:"1",
    IMPRINT_REALTIME_SEMANTIC:"1",OPENAI_API_KEY:"fixture-no-network"};
  t.after(()=>{process.env=env;});
  let next:unknown;
  const wire=t.mock.method(globalThis,"fetch",async(url:string,init:RequestInit)=>{
    assert.equal(url,"https://api.openai.com/v1/chat/completions");
    assert.ok(next,"no implicit second assessment");
    const request=JSON.parse(String(init.body));
    assert.equal(request.store,false);
    assert.equal(request.model,"gpt-4.1");
    assert.equal(request.response_format.json_schema.strict,true);
    assert.deepEqual(request.response_format.json_schema.schema.properties.updates.items.required,
      ["field","status","quote","intent","value"]);
    assert.doesNotMatch(request.messages[0].content,/Give unexplored areas priority/);
    const content=JSON.stringify(next);
    next=undefined;
    return Response.json({model:"gpt-4.1-2025-04-14",usage:{prompt_tokens:1000,completion_tokens:80},
      choices:[{finish_reason:"stop",message:{role:"assistant",content}}]});
  });
  const ask=async(m:AvaMemory,text:string,updates:unknown[],options:Record<string,unknown>={})=>{
    next={updates,clarification:"",questions:[],strategy:[],...options};
    return supervise(m,text,"voice",false,undefined,false,false,false,true);
  };
  return {ask,wire};
}

test("Ìlérí · OpenAI ordinary fields can repeat a value without losing the quote or a valid sibling",async t=>{
  const {ask,wire}=offline(t);
  const text="Ìlérí makes body oil and shea–baobab balm. We launch in Port Harcourt, then expand to Calabar later.";
  const m=await ask(initialMemory(),text,[
    fact("brand","Ìlérí makes body oil and shea–baobab balm"),
    fact("offer","body oil and shea–baobab balm","confirmed","other","UNSUPPORTED PROVIDER PARAPHRASE"),
    fact("launch","We launch in Port Harcourt","confirmed","place","Port Harcourt"),
    fact("reach","expand to Calabar later","planned"),
    fact("price","NOT IN THE ANSWER","confirmed","price"),
  ],{questions:[{field:"audience",question:"Who do you have in mind for the balm?"}]});
  assert.equal(wire.mock.callCount(),1);
  assert.equal(m.turns[0].answer,text);
  assert.ok(!m.turns[0].reviewRequired);
  assert.deepEqual(row(m,"offer").evidence,[{turn:1,quote:"body oil and shea–baobab balm"}]);
  assert.equal(verifiedMarket(m)?.place,"Port Harcourt");
  assert.equal(row(m,"reach").status,"planned");
  assert.equal(row(m,"price").status,"missing");
  assert.equal(m.usage[0].provider,"openai");
  assert.equal(m.usage[0].rejectedFields?.length,1);
  assert.doesNotMatch(JSON.stringify(m),/UNSUPPORTED PROVIDER|NOT IN THE ANSWER/);
  assert.equal(m.focus,"audience");
});

test("Dawnfold · an invalid question or draft does not discard a valid update or promote unverified facts",async t=>{
  const {ask,wire}=offline(t);
  const m=await ask(initialMemory(),"We sell roast coffee and drip bags.",[fact("offer","roast coffee and drip bags")],
    {questions:null,strategy:{proposal:"NOT APPROVED"}});
  assert.equal(row(m,"offer").status,"confirmed");
  assert.equal(m.focus,"audience");
  assert.match(m.question,/roast coffee and drip bags/);
  const corrected=await ask(m,"Actually, we sell whole coffee beans and drip bags. We sell to night nurses.",
    [fact("offer","whole coffee beans and drip bags","corrected"),fact("audience","night nurses")],
    {questions:[{field:"price",question:"How much will your coffee cost?"},{field:"need",question:"What do night nurses find hard about making coffee?"}]});
  assert.deepEqual(row(corrected,"offer").evidence,[{turn:2,quote:"whole coffee beans and drip bags"}]);
  assert.equal(corrected.question,"What do night nurses find hard about making coffee?");
  assert.doesNotMatch(JSON.stringify(corrected),/NOT APPROVED/);
  const skipped=await ask(corrected,"I would rather not answer.",[]);
  assert.equal(row(skipped,"need").status,"declined");
  assert.notEqual(skipped.focus,"need");
  const unknown=await ask(skipped,"I don't know yet.",[]);
  assert.equal(row(unknown,skipped.focus).status,"unknown");
  assert.notEqual(unknown.focus,skipped.focus);
  assert.equal(wire.mock.callCount(),4);
});

const workwear="I make affordable, ready-to-wear clothes for young women who struggle to find stylish workwear that fits properly. I currently sell through Instagram and deliver across Lagos.";
test("A compound workwear reply can supply seven grounded fields even if the assessor misses them",async t=>{
  const {ask,wire}=offline(t);
  const before=initialMemory();
  const live=await ask(before,workwear,[],{questions:[{field:"competitors",question:"Who do they buy from instead?"}]});
  const review=reviewAvaEvidence(before,{...answer(before,workwear),reviewRequired:true});
  assert.deepEqual(review.coverage,live.coverage);
  assert.equal(wire.mock.callCount(),1);
  for(const [field,quote] of Object.entries({
    brand:"I make affordable, ready-to-wear clothes",offer:"affordable, ready-to-wear clothes",price:"affordable",audience:"young women",
    need:"struggle to find stylish workwear that fits properly",launch:"Lagos",channels:"Instagram",
  })) {
    assert.deepEqual(row(live,field).evidence,[{turn:1,quote}]);
    assert.equal(row(live,field).status,"confirmed");
  }
  assert.equal(row(live,"difference").status,"missing");
  assert.equal(live.focus,"difference");
  assert.equal(live.question,"What would make young women choose you?");
  assert.equal(live.turns[0].answer,workwear);
  assert.equal(verifiedMarket(live)?.place,"Lagos");
  const closed=finalizeReviewedAva(review,[]);
  assert.equal(closed.dna?.facts.length,7);
  assert.equal(closed.dna?.approved,false);
});

test("Two precise buying spans can be recovered from one sentence without filling a missing sibling or a negative",()=>{
  const m={...initialMemory(),focus:"price",question:groupQuestions.price};
  const good=reviewAvaEvidence(m,answer(m,"Mid-range, mostly through our website."));
  assert.equal(row(good,"price").evidence[0].quote,"Mid-range");
  assert.equal(row(good,"channels").evidence[0].quote,"our website");
  const full="Mid-range, mostly through our website.";
  const repeated=reviewAvaEvidence(m,answer(m,full),[fact("price",full,"confirmed","price"),fact("channels",full,"confirmed","channels")]);
  assert.deepEqual(repeated.coverage,good.coverage);
  for(const text of ["We sell on weekends.","Not mid-range, mostly through our website.","Mid-range or premium, through our website.",
      "Mid-range, through our website. Keep this private.","We might sell through WhatsApp.","We sell on Instagram for support only."]) {
    const held=reviewAvaEvidence(m,answer(m,text));
    assert.ok(!held.coverage.some(r=>["price","channels"].includes(r.field)&&r.evidence.length),text);
  }
});

test("A missed essential can return once after a detour, without disclosing unverified words or reopening a refusal",()=>{
  for(const text of ["Clients I deliver to.","I prefer not to share.","I don’t know yet."]) {
    const m=initialMemory();
    m.turns.push({id:1,focus:"audience",question:"Who buys from you?",mode:"voice",answer:text,reviewRequired:true,assessment:[]});
    m.focus="offer";
    m.question="What can people buy?";
    const next=reviewAvaEvidence(m,answer(m,"We make bread."),[fact("offer","bread")]);
    if (text.startsWith("Clients")) {
      assert.equal(next.focus,"audience");
      assert.notEqual(withoutExample(next.question),m.turns[0].question);
      assert.doesNotMatch(next.question,/deliver|clients/i);
      const passed=reviewAvaEvidence(next,answer(next,"Skip."));
      const final=reviewAvaEvidence(passed,answer(passed,"We bake once a day."));
      assert.notEqual(final.focus,"audience");
      assert.notEqual(paceInterview(final,43_000).focus,"audience");
    } else assert.notEqual(next.focus,"audience");
  }
});

test("Thirteen OpenAI-shaped answers retain ten ordinary values and three typed spans under one receipt each",async t=>{
  const {ask,wire}=offline(t);
  const script=[
    fact("brand","Dawnfold is a small coffee roaster."),
    fact("offer","Whole beans and drip bags."),
    fact("audience","Night nurses."),
    fact("need","The café shuts before their shift starts."),
    fact("difference","Each bag hangs over the rim of an ordinary cup."),
    fact("origin","I started when I worked nights at a hotel."),
    fact("vision","I hope to supply every hospital on our route.","planned"),
    fact("values","Clear instructions on every pack."),
    fact("personality","Helpful and straightforward."),
    fact("feeling","Ready for a long night."),
    fact("launch","We sell in Abuja.","confirmed","place","Abuja"),
    fact("price","Mid-range.","confirmed","price","Mid-range"),
    fact("channels","We take orders through our website.","confirmed","channels","our website"),
  ];
  let m=initialMemory();
  for (const update of script) {
    m=await ask(m,update.quote,[update]);
    assert.equal(row(m,update.field).status,update.status,update.field);
    assert.equal(m.turns.at(-1)?.answer,update.quote);
    assert.ok(!m.turns.at(-1)?.reviewRequired);
  }
  assert.equal(wire.mock.callCount(),13);
  assert.equal(m.usage.length,13);
  assert.equal(m.turns.filter(t=>t.assessment.length>0).length,13);
  const checked=finalizeReviewedAva(m,[]);
  assert.equal(checked.dna?.facts.length,12);
  assert.equal(checked.dna?.plans[0]?.field,"vision");
});

test("Ava can clarify the last answer once in plain words, including in the final minute",async t=>{
  const {ask}=offline(t);
  const m={...initialMemory(),focus:"audience",question:"Who do you picture buying from you?"};
  const text="People who work long shifts.";
  const updates=[fact("audience",text,"partial")];
  const clarification="Which shift workers do you picture first?";
  const questions=[{field:"price",question:"What would that cost?"}];
  const next=await ask(m,text,updates,{clarification,questions});
  assert.equal(next.focus,"audience");
  assert.equal(next.question,clarification);
  assert.equal(paceInterview(next,43_000).question,clarification);
  const reply=await ask(next,"I don't know yet.",[],{clarification,questions});
  assert.equal(row(reply,"audience").status,"unknown");
  assert.notEqual(reply.focus,"audience");
  const twice=await ask(next,text,updates,{clarification:"Which shift is most common?"});
  assert.notEqual(twice.focus,"audience");
  for(const bad of ["Who exactly?",m.question,"Who is your target demographic?","How much does it cost?",
    "Who buys it and what do they pay?","What is your home address?"]){
    const result=await ask(m,text,updates,{clarification:bad,questions});
    assert.notEqual(result.focus,"audience",bad);
    assert.notEqual(result.question,bad);
  }
});
