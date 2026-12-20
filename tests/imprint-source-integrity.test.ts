import assert from "node:assert/strict";
import test from "node:test";
import { verifyArchiveSourceBytes } from "../src/lib/imprint-source-integrity.js";

test("verified original bytes match recorded digest", () => {
  assert.equal(verifyArchiveSourceBytes(Buffer.from("abc"),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"),true);
});
test("modified bytes cannot be imported under old digest", () => {
  assert.equal(verifyArchiveSourceBytes(Buffer.from("abc\n"),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"),false);
});
test("invalid digest fails closed", () => {
  assert.equal(verifyArchiveSourceBytes(Buffer.from("abc"),"not-a-hash"),false);
});
