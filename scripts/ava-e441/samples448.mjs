// Only immutable, independently rebuilt synthetic speech. Never accept paths,
// prompts or recordings from an operator. No answer words go to the service.
async function phrases448({guard, result, requireSafe}) {
  const identities = [["e596500b29fd6ff0d643d7adf97ceec2198698b73b7570142ac5dd72648ef47f",26948],["1a879fad4940af20bb5c41364ba7495126f3044c55d3d96c3ed15b9327f55199",50171],["c9789adb09bf5719d64ed2b9abdd36162fa37bcc4ac39e6658290586f76077c8",51537],["518fedcc55196d0f730a2c042cec9cd906bfd7962b68d6333c3e3b44eee22955",44697],["d4b4a411d699bdcc5569cad3e7261003b45a0e24a36e9e3aaf93d9c0e5ca54ab",35996],["602d7d0dc6ee8525baa09330fa079988e80726b9e84187d78d17f81d8d3174d9",49972]];
  const blobs = phraseFixtures();
  requireSafe(blobs.length === 6);
  const crypto = process.getBuiltinModule('node:crypto');
  const zlib = process.getBuiltinModule('node:zlib');
  for (const [i,b] of blobs.entries()) {
    requireSafe(crypto.createHash('sha256').update(b).digest('hex') === identities[i][0]);
  }
  const key = process.env.IMPRINT_OPENROUTER_API_KEY;
  result.samples = [];
  result.sampleAttempts = 0;
  result.maxSamples = 6;
  result.maxSampleEstimateUSD = 0.012;
  let total = 0;
  for (const [i,b] of blobs.entries()) {
    guard();
    requireSafe(result.keyGuardVerified && result.sampleAttempts < 6 && total + .002 <= .01200001);
    const signal = AbortSignal.timeout(17000);
    const route = await transcriptionRoute(key,signal);
    requireSafe(route.verified);
    const source = zlib.inflateSync(Buffer.from(b,'base64'),{maxOutputLength:60000});
    const n = source.length * 4;
    requireSafe(source.length === identities[i][1] && n > 48000 && n <= 240000);
    const wav = Buffer.alloc(44+n);
    const decode = x=>Math.round(Math.sign(x)*32767*(256**(Math.abs(x)/127)-1)/255);
    for (let j=0;j<source.length;j++) {
      const a=decode(source[j]-128), b=decode((source[j+1] ?? source[j])-128);
      wav.writeInt16LE(a,44+j*4);
      wav.writeInt16LE(Math.round((a+b)/2),46+j*4);
    }
    const start = Date.now();
    try {
      ++result.sampleAttempts;
      const {transcript,usage:u}=await transcribe(wav,n,key,signal);
      requireSafe(u.transcriptionModel===TRANSCRIBE && u.transcriptionExpectedProvider==='Azure' &&
        [null,'Azure'].includes(u.transcriptionProvider) && u.transcriptionEstimatedUsd>0 &&
        u.transcriptionEstimatedUsd<=.002);
      total += u.transcriptionEstimatedUsd;
      // Only synthetic speech may appear in this private receipt. Avoid raw
      // server payloads, URLs, markup, control bytes, credentials or IDs.
      const safe = printable448(transcript,key);
      const {match,checks}=grade448(i+1,safe);
      result.samples.push({id:i+1,text:safe,match,checks,ms:Date.now()-start,seconds:u.transcriptionSeconds,
        cost:u.transcriptionCostUsd,provider:u.transcriptionProvider,tokens:u.transcriptionTokens,
        input:u.transcriptionInputTokens,output:u.transcriptionOutputTokens});
    } finally { wav.fill(0); source.fill(0); }
  }
  result.sampleEstimateUSD=total;
  result.sampleMatches=result.samples.filter(s=>s.match).length;
}

function printable448(text,key) {
  const safe = typeof text==='string' && /^[\p{L}\p{M}0-9 .,!?;:₦'’“”"–—‐‑-]{1,180}$/u.test(text) &&
    !text.includes(key) && !/\d{8}|[a-z0-9_-]{30}|bearer|password|secret|private|https?|sk[-_]/i.test(text);
  return safe ? text : '[withheld]';
}
