import {closingCorrections, closingReadiness,saveClosingAnswers} from "../src/lib/ava-closing-review";
import {namingInputs} from "../src/lib/naming-state";
import {buildSharedIdentityContext} from "../src/lib/identity-engine/context";

import { test } from "node:test";
import assert from "node:assert/strict";
import { initialMemory, topUpQuestions, validateTopUp, type AvaMemory } from "../src/lib/ava-supervisor";
import { namingEntry } from "../src/lib/naming-access";
import { add } from "./naming-fixtures";

function closed() {
  const m:AvaMemory={...initialMemory(),done:true,question:"",focus:"",
    pacing:{reason:"deadline",remainingSeconds:0,nextSeconds:40,deferredField:"offer"}};
  add(m,"brand","confirmed","Ìlérí is a skincare business with Yorùbá roots.");
  add(m,"naming","confirmed","Please find us a new name.");
  return m;
}
const gaps=(m:AvaMemory)=>topUpQuestions(m).map(q=>q.field);
function save(m:AvaMemory, answers:Record<string,string>) {
  const topUp=validateTopUp(m,Object.entries(answers).map(([field,answer])=>({field,answer})));
  assert.ok(topUp,"the founder can submit the unanswered fields");
  return JSON.parse(JSON.stringify({...m,topUp})) as AvaMemory;
}

test("Ìlérí • Closing Review reopens after each save without another voice turn",()=>{
  const m=closed();
  const first=save(m,{price:"₦18,000–₦28,000",audience:"None yet"});
  assert.ok(gaps(first).includes("audience"),"absence is not an audience");
  assert.ok(gaps(first).includes("offer"),"a partial submission must not close review");
  assert.ok(!gaps(first).includes("price"));
  const second=save(first,{offer:"Body oils and shea-baobab balms",audience:"Women with dry skin"});
  assert.ok(gaps(second).includes("difference"));
  assert.ok(!gaps(second).includes("audience"));
  const last=save(second,{difference:"We wrap amber apothecary glass in raw linen."});
  assert.deepEqual(last.topUp?.map(x=>x.answer),[
    "₦18,000–₦28,000","Women with dry skin","Body oils and shea-baobab balms","We wrap amber apothecary glass in raw linen.",
  ]);
  assert.deepEqual(last.turns,m.turns);
  assert.deepEqual(last.usage,m.usage);
  assert.deepEqual(last.pacing,m.pacing);
  assert.equal(namingEntry(last),"requested");
  assert.ok(!gaps(last).includes("naming"));
});

test("Ìlérí • a saved but ambiguous market stays editable after reload",()=>{
  const m=closed();
  const first=save(m,{launch:"Maybe Lagos or Accra",channels:"Instagram"});
  assert.ok(gaps(first).includes("launch"),"ambiguous market requires clarification");
  const next=save(first,{launch:"Port Harcourt"});
  assert.equal(next.topUp?.find(n=>n.field==="launch")?.answer,"Port Harcourt");
  assert.equal(next.topUp?.find(n=>n.field==="channels")?.answer,"Instagram");
  assert.ok(!gaps(next).includes("launch"));
});

function review(m:AvaMemory,answers:Record<string,string>){
  const topUp=saveClosingAnswers(m,Object.entries(answers).map(([field,answer])=>({field,answer})),true);
  assert.ok(topUp,"review accepted");
  return structuredClone({...m,topUp});
}
test("Ìlérí • confirmed answers carry into Naming and Identity, private or empty answers never qualify",()=>{
  const original=closed();
  add(original,"launch","confirmed","Port Harcourt");
  add(original,"origin","declined","Keep it private");
  const first=review(original,{offer:"Body oils and shea-baobab balms",audience:"None yet",channels:"owner@example.invalid"});
  assert.deepEqual(closingReadiness(first).missing,["audience","difference"]);
  assert.ok(!JSON.stringify(first.topUp).includes("owner@"));
  const last=review(first,{audience:"Women with dry skin",difference:"We wrap amber apothecary glass in raw linen.",launch:"Lagos"});
  assert.deepEqual(closingReadiness(last).missing,[]);
  assert.equal(closingReadiness(last).before.total,21);
  assert.equal(closingReadiness(last).after.total,21);
  assert.equal(closingReadiness(last).after.count,closingReadiness(last).before.count+3);
  const inputs=namingInputs(last);
  assert.match(inputs.evidence.join(" "),/Women with dry skin/);
  assert.match(inputs.evidence.join(" "),/amber apothecary/);
  assert.doesNotMatch(inputs.evidence.join(" "),/Port Harcourt/);
  const identity=buildSharedIdentityContext({memory:last,session_id:"closing"}).context;
  assert.equal(identity.launch?.value,"Lagos");
  assert.equal(identity.audience.value,"Women with dry skin");
  assert.equal(identity.industry.value,"Body oils and shea-baobab balms");
  const revised=review(last,{launch:"Accra",audience:"I meant women over 30, not teenagers"});
  assert.equal(revised.topUp?.filter(note=>note.field==="launch").length,1);
  assert.match(namingInputs(revised).evidence.join(" "),/women over 30/);
  assert.doesNotMatch(namingInputs(revised).evidence.join(" "),/teenagers|dry skin|Port Harcourt|Lagos/);
  assert.equal(revised.turns[2].answer,"Port Harcourt");
  assert.deepEqual(revised.turns,original.turns);
});

test("Ìlérí • a refusal supersedes an earlier answer without becoming a buyer profile",()=>{
  const m=closed();
  add(m,"audience","confirmed","Women with dry skin");
  const revised=review(m,{audience:"Keep our buyer list confidential"});
  assert.ok(closingReadiness(revised).missing.includes("audience"));
  assert.ok(!closingCorrections(revised).some(q=>q.field==="audience"));
  assert.ok(!gaps(revised).includes("audience"));
  assert.ok(!namingInputs(revised).fields.includes("audience"));
  assert.equal(buildSharedIdentityContext({memory:revised,session_id:"closing"}).context.audience.value,"");
});

test("Ìlérí • founders can request a new name in writing without typing an existing one",()=>{
  const m=closed();
  m.turns.pop();
  const field=m.coverage.find(r=>r.field==="naming")!;
  field.status="missing";field.evidence=[];
  assert.ok(closingReadiness(m).missing.includes("naming"));
  const revised=review(m,{naming:"I need a new name for this business."});
  assert.equal(namingEntry(revised),"requested");
  assert.ok(!closingReadiness(revised).missing.includes("naming"));
});

test("Ìlérí • malformed or duplicate entries cannot drop an independent closing answer",()=>{
  const m=closed();
  const answers=[
    {field:"offer",answer:"Body oils and shea-baobab balms"},
    null, {field:"price",answer:123}, {field:"audience",answer:"Women with dry skin"},
    {field:"audience",answer:"Night workers"}, {field:"launch",answer:"Port Harcourt"},
  ];
  const saved=saveClosingAnswers(m,answers,true);
  assert.deepEqual(saved?.map(n=>n.field),["offer","launch"]);
  assert.deepEqual(closingReadiness({...m,topUp:saved}).missing,["audience","difference"]);
  assert.equal(saveClosingAnswers(m,[null,{field:"price",answer:123}],true),undefined);
});

test("Ìlérí • typed skips and refusals stay closed and optional refusals leave both denominators",()=>{
  const m=closed();
  add(m,"audience","confirmed","Women with dry skin");
  const count=closingReadiness(m).before.total;
  const revised=review(m,{audience:"I prefer not to answer",price:"Skip"});
  const fields=new Set([...gaps(revised),...closingCorrections(revised).map(q=>q.field)]);
  assert.ok(!fields.has("audience")&&!fields.has("price"));
  const {missing,before,after}=closingReadiness(revised);
  assert.ok(missing.includes("audience"));
  assert.equal(before.total,count-1);
  assert.equal(after.total,before.total);
  assert.ok(!namingInputs(revised).fields.includes("audience"));
});
