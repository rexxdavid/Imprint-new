import type { AvaCoverage, AvaMemory, AvaTurn } from "./ava-supervisor";
// The same line appears in text, in the transcript and in the approved
// speech script. Both speech and the interview checks need one final '?'.
// Examples are fictional and are never substituted for client statements.
type ExampleGuide = readonly [first: string, alternate: string, shortQuestion: string];

// Each ending is spoken as part of the question. Keep the useful part first,
// including when the founder interrupts before hearing the illustration.
const examples: Record<string, ExampleGuide> = {
  brand: ["maybe “a little shop” or something else", "say “a service people can book online”", "What are you building?"],
  offer: ["maybe “a smaller version to try out”", "say “something made to order”", "What can people buy from you?"],
  founder: ["maybe “a skill you picked up at work”", "something like “helping a friend”", "What helped you get started?"],
  origin: ["maybe “a problem you had yourself”", "like “friends asking for help”", "What gave you the idea?"],
  launch: ["somewhere like “your own town”", "maybe “close to home”", "Where will you start?"],
  reach: ["maybe “the next town over”", "say “the rest of the country”", "Where might you go next?"],
  audience: ["maybe “someone on a lunch break”", "say “a parent doing the school run”", "Who would buy first?"],
  need: ["like “having to wait too long”", "maybe “not knowing which one to pick”", "What’s hard for them?"],
  difference: ["maybe “how easy it is to order”", "something like “getting help right away”", "Why would people choose you?"],
  competitors: ["maybe “the shop down the road”", "say “someone they already buy from”", "Who else could they buy from?"],
  price: ["say “an occasional treat”", "maybe “an everyday buy”", "How would you describe your prices?"],
  channels: ["with “a quick message” or another way", "maybe “through a website”", "How would someone order?"],
  values: ["like “always being on time”", "say “being honest about prices”", "What matters most to you?"],
  personality: ["maybe “a friend who tells it straight”", "say “someone who makes you laugh”", "Who should you sound like?"],
  feeling: ["maybe “a little more confident”", "say “ready to try again”", "How should customers feel?"],
  vision: ["maybe “people asking for you by name”", "something like “having a team of your own”", "What would success look like?"],
  nameIdeas: ["even “a word you like the sound of”", "maybe “just the first few letters”", "Any rough ideas for a name?"],
  nameStyle: ["maybe “short and playful”", "something like “a made-up word”", "What kind of name feels right?"],
  namePlace: ["maybe “a place you know well”", "say “a city you love”", "Which place should the name bring to mind?"],
  nameCommunity: ["maybe “a language spoken at home”", "something like “a story people tell there”", "Which community or language should the name reflect?"],
  nameMeaning: ["something like “a fresh start”", "maybe “feeling at home”", "What should the name mean?"],
  naming: ["maybe “just the product”", "say “the whole business”", "What needs a name, if anything?"],
  ideas: ["even “a word you keep coming back to”", "maybe “a twist on a familiar word”", "What names have you thought of?"],
  admired: ["say “names that rhyme”", "maybe “names that make you smile”", "Which names do you like?"],
  roots: ["maybe “a word from home”", "something like “a place you remember”", "What story could the name tell?"],
  style: ["something like “short and playful”", "maybe “a familiar word with a twist”", "What kind of name feels right?"],
  limits: ["like “tricky spellings”", "maybe “words that sound too formal”", "What should the name avoid?"],
  // Show how to clarify without suggesting either side of a disputed claim.
  clarify: ["starting with “What I meant was…”", "maybe starting with “To be clear…”", "What did you mean?"],
  review: ["maybe “a familiar shape”", "something like “a colour people remember”", "What stands out to you?"],
};

export const groupQuestions = {
  origin: "What happened at home or at work that gave you the idea?",
  launch: "Where would you like to sell first and later on?",
  personality: "When customers call, how should your voice make them feel?",
  ideas: "Any names you love or ideas of your own?",
  style: "What kind of name feels like you?",
  price: "How would I order and roughly what would I pay?",
} as const;

const earlierGroupQuestions = {
  origin: "What experience of yours sparked the idea for this business?",
  launch: "Where do you see the business operating now and later?",
  personality: "How should your brand sound to make customers feel the way you want?",
  ideas: "What names do you like, including any rough ideas of your own?",
  style: "What kind of name appeals to you, perhaps one with a cultural connection?",
  price: "What would buying from you look like, from price to ordering?",
} as const;

export const quickBuyingQuestion = "Roughly what would people pay and where can they buy?";
export const paired = { origin:"founder", launch:"reach", price:"channels",
  personality:"feeling", ideas:"admired", style:"roots" } as const;

// An invitation counts towards breadth, never as evidence. A question
// checking uncertain speech is separate, even when its focus is a real field.
export function invitedFields(
  turns:ReadonlyArray<{id:number;focus:string;question:string}>,
  checks:ReadonlyArray<{replyTurn?:number}>=[],
): Set<string> {
  const result = new Set<string>();
  const replies = new Set(checks.map(check=>check.replyTurn));
  for (const turn of turns) {
    if (replies.has(turn.id) || !turn.focus || !turn.question) continue;
    result.add(turn.focus);
    if (Object.hasOwn(paired,turn.focus)) {
      const field = turn.focus as keyof typeof paired;
      const body = withoutExample(turn.question);
      if ((field==="price" && body.endsWith(quickBuyingQuestion)) || body.endsWith(groupQuestions[field]) || body.endsWith(earlierGroupQuestions[field]) ||
          (field==="ideas" && body.endsWith("What names have caught your eye, including any ideas of your own?")) ||
          (field==="style" && body.endsWith("What style of name would suit your story or background?"))) result.add(paired[field]);
    }
  }
  return result;
}

const combined: Record<keyof typeof groupQuestions, readonly [string, string]> = {
  origin: ["maybe “a problem you kept running into”", "like “friends asking you to make something they couldn’t find”"],
  launch: ["say “near home first, then across the country”", "maybe “one town now, more towns later”"],
  personality: ["maybe “as relaxed as talking to a friend”", "like “someone’s ready to help straight away”"],
  ideas: ["even “a word you saved on your phone”", "maybe “a nickname you’ve played around with”"],
  style: ["maybe “a short word from home” or just a sound you love", "say “a fun twist on your town’s name” or something made up"],
  price: ["say “a small order by text for the price of lunch”", "maybe “a special treat bought in person”"],
};

const greeting = "Welcome to IMPRINT. I’m Ava, your brand strategist. ";
const visual = "A first visual review suggests a detail worth checking with you. ";
// Only use cues from the vetted question, never private notes or a client
// transcript. Keep speaker examples distinct from known brand facts.
const contextual: ReadonlyArray<readonly [string,RegExp,string,string]> = [
  ["brand", /\bwhat does your business do\b/i,
    "something like “make things to sell”", "maybe “teach people a skill”"],
  ["need", /\b(?:confusing|unclear|understand)\b/i,
    "maybe “unclear prices”", "something like “labels that are hard to read”"],
  ["difference", /\b(?:recognise|recognize|refresh|logo|packaging)\b/i,
    "say “a familiar colour”", "maybe “the shape of the logo”"],
  ["audience", /\b(?:coffee|tea|breakfast|lunch)\b/i,
    "maybe “someone on their way to work”", "say “someone taking a break with friends”"],
  ["audience", /\b(?:bookshops?|shops?|stores?|retailers?|parcels?|deliveries|stockists?)\b/i,
    "maybe “a shop owner”", "say “the person behind the counter”"],
  ["audience", /\b(?:which|what) (?:kind of |type of )?(?:businesses|companies|organisations)\b/i,
    "maybe “small family businesses”", "say “shops with a few staff”"],
  ["audience", /\b(?:offices?|businesses|managers?|companies|organisations?|clients?|teams?)\b/i,
    "say “the person who places the orders”", "maybe “the owner”"],
  ["audience", /\b(?:food|drinks?|meals?)\b/i,
    "maybe “someone with a busy morning”", "say “a family eating together”"],
  ["audience", /\b(?:beauty|skin|skincare|cleanser|makeup|salon|hair)\b/i,
    "maybe “someone trying it for the first time”", "say “someone with a busy morning”"],
  ["offer", /\b(?:flavou?r|taste)\b/i,
    "maybe “something a little sweet”", "say “a stronger taste”"],
  ["offer", /\b(?:bag|pack|packet|packaging|beans|ground|powder)\b/i,
    "say “a small bag to try”", "maybe “a box to share”"],
  ["offer", /\b(?:drinks?|coffee|tea|milk|juice|cups?)\b/i,
    "maybe “one cup at a time”", "say “a bottle to take home”"],
  ["offer", /\b(?:form|format|size)\b/i,
    "say “a small pack”", "maybe “a box to share”"],
  ["offer", /\b(?:service|book|booking|lesson|class|appointment|consultation)\b/i,
    "maybe “a short first visit”", "say “a quick call to get started”"],
  ["competitors", /\b(?:who|where)\b.*\b(?:coffee|tea|caf[eé])\b|\b(?:coffee|tea|caf[eé])\b.*\b(?:who|where)\b/i,
    "say “the café next door”", "maybe “a street vendor”"],
  ["competitors", /\b(?:coffee|tea|caf[eé])\b/i,
    "maybe “a drink from the next shop”", "say “something they make at home”"],
  ["competitors", /\b(?:what|which)\b/i,
    "maybe “something they already have at home”", "say “a cheaper option nearby”"],
  ["difference", /\b(?:taste|cup|drink|coffee|food|meal|flavou?r|tea)\b/i,
    "maybe “a smoother taste”", "something like “less time to make it”"],
  ["need", /\b(?:cup|drink|coffee|food|meal|tea)\b/i,
    "like “not having time to make it”", "maybe “trouble finding it nearby”"],
];

// Earlier interviews used a complete example before the question. Match only
// the exact phrases we shipped so an ordinary client quote stays untouched.
const earlierPrefixes = [
  "A line like “I run a bakery” works well.", "For example, “I teach people to swim.”",
  "A baker might say, “I sell bread.”", "For instance, “I teach evening classes.”",
  "For example, “I used to teach.”", "Someone might say, “I learnt by helping a friend.”",
  "One example is “I needed it myself.”", "For instance, “Friends kept asking for help.”",
  "For example, “My home city.”", "Someone might say, “My region first.”",
  "For instance, “Nearby towns next.”", "It could be “Staying local.”",
  "For example, “Nurses on night shifts.”", "Think of “a parent on the school run,” for instance.",
  "Someone might say, “Waiting takes too long.”", "For example, “They need help choosing.”",
  "For instance, “We deliver before dawn.”", "A tailor might say, “I include alterations.”",
  "For example, “A local independent seller.”", "It could be “Doing it themselves.”",
  "For example, “A special treat.”", "For instance, “Everyday prices.”",
  "For instance, “They order by message.”", "A maker might say, “At weekend markets.”",
  "One example is “We own our mistakes.”", "For instance, “Always pay suppliers fairly.”",
  "Think “a friend who tells it straight,” for example.", "For instance, “Quietly confident.”",
  "For example, “I feel understood.”", "Someone might say, “Ready to try again.”",
  "An example might be “Training other makers.”", "For instance, “A team of my own.”",
  "For example, “I like the sound of Clover.”", "It could be “I only have a few letters.”",
  "For instance, “Something short with cultural roots.”", "It could be “A completely made-up word.”",
  "For example, “A part of my home country.”", "It could be “A city that inspires the brand.”",
  "For example, “A particular language or a whole region.”", "You might say, “A local storytelling tradition.”",
  "For example, “The idea of a fresh start.”", "One idea is “A sense of belonging.”",
  "For example, “Only the product needs a name.”", "Someone might say, “The name is settled.”",
  "A starting point could be “A word like breeze.”", "For instance, “A twist on the word glow.”",
  "For example, “I like names that rhyme.”", "Someone might say, “I like the sound of Echo.”",
  "For instance, “A word from my language.”", "It could be “A place I remember.”",
  "One example is “Short and playful.”", "For instance, “A familiar word with a twist.”",
  "For example, “Avoid tricky spellings.”", "Someone might say, “Nothing too formal.”",
  "For example, “What I meant was…”", "You could start with “To be clear…”",
  "For instance, “This looks familiar.”", "For example, “It feels too busy.”",
  "For example, “Teaching showed me a gap in textbooks.”", "Someone might say, “As a chef I struggled to find spices.”",
  "For instance, “Local now, nationwide later.”", "An example is “Our town first, then the region.”",
  "Think “A calm voice that puts people at ease.”", "For instance, “Playful words that make people smile.”",
  "For example, “I like Dawn and thought of Daybreak.”", "Someone might say, “I like Echo and wrote down Ripple.”",
  "For instance, “A short word from my language.”", "Think “A playful nod to my hometown.”",
  "For example, “Everyday prices, ordered by phone.”", "Someone might say, “Premium, sold in person.”",
  "For example, “A shop owner.”", "Think of “a store manager,” for instance.",
  "For example, “The team lead.”", "It could be “Someone who handles orders.”",
  "For example, “A commuter in a hurry.”", "It could be “Someone starting early.”",
  "For example, “A first-time buyer.”", "Think of “someone with a busy morning.”",
  "For example, “Single servings.”", "Someone might say, “A box to share.”",
  "For instance, “A one-off session.”", "Someone might say, “Weekly lessons.”",
  "Think of a detail like “A lighter taste.”", "For instance, “Easier to prepare.”",
  "For instance, “It takes too long to make.”", "It could be “Too hard to find nearby.”",
];
const quickBuyingExamples = ["say “mid-range by text”", "maybe “a treat in store”"];
const endings = [...quickBuyingExamples,...contextual.flatMap(([, ,a,b])=>[a,b]), ...Object.values(examples).flatMap(([a,b])=>[a,b]), ...Object.values(combined).flat()];
const intro = (q: string) => q.startsWith(greeting) ? greeting : q.startsWith(visual) ? visual : "";
function split(question: string) {
  const lead = intro(question);
  const rest = question.slice(lead.length);
  const prefix = earlierPrefixes.find(p=>rest.startsWith(p+" "));
  const stem = rest.slice(0,-1);
  const ending = !prefix && /[?？]$/.test(rest) ? endings.find(p=>stem.endsWith(", "+p)) : undefined;
  const illustration = prefix ?? ending;
  const sample = illustration?.match(/“([^”]+)”/u)?.[1].replace(/[.,…]+$/u,"") ?? "";
  const body = prefix ? rest.slice(prefix.length+1) : ending ? stem.slice(0,-ending.length-2)+rest.slice(-1) : rest;
  return { lead, illustration, sample, body };
}

// Preserve the actual question for coverage, comparison and prompt history.
export function withoutExample(question: string): string {
  const { lead, body } = split(question);
  return lead + body;
}

export function withExample(field: string, question: string, variant=0, maxChars=220): string {
  if (!Object.hasOwn(examples,field) || !/^[^?？\r\n]+[?？]$/.test(question)) return question;
  const { lead, illustration, body } = split(question);
  const fits = (line: string) => line.length<=Math.min(maxChars,220) && line.trim().split(/\s+/).length<30;
  if (illustration && fits(question)) return question;
  const key = field as keyof typeof groupQuestions;
  const group = Object.hasOwn(groupQuestions,key) && body===groupQuestions[key];
  const context = lead===visual ? "review" :
    /^(?:I may have misunderstood |I want to get this right\.|I may have misheard )/.test(body) ? "clarify" : field;
  const guide = examples[context];
  const match = !group && contextual.find(([kind,pattern])=>kind===context && pattern.test(body));
  const pair = field==="price" && body===quickBuyingQuestion ? quickBuyingExamples : group ? combined[key] : match ? [match[2],match[3]] : guide;
  const preferred = variant % 2 === 0 ? 0 : 1;
  // The visual introduction is optional. Preserve the actual approved
  // question before falling back to a shorter question in the same scope.
  const illustrated = (q:string) => [pair[preferred],pair[1-preferred]].map(
    ending=>q.slice(0,-1)+", "+ending+q.slice(-1));
  const asks = illustrated(lead+body);
  if (lead===visual) asks.push(...illustrated(body));
  if (!group && body!==guide[2]) asks.push(...illustrated(lead+guide[2]));
  return asks.find(fits) ?? question;
}

const fold = (s: string) => s.toLowerCase().replace(/['’]/g,"").replace(/[^\p{L}\p{N}]+/gu," ").trim();
const contains = (s: string, words: string) => (" "+s+" ").includes(" "+words+" ");

export function sampleText(question: string): string {
  return split(question).sample;
}

// A suggestion containing a complete illustrative claim is not supported
// simply because another part of the suggestion mentions a cited fact.
export function exampleClaim(question: string, text: string): boolean {
  const sample = fold(sampleText(question));
  return !!sample && contains(fold(text),sample);
}

// Compare against only the example actually shown. Suppress a clipped quote
// from a copied phrase too, but allow independently supplied facts in the
// same reply. Never strip words out of the saved transcript.
export function exampleEcho(question: string, text: string, fullAnswer=text): boolean {
  const { illustration, body, sample:phrase } = split(question);
  // A question tied to a real detail may need no invented example. Speech
  // recognition can still echo the whole question back as an "answer".
  if (!illustration) return !!fold(question) && fold(fullAnswer)===fold(question);
  const sample = fold(phrase);
  const words = fold(text);
  if (!words) return false;
  if ([question,body,illustration,illustration+" "+body,body+" "+illustration].some(s=>fold(s)===words) || words===sample) return true;
  const answer = fold(fullAnswer);
  if (contains(answer,sample)) {
    if (contains(sample,words)) return true;
    if (words===answer && /^(?:for example|for instance|like|eg|say|you said|maybe|something like|someone like|even|starting with)$/.test(answer.slice(0,answer.indexOf(sample)).trim())
        && answer.endsWith(sample)) return true;
  }
  return false;
}

// Shared between topic selection and report projections.
export const fixedName = /\b(?:(?:i|we) (?:already have|have already (?:chosen|decided on|picked)) (?:a |the |our |my )?(?:brand |business )?name(?! (?:ideas?|options?|in mind|to consider|for|suggestions?|possibilities|candidates?|proposal)\b)(?![^.!?]*\b(?:but|new name|change|replace|rename|renaming|unsure|maybe|not sure)\b)|keep(?:ing)? (?:our |the |my |this )?(?:existing |current )?name|name (?:is |stays )(?:settled|final|fixed|unchanged)|nothing (?:else )?(?:needs naming|to name)|no (?:new |other )?nam(?:e|es|ing) (?:needed|brief)|no(?:t)? (?:need(?:ing)? )?(?:a )?(?:new name|renaming))\b/i;
// A brand mention alone does not open the naming brief.
export function namingInScope(row?:AvaCoverage) {
  if (!row || !["confirmed","corrected","planned","partial"].includes(row.status)) return false;
  if (row.evidence.some(({quote})=>!fixedName.test(quote) &&
      /\b(?:no (?:business |brand )?name (?:yet|so far)|(?:don['’]?t|do not) have (?:a |any )?(?:brand |business )?name(?: yet)?|haven['’]?t (?:chosen|picked|settled on|decided on) a name|still unnamed)\b/i.test(quote))) return true;
  if (row.status==="partial") return false;
  return row.evidence.some(({quote})=>!fixedName.test(quote) &&
    !/\b(?:no|never|don['’]?t|doesn['’]?t|do not|not)\b.{0,32}\b(?:rename|renaming|new name|change the name)\b/i.test(quote) &&
    /\b(?:new (?:[\w-]+ ){0,2}name|rename|renaming|needs? naming|need(?:s)? a name|want(?:s)? a name|name for|naming (?:a|the|my|our)|change (?:our |my |the )?name)\b/i.test(quote));
}

export function namingDetailsOpen(coverage:AvaCoverage[], startingFromScratch=false) {
  const naming = coverage.find(row=>row.field==="naming");
  return !!naming && !["declined","unknown","research","not_applicable","founder_note"].includes(naming.status) &&
    !coverage.some(row=>row.area>15 && row.status==="not_applicable") &&
    !naming.evidence.some(e=>fixedName.test(e.quote)) &&
    (startingFromScratch || namingInScope(naming) ||
      coverage.some(row=>row.area>15 && row.evidence.length && !["declined","unknown"].includes(row.status)));
}

const foldLanguage=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
let languageNames:Set<string>|undefined;
// Intl supports language names across regions. This is a hint for a bare
// reply, never an allowlist for a customer's explicit choice.
export function knownLanguage(label:string) {
  if (!languageNames) {
    const names=new Set(["efik","ibibio","ijaw","edo","tiv","pidgin","te reo maori","quechua","nahuatl"]);
    const labels=new Intl.DisplayNames(["en"],{type:"language",fallback:"none"});
    const alphabet="abcdefghijklmnopqrstuvwxyz";
    for (const a of alphabet) for (const b of alphabet) {
      const name=labels.of(a+b);
      if (name) names.add(foldLanguage(name));
    }
    languageNames=names;
  }
  return languageNames.has(foldLanguage(label));
}

// A direct request can use any script, including a multi-word language
// absent from the runtime locale data. Preserve the actual transcript span.
export function languageSpan(answer:string) {
  const clause=answer.trim().replace(/,\s*(?:um+|uh+),?\s*/gi," ").replace(/[ .!?;。！？]+$/u,"");
  if (!clause || /\b(?:avoid|no|never|not|without|don['’]?t|instead|skip|private|confidential|unknown|unsure|undecided|any|broad|surprise)\b/i.test(clause)) return;
  const clean=clause.split(/(?:[.!?;]|\b(?:and|but)\b)\s+(?=(?:I|we)\b)/i).at(-1)!
    .replace(/^(?:i|we)(?: want| prefer| would like|['’]d like| need)\s+/i,"")
    .replace(/^(?:it|(?:the |my |our )?(?:brand )?name) (?:to be )?(?=in )/i,"")
    .replace(/^(?:an? )?(?:(?:brand )?name |word )?(?=in )/i,"")
    .replace(/ please$/i,"");
  const explicit=/^in\s+/i.test(clean);
  const heard=clean.replace(/^(?:in|an?)\s+/i,"").replace(/ (?:name|word|language)(?: (?:that|from|with|meaning|inspired)\b.*)?$/i,"");
  if (!heard || heard.length>48 || !answer.includes(heard) ||
      !/^\p{L}[\p{L}\p{M}’'-]*(?: [\p{L}\p{M}’'-]+){0,4}$/u.test(heard)) return;
  const key=foldLanguage(heard);
  if (key==="your back") return explicit ? heard : undefined;
  if (knownLanguage(heard)) return heard;
  if (!explicit || /^(?:your back\b|a |an |the |my |our |simple |short |plain |one |two |this |that )/i.test(heard)) return;
  return heard;
}

// Ask for the spelling of a language the founder meant for the name.
// A likely recognition error is a reason to ask, never an automatic translation.
// Only return an exact transcript span. Never derive language from location or identity.
export function namingLanguage(m:AvaMemory, t:AvaTurn) {
  if (!["roots","style","naming","ideas"].includes(t.focus) ||
      !namingDetailsOpen(m.coverage,m.startingFromScratch) ||
      m.coverage.some(r=>["roots","style","naming"].includes(r.field) &&
        (["declined","contradiction","not_applicable"].includes(r.status) ||
         r.status==="corrected" && r.evidence.some(e=>e.turn>t.id))) ||
      m.voiceChecks?.some(c=>c.turn===t.id || c.replyTurn===t.id && c.status!=="clarified")) return;
  const declined=/\b(?:avoid|no|never|not|without|don['’]?t|no longer|instead|skip|rather not|no preference|any language|keep it broad)\b/i;
  if (declined.test(t.answer) || m.turns.some(next=>next.id>t.id &&
    ["roots","style","naming"].includes(next.focus) && declined.test(next.answer))) return;
  const heard=t.answer.split(/[.!?;。！？]/u).map(languageSpan).find(Boolean);
  if (!heard || exampleEcho(t.question,heard,t.answer)) return;
  if (m.turns.some(x=>x.mode==="write" && ["roots","style","naming","ideas"].includes(x.focus) &&
       (x.id>t.id || foldLanguage(x.answer).includes(foldLanguage(heard))))) return;
  return heard;
}
