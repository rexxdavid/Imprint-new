import {before} from "node:test";
import {mockProviderSettings} from "./provider-fixture";
before(()=>mockProviderSettings("openrouter"));
import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {AVA_MODEL,initialMemory,supervise,type AvaMemory} from "../src/lib/ava-supervisor";

const item=(field:string,quote:string,intent="other",value="",status="confirmed")=>({field,quote,intent,value,status});
function replay(t:TestContext,mode:"write"|"voice"="write"){
  const env=process.env;
  process.env={...env,IMPRINT_AVA_QA:"1",IMPRINT_ENABLE_CLIENT_AI:"1",IMPRINT_SEMANTIC_PROVIDER_CLEARED:"1",
    IMPRINT_REALTIME_SEMANTIC:"1",IMPRINT_OPENROUTER_MODELS:AVA_MODEL,IMPRINT_OPENROUTER_RETENTION:"approved_safety_retention",
    IMPRINT_OPENROUTER_API_KEY:"fixture-only"};
  t.after(()=>{process.env=env});
  let updates:unknown[]=[];
  t.mock.method(globalThis,"fetch",async()=>Response.json({provider:"OpenAI",model:AVA_MODEL,
    usage:{prompt_tokens:10,completion_tokens:8,cost:0},choices:[{finish_reason:"stop",message:{content:JSON.stringify({updates,questions:[],strategy:[]})}}]}));
  return (answer:string,fields:unknown[],m:AvaMemory=initialMemory())=>{
    updates=fields;
    return supervise({...m,focus:"offer",done:false,dna:null},answer,mode,true,undefined,false,false,false,true);
  };
}
const fact=(m:AvaMemory,f:string)=>m.coverage.find(r=>r.field===f)!;
for(const mode of ["write","voice"] as const)test("Ìlérí • valid siblings survive a fabricated city in "+mode,async t=>{
  const ask=replay(t,mode);
  const offer="We make body oils and shea-baobab balms";
  const audience="women with dry skin";
  const m=await ask(offer+" for "+audience+".",[item("offer",offer),item("launch","PROVIDER_ONLY","place","PROVIDER_ONLY"),item("audience",audience)]);
  assert.deepEqual(fact(m,"offer").evidence,[{turn:1,quote:offer}]);
  assert.deepEqual(fact(m,"audience").evidence,[{turn:1,quote:audience}]);
  assert.equal(fact(m,"launch").status,"missing");
  assert.equal(m.usage.length,1);
  assert.equal(m.usage[0].validation?.reason,"quote_not_in_latest_answer");
  assert.doesNotMatch(JSON.stringify(m),/PROVIDER_ONLY/);
});
test("Ìlérí • align punctuation, spaces and accents to the original transcript",async t=>{
  const ask=replay(t);
  const answer="Ìlérí makes  body oils, and shea-baobab balms. We charge ₦18,000–₦28,000.";
  const m=await ask(answer,[item("offer","Ileri makes body oils and shea baobab balms"),
    item("price","We charge ₦18,000-₦28,000","price","₦18,000-₦28,000")]);
  assert.equal(fact(m,"offer").evidence[0].quote,answer.split(".")[0]);
  assert.equal(fact(m,"price").evidence[0].quote,"₦18,000–₦28,000");
  assert.equal(m.turns[0].extractions?.[0].quote,"We charge ₦18,000–₦28,000");
});
test("No decimal, currency, negation, ambiguous span or malformed sibling can corrupt an offer",async t=>{
  const ask=replay(t);
  const m=await ask("We sell oils. Not for children. €12,50. Paris or Paris.",[
    item("price","€12.50","price","€12.50"),item("launch","Paris","place","Paris"),
    item("audience","children"),null,item("offer","We sell oils"),item("roots","bogus","culture","bogus")]);
  assert.equal(fact(m,"offer").status,"confirmed");
  for(const field of ["price","launch","audience","roots"])assert.equal(fact(m,field).status,"missing",field);
  assert.equal(m.usage[0].rejectedFields?.length,5);
});
test("A bad sibling never resurrects a superseded offer",async t=>{
  const ask=replay(t);
  const m=await ask("We make soap.",[item("offer","We make soap")]);
  const corrected=await ask("Actually, we make balms.",[item("offer","we make balms","other","","corrected"),item("launch","invented")],m);
  assert.deepEqual(fact(corrected,"offer").evidence,[{turn:2,quote:"we make balms"}]);
  assert.equal(corrected.turns[0].answer,"We make soap.");
});
