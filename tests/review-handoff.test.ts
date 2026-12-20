import test from "node:test";
import assert from "node:assert/strict";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {buildReviewHandoff, reviewHandoffText} from "../src/lib/review-handoff";
import {ReviewHandoff} from "../components/ReviewHandoff";
import {buildExport, buildText} from "../src/lib/export";
import {derive, type SavedAnswer, type Followup} from "../src/lib/adapt";
import {emptyStatus, proposeRoute} from "../src/lib/status";
const answer: SavedAnswer = {questionId: 1, subKey: "", answer: "  We plan to sell candles.  ", source: "typed", presentedAsk: "What are you building?", presentedLead: ""};
function fixture(): Record<string, unknown> {
  return {session_id: "synthetic-one", raw_answers: [{...answer}], raw_followups: [],
    review_draft: {stale: false, items: [{key: "1:", original: answer.answer, reviewed: "We plan to sell candles.", status: "confirmed"}], gaps: ["Who will buy from you?"]},
    brand_status: {assets: [{key: "logo", label: "Logo", exists: true, disposition: "keep", approved: true, detail: "Exact original required"}]},
    discovery_final: {status: "review", evidenceRevision: "synthetic-evidence", unresolved: [{field: "audience", reason: "Buyers are unknown", question: "Who will buy from you?", blocking: true, evidenceIds: ["answer:6:"]}], research: [{field: "competitors", reason: "Research the category", evidenceIds: []}]}};
}
test("E396 review packet preserves originals without treating wording confirmations as approval", () => {
  const record = fixture(), before = JSON.stringify(record), packet = buildReviewHandoff(record);
  assert.equal(packet.wording.items[0].original, answer.answer);
  assert.equal(packet.wording.items[0].reviewed, "We plan to sell candles.");
  assert.equal(packet.wording.confirmed, 1);
  assert.equal(packet.approved, false); assert.equal(packet.productionAllowed, false);
  assert.equal(JSON.stringify(record), before);
});
test("E396 stale wording cannot retain confirmations", () => {
  const record = fixture(); (record.review_draft as any).stale = true;
  const packet = buildReviewHandoff(record);
  assert.equal(packet.wording.state, "stale"); assert.equal(packet.wording.confirmed, 0);
  assert.equal(packet.wording.items[0].reviewed, answer.answer);
});
test("E396 mismatched original invalidates the whole wording draft", () => {
  const record = fixture(); (record.review_draft as any).items[0].original = "Different evidence";
  assert.equal(buildReviewHandoff(record).wording.state, "unmatched");
  assert.equal(buildReviewHandoff(record).wording.confirmed, 0);
});
test("E396 duplicate and missing draft entries are rejected", () => {
  const record = fixture(); (record.review_draft as any).items.push((record.review_draft as any).items[0]);
  assert.equal(buildReviewHandoff(record).wording.state, "unmatched");
  (record.review_draft as any).items = [];
  assert.equal(buildReviewHandoff(record).wording.state, "unmatched");
});
test("E396 malformed confirmed wording is rejected", () => {
  for (const reviewed of ["", " ", "x".repeat(8001), null]) {
    const record = fixture(); (record.review_draft as any).items[0].reviewed = reviewed;
    assert.equal(buildReviewHandoff(record).wording.state, "unmatched");
  }
});
test("E396 stale final assessment does not fall back to old original assessment", () => {
  const record = fixture(); (record.discovery_final as any).status = "stale";
  record.discovery_semantic_handover = {...record.discovery_final as any, status: "assessed"};
  const packet = buildReviewHandoff(record);
  assert.equal(packet.assessment.origin, "final"); assert.equal(packet.assessment.usableForReview, false);
  assert.deepEqual(packet.assessment.client, []); assert.deepEqual(packet.assessment.research, []);
  assert.ok(packet.gates.some(g => g.includes("empty task lists")));
});
test("E396 original assessment is only considered when final assessment is absent", () => {
  const record = fixture(); record.discovery_semantic_handover = {...record.discovery_final as any, status: "assessed"}; record.discovery_final = null;
  assert.equal(buildReviewHandoff(record).assessment.origin, "original");
  assert.equal(buildReviewHandoff(record).assessment.usableForReview, true);
});
test("E396 assessment without evidence revision is not usable", () => {
  const record = fixture(); delete (record.discovery_final as any).evidenceRevision;
  assert.equal(buildReviewHandoff(record).assessment.usableForReview, false);
});
test("E396 client and research proposals stay separate", () => {
  const packet = buildReviewHandoff(fixture());
  assert.equal(packet.assessment.client[0].field, "audience");
  assert.equal(packet.assessment.research[0].field, "competitors");
  assert.ok(reviewHandoffText(packet).includes("Research queue"));
});
test("E396 retaining an asset never asserts uploaded file verification", () => {
  const packet = buildReviewHandoff(fixture());
  assert.equal(packet.retainedAssets[0].verifiedFile, false);
  assert.ok(packet.gates.some(g => g.includes("exact retained asset files")));
});
test("E396 fingerprint is stable across export timestamps, contacts and object-key order", () => {
  const record = fixture(); const first = buildReviewHandoff(record).revision;
  record.exported_at = "tomorrow"; record.respondent_email = "synthetic@example.invalid";
  assert.equal(buildReviewHandoff(record).revision, first);
  assert.equal(buildReviewHandoff(Object.fromEntries(Object.entries(record).reverse())).revision, first);
});
test("E396 fingerprint binds source, wording, assets, followups and session", () => {
  const initial = buildReviewHandoff(fixture()).revision;
  const mutations = [
    (r: any) => r.raw_answers[0].answer += " New fact.",
    (r: any) => r.review_draft.items[0].reviewed += " New wording.",
    (r: any) => r.brand_status.assets[0].disposition = "replace",
    (r: any) => r.raw_followups.push({answer: "Additional evidence"}),
    (r: any) => r.session_id = "synthetic-two",
    (r: any) => r.discovery_continuation = {turns: [{answer: "A new clarification"}]},
  ];
  for (const mutate of mutations) { const record = fixture(); mutate(record); assert.notEqual(buildReviewHandoff(record).revision, initial); }
});
test("E396 missing evidence is not a ready or approved brief", () => {
  const packet = buildReviewHandoff({approved: true, productionAllowed: true});
  assert.equal(packet.wording.state, "missing"); assert.equal(packet.productionAllowed, false);
  assert.equal(packet.assessment.usableForReview, false); assert.ok(packet.gates.length >= 3);
});
test("E396 continuation evidence requires separate consolidation", () => {
  const record = fixture(); record.discovery_continuation = {state: "complete"};
  assert.ok(buildReviewHandoff(record).gates.some(g => g.includes("continuation")));
});
test("E396 handoff UI escapes submitted content and shows its approval boundary", () => {
  const record = fixture(); (record.brand_status as any).assets[0].detail = "<script>unsafe()</script>";
  const html = renderToStaticMarkup(createElement(ReviewHandoff, {packet: buildReviewHandoff(record)}));
  assert.ok(html.includes("Approval required")); assert.ok(html.includes("Research queue"));
  assert.ok(!html.includes("<script>")); assert.ok(html.includes("&lt;script&gt;"));
  assert.equal(renderToStaticMarkup(createElement(ReviewHandoff, {})), "");
});
test("E396 text export keeps the combined answer contract but renders each followup once", () => {
  const status = emptyStatus();
  const history: Followup[] = [{questionId: 1, subKey: "", prompt: "What will you sell first?", answer: "A single soy candle.", source: "typed"}];
  const input = {sessionId: "synthetic-export", name: "", email: "", identity: "", scope: "", freedom: "", status, route: proposeRoute(status), derived: derive({answers: [answer], followups: history, freedom: "", mode: "write", status}), answers: [answer], followups: history};
  const record = buildExport(input); const question = (record.answers as any[])[0];
  assert.ok(question.answer.includes("A single soy candle."));
  assert.equal(question.primary_answer, answer.answer);
  assert.equal(buildText(record).split("A single soy candle.").length - 1, 1);
});
test("E396 legacy text records do not repeat followups already in their combined answers", () => {
  const record = {client_id: "legacy", answers: [{id: 1, question: "Business?", answer: "Candles.\n\nFollow-up: Which?\nSoy.", source: "typed", skip_reason: "", follow_ups: [{prompt: "Which?", answer: "Soy."}]}]};
  assert.equal(buildText(record).split("Follow-up: Which?").length - 1, 1);
});
