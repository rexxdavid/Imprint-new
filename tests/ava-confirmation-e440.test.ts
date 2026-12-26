import test from "node:test";
import assert from "node:assert/strict";
import {applyConfirmation, confirmedAnswer, type Confirmation} from "../src/lib/semantic-confirmation";
import type {Prompt} from "../src/lib/adapt";

const prompt = {phase:"question",questionId:3,subKey:"",input:"text",ask:"What brought you here?"} as Prompt;
for (const action of ["confirm_covered","confirm_not_applicable"] as const) {
  test(action + " preserves the source, with one terminal mark for display and speech", () => {
    for (const quote of ["I worked in dispatch.","I worked in dispatch","Just two products!","A new range?"]) {
      const c:Confirmation = {field:"founder",questionId:3,subKey:"",action,question:"Is that correct?",
        claims:[{evidenceId:"answer:1:",quote,subject:"context",polarity:"affirmed",temporal:"unspecified"}]};
      const result=applyConfirmation(prompt,c);
      assert.ok(result.ask.startsWith("You said “"+quote+"”"+(quote.endsWith("dispatch")?". ":" ")));
      assert.equal(result.spoken,result.ask);
      assert.equal(confirmedAnswer(c,"Yes"),action==="confirm_covered"?quote:"Not applicable");
      assert.equal(confirmedAnswer(c,"No"),null);
    }
  });
}
