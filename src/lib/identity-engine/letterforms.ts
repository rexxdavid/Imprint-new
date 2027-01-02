import type { LetterformMetrics } from "./types";

const ASCENDERS = new Set("bdfhklt");
const DESCENDERS = new Set("gjpqy");
const COUNTERS = new Set("abdegopqABDOPQR");
const VERTICAL = new Set(["A", "H", "I", "M", "O", "T", "U", "V", "W", "X", "Y", "o", "v", "w", "x"]);
const HORIZONTAL = new Set("BCDEHIKOXbcdehikox".split(""));
const DISTINCTIVE = new Set("gkjqQGJRsS&");
const LIGATURES = new Set(["ff", "fi", "fl", "ft", "tt", "Th", "ffi", "ffl"]);

function lettersOf(name: string): string[] {
  return [...name.normalize("NFC")].filter((ch) => /\p{L}/u.test(ch));
}

function countSyllables(name: string): number {
  const words = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().match(/[a-z]+/g) ?? [];
  let total = 0;
  for (const word of words) {
    const groups = word.replace(/e$/u, "").match(/[aeiouy]+/g);
    total += Math.max(1, groups?.length ?? 1);
  }
  return total || 1;
}

export function analyseLetterforms(name: string): LetterformMetrics {
  const letters = lettersOf(name);
  const lower = letters.map((ch) => ch.toLowerCase());
  const counts = new Map<string, number>();
  for (const ch of lower) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  const repeated = [...counts.entries()].filter(([, n]) => n > 1).map(([ch]) => ch).sort();
  const counters = [...new Set(letters.filter((ch) => COUNTERS.has(ch) || COUNTERS.has(ch.toLowerCase()) || COUNTERS.has(ch.toUpperCase())))];
  const distinctive = [...new Set(letters.filter((ch) => DISTINCTIVE.has(ch) || DISTINCTIVE.has(ch.toLowerCase()) || DISTINCTIVE.has(ch.toUpperCase())))];
  const ligatures: [string, string][] = [];
  for (let i = 0; i < letters.length - 1; i++) {
    const pair = letters[i] + letters[i + 1];
    const key = pair.toLowerCase();
    if (LIGATURES.has(pair) || LIGATURES.has(key)) ligatures.push([letters[i], letters[i + 1]]);
  }
  const reversed = [...lower].reverse().join("");
  const joined = lower.join("");
  let symmetry: LetterformMetrics["symmetry"] = "none";
  if (joined && joined === reversed) symmetry = "rotational";
  else if (letters.length && letters.every((ch) => VERTICAL.has(ch))) symmetry = "vertical";
  else if (letters.length && letters.every((ch) => HORIZONTAL.has(ch))) symmetry = "horizontal";

  const notes: string[] = [];
  if (repeated.length) notes.push("Repeated letters: " + repeated.join(", "));
  if (ligatures.length) notes.push("Ligature candidates present");
  if (letters.some((ch) => ch !== ch.toLowerCase()) && letters.some((ch) => ch === ch.toLowerCase())) {
    notes.push("Mixed case is part of the supplied spelling");
  }
  if (!letters.length) notes.push("No letters found in the supplied name");

  const ascenders = letters.filter((ch) => ch !== ch.toLowerCase() || ASCENDERS.has(ch.toLowerCase())).length;
  const descenders = letters.filter((ch) => ch === ch.toLowerCase() && DESCENDERS.has(ch)).length;

  return {
    length: letters.length,
    repeated_letters: repeated,
    ascenders,
    descenders,
    counters,
    symmetry,
    distinctive_letters: distinctive,
    ligature_candidates: ligatures,
    notes,
  };
}

export function pronunciationFromSpelling(name: string): { syllables: number; rhythm_notes: string } {
  const syllables = countSyllables(name);
  const words = name.trim().split(/\s+/).filter(Boolean);
  return {
    syllables,
    rhythm_notes: words.length > 1
      ? words.length + "-word name with " + syllables + " syllable" + (syllables === 1 ? "" : "s")
      : syllables + " syllable" + (syllables === 1 ? "" : "s") + " counted from spelling",
  };
}
