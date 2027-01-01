import test from "node:test";
import assert from "node:assert/strict";
import {briefReadiness, reportText} from "../src/lib/ava-report";
import {refinedBrief} from "../src/lib/ava-refinement";
import {initialMemory, validateTopUp, type AvaMemory} from "../src/lib/ava-supervisor";
import {fromReport} from "../src/lib/naming-engine/brief";
import {suggestNamingField} from "../src/lib/naming-fill";
import {blank, changeNaming, fresh, namingInputs, project} from "../src/lib/naming-state";
import {buildSharedIdentityContext} from "../src/lib/identity-engine/context";
import {projectLogoBrief} from "../src/lib/identity-engine/logo-project";
import {freshIdentityState} from "../src/lib/identity-engine/store";
import {add,fixture} from "./naming-fixtures";

const fields=["price","channels"];
function openBuying() {
  const memory:AvaMemory={...initialMemory(),done:true,startingFromScratch:true,question:"",focus:"",
    pacing:{reason:"review",remainingSeconds:12,nextSeconds:55,deferredField:"price"}};
  add(memory,"brand","confirmed","We blend coffee for night shifts.");
  add(memory,"audience","confirmed","Nurses on the night shift.");
  add(memory,"values","confirmed","Being thoughtful about breaks.");
  add(memory,"launch","confirmed","Dakar");
  return {memory,choices:fixture().choices};
}
const context=(memory:AvaMemory)=>buildSharedIdentityContext({session_id:"test",memory}).context;
function asText(memory:AvaMemory) {
  return reportText({memory,receipts:[],spoken:{},attempts:0,voice_attempts:0,updated_at:"",approval:"",audit:[]});
}

test("missing buying decisions remain explicit metadata and never become evidence or terms",()=>{
  const {memory,choices}=openBuying();
  const inputs=namingInputs(memory);
  assert.deepEqual(project(fresh(),inputs,false,1).unanswered,fields);
  assert.equal(inputs.suggested.price,"");
  const source={...inputs,include:inputs.fields.map((_,i)=>i)};
  for(const key of ["price","channels"] as const)assert.equal(suggestNamingField(key,source),"");
  assert.doesNotMatch(JSON.stringify(inputs.evidence),/not answered/i);
  const ctx=context(memory);
  assert.deepEqual(ctx.missing_information.filter(x=>fields.includes(x.field)),fields.map(field=>({field,blocking:false,reason:"not_answered"})));
  assert.equal(ctx.business_model,undefined);
  assert.match(asText(memory),/Price position  ·  Not answered/);
  assert.match(asText(memory),/Where customers buy  ·  Not answered/);
  choices.include=inputs.refs;
  choices.supplement={audience:"",channels:"Not answered",character:""};
  assert.throws(()=>fromReport({memory},choices,1),/incomplete_dna/);
});

test("quick picks survive a reload as selectable founder notes without changing original readiness",()=>{
  for (const price of ["Budget","Affordable","Mid-range","Premium","Luxury"]) {
    for(const channels of ["Instagram","WhatsApp","Website","Market stall","Retail","WhatsApp, Instagram, Retail"]) {
      const {memory,choices}=openBuying();
      const before=briefReadiness(memory);
      memory.topUp=validateTopUp(memory,[{field:"price",answer:price},{field:"channels",answer:channels}]);
      assert.equal(memory.topUp?.length,2);
      const saved=JSON.parse(JSON.stringify(memory)) as AvaMemory;
      assert.deepEqual(briefReadiness(saved),before);
      const inputs=namingInputs(saved);
      assert.equal(inputs.unanswered,undefined);
      assert.equal(inputs.suggested.price,"");
      const src={...inputs,include:inputs.fields.map((_,i)=>i)};
      assert.equal(suggestNamingField("price",src),price);
      assert.equal(suggestNamingField("channels",src),channels);
      assert.equal(suggestNamingField("price",{...src,include:src.include.filter(i=>inputs.fields[i]!=="price")}),"");
      const brief=fromReport({memory:saved},{...choices,price,include:inputs.refs,supplement:{audience:"",channels:"",character:""}},2);
      assert.equal(brief.publicScope.price,price);
      assert.equal(brief.hard.some(s=>fields.includes(s.field)),false);
      assert.deepEqual(brief.soft.filter(s=>fields.includes(s.field)).map(s=>[s.field,s.kind,s.quote]),[
        ["price","Note",price],["channels","Note",channels]]);
      const ctx=context(saved);
      assert.deepEqual(ctx.buying?.price,{value:price,provenance:"supplied",evidence:["Founder note 1"]});
      assert.equal(ctx.buying?.channels?.value,channels);
      assert.equal(ctx.missing_information.some(x=>fields.includes(x.field)),false);
      assert.equal(ctx.business_model,undefined);
      assert.equal(refinedBrief(saved)!.rows[6].value,.5);
      assert.match(asText(saved),/Price position  ·  Founder note for review/);
    }
  }
});

test("declined, private or vague notes never replace empty decisions",()=>{
  for(const [price,channels] of [["Undecided","Maybe Instagram"],["Not answered","No website"],["We are not premium","We have no website"],["Premium, keep it private","Instagram ada at lagosbrand dot studio"],["Premium","Instagram"]]){
    const {memory}=openBuying();
    if(price==="Premium")for(const row of memory.coverage)if(fields.includes(row.field))row.status="declined";
    memory.topUp=[{field:"price",question:"Price?",answer:price},{field:"channels",question:"How to order?",answer:channels}];
    assert.deepEqual(namingInputs(memory).unanswered,fields);
    assert.deepEqual(context(memory).buying,{});
  }
});

test("a typed amount and no sales channel stay separate",()=>{
  const {memory}=openBuying();
  memory.topUp=validateTopUp(memory,[{field:"price",answer:"₦500"}]);
  const inputs=namingInputs(memory);
  assert.deepEqual(inputs.unanswered,["channels"]);
  assert.equal(context(memory).buying?.price?.value,"₦500");
  assert.equal(context(memory).buying?.channels,undefined);
});

test("a combined reply must have distinct excerpts for price and ordering",()=>{
  const {memory}=openBuying();
  const answer="Premium on WhatsApp";
  const {turn}=add(memory,"price","confirmed",answer);
  const channel=memory.coverage.find(r=>r.field==="channels")!;
  channel.status="confirmed";channel.evidence=[{turn,quote:answer}];
  assert.deepEqual(namingInputs(memory).unanswered,fields);
  assert.equal(context(memory).business_model,undefined);
  channel.evidence[0].quote="WhatsApp";
  assert.deepEqual(namingInputs(memory).unanswered,["price"]);
  memory.coverage.find(r=>r.field==="price")!.evidence[0].quote="Premium";
  assert.equal(context(memory).buying?.price?.value,"Premium");
  assert.equal(context(memory).buying?.channels?.value,"WhatsApp");
});

test("private identity review carries only the selected notes and leaves logo generation unchanged",()=>{
  const {memory}=openBuying();
  memory.topUp=validateTopUp(memory,[{field:"price",answer:"Premium"},{field:"channels",answer:"Retail"}]);
  const naming=fresh(), inputs=namingInputs(memory);
  naming.rounds.open={mode:"open",language:"",run:"test",scope:{...blank(),subcategory:"Coffee",market:"Ilorin"},
    evidence:inputs.evidence.filter((_,i)=>inputs.fields[i]!=="channels"),sources:[],
    plan:{groups:[],insight:"",crossover:"",hero:{subject:"",title:"",emphasis:"",scenario:"",art:"",palette:"clay"}},
    saved:[],ratings:{},ideas:["Cup","Chicory","Beans","Coffee","Cane"].map(name=>({
      name,say:name,meaning:"Morning",story:"Breakfast",why:"Warmth",line:"",quote:"",risk:"",
    }))};
  changeNaming(naming,{action:"confirm",mode:"open",index:1},memory,1,1,false);
  const id="fixture";
  const data={owner:{id,semantic_consent:true,semantic_consent_revision:1,link_label:"E441 fictional coffee",
    respondent_name:"Fictional Coffee",respondent_email:"coffee@example.invalid"},
    interview:{memory,revision:1,consent_revision:1,busy:false,lease:null},naming,identity:freshIdentityState(),logoApproved:false};
  const client=projectLogoBrief(id,data,true);
  const reviewed=projectLogoBrief(id,{...data,review:true},true);
  assert.equal(client.buying,undefined);
  assert.equal(client.sourceRevision,reviewed.sourceRevision);
  assert.equal(reviewed.buying?.price?.value,"Premium");
  assert.equal(reviewed.buying?.channels,undefined);
  assert.doesNotMatch(JSON.stringify([reviewed.brief,reviewed.publicTopic,reviewed.storyFacts]),/premium|retail/i);
});
