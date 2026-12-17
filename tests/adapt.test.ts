import assert from "node:assert/strict";
import test from "node:test";
import { derive, type SavedAnswer } from "../src/lib/adapt";
import { emptyStatus, normalizeStatus, proposeRoute } from "../src/lib/status";
import { buildExport } from "../src/lib/export";

const FULL = "This is a full enough answer for now so we can move ahead together.";

function answer(questionId: number, text = FULL, subKey = ""): SavedAnswer {
  return { questionId, subKey, answer: text, source: "typed", presentedLead: "", presentedAsk: "" };
}

test("a rich first answer does not replace explicit product discovery", () => {
  const rich = "It's a linen shirt brand for young professionals in Lagos. We sell ready-to-wear shirts and a small made-to-measure service. It's affordable and people buy on Instagram.";
  for (const mode of ["write", "voice"] as const) {
    const view = derive({ answers: [answer(1, rich)], followups: [], freedom: "", mode, realtimeClarification: false });
    assert.equal(view.prompt.questionId, 2);
    assert.ok(!view.skips.some((skip) => skip.questionId === 2));
    assert.ok(!view.resolved.includes(2));
  }
});

test("an audience mention does not replace explicit audience discovery", () => {
  const rich = "It's a linen shirt brand for young professionals in Lagos. We sell ready-to-wear shirts and a small made-to-measure service. It's affordable and people buy on Instagram.";
  const answers = [answer(1, rich), answer(2), answer(3), answer(4), answer(5, "We'll start in Lagos and eventually I'd love other cities.")];
  for (const mode of ["write", "voice"] as const) {
    const view = derive({ answers, followups: [], freedom: "", mode, realtimeClarification: false });
    assert.equal(view.prompt.questionId, 6);
    assert.ok(!view.skips.some((skip) => skip.questionId === 6));
    assert.ok(!view.resolved.includes(6));
  }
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
  assert.equal(voice.prompt.ask, "Would your prices be low, high, or somewhere in between?");
  const channel = derive({ answers: [...base, answer(10, "Middle of the market.", "price")], followups: [], freedom: "", mode: "voice" });
  assert.equal(channel.prompt.subKey, "channel");
  const write = derive({ answers: base, followups: [], freedom: "", mode: "write" });
  assert.equal(write.prompt.input, "split10");
});

test("creative freedom is its own step and never generates names", () => {
  const answers = Array.from({ length: 19 }, (_, index) => answer(index + 1)).filter(a=>a.questionId!==10);
  answers.push(answer(10,"Mid-range","price"),answer(10,"Website","channel"));
  for (const mode of ["write", "voice"] as const) {
    const choice = derive({ answers, followups: [], freedom: "", mode });
    assert.equal(choice.prompt.phase, "freedom");
    assert.ok(choice.prompt.choices?.includes("Surprise me"));
    const legacy = [{ questionId: 16, text: "Rough combinations only: OldName" }];
    for (const response of ["No name ideas yet", "Please suggest some names", "My own name idea is MyExample"]) {
      const original = answers.map(row => row.questionId === 16 ? answer(16, response) : row);
      const before = derive({ answers: original, followups: [], freedom: "", mode, suggestions: legacy });
      assert.deepEqual(before.suggestions, []);
      assert.equal(before.prompt.aside, "");
      const after = derive({ answers: original, followups: [], freedom: "Surprise me", mode, suggestions: legacy });
      assert.equal(after.prompt.questionId, 20);
      assert.deepEqual(after.suggestions, []);
      assert.equal(after.prompt.aside, "");
      assert.equal(after.history.find(item => item.questionId === 16)?.answer, response);
      const done = derive({ answers: [...original, answer(20)], followups: [], freedom: "Surprise me", mode, suggestions: legacy });
      assert.equal(done.prompt.phase, "review");
      assert.deepEqual(done.suggestions, []);
      assert.equal(done.prompt.aside, "");
      assert.ok(!JSON.stringify(done).includes("OldName"));
    }
  }
});

test("export omits legacy generated names but preserves client naming preferences", () => {
  const answers = [answer(1), answer(16, "My own name idea is MyExample")];
  const status = emptyStatus();
  const derived = derive({ answers, followups: [], freedom: "Surprise me", mode: "write", status,
    suggestions: [{ questionId: 16, text: "OldName" }] });
  const record = buildExport({ sessionId: "synthetic", name: "", email: "", identity: "", scope: "",
    freedom: "Surprise me", status, route: proposeRoute(status), derived, answers });
  assert.deepEqual(record.suggestions, []);
  assert.equal(record.creative_freedom, "Surprise me");
  assert.deepEqual(record.raw_answers, answers);
  assert.ok(!JSON.stringify(record).includes("OldName"));
});

test("founder, audience and competitor mentions do not resolve their explicit questions", () => {
  const rich = "This is a calm tableware studio in Lagos for everyday meals at home. I trained as a ceramicist and spent years buying homeware before I began it. The people I picture are neighbours furnishing a first flat, often in their thirties, who want pieces they can use on a Tuesday. Aesop and a quiet local bakery are the names I keep wishing I had thought of first.";
  for (const mode of ["write", "voice"] as const) {
    const answers = [answer(1, rich)];
    const seen = new Set<number>();
    let view = derive({ answers, followups: [], freedom: "", mode, realtimeClarification: false });
    for (let step = 0; step < 12 && view.prompt.phase === "question"; step++) {
      seen.add(view.prompt.questionId);
      if ([3, 6, 9].includes(view.prompt.questionId)) {
        assert.ok(!view.resolved.includes(view.prompt.questionId));
        assert.doesNotMatch(view.prompt.ask, /anything else about/i);
      }
      if (view.prompt.questionId === 9) break;
      answers.push(answer(view.prompt.questionId, "Not sure yet", view.prompt.subKey));
      view = derive({ answers, followups: [], freedom: "", mode, realtimeClarification: false });
    }
    for (const id of [3, 6, 9]) {
      assert.ok(seen.has(id), `question ${id} was not asked`);
      assert.ok(!view.skips.some((skip) => skip.questionId === id));
    }
  }
});

test("scratch still asks what the new name should cover", () => {
  const status = { ...emptyStatus(), startingFromScratch: true };
  const answers = [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14].map((id) => answer(id));
  answers.push(answer(10, "Affordable.", "price"), answer(10, "Markets.", "channel"));
  const view = derive({ answers, followups: [], freedom: "", mode: "write", status });
  assert.equal(view.prompt.questionId, 15);
  assert.equal(view.prompt.ask, "What are we naming: your business, a product, or something else?");
});
