// Shared by the form and the trusted intake boundaries. Reject a whole reply
// so rejected content cannot become evidence or alter a quote.
// Explicit markers may touch either side of a word. Bare "at" and "dot"
// must be separate words. Normalize only a screening copy, never the reply.
const atMarker = /\(\s*at\s*\)|\[\s*at\s*\]|\{\s*at\s*\}/gi;
const dotMarker = /\(\s*dot\s*\)|\[\s*dot\s*\]|\{\s*dot\s*\}/gi;
const address = /[\p{L}\p{M}\p{N}._%+'-]\s*@\s*[\p{L}\p{N}-]+\s*(?:\.|\bdot\b)\s*(?:[\p{N}-]+\.)*[\p{N}-]*\p{L}|\bmailto:\s*\S+@/iu;
// A suffix need not be in a fixed dictionary. A full stop followed by
// the next sentence and decimal quantities are not address separators.
const spokenAddress = /[\p{L}\p{M}\p{N}]\s+at\s+[\p{L}\p{N}-]{1,63}(?:\s+dot\s+|\s+\.\s*|\.)(?:[\p{L}\p{N}-]{1,63}\.)*\p{L}{2,63}(?![\p{L}\p{N}-])/iu;
// The spacing in "example. com" is ambiguous with a sentence break. Only
// join familiar endings in this case, retaining the capitalization cue.
const separatedSuffix = /[\p{L}\p{M}\p{N}]\s+[Aa][Tt]\s+[\p{L}\p{N}-]{1,63}\.\s+(?:com|net|org|io|co|edu|biz|ai|ng|uk|us|ca|dev|me|info|app|in|de|fr|test|invalid|studio)\b/u;
const token = /\b(?:sk-(?:or-v1-|proj-|ant-)?[a-z0-9_-]{8,}|(?:[srp]k|whsec)_(?:(?:live|test)_)?[a-z0-9_-]{8,}|gh[pousr]_[a-z0-9_]{6,}|github_pat_[a-z0-9_]+|glpat-[a-z0-9_-]{6,}|xox[baprs]-[a-z0-9-]{6,}|(?:npm|hf)_[a-z0-9]{10,}|(?:AKIA|ASIA)[A-Z0-9]{16}|AIza[a-z0-9_-]{20,}|SG\.[\w-]{10,}\.[\w-]{10,}|eyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]{5,})/i;
const configuredSecret = /\b(?:[a-z][a-z0-9]*_)+(?:api_key|client_secret|access_key(?:_id)?|token|password|secret|private_key)\b["']?\s*[:=]\s*\S+/i;
const credential = /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|\b(?:bearer|authorization\s*:\s*basic)\s+\S+|\b(?:api[ _-]?key|access[ _-]?token|auth[ _-]?token|client[ _-]?secret|private[ _-]?key|secret[ _-]?key|password|passcode|passwd|pwd)\b["']?\s*(?:[:=]|\bis\b)\s*\S+|\b(?:token|secret)\b["']?\s*[:=]\s*\S+|\b(?:api[ _-]?key|access[ _-]?token|private[ _-]?key|password)\s+[\w.-]*\d[\w.-]{3,}/i;
const phoneContext = /\b(?:call|text|whats ?app|phone|mobile|telephone|tel|contact|reach me|my number|sms)\b[^.!?\n]{0,28}$/i;
const currency = /(?:\p{Sc}|\b(?:usd|eur|gbp|ngn|cad|inr|naira|dollars?|pounds?|euros?))\s*$/iu;
const quantity = /^\s*(?:\p{Sc}|(?:usd|eur|gbp|ngn|cad|inr|naira|dollars?|pounds?|euros?|units?|orders?|customers?|items?|products?|copies|people|sales|pieces|visits|views|kg|ml)\b)/iu;
const digits: Record<string,string> = {zero:"0",oh:"0",one:"1",two:"2",three:"3",four:"4",five:"5",six:"6",seven:"7",eight:"8",nine:"9"};

function phone(text:string) {
  // Speech recognizers can mix words and digits. Only the screening copy changes.
  const input=text
    .replace(/\b(?:19|20)\d\d[-.](?:0[1-9]|1[0-2])[-.](?:0[1-9]|[12]\d|3[01])\b/g," date ")
    .replace(/\b(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)\b/gi,s=>digits[s.toLowerCase()]);
  for (const m of input.matchAll(/(?:\+\s*|\(\s*)?\d(?:[\s().-]{0,5}\d){6,15}/g)) {
    const value=m[0], n=value.replace(/\D/g,"").length;
    const start=m.index ?? 0;
    const left=input.slice(Math.max(0,start-48),start);
    if (phoneContext.test(left) || value.startsWith("+")) return true;
    if (currency.test(left) || quantity.test(input.slice(start+value.length))) continue;
    if (n>=10 || /^\d{3}[-. ]\d{4}$/.test(value)) return true;
  }
  return false;
}

export function privateAvaText(value:string):boolean {
  const text=value.normalize("NFKC").replace(/\p{Cf}/gu,"").replace(/[‐‑‒–—−]/g,"-")
    .replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)&15));
  const contact=text.replace(atMarker,"@").replace(dotMarker," dot ");
  if (address.test(contact) || separatedSuffix.test(contact)) return true;
  // Common design instructions can also contain both marker words.
  const spoken=contact.replace(/\bat\s+(?:(?:the|a|this|that)\s+dot\s+(?:on|above|below|where|next|beside)|polka\s+dot\s+(?:patterns?|prints?|dresses))\b/gi," ");
  return spokenAddress.test(spoken) || token.test(text) || configuredSecret.test(text) || credential.test(text) || phone(text);
}

// A category can legitimately describe phone repairs. Keep blocking stray
// contact cues and check the entire term, including digits after a safe noun.
export function unsafePublicContact(value:string):boolean {
  return privateAvaText(value) ||
    /\bphone\b(?![ -]+(?:(?:screen|battery)[ -]+)?(?:repairs?|replacement[s]?|accessories|cases?|chargers?|recycling|refurbishment)\b)/i.test(value) ||
    /(?:\p{Nd}[\s().+-]*){7}/u.test(value);
}
