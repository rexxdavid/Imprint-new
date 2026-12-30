import assert from "node:assert/strict";
import test from "node:test";
import { answerGuide, unchangedExample } from "../components/ava-answer-guide";
import { sampleText, groupQuestions, withExample, quickBuyingQuestion } from "../src/lib/ava-examples";
import { QUESTIONS } from "../src/lib/questions";

test("Ava’s text view uses the approved question and its example separately",()=>{
  const original=withExample("brand","Welcome to IMPRINT. I’m Ava, your brand strategist. What are you building?");
  const view=answerGuide("brand",original,true);
  assert.equal(view.question,"What are you building?");
  assert.equal(view.fill,sampleText(original));
  assert.ok(view.context.includes(view.fill));
  assert.notEqual(view.again,view.question);
  assert.equal(unchangedExample("  A LITTLE SHOP!! ",view.fill),true);
  assert.equal(unchangedExample("A little shop for artists in Bogotá.",view.fill),false);
  assert.equal(unchangedExample("Za\u0301ra","Zára"),true);
});

test("Ava can rephrase each interview question without a new model call",()=>{
  for (const item of QUESTIONS) for (const field of item.fields) {
    const view=answerGuide(field,withExample(field,item.ask),field==="brand");
    assert.ok(view.question && view.context && view.again && view.fill && view.hint);
    assert.notEqual(view.question,view.again);
  }
  for(const [focus,question] of Object.entries(groupQuestions)){
    const view=answerGuide(focus,withExample(focus,question),false);
    assert.ok(view.fill && view.hint);
    assert.notEqual(view.question,view.again);
  }
  const last=answerGuide("price",withExample("price",quickBuyingQuestion),false);
  assert.match(last.again,/spend.*order/);
});

test("An unillustrated question supplies an editable starter without assuming a brand",()=>{
  const view=answerGuide("offer","What’s the idea you have so far?",true);
  assert.equal(view.context,"One sentence is enough. We can work out the rest together.");
  assert.equal(view.again,"What would someone come to you for?");
  assert.ok(view.starter);
  assert.ok(view.fill.endsWith("…"));
  assert.equal(unchangedExample(view.fill.slice(0,-1),view.fill),true);
  assert.equal(unchangedExample(view.fill+" make art",view.fill),false);
});
