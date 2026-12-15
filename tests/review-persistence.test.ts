import assert from "node:assert/strict";
import test from "node:test";
import { reviewItems, sanitizeReview, validateReviewDraft, reviewMatches } from "../src/lib/review";
import { buildExport, buildText } from "../src/lib/export";
import { derive, type SavedAnswer } from "../src/lib/adapt";
import { emptyStatus, proposeRoute } from "../src/lib/status";

const original: SavedAnswer = {questionId:1,subKey:"",answer:"Shoes for young professionals.",source:"typed",presentedLead:"",presentedAsk:"What is the business?"};
const corrected = "Shoes for young professionals aged 25–40.\nOnline first.";

test("confirmed edits round-trip exactly through JSON storage without modifying original evidence", () => {
  const items = reviewItems([original]);
  const expected = [{...items[0], reviewed:corrected, status:"confirmed" as const}];
  const validated = validateReviewDraft(items, expected);
  assert.ok(validated);
  const reloaded = sanitizeReview(items, JSON.parse(JSON.stringify(validated)));
  assert.ok(reviewMatches(expected, reloaded));
  assert.equal(reloaded[0].reviewed,corrected);
  assert.equal(reloaded[0].original,original.answer);
  assert.equal(reloaded[0].status,"confirmed");
  assert.equal(items[0].reviewed, original.answer);
});

test("missing, duplicate, changed-source, truncated or blank-confirmed drafts are rejected", () => {
  const items = reviewItems([original]);
  const expected = {...items[0], reviewed:corrected, status:"confirmed"};
  const {reviewed: omitted, ...missing} = expected;
  for (const invalid of [[],[missing],[expected,expected],[{...expected,original:"tampered"}],[{...expected,reviewed:"x".repeat(8001)}],[{...expected,reviewed:" "}],[{...expected,key:"invalid"}]]) {
    assert.equal(validateReviewDraft(items, invalid),null);
  }
  assert.equal(sanitizeReview(items,[missing])[0].status,"pending");
  assert.equal(sanitizeReview(items,[{...expected,reviewed:"x".repeat(8001)}])[0].status,"pending");
});

test("matching confirmation alone is not a saved-edit success", () => {
  const items=reviewItems([original]);
  const expected=[{...items[0],reviewed:corrected,status:"confirmed" as const}];
  const broken=[{...items[0],status:"confirmed" as const}];
  assert.equal(reviewMatches(expected,broken),false);
  assert.equal(reviewMatches(expected,[{...expected[0],status:"pending"}]),false);
});

test("JSON and readable exports preserve reviewed and original answers separately", () => {
  const items=reviewItems([original]);
  const expected=[{...items[0],reviewed:corrected,status:"confirmed" as const}];
  const status=emptyStatus();
  const record=buildExport({sessionId:"synthetic",name:"",email:"",identity:"",scope:"",freedom:"",status,route:proposeRoute(status),derived:derive({answers:[original],followups:[],freedom:"",mode:"write",status}),answers:[original],reviewDraft:{evidenceHash:"fixture",status:"unapproved draft",stale:false,items:expected,gaps:[]}});
  const parsed=JSON.parse(JSON.stringify(record));
  assert.deepEqual(parsed.raw_answers,[original]);
  assert.ok(reviewMatches(expected,parsed.review_draft.items));
  assert.equal(parsed.status,"unapproved client responses");
  const text=buildText(record);
  assert.ok(text.includes(original.answer));
  assert.ok(text.includes(corrected));
  assert.ok(text.includes("Draft status: confirmed"));
  assert.ok(text.includes("review draft (unapproved)"));
});
