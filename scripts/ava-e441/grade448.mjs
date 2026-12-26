// E448 synthetic speech only. The individual checks locate preserved details.
// Only the entire utterance can pass, even if all details occur somewhere.
function grade448(id, text) {
  if (!Number.isInteger(id) || id < 1 || id > 6 || typeof text !== 'string' ||
      !text.trim() || text.length > 512) return { match: false, checks: {} };

  // Limit equivalence to spelling and formatting variations of these samples.
  // Preserve other punctuation, especially signs, fractions and other currencies.
  const line = text.toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\bhasn't\b/g, 'has not')
    .replace(/\bwe've\b/g, 'we have')
    .replace(/\bi'd\b/g, 'i would')
    .replace(/\bforty[-‐‑ ]five thousand\b/g, '45000')
    .replace(/\b45(?:,000| thousand)\b/g, '45000')
    .replace(/\b45000\.00\b/g, '45000')
    .replace(/(?:₦|\bngn)\s*45000\b|\b45000\s*(?:naira\b|ngn\b|₦)/g, '45000 naira')
    .replace(/\b3\b/g, 'three')
    .replace(/\b5\b/g, 'five')
    .replace(/[.,!;:“”"]+/g, ' ')
    .replace(/\s+/g, ' ').trim();

  const samples = [
    { brand: 'morrow skin', launchNegated: 'has not launched yet' },
    { ambition: 'we want three shops', horizon: 'in five years', present: 'we have none today' },
    { brand: 'parcel relay', charge: 'charges 45000 naira', period: 'a month', location: 'in ibadan' },
    { start: 'we start in lagos', possibility: 'ilorin is only a possibility' },
    { refusal: 'i would rather not discuss', boundary: "the founder's background" },
    { keep: 'keep the name', refine: 'refine the logo', replace: 'and replace the packaging' },
  ];
  const sample = samples[id - 1];
  const checks = {};
  for (const [key, phrase] of Object.entries(sample)) {
    checks[key] = (' ' + line + ' ').includes(' ' + phrase + ' ');
  }
  return { match: line === Object.values(sample).join(' '), checks };
}
