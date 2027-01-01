import {before} from "node:test";
import {mockProviderSettings} from "./provider-fixture";
before(()=>mockProviderSettings("openrouter"));
import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {AVA_MODEL,AvaSupervisorError,confirmSpellings,initialMemory,spellingReview,supervise,type AvaMemory} from "../src/lib/ava-supervisor";
import {currentCulture,verifiedMarket} from "../src/lib/ava-extraction";
import {namingInputs} from "../src/lib/naming-state";
import {suggestNamingField} from "../src/lib/naming-fill";
import {createResearch} from "../src/lib/naming-engine/research";
import {pricePositions} from "../src/lib/price-position";
import {briefReadiness} from "../src/lib/ava-report";

function fixtures(t:TestContext){
  const orig=process.env;const fetch=globalThis.fetch;
  t.after(()=>{process.env=orig;globalThis.fetch=fetch;});
  process.env={...orig,IMPRINT_AVA_QA:"1",IMPRINT_ENABLE_CLIENT_AI:"1",IMPRINT_SEMANTIC_PROVIDER_CLEARED:"1",
    IMPRINT_REALTIME_SEMANTIC:"1",IMPRINT_OPENROUTER_MODELS:AVA_MODEL,IMPRINT_OPENROUTER_RETENTION:"approved_safety_retention",
    IMPRINT_OPENROUTER_API_KEY:"fictional-gateway"};
  const bodies:Record<string,any>[]=[];
  let reply:unknown;
  globalThis.fetch=async(_,init)=>{
    bodies.push(JSON.parse(String(init?.body)));
    return Response.json({model:AVA_MODEL,provider:"OpenAI",usage:{prompt_tokens:10,completion_tokens:20,cost:0.001},
      choices:[{finish_reason:"stop",message:{content:JSON.stringify(reply)}}]});
  };
  const ask=(answer:string,updates:unknown[],old?:AvaMemory,voice=false)=>{
    reply={updates,questions:[],clarification:"",strategy:[]};
    const m={...(old??initialMemory(undefined,undefined,true)),done:false,focus:"launch",question:"What are we planning?",dna:null};
    return supervise(m,answer,voice?"voice":"write",true,undefined,false,false,false,true);
  };
  return {ask,bodies};
}
const slot=(field:string,intent:string,value:string,quote=value,status="confirmed")=>({field,intent,value,quote,status});
const market=(m:AvaMemory)=>{
  const n=namingInputs(m);
  return suggestNamingField("market",{...n,...n.fill,include:n.fields.map((_,i)=>i)});
};
test("Ava requests strict fields once and preserves a customer quote separately from the selected span",async t=>{
  const {ask,bodies}=fixtures(t);
  const line="The first ten jars have Kyiv pencilled in for collection.";
  const m=await ask(line,[slot("launch","place","Kyiv",line)]);
  assert.equal(bodies.length,1);
  const format=bodies[0].response_format;
  assert.equal(format.type,"json_schema");
  assert.equal(format.json_schema.strict,true);
  const items=format.json_schema.schema.properties.updates.items;
  assert.equal(items.additionalProperties,false);
  assert.deepEqual(items.required,["field","status","quote","intent","value"]);
  assert.ok(items.properties.intent.enum.includes("online_only"));
  assert.equal(m.turns[0].answer,line);
  assert.equal(m.turns[0].extractions?.[0].quote,line);
  assert.equal(m.turns[0].extractions?.[0].value,"Kyiv");
  assert.equal(m.turns[0].extractions?.[0].turn,1);
  assert.equal(market(m),"Kyiv");
  assert.ok(verifiedMarket(m));
  assert.ok(!briefReadiness(m).gaps.includes("launch"));
  assert.equal(suggestNamingField("market",{...namingInputs(m),...namingInputs(m).fill,include:[]}),"");
});
test("Online-only intent requires exclusivity and keeps the original customer words",async t=>{
  const {ask}=fixtures(t);
  const line="Everything happens entirely on the web.";
  const yes=await ask(line,[slot("launch","online_only","entirely on the web",line)]);
  assert.equal(verifiedMarket(yes)?.value,"entirely on the web");
  assert.equal(market(yes),"Online only");
  for(const text of ["We sell on our website.","We are mostly online.","We are not online only."]){
    const m=await ask(text,[slot("launch","online_only",text,text)]);
    assert.equal(market(m),"");
  }
});
test("Rejecting invented, crossed, partial-word and mismatched spans occurs before committing any fact",async t=>{
  const {ask}=fixtures(t);
  const q="An event at Yorktown. A kiosk in Mérida.";
  const aligned=await ask(q,[slot("launch","place","Merida",q)]);
  assert.equal(aligned.turns[0].extractions?.[0].value,"Mérida");
  for(const item of [slot("launch","place","York",q),slot("launch","place","Mérida","Yorktown"),
    slot("price","place","Mérida",q),
    {...slot("launch","place","Mérida",q),value:null},slot("launch","other","Mérida",q)]){
    const state=await ask(q,[item]);
    assert.equal(!!state.turns[0].extractions?.some((row:{value?:string})=>row.value==="York"),false);
  }
});
test("A selective quote cannot turn a childhood home, a negative or a possibility into a launch",async t=>{
  const {ask}=fixtures(t);
  for(const input of ["I grew up in Ibadan.","We might be in Ibadan.","Not Ibadan.","Ibadan or Accra?",
    "Our suppliers are in Ibadan.","My school is in Ibadan."]){
    const m=await ask(input,[slot("launch","place","Ibadan")]);
    assert.equal(market(m),"",input);
  }
  const line="I grew up in Ibadan but our first collection is earmarked for Accra.";
  const m=await ask(line,[slot("launch","place","Accra",line)]);
  assert.equal(market(m),"Accra");
  const corrupted=structuredClone(m);
  corrupted.turns[0].answer="I grew up in Accra.";
  assert.equal(verifiedMarket(corrupted),undefined);
  assert.equal(market(corrupted),"");
});
test("Corrected and withdrawn fields supersede prior answers and preserve independent siblings",async t=>{
  const {ask}=fixtures(t);
  const m=await ask("Accra. Premium. Instagram.",[slot("launch","place","Accra"),slot("price","price","Premium"),slot("channels","channels","Instagram")]);
  const q="For the record it’s Lomé, not Accra. €12,50 via Signal.";
  const fixed=await ask(q,[slot("launch","place","Lomé",q,"corrected"),slot("price","price","€12,50",q,"corrected"),
    slot("channels","channels","Signal",q,"corrected")],m);
  assert.equal(market(fixed),"Lomé");
  const text=namingInputs(fixed).evidence.join(" ");
  assert.match(text,/€12,50/);assert.match(text,/Signal/);assert.doesNotMatch(text,/Instagram|Accra|Premium/);
  const missing=await ask("I haven’t decided.",[slot("price","uncertain","","I haven’t decided.","unknown"),
    slot("launch","uncertain","","I haven’t decided.","corrected")],fixed);
  assert.equal(market(missing),"");
  assert.doesNotMatch(namingInputs(missing).evidence.join(" "),/12,50|Lomé/);
  assert.match(namingInputs(missing).evidence.join(" "),/Signal/);
});
test("Unambiguous qualitative pricing survives without a number or currency",async t=>{
  const {ask}=fixtures(t);
  for(const price of pricePositions){
    const m=await ask(price,[slot("price","price",price)]);
    const selected=namingInputs(m).suggested.price;
    assert.equal(selected,price);
    const research=createResearch();
    const study=await research.market({market:"Accra",subcategory:"Shoes",job:"Walk comfortably",price:selected});
    assert.ok(study.queries.some(q=>q.query.includes(price)));
    assert.ok(study.queries.every(q=>!/[\d\p{Sc}]/u.test(q.query)));
    assert.equal(research.usage.searches,0);
  }
  for(const price of ["undecided","skip","not sure"]){
    const m=await ask(price,[slot("price","price",price)]);
    assert.equal(namingInputs(m).suggested.price,"");
  }
});
test("A cultural choice is grounded in an explicit source, corrected separately and removable",async t=>{
  const {ask}=fixtures(t);
  const q="Have its name echo Wolof, if you can.";
  const m=await ask(q,[slot("roots","culture","Wolof",q)]);
  assert.equal(currentCulture(m),"Wolof");
  assert.equal(namingInputs(m).language,"Wolof");
  const line="On second thoughts, use Khasi.";
  const changed=await ask(line,[slot("roots","culture","Khasi",line,"corrected")],m);
  assert.equal(currentCulture(changed),"Khasi");
  const altered=structuredClone(changed);
  altered.turns[1].answer="No naming preference.";
  assert.equal(currentCulture(altered),"");
  const withdrawn=await ask("No preference.",[slot("roots","uncertain","","No preference.","declined")],changed);
  assert.equal(currentCulture(withdrawn),"");
  assert.equal(namingInputs(withdrawn).language,"");
  const background=await ask("My family speaks Wolof.",[slot("roots","culture","Wolof")]);
  assert.equal(currentCulture(background),"");
});
test("A spoken cultural label depends on resolving the original spelling prompt",async t=>{
  const {ask}=fixtures(t);
  const q="Could the sound of the name carry some Wolof influence?";
  const m=await ask(q,[slot("roots","culture","Wolof",q)],undefined,true);
  assert.equal(currentCulture(m),"");
  m.spellings=spellingReview(m);
  assert.equal(m.spellings[0]?.heard,"Wolof");
  m.spellings=confirmSpellings(m,["Wolof"]);
  assert.equal(currentCulture(m),"Wolof");
});

test("Withdrawing a location wins even when the answer ends in a navigation request",async t=>{
  const {ask}=fixtures(t);
  const old=await ask("Boston",[slot("launch","place","Boston")]);
  const phrase="I’m not comfortable sharing our location. Let's move on.";
  const m=await ask(phrase,[slot("launch","uncertain","",phrase,"declined")],old);
  const row=m.coverage.find(r=>r.field==="launch");
  assert.equal(row?.status,"declined");
  assert.deepEqual(row?.evidence,[]);
  assert.equal(market(m),"");
  assert.doesNotMatch(namingInputs(m).evidence.join(" "),/Boston/);
});

test("A tentative city stays open for clarification without donating a market",async t=>{
  const {ask}=fixtures(t);
  const m=await ask("I think Puebla.",[slot("launch","uncertain","","I think Puebla.","partial")]);
  assert.equal(m.coverage.find(r=>r.field==="launch")?.status,"partial");
  assert.equal(market(m),"");
  const line="Actually, I meant Ciudad de México, not Puebla.";
  const fixed=await ask(line,[slot("launch","place","Ciudad de México",line,"corrected")],m);
  assert.equal(market(fixed),"Ciudad de México");
});

test("Even verbatim suggestions cannot promote partial places, future sites, supplier costs or support channels",async t=>{
  const {ask}=fixtures(t);
  for(const [field,value,answer] of [
    ["launch","Delhi","We decided to start in New Delhi."],
    ["launch","Pune","The Pune branch is planned for a later phase."],
    ["price","GBP 3.40","We pay the bakery GBP 3.40 per item, but we haven't set our retail price."],
    ["channels","Instagram","Please don't include Instagram as a sales channel."],
    ["channels","WhatsApp","We use WhatsApp for customer support only."],
  ]){
    const m=await ask(answer,[slot(field,field==="launch"?"place":field,value,answer)]);
    assert.ok(!namingInputs(m).fields.includes(field),answer);
    assert.ok(!m.turns.at(-1)?.extractions?.some(item=>item.value===value),answer);
  }
});
