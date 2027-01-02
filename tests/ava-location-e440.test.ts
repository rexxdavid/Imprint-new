import test from "node:test";
import assert from "node:assert/strict";
import { derive, type Mode, type SavedAnswer } from "../src/lib/adapt";

function afterLocation(mode: Mode, location: string) {
  const answers: SavedAnswer[] = [
    "We handle weekly parcel collections and returns for independent bookshops in Ibadan.",
    "We collect outgoing parcels and bring back returns.",
    "I worked in dispatch planning pickup routes.",
    "A shop had to send a cashier across town.",
    location,
  ].map((answer, index) => ({
    questionId: index + 1, subKey: "", answer, source: mode === "voice" ? "voice" : "typed",
    presentedLead: "", presentedAsk: "",
  }));
  return derive({ answers, followups: [], freedom: "", mode });
}

for (const mode of ["write", "voice"] as const) {
  test(`Q5 ${mode}: current operations and a tentative expansion move on to audience`, () => {
    const result = afterLocation(mode, "We work in Ibadan now. We might expand to Ilorin later if demand is there.");
    assert.equal(result.prompt.phase, "question");
    assert.equal(result.prompt.questionId, 6);
    assert.equal(result.coverage.launch?.fromQuestion, 5);
    assert.equal(result.coverage.reach?.fromQuestion, 5);
  });

  test(`Q5 ${mode}: current operations alone leave future reach open`, () => {
    const result = afterLocation(mode, "We operate in Port Harcourt now.");
    assert.equal(result.prompt.phase, "followup");
    assert.equal(result.prompt.questionId, 5);
    assert.equal(result.prompt.ask, "Where else would you love to sell one day?");
  });

  test(`Q5 ${mode}: a hypothetical or denied location cannot establish current operations`, () => {
    for (const answer of [
      "We might work in Ilorin later.",
      "We might work in Lagos later.",
      "We do not operate in Ibadan now. We might expand later.",
      "If we work in Ibadan now, we might expand later.",
      "We work in retail now. We might expand later.",
    ]) {
      const result = afterLocation(mode, answer);
      assert.equal(result.coverage.launch, undefined, answer);
      assert.equal(result.prompt.phase, "followup", answer);
      assert.equal(result.prompt.ask, "Where will the brand start?", answer);
    }
  });
}
