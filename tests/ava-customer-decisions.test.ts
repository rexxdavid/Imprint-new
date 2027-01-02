import test from "node:test";
import assert from "node:assert/strict";
import {fixture, add} from "./naming-fixtures";
import {refinedBrief} from "../src/lib/ava-refinement";
import {namingInputs} from "../src/lib/naming-state";
import {fromReport} from "../src/lib/naming-engine/brief";
import {suggestNamingField} from "../src/lib/naming-fill";
import {validBuyer,publicPrice,validPublicTerm} from "../src/lib/naming-terms";

test("A deadline cannot publish a tentative or vague buyer, including a misclassified one",()=>{
  for(const guess of ["I suppose restaurant chains could be our buyers.","Everyone.","Maybe hotels."]){
    const {report,choices,memory}=fixture();
    const row=memory.coverage.find(r=>r.field==="audience")!;
    row.evidence=[];
    const ref=add(memory,"audience","confirmed",guess);
    choices.include=choices.include.filter(r=>r.field!=="audience").concat(ref);
    assert.ok(!namingInputs(memory).fields.includes("audience"));
    assert.throws(()=>fromReport(report,choices,1),/unverified_detail|incomplete_dna/);
    choices.include.pop();
    choices.supplement={audience:guess,channels:"",character:""};
    assert.throws(()=>fromReport(report,choices,1),/incomplete_dna/);
    choices.supplement.audience="Market vendors";
    assert.equal(fromReport(report,choices,1).supplement?.audience,"Market vendors");
  }
});

test("Saved corrections retain raw quotations only in history, even after reload",()=>{
  const {memory,choices}=fixture();
  const audience=add(memory,"audience","corrected","Actually, I meant part-time bakers and market vendors, not restaurant chains.");
  const price=add(memory,"price","corrected","Sorry, it is ₦6,500 per box, not ₦5,000.");
  choices.include=choices.include.filter(r=>r.field!=="price"&&r.field!=="audience").concat(audience,price);
  const copy=JSON.parse(JSON.stringify(memory));
  const brief=namingInputs(copy);
  const all=brief.fields.map((_,i)=>i);
  choices.price=suggestNamingField("price",{...brief,include:all});
  assert.equal(choices.price,"₦6,500 per box");
  const delivered=fromReport({memory:copy},choices,2);
  assert.equal(delivered.publicScope.price,"NGN 6500 per box");
  assert.match(JSON.stringify(memory.turns),/restaurant chains/);
  assert.match(JSON.stringify(delivered),/part-time bakers and market vendors/);
  assert.doesNotMatch(JSON.stringify([delivered,brief]),/restaurant chains|5,000|actually,|sorry,/i);
});

test("An unpriced product needs explicit omission and no selected price evidence",()=>{
  const {report,choices}=fixture();
  choices.supplement={audience:"",channels:"",character:""};
  choices.price="";choices.priceUnset=true;
  assert.throws(()=>fromReport(report,choices,1),/invalid_price/);
  choices.include=choices.include.filter(r=>r.field!=="price");
  assert.equal(fromReport(report,choices,1).publicScope.price,"");
  delete choices.priceUnset;
  for (const value of ["", "I have not decided on a price yet", "Price not yet set", "TBD","Undecided"]){
    choices.price=value;
    assert.throws(()=>fromReport(report,choices,1),/unsafe_field|public_keywords_required/);
  }
});

test("The same controls protect price, public job and audience with or without a browser",()=>{
  assert.equal(publicPrice("₦1,200 a repair."),"NGN 1200 a repair");
  assert.equal(publicPrice("₦3,000"),"NGN 3000");
  assert.ok(validPublicTerm("job","Repair torn uniforms before Monday."));
  for(const phrase of ["The packs hide the","A deadline for returning","Keep this private","I am at buyer@example.org"])
    assert.ok(!validPublicTerm("job",phrase));
  assert.ok(!validBuyer("Everyone"));
  assert.ok(validBuyer("Office workers."));
  const exclusions="Avoid borrowing a family title or implying an endorsement from a particular teacher.";
  const list=suggestNamingField("avoid",{fields:["limits"],evidence:[exclusions],include:[0]});
  assert.equal(list.split(",").length,2);
  assert.ok(list.split(",").every(x=>x.length<=64));
});

test("The offer can describe an ordinary return token but never a credential or an attached value",()=>{
  for(const [text,allowed] of [["A bowl of stew and a return token.",true],["Use a return token 123abc",false],["Access token is confidential",false]] as const){
    const {memory}=fixture();
    add(memory,"offer","corrected",text);
    assert.equal(namingInputs(memory).fields.includes("offer"),allowed);
  }
});

test("Evidence review flags sparse or vague detail without penalising a precise short buyer",()=>{
  const {memory}=fixture();
  add(memory,"audience","corrected","Office workers.");
  add(memory,"difference","corrected","Good service.");
  const output=refinedBrief(memory)!;
  assert.equal(output.rows[2].value,1);
  assert.equal(output.rows[4].value,.5);
  assert.ok(output.confidence.review.includes(output.rows[4].title));
});
