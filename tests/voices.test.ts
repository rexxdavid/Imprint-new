import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { derive } from "../src/lib/adapt";
import { INTRO, standardLead } from "../src/lib/questions";
import { speechPieces } from "../src/lib/speech-pieces";
import { emptyStatus, STATUS_HEADING, STATUS_SPOKEN, STATUS_SUB } from "../src/lib/status";
import { fixedVoiceLines, FROM_SCRATCH, voiceHash } from "../src/lib/voice-lines";

test("the brand status intro is the heading and the line under it", () => {
  assert.equal(STATUS_SPOKEN, `${STATUS_HEADING} ${STATUS_SUB}`);
});

test("a joined bubble plays as the clips it is made of", () => {
  const known = fixedVoiceLines();
  const joined = `${FROM_SCRATCH} ${standardLead(1, "").text}`;
  assert.deepEqual(speechPieces(joined, known), [FROM_SCRATCH, standardLead(1, "").text]);
  const prompt = derive({ answers: [], followups: [], freedom: "", mode: "voice", status: { ...emptyStatus(), startingFromScratch: true } }).prompt;
  assert.ok(prompt);
  assert.deepEqual(speechPieces(prompt.lead, known), [FROM_SCRATCH, standardLead(1, "").text]);
  assert.deepEqual(speechPieces(prompt.ask, known), [prompt.ask]);
});

test("the opening question uses catalog lines, which is what the bubble shows", () => {
  const prompt = derive({ answers: [], followups: [], freedom: "", mode: "voice", status: emptyStatus() }).prompt;
  assert.ok(prompt);
  const catalog = new Set(fixedVoiceLines());
  for (const line of [INTRO, prompt.lead, prompt.ask]) assert.ok(catalog.has(line), line);
});

test("every fixed Ava line has af_heart audio for the same text", () => {
  const manifest = JSON.parse(readFileSync("public/voice/manifest.json", "utf8")) as {
    lines: Record<string, { file: string; text: string }>;
  };
  for (const text of fixedVoiceLines()) {
    const hash = voiceHash(text);
    const entry = manifest.lines[hash];
    assert.ok(entry, `missing audio for: ${text}`);
    assert.equal(entry.text, text);
    assert.equal(voiceHash(entry.text), hash);
    assert.ok(existsSync(`public/voice/${entry.file}`), entry.file);
  }
});
