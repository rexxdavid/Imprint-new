import test from "node:test";
import assert from "node:assert/strict";
import {initialMemory,topUpQuestions,validateTopUp,type AvaMemory} from "../src/lib/ava-supervisor";
import {briefReadiness,reportText} from "../src/lib/ava-report";
import {refinedBrief} from "../src/lib/ava-refinement";
import {fromReport} from "../src/lib/naming-engine/brief";
import {fresh,namingInputs,project} from "../src/lib/naming-state";
import {suggestNamingField} from "../src/lib/naming-fill";
import {buildSharedIdentityContext} from "../src/lib/identity-engine/context";
import {add,fixture} from "./naming-fixtures";

function closed(){
  const memory:AvaMemory={...initialMemory(),done:true,question:"",focus:"",startingFromScratch:true};
  add(memory,"brand","confirmed","We roast coffee for shift workers.");
  add(memory,"audience","confirmed","People working overnight.");
  add(memory,"origin","confirmed","My grandparents grew up in Lagos.");
  add(memory,"reach","planned","We will eventually serve London.");
  return memory;
}
const context=(memory:AvaMemory)=>buildSharedIdentityContext({session_id:"optional",memory}).context;
const report=(memory:AvaMemory)=>reportText({memory,receipts:[],spoken:{},attempts:0,voice_attempts:0,updated_at:"",approval:"",audit:[]});
const fill=(memory:AvaMemory,keep=true)=>{
  const inputs=namingInputs(memory);
  return suggestNamingField("market",{...inputs,include:inputs.fields.flatMap((f,i)=>keep||f!=="launch"?[i]:[])});
};

test("a launch note stays optional until selected, retains its source and never becomes an inferred culture",()=>{
  for(const answer of ["Lagos","Port Harcourt","Abuja","Online only","São Paulo","東京","Accra","N'Djamena","İzmir","القاهرة","The Hague","Łódź","津","Nice","’s-Hertogenbosch"]) {
    const m=closed();
    add(m,"values","confirmed","We treat workers fairly.");
    const before=structuredClone(m);
    const answers=[{field:"launch",answer},{field:"price",answer:"Premium"},{field:"channels",answer:"WhatsApp"}];
    const questions=topUpQuestions(m);
    assert.ok(questions.length<=7);
    assert.deepEqual(questions.slice(0,3).map(q=>q.field),["price","channels","launch"]);
    assert.equal(validateTopUp(m,[answers[0],answers[0]]),undefined);
    m.topUp=validateTopUp(m,answers);
    assert.equal(m.topUp?.length,3);
    const saved=JSON.parse(JSON.stringify(m)) as AvaMemory;
    assert.deepEqual(saved.turns,before.turns);
    assert.deepEqual(saved.coverage,before.coverage);
    assert.deepEqual(briefReadiness(saved),briefReadiness(before));
    const remaining=topUpQuestions(saved).map(q=>q.field);
    assert.ok(remaining.includes("offer"));
    assert.ok(!remaining.some(field=>["launch","price","channels"].includes(field)));
    assert.match(report(saved),/Where it starts  ·  Founder note for review/);
    const n=namingInputs(saved);
    assert.equal(n.suggested.market,"");
    assert.equal(n.language,"");
    assert.equal(n.unanswered,undefined);
    assert.equal(fill(saved),answer);
    assert.equal(fill(saved,false),"");
    const brief=fromReport({memory:saved},{...fixture().choices,include:n.refs,market:fill(saved),price:"Premium",
      supplement:{audience:"",character:"",channels:""}},1);
    assert.equal(brief.publicScope.market,answer);
    assert.deepEqual(brief.soft.filter(s=>s.field==="launch").map(s=>[s.kind,s.quote,s.note]),[["Note",answer,1]]);
    assert.ok(!brief.hard.some(s=>s.field==="launch"));
    assert.deepEqual(context(saved).launch,{value:answer,provenance:"supplied",evidence:["Founder note 1"]});
  }
});

test("short direct launch answers work independently of closing review, even outside the original city list",()=>{
  for(const answer of ["Lagos","Online only","東京","津","São Paulo","St. John's"]){
    const m=closed();
    add(m,"launch","confirmed",answer);
    assert.equal(topUpQuestions(m).some(q=>q.field==="launch"),false);
    assert.equal(context(m).launch?.value,answer);
    assert.equal(namingInputs(m).suggested.market,answer.replace(".",""));
    assert.equal(fill(m),answer.replace(".",""));
    assert.equal(fill(m,false),"");
  }
});

test("no location comes from the origin story, expansion market, vague answers or a private or declined note",()=>{
  for(const answer of ["","Not answered","Not sure","Skip","I don't know","Maybe Accra","Not Lagos","I meant Lagos or Ilorin",
    "Bold","Premium","Instagram","The first day will be busy in June.","Mainly online.","Our suppliers are in Palermo.","My school is in Osaka.","I’m just visiting Cairo.","Accra, not anymore.",
    "Confidential, Lagos","Confidential","No city yet","No launch location yet","We do not operate in Lagos","Lagos later","Lagos or Abuja","Go to London",
    "Prefer not to say","Lagos, keep this private","ada at lagosbrand dot studio","testing@example.org","An email?","n/a"]){
    const m=closed();
    if(answer)m.topUp=[{field:"launch",question:"Where do you start?",answer}];
    const n=namingInputs(m);
    assert.ok(project(fresh(),n,false,1).unanswered?.includes("launch"),answer);
    assert.equal(n.suggested.market,"");
    assert.equal(fill(m),"");
    assert.equal(context(m).launch,undefined);
    assert.ok(context(m).missing_information.some(x=>x.field==="launch"&&x.reason==="not_answered"&&!x.blocking));
    assert.match(report(m),/Where it starts  ·  Not answered/);
  }
  const m=closed();
  add(m,"launch","declined","I prefer not to say.");
  assert.equal(validateTopUp(m,[{field:"launch",answer:"Abuja"}]),undefined);
  m.topUp=[{field:"launch",answer:"Abuja",question:"Where?"}];
  assert.equal(context(m).launch,undefined);
});

test("a saved place takes precedence over a partial clue without rewriting the interview",()=>{
  const m=closed();
  add(m,"launch","partial","Near the coast.");
  m.topUp=validateTopUp(m,[{field:"launch",answer:"Dakar"}]);
  assert.equal(fill(m),"Dakar");
  assert.equal(context(m).launch?.value,"Dakar");
  assert.equal(m.turns.at(-1)?.answer,"Near the coast.");
});

test("single-word character, pricing and channel notes remain selectable in their own fields",()=>{
  const values={personality:["Warm","Bold","Calm","Playful","溫暖"],feeling:["Trust","Joy"],values:["Honesty","Respect"],
    price:["Premium","Budget","Mid-range"],channels:["Instagram","WhatsApp","Website","Retail"]};
  for(const [field,samples] of Object.entries(values))for(const answer of samples){
    const m=closed();
    for(const row of m.coverage)if(row.status==="missing"&&row.field!==field)row.status="not_applicable";
    m.topUp=validateTopUp(m,[{field,answer}]);
    assert.equal(m.topUp?.length,1);
    const n=namingInputs(m);
    const i=n.fields.indexOf(field);
    assert.ok(i>=0,answer);
    const key=field==="price"||field==="channels"?field:"character";
    assert.equal(suggestNamingField(key,{...n,include:[i]}),answer);
    assert.equal(suggestNamingField(key,{...n,include:[]}),"");
    assert.ok(refinedBrief(m)?.sections.some(s=>s.sources.some(x=>x.kind==="Note"&&x.field===field&&x.quote===answer)));
    const c=context(m);
    assert.equal(key==="character"?c.character_notes?.[field as keyof NonNullable<typeof c.character_notes>]?.value:c.buying?.[key]?.value,answer);
  }
});

test("Online only can answer two separate questions without filling either automatically",()=>{
  for(const [first,second] of [["channels","launch"],["launch","channels"]]){
    const m=closed();
    add(m,first,"confirmed","Online only");
    assert.ok(namingInputs(m).unanswered?.includes(second as "channels"|"launch"));
    m.topUp=validateTopUp(m,[{field:second,answer:"Online only"}]);
    const c=context(m);
    assert.equal(c.launch?.value,"Online only");
    assert.equal(c.buying?.channels?.value,"Online only");
    assert.notDeepEqual(c.launch?.evidence,c.buying?.channels?.evidence);
  }
});

test("an explicit city can repeat earlier words, including the same unconfirmed clue",()=>{
  for(const field of ["founder","offer","audience","channels","launch"]){
    const m=closed();
    add(m,field,field==="launch"?"partial":"confirmed","Lagos");
    m.topUp=validateTopUp(m,[{field:"launch",answer:"Lagos"}]);
    assert.equal(fill(m),"Lagos",field);
    assert.deepEqual(context(m).launch?.evidence,["Founder note 1"],field);
    assert.equal(namingInputs(m).fields.filter(key=>key==="launch").length,1);
  }
});

test("a short excerpt cannot override the privacy of its source or turn home details into a search term",()=>{
  const m=closed();
  add(m,"launch","confirmed","Confidential, Lagos");
  m.coverage.find(c=>c.field==="launch")!.evidence[0].quote="Lagos";
  assert.equal(context(m).launch,undefined);
  const home=closed();
  add(home,"launch","confirmed","My home in London");
  assert.equal(fill(home),"");
  assert.equal(namingInputs(home).suggested.market,"");
});

test("clear first locations stay separate from expansion plans and storefront status",()=>{
  for(const [answer,market] of [
    ["Lagos first, then Abuja later","Lagos"],["Online only, no storefront","Online only"],
    ["Ilorin, then Lagos later","Ilorin"],["Lagos first, not Abuja","Lagos"],["Lagos, no other cities","Lagos"],
    ["No city, online only","online only"],["We start in Nairobi now and expand later","Nairobi"],
    ["First in Lagos","Lagos"],["Lagos/Abuja",""],
  ]){
    const m=closed();
    m.topUp=validateTopUp(m,[{field:"launch",answer}]);
    assert.equal(fill(m),market);
    assert.equal(context(m).launch?.value,answer);
  }
});

test("public markets isolate the city without rewriting contractions or selecting notes by default",()=>{
  for(const [answer,expected] of [
    ["We're launching in Accra","Accra"],["We’re launching in Accra.","Accra"],["We are launching in Accra","Accra"],
    ["I’m opening in São Paulo","São Paulo"],["I'm starting in 東京","東京"],["We’ll launch in N’Djamena","N’Djamena"],
    ["We'll be launching in Québec City","Québec City"],["We're launching online only","online only"],
  ])for(const direct of [false,true]){
    const m=closed();
    if(direct)add(m,"launch","confirmed",answer);
    else m.topUp=validateTopUp(m,[{field:"launch",answer}]);
    const n=namingInputs(m);
    assert.equal(n.suggested.market,direct?expected:"",answer);
    assert.equal(fill(m),expected,answer);
    assert.equal(fill(m,false),"");
    assert.equal(context(m).launch?.value,answer);
    assert.equal(n.language,"");
  }
});

test("a background-only note survives as a note without supplying a location",()=>{
  for(const answer of ["I grew up in Ibadan","I’m from Kumasi","My family comes from Lima",
    "I used to live in London","I was born in Tokyo","Accra is where I grew up","I’m based in Nairobi"]){
    const m=closed();
    m.topUp=validateTopUp(m,[{field:"launch",answer}]);
    assert.equal(m.topUp?.[0].answer,answer);
    assert.ok(report(m).includes(answer));
    assert.match(report(m),/Where it starts  ·  Not answered/);
    assert.equal(fill(m),"");
    assert.ok(namingInputs(m).unanswered?.includes("launch"));
    assert.equal(context(m).launch,undefined);
    assert.ok(context(m).missing_information.some(x=>x.field==="launch"&&x.reason==="not_answered"));
  }
});

test("only the launch clause in a mixed response reaches the selected brief and private Identity",()=>{
  for(const [answer,market] of [
    ["I grew up in Ibadan but we’re launching in Accra","Accra"],
    ["We're launching in Accra, but I grew up in Ibadan.","Accra"],
    ["My family is from Ibadan. We plan to open in St. John's, Canada.","St John's, Canada"],
    ["I grew up in Ibadan and we’re launching in Washington, D.C.","Washington, DC"],
    ["I grew up in Ibadan but we're launching online only","online only"],
  ])for(const direct of [false,true]){
    const m=closed();
    add(m,"values","confirmed","We treat workers fairly.");
    if(direct)add(m,"launch","confirmed",answer);
    else m.topUp=validateTopUp(m,[{field:"launch",answer}]);
    const n=namingInputs(m),source=context(m).launch;
    assert.ok(source && answer.includes(source.value));
    assert.doesNotMatch(source.value,/Ibadan/);
    assert.equal(fill(m),market);
    assert.equal(fill(m,false),"");
    const brief=fromReport({memory:m},{...fixture().choices,include:n.refs,market:fill(m),
      supplement:{audience:"",channels:"Local cafés",character:""}},1);
    assert.equal(brief.publicScope.market,market);
    assert.equal([...brief.hard,...brief.soft].find(x=>x.field==="launch")?.quote,source.value);
    assert.equal(direct?m.turns.at(-1)?.answer:m.topUp?.[0].answer,answer);
  }
});

test("a legacy clipped hometown leaves a recovery slot and cannot revive a stale proposal",()=>{
  for(const answer of ["I grew up in Ibadan","I grew up in Ibadan but we’re launching in Accra"]){
    const m=closed();
    add(m,"launch","confirmed","Ibadan");
    m.turns.at(-1)!.answer=answer;
    const row=m.coverage.find(r=>r.field==="launch")!;
    m.dna={approved:false,facts:[row],plans:[],assumptions:[],unresolved:[],research:[],
      proposals:[{title:"Unsupported place",proposal:"Launch in Ibadan",fields:["launch"],evidence:row.evidence}]};
    const prior=structuredClone(m);
    assert.ok(briefReadiness(m).gaps.includes("Where it starts"));
    assert.doesNotMatch(report(m),/Unsupported place|Launch in Ibadan/);
    assert.match(report(m),/Where it starts  ·  Not answered/);
    assert.equal(fill(m),"");
    assert.equal(context(m).launch,undefined);
    assert.ok(topUpQuestions(m).some(q=>q.field==="launch"));
    assert.deepEqual(m,prior);
    m.topUp=validateTopUp(m,[{field:"launch",answer:"Accra"}]);
    assert.equal(context(m).launch?.value,"Accra");
    assert.equal(fill(m),"Accra");
    assert.deepEqual(m.turns,prior.turns);
  }
});

test("a partial match inside a longer launch name is not evidence for the hometown",()=>{
  const m=closed();
  add(m,"launch","confirmed","York");
  m.turns.at(-1)!.answer="I grew up in York but we’re launching in New York.";
  assert.equal(context(m).launch,undefined);
  assert.equal(fill(m),"");
  m.coverage.find(r=>r.field==="launch")!.evidence[0].quote="New York";
  assert.equal(context(m).launch?.value,"New York");
  assert.equal(fill(m),"New York");
});

test("a closing correction supersedes tentative evidence without rewriting it or blocking Naming",()=>{
  for(const prior of ["missing","partial","contradiction"] as const) for(const [answer,market] of [
    ["Actually, I meant Accra, not Ibadan.","Accra"],["I meant Lagos instead of Ilorin","Lagos"],
    ["Actually, I meant Ciudad de México, not Puebla.","Ciudad de México"],
  ]){
    const m=closed();
    add(m,"values","confirmed","We treat workers fairly.");
    if(prior!=="missing")add(m,"launch",prior,"Ibadan");
    const before=structuredClone(m);
    m.topUp=validateTopUp(m,[{field:"launch",answer}]);
    assert.equal(m.topUp?.[0].answer,answer);
    const n=namingInputs(m);
    assert.deepEqual(n.conflicts,[]);
    assert.equal(fill(m,false),"");
    assert.equal(fill(m),market);
    assert.deepEqual(context(m).launch,{value:market,provenance:"supplied",evidence:["Founder note 1"]});
    const brief=fromReport({memory:m},{...fixture().choices,include:n.refs,market:fill(m),
      supplement:{audience:"",channels:"Local cafés",character:""}},1);
    assert.deepEqual(brief.soft.filter(x=>x.field==="launch").map(x=>x.quote),[market]);
    assert.equal(brief.publicScope.market,market);
    assert.match(report(m),/Where it starts  ·  Founder note for review/);
    assert.deepEqual(m.turns,before.turns);
    assert.deepEqual(m.coverage,before.coverage);
  }
});

test("spoken launches and closing notes use the same positive clause and concise public market",()=>{
  for(const [answer,market] of [
    ["We’re launching in Dakar, and we’re based in Saint-Louis.","Dakar"],
    ["Based in Lagos.","Lagos"],["We're planning to launch in London.","London"],
    ["We’re based in New York but launching in Paris.","Paris"],
    ["Starting out of Nairobi.","Nairobi"],["We're starting out of Lagos.","Lagos"],
    ["We’re based in Accra.","Accra"],["Lagos!","Lagos"],["東京。","東京"],
    ["Bandung, online only for now.","Bandung"],["Cebu City for now.","Cebu City"],
    ["İzmir is our first market.","İzmir"],["I live in Bristol but the shop opens in Cardiff.","Cardiff"],
    ["We're launching in Accra, though I grew up in Ibadan.","Accra"],
    ["We’re launching in Dakar, even though I grew up in Saint-Louis.","Dakar"],
    ["My family lives in Gqeberha but we are opening in Cape Town. Nearby communities later","Cape Town"],
  ])for(const direct of [true,false]){
    const m=closed();
    if(direct)add(m,"launch","confirmed",answer);
    else m.topUp=validateTopUp(m,[{field:"launch",answer}]);
    const evidence=context(m).launch?.value;
    assert.ok(evidence && evidence.includes(market) && answer.includes(evidence),answer);
    assert.doesNotMatch(evidence,/Ibadan|Gqeberha|Bristol|Saint-Louis|Nearby/);
    assert.equal(namingInputs(m).suggested.market,direct?market:"",answer);
    assert.equal(fill(m),market,answer);
    assert.equal(fill(m,false),"");
  }
});

test("a clipped quote cannot revive the rejected half of a correction",()=>{
  const m=closed();
  add(m,"launch","corrected","Ibadan");
  m.turns.at(-1)!.answer="Actually, I meant Accra, not Ibadan.";
  assert.equal(fill(m),"");
  assert.equal(context(m).launch,undefined);
  assert.ok(topUpQuestions(m).some(q=>q.field==="launch"));
  m.coverage.find(r=>r.field==="launch")!.evidence[0].quote="Accra";
  assert.equal(fill(m),"Accra");
  assert.equal(context(m).launch?.value,"Accra");
});
