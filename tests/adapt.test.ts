import assert from "node:assert/strict";
import test from "node:test";
import { derive, type SavedAnswer } from "../src/lib/adapt";
import { emptyStatus, normalizeStatus } from "../src/lib/status";

const FULL = "This is a full enough answer for now so we can move ahead together.";

function answer(questionId: number, text = FULL, subKey = ""): SavedAnswer {
  return { questionId, subKey, answer: text, source: "typed", presentedLead: "", presentedAsk: "" };
}

test("a rich first answer skips what it already covered and bridges the next question", () => {
  const rich = "It's a linen shirt brand for young professionals in Lagos. We sell ready-to-wear shirts and a small made-to-measure service. It's affordable and people buy on Instagram.";
  const view = derive({ answers: [answer(1, rich)], followups: [], freedom: "", mode: "write" });
  assert.equal(view.prompt.questionId, 3);
  assert.ok(view.skips.some((skip) => skip.questionId === 2));
  assert.match(view.prompt.lead, /already told me about products and services/i);
});

test("when the audience is already known, question 7 acknowledges it instead of repeating it", () => {
  const rich = "It's a linen shirt brand for young professionals in Lagos. We sell ready-to-wear shirts and a small made-to-measure service. It's affordable and people buy on Instagram.";
  const answers = [answer(1, rich), answer(3), answer(4), answer(5, "We'll start in Lagos and eventually I'd love other cities.")];
  const view = derive({ answers, followups: [], freedom: "", mode: "write" });
  assert.equal(view.prompt.questionId, 7);
  assert.equal(view.prompt.lead.includes(view.prompt.ask) ? view.prompt.ask : view.prompt.ask, "What would make them fall in love with your brand?");
  assert.match(view.prompt.lead, /people you're building this for/);
  assert.ok(view.skips.some((skip) => skip.questionId === 6));
});

test("a vague audience gets one follow-up and not sure does not", () => {
  const vague = derive({ answers: [answer(1), answer(2), answer(3), answer(4), answer(5), answer(6, "people")], followups: [], freedom: "", mode: "write" });
  assert.equal(vague.prompt.phase, "followup");
  assert.equal(vague.prompt.questionId, 6);
  const skipped = derive({ answers: [answer(1), answer(2), answer(3), answer(4), answer(5), answer(6, "Not sure yet")], followups: [], freedom: "", mode: "write" });
  assert.notEqual(skipped.prompt.phase, "followup");
  assert.ok(skipped.prompt.questionId > 6);
});

test("unknown competitors are flagged for Imprint and not followed up", () => {
  const answers = [1, 2, 3, 4, 5, 6, 7, 8].map((id) => answer(id));
  answers.push(answer(9, "I don't know"));
  const view = derive({ answers, followups: [], freedom: "", mode: "write" });
  assert.equal(view.prompt.phase === "followup" && view.prompt.questionId === 9, false);
  assert.equal(view.research[0]?.topic, "competitors");
  assert.match(view.prompt.lead, /look into the other brands/);
});

test("a kept brand name asks only if anything else needs naming, then skips the rest", () => {
  const status = normalizeStatus({ assets: [{ key: "name", exists: true, disposition: "keep", detail: "Harbour & Clay" }] });
  const early = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map((id) => (id === 10 ? answer(10, "Middle of the market.", "price") : answer(id)));
  early.push(answer(10, "From the website.", "channel"));
  const at15 = derive({ answers: early, followups: [], freedom: "", mode: "write", status });
  assert.equal(at15.prompt.questionId, 15);
  assert.match(at15.prompt.ask, /We'll keep Harbour & Clay/);
  const done = derive({ answers: [...early, answer(15, "No, just the brand, nothing else.")], followups: [], freedom: "", mode: "write", status });
  assert.equal(done.prompt.phase, "review");
  assert.equal(done.nameLocked, true);
  assert.ok(done.skips.some((skip) => skip.questionId === 16));
  assert.equal(done.prompt.choices, null);
});

test("naming a product keeps the later naming questions", () => {
  const status = normalizeStatus({ assets: [{ key: "name", exists: true, disposition: "keep", detail: "Harbour" }] });
  const answers = [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14].map((id) => answer(id));
  answers.push(answer(10, "Middle.", "price"), answer(10, "Online.", "channel"));
  answers.push(answer(15, "We also need a name for a product line."));
  const view = derive({ answers, followups: [], freedom: "", mode: "write", status });
  assert.equal(view.prompt.questionId, 16);
  assert.equal(view.alsoNaming, true);
});

test("voice splits price and place, and writing can send both", () => {
  const base = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((id) => answer(id));
  const voice = derive({ answers: base, followups: [], freedom: "", mode: "voice" });
  assert.equal(voice.prompt.questionId, 10);
  assert.equal(voice.prompt.subKey, "price");
  assert.match(voice.prompt.ask, /affordable, high-end/);
  const channel = derive({ answers: [...base, answer(10, "Middle of the market.", "price")], followups: [], freedom: "", mode: "voice" });
  assert.equal(channel.prompt.subKey, "channel");
  const write = derive({ answers: base, followups: [], freedom: "", mode: "write" });
  assert.equal(write.prompt.input, "split10");
});

test("creative freedom is its own step and suggestions are not answers", () => {
  const answers = Array.from({ length: 19 }, (_, index) => answer(index + 1));
  const choice = derive({ answers, followups: [], freedom: "", mode: "write" });
  assert.equal(choice.prompt.phase, "freedom");
  assert.ok(choice.prompt.choices?.includes("Surprise me"));
  const after = derive({
    answers: [...answers, answer(16, "Please suggest some names")],
    followups: [],
    freedom: "Surprise me",
    mode: "write",
  });
  assert.match(after.suggestions[0]?.text ?? "", /not your answer|not a recommendation|consultant/i);
  assert.equal(after.history.some((item) => item.answer.includes("Rough combinations")), false);
});

test("a first answer covering founder, customer and competitors shortens those later questions", () => {
  const rich = "This is a calm tableware studio in Lagos for everyday meals at home. I trained as a ceramicist and spent years buying homeware before I began it. The people I picture are neighbours furnishing a first flat, often in their thirties, who want pieces they can use on a Tuesday. Aesop and a quiet local bakery are the names I keep wishing I had thought of first.";
  const answers = [answer(1, rich)];
  const seen = new Map<number, string>();
  let view = derive({ answers, followups: [], freedom: "", mode: "write" });
  for (let step = 0; step < 12 && view.prompt.phase === "question"; step++) {
    seen.set(view.prompt.questionId, view.prompt.ask);
    if ([3, 6, 9].every((id) => view.skips.some((skip) => skip.questionId === id) || /anything else about/i.test(seen.get(id) ?? ""))) break;
    answers.push(answer(view.prompt.questionId, "Not sure yet", view.prompt.subKey));
    view = derive({ answers, followups: [], freedom: "", mode: "write" });
  }
  for (const id of [3, 6, 9]) {
    const skipped = view.skips.some((skip) => skip.questionId === id);
    const ask = seen.get(id) ?? "";
    assert.ok(skipped || /anything else about/i.test(ask), `question ${id} was neither skipped nor shortened (${ask})`);
  }
});

test("scratch still asks what the new name should cover", () => {
  const status = { ...emptyStatus(), startingFromScratch: true };
  const answers = [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14].map((id) => answer(id));
  answers.push(answer(10, "Affordable.", "price"), answer(10, "Markets.", "channel"));
  const view = derive({ answers, followups: [], freedom: "", mode: "write", status });
  assert.equal(view.prompt.questionId, 15);
  assert.match(view.prompt.ask, /We'll create a new name/);
});
