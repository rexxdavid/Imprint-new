import { test } from "node:test";
import assert from "node:assert/strict";
import { AVA_CLOSING_LINE, FINAL_ANSWER_GRACE_MS, localVoiceReply, voiceAnswerDeadline } from "../src/lib/ava-voice-policy";

const end = Date.parse("2027-01-01T14:07:00Z");
const offered = end + FINAL_ANSWER_GRACE_MS;
const previous = {
  revision: 3, audio: true, semantic: true, mode: "voice", liveInterview: true,
  finalAnswerUntil: new Date(offered).toISOString(),
  memory: { turns: [{}], question: "Who is this for?", done: false },
  receipts: [{ mode: "voice", outcome: "complete" }],
};

test("Only the server’s outstanding voice question can receive a final answer after seven minutes", () => {
  assert.equal(voiceAnswerDeadline(previous, end), offered);
  const delayed = { ...previous, finalAnswerUntil: new Date(offered + 8500).toISOString() };
  assert.equal(voiceAnswerDeadline(delayed, end), offered + 8500);
  for (const change of [
    { voiceCheck: true }, { liveInterview: false }, { mode: "write" }, { semantic: false }, { audio: false },
    { memory: { ...previous.memory, question: "" } }, { memory: { ...previous.memory, done: true } },
    { finalAnswerUntil: null }, { finalAnswerUntil: "bad-date" }, { finalAnswerUntil: new Date(end - 1).toISOString() },
  ]) assert.equal(voiceAnswerDeadline({ ...previous, ...change }, end), end);
});

for (const outcome of ["audio_interrupted", "speech_drift"]) {
  test(outcome + " uses only the approved saved question, or the closing script after the last answer", () => {
    const next = {
      ...previous, revision: 4, memory: { turns: [{}, {}], question: "What do people buy first?", done: false },
      receipts: [...previous.receipts, { mode: "voice", outcome }],
    };
    assert.equal(localVoiceReply(previous, next), next.memory.question);
    const closing = { ...next, memory: { ...next.memory, question: "", done: true } };
    assert.equal(localVoiceReply(previous, closing), AVA_CLOSING_LINE);
    assert.equal(localVoiceReply(next, next), "");
    assert.equal(localVoiceReply(closing, closing), "");
    for (const change of [
      { revision: 5 }, { memory: previous.memory }, { semantic: false }, { audio: false },
      { mode: "write" }, { voiceCheck: true }, { liveInterview: false },
      { receipts: [{ mode: "opening", outcome }] }, { receipts: [{ mode: "voice", outcome: "complete" }] },
      { receipts: [{ mode: "voice", outcome: "realtime_no_speech" }] },
    ]) assert.equal(localVoiceReply(previous, { ...next, ...change }), "");
  });
}
