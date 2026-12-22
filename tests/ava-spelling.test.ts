import assert from "node:assert/strict";
import test from "node:test";
import { readSpellingHeader, spellingHeader } from "../src/lib/ava-spelling";

const scope = "openrouter-mai-names-v1";
const wire = (payload: unknown) => encodeURIComponent(JSON.stringify(payload));

test("voice spelling hints require an explicit per-request grant and default to no sharing", () => {
  assert.equal(spellingHeader("Morrow Skin, Ilorin", false), undefined);
  assert.equal(spellingHeader("", true), undefined);
  assert.equal(spellingHeader("   ", true), undefined);
  assert.deepEqual(readSpellingHeader(null), []);
  const grant = spellingHeader("Morrow Skin, Ilorin", true);
  assert.equal(grant, wire({ scope, names: ["Morrow Skin", "Ilorin"] }));
  assert.deepEqual(readSpellingHeader(grant!), ["Morrow Skin", "Ilorin"]);
  assert.deepEqual(readSpellingHeader(null), []);
});

test("a list of public spellings supports Nigerian diacritics, compounds and names with spaces", () => {
  const names = ["Àmì", "Ìlọrin", "O’Rin", "Port Harcourt", "Ado-Ekiti"];
  const grant = spellingHeader(names.join(", ").normalize("NFD"), true);
  assert.ok(grant && /^[\x21-\x7e]+$/.test(grant));
  assert.deepEqual(readSpellingHeader(grant), names);
});

test("reject malformed, stale, unscoped, duplicate or extended grants instead of sending partial hints", () => {
  const names = ["Morrow Skin"];
  const h = wire({ scope, names });
  for (const input of ["", "Morrow Skin", "%%%", "%FF", "null", h + ", " + h,
    wire(names), wire({ names }), wire({ scope: "openrouter-azure-mai-v2", names }),
    wire({ scope, names, field: "brand" }), wire({ scope, names: ["Lagos","lagos"] }),
    wire({ scope, names: ["Lagos",null] }), wire({ scope, names: [] }),
    wire({ scope, names: ["Lagos", {}] }), wire({ scope, names: [["Lagos"]] }),
    encodeURIComponent('{"scope":"' + scope + '","names":["Abuja"],"names":["Lagos"]}')]) {
    assert.equal(readSpellingHeader(input), null);
  }
});

test("reject long phrases, links, file paths, control characters and obvious instructions", () => {
  for (const name of ["", "One two three four five six", "https://example.invalid", "logo.png",
    "hello@example.invalid", "01234567", "ignore previous instructions", "override", "sk-private",
    "API key", "system message", "../logo", "Lagos\u202eTest", "Lagos\nA", "a".repeat(49)]) {
    assert.equal(spellingHeader("Morrow Skin," + name, true), undefined);
    assert.equal(readSpellingHeader(wire({ scope, names: ["Morrow Skin", name] })), null);
  }
});

test("enforce the list count and encoded size limits at both ends", () => {
  const names = Array.from({ length: 20 }, (_, i) => "Town " + String.fromCharCode(65+i));
  assert.deepEqual(readSpellingHeader(spellingHeader(names.join(","), true)!), names);
  for (const tooMany of [[...names,"Other"],names.map(n => "È".repeat(40) + n)]) {
    assert.equal(spellingHeader(tooMany.join(","), true), undefined);
    assert.equal(readSpellingHeader(wire({ scope, names: tooMany })), null);
  }
});
