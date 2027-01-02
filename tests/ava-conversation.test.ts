import {strict as assert} from "node:assert";
import {before,test,type TestContext} from "node:test";
import {AVA_MODEL,initialMemory,spokenChoices,supervise,type AvaMemory,type AvaMode} from "../src/lib/ava-supervisor";
import {sampleText} from "../src/lib/ava-examples";
import {resetLocalDbForTests} from "../src/lib/db";
import {mockProviderSettings} from "./provider-fixture";

before(async()=>{
  await resetLocalDbForTests();
  for(const key of ["OPENAI_API_KEY","IMPRINT_AVA_CLIENT_KEY","OPENROUTER_API_KEY","FIRECRAWL_API_KEY","IMPRINT_LLM_API_KEY","IMPRINT_GEMINI_API_KEY"])
    delete process.env[key];
  Object.assign(process.env,{
    IMPRINT_AVA_QA:"1", IMPRINT_ENABLE_CLIENT_AI:"1", IMPRINT_SEMANTIC_PROVIDER_CLEARED:"1",
    IMPRINT_REALTIME_SEMANTIC:"1", IMPRINT_OPENROUTER_MODELS:AVA_MODEL,
    IMPRINT_OPENROUTER_RETENTION:"approved_safety_retention", IMPRINT_OPENROUTER_API_KEY:"fictional-test-key",
  });
  await mockProviderSettings("openrouter");
});

const fact=(field:string,quote:string,status="confirmed")=>({field,quote,status});
const ask=(field:string,question:string)=>({field,question});
function interview(t:TestContext) {
  const requests:string[]=[];
  let response:unknown;
  t.mock.method(globalThis,"fetch",async(url:string,init:RequestInit)=>{
    assert.equal(url,"https://openrouter.ai/api/v1/chat/completions");
    assert.ok(response,"no speculative or duplicate assessments");
    requests.push(JSON.parse(String(init.body)).messages[1].content);
    const content=JSON.stringify(response);
    response=undefined;
    return Response.json({model:AVA_MODEL,provider:"OpenAI",usage:{prompt_tokens:123,completion_tokens:52,cost:0.001},
      choices:[{finish_reason:"stop",message:{content}}]});
  });
  const run=(m:AvaMemory,mode:AvaMode,answer:string,updates?:ReturnType<typeof fact>[],questions:ReturnType<typeof ask>[]=[],
    finish=false)=>{
    response=updates && {updates,questions,clarification:"",strategy:[]};
    return supervise(m,answer,mode,finish,undefined,false,false,false,true);
  };
  return {requests,run};
}

for (const mode of ["voice","write"] as const) {
  test("Ìlérí uses the founder's own words and keeps a freely volunteered answer in "+mode,async t=>{
    const {requests,run}=interview(t);
    const brand="Ìlérí is a body care brand.";
    const offer="body oil and shea–baobab balm";
    const reply=brand+" We make "+offer+".";
    const next=await run(initialMemory(),mode,reply,[fact("brand",brand),fact("offer",offer)],[
      ask("audience","Who do you want to reach?"),
      ask("audience","Which target demographic would your body oil appeal to?"),
      ask("audience","Who did you make the body oil and balm for?"),
    ]);
    assert.equal(next.question,"Who did you make the body oil and balm for?");
    assert.equal(sampleText(next.question),"");
    assert.deepEqual(spokenChoices(next),[]);
    assert.equal(next.turns[0].answer,reply);
    assert.deepEqual(next.coverage.find(r=>r.field==="offer")?.evidence,[{turn:1,quote:offer}]);
    const second="We wrap each bottle in raw linen.";
    const detour=await run(next,mode==="voice"?"write":"voice",second,[fact("difference","raw linen")],[
      ask("offer","What do you sell?"),
      ask("audience","Who is this for?"),
      ask("need","What should feel easier about daily care?"),
    ]);
    assert.equal(detour.focus,"need");
    assert.equal(detour.coverage.find(r=>r.field==="audience")?.status,"missing");
    assert.deepEqual(detour.coverage.find(r=>r.field==="difference")?.evidence,[{turn:2,quote:"raw linen"}]);
    assert.equal(requests.length,2);
  });

  test("Dawnfold follows a correction across modes and keeps withdrawn context local in "+mode,async t=>{
    const {requests,run}=interview(t);
    const brand="Dawnfold is a coffee business.";
    const first=await run(initialMemory(),mode,brand+" We sell coffee pods.",[fact("brand",brand),fact("offer","coffee pods")],[
      ask("audience","How would you monetise your marketing persona?"),
    ]);
    assert.equal(first.question,"Who did you have in mind for coffee pods?");
    const correction="Actually, I meant coffee drip bags. We make them for night nurses.";
    const next=await run(first,mode==="voice"?"write":"voice",correction,
      [fact("offer","coffee drip bags","corrected"),fact("audience","night nurses")],[
        ask("need","What makes coffee pods hard to use?"),
        ask("need","Who is this for?"),
        ask("need","When do night nurses struggle to make coffee?"),
      ]);
    assert.equal(next.question,"When do night nurses struggle to make coffee?");
    assert.deepEqual(next.coverage.find(r=>r.field==="offer")?.evidence,[{turn:2,quote:"coffee drip bags"}]);
    const privateTurn=await run(next,mode,"Keep my customers private.");
    assert.equal(privateTurn.coverage.find(r=>r.field==="audience")?.status,"declined");
    assert.doesNotMatch(privateTurn.question,/nurses|pods/i);
    assert.equal(requests.length,2);
    const final=await run(privateTurn,mode,"Orders are by text.",[fact("channels","by text")],[
      ask("need","When do night nurses take a break?"),ask("audience","Who buys your coffee?"),
    ]);
    assert.doesNotMatch(final.question,/nurses|pods|who buys/i);
    assert.doesNotMatch(requests[2],/nurses|pods|Keep my customers private/i);
    assert.match(requests[2],/coffee drip bags/);
    assert.equal(final.turns[1].answer,correction);
    assert.equal(requests.length,3);
  });
}

test("Ava asks about a conflicting answer once and never treats an audio echo as evidence",async t=>{
  const {run,requests}=interview(t);
  const first=await run(initialMemory(),"write","We make coffee bags for commuters.",
    [fact("offer","coffee bags"),fact("audience","commuters")],[ask("need","What do commuters find hard about making coffee?")]);
  const echoed=await run(first,"voice",first.question);
  assert.ok(echoed.turns.at(-1)?.reviewRequired);
  assert.deepEqual(echoed.coverage,first.coverage);
  assert.equal(requests.length,1);
  const clash=await run(first,"voice","It's for office teams.",[fact("audience","office teams","contradiction")],
    [ask("price","How much does it cost?"),ask("audience","Who should I keep in mind first?")]);
  assert.equal(clash.focus,"audience");
  assert.match(clash.question,/Who should I keep in mind first/);
  const refusal=await run(clash,"write","I’d rather not say.",[],[ask("audience","Who is it for?")]);
  assert.equal(refusal.coverage.find(r=>r.field==="audience")?.status,"declined");
  assert.notEqual(refusal.focus,"audience");
  assert.equal(requests.length,3);
});
