import type { AvaCoverage } from "./ava-supervisor";
// The same line appears in text, in the transcript and in the approved
// speech script. Both speech and the interview checks need one final '?'.
// Examples are fictional and are never substituted for client statements.
type ExampleGuide = readonly [first: string, alternate: string, shortQuestion: string];

const examples: Record<string, ExampleGuide> = {
  brand: ["A line like “I run a bakery” works well.", "For example, “I teach people to swim.”", "What are you building?"],
  offer: ["A baker might say, “I sell bread.”", "For instance, “I teach evening classes.”", "What do you offer?"],
  founder: ["For example, “I used to teach.”", "Someone might say, “I learnt by helping a friend.”", "What experience brought you here?"],
  origin: ["One example is “I needed it myself.”", "For instance, “Friends kept asking for help.”", "What sparked the idea?"],
  launch: ["For example, “My home city.”", "Someone might say, “My region first.”", "Where are you starting?"],
  reach: ["For instance, “Nearby towns next.”", "It could be “Staying local.”", "Where might you expand later?"],
  audience: ["For example, “Nurses on night shifts.”", "Think of “a parent on the school run,” for instance.", "Who would buy first?"],
  need: ["Someone might say, “Waiting takes too long.”", "For example, “They need help choosing.”", "What do they struggle with?"],
  difference: ["For instance, “We deliver before dawn.”", "A tailor might say, “I include alterations.”", "Why would people choose you?"],
  competitors: ["For example, “A local independent seller.”", "It could be “Doing it themselves.”", "What would they choose instead?"],
  price: ["For example, “A special treat.”", "For instance, “Everyday prices.”", "How would you describe your prices?"],
  channels: ["For instance, “They order by message.”", "A maker might say, “At weekend markets.”", "How would someone order?"],
  values: ["One example is “We own our mistakes.”", "For instance, “Always pay suppliers fairly.”", "What matters most to you?"],
  personality: ["Think “a friend who tells it straight,” for example.", "For instance, “Quietly confident.”", "How should your brand sound?"],
  feeling: ["For example, “I feel understood.”", "Someone might say, “Ready to try again.”", "How should customers feel?"],
  vision: ["An example might be “Training other makers.”", "For instance, “A team of my own.”", "What would success look like?"],
  nameIdeas: ["For example, “I like the sound of Clover.”", "It could be “I only have a few letters.”", "What name ideas have you been considering?"],
  nameStyle: ["For instance, “Something short with cultural roots.”", "It could be “A completely made-up word.”", "What kind of name would feel right?"],
  namePlace: ["For example, “A part of my home country.”", "It could be “A city that inspires the brand.”", "Which country or place should the name draw from?"],
  nameCommunity: ["For example, “A particular language or a whole region.”", "You might say, “A local storytelling tradition.”", "Which community, language or tradition should guide the name?"],
  nameMeaning: ["For example, “The idea of a fresh start.”", "One idea is “A sense of belonging.”", "What meaning should the name carry?"],
  naming: ["For example, “Only the product needs a name.”", "Someone might say, “The name is settled.”", "What needs a name, if anything?"],
  ideas: ["A starting point could be “A word like breeze.”", "For instance, “A twist on the word glow.”", "What names have you considered?"],
  admired: ["For example, “I like names that rhyme.”", "Someone might say, “I like the sound of Echo.”", "Which names appeal to you?"],
  roots: ["For instance, “A word from my language.”", "It could be “A place I remember.”", "What story might the name carry?"],
  style: ["One example is “Short and playful.”", "For instance, “A familiar word with a twist.”", "What kind of name feels right?"],
  limits: ["For example, “Avoid tricky spellings.”", "Someone might say, “Nothing too formal.”", "What should the name avoid?"],
  // Give a way of answering, never a suggested resolution of a disputed claim.
  clarify: ["For example, “What I meant was…”", "You could start with “To be clear…”", "What should I understand here?"],
  review: ["For instance, “This looks familiar.”", "For example, “It feels too busy.”", "How does this detail work for you?"],
};

export const groupQuestions = {
  origin: "What experience of yours sparked the idea for this business?",
  launch: "Where do you see the business operating now and later?",
  personality: "How should your brand sound to make customers feel the way you want?",
  ideas: "What names do you like, including any rough ideas of your own?",
  style: "What kind of name appeals to you, perhaps one with a cultural connection?",
  price: "What would buying from you look like, from price to ordering?",
} as const;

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
      if (turn.question.endsWith(groupQuestions[field]) ||
          (field==="ideas" && turn.question.endsWith("What names have caught your eye, including any ideas of your own?")) ||
          (field==="style" && turn.question.endsWith("What style of name would suit your story or background?"))) result.add(paired[field]);
    }
  }
  return result;
}

const combined: Record<keyof typeof groupQuestions, readonly [string, string]> = {
  origin: ["For example, “Teaching showed me a gap in textbooks.”", "Someone might say, “As a chef I struggled to find spices.”"],
  launch: ["For instance, “Local now, nationwide later.”", "An example is “Our town first, then the region.”"],
  personality: ["Think “A calm voice that puts people at ease.”", "For instance, “Playful words that make people smile.”"],
  ideas: ["For example, “I like Dawn and thought of Daybreak.”", "Someone might say, “I like Echo and wrote down Ripple.”"],
  style: ["For instance, “A short word from my language.”", "Think “A playful nod to my hometown.”"],
  price: ["For example, “Everyday prices, ordered by phone.”", "Someone might say, “Premium, sold in person.”"],
};

const greeting = "Welcome to IMPRINT. I’m Ava, your brand strategist. ";
const visual = "A first visual review suggests a detail worth checking with you. ";
// Only use cues from the vetted question, never private notes or a client
// transcript. Keep speaker examples distinct from known brand facts.
const contextual: ReadonlyArray<readonly [string,RegExp,string,string]> = [
  ["audience", /\b(?:bookshops?|shops?|stores?|retailers?|parcels?|deliveries|stockists?)\b/i,
    "For example, “A shop owner.”", "Think of “a store manager,” for instance."],
  ["audience", /\b(?:offices?|businesses|managers?|companies|organisations?|clients?|teams?)\b/i,
    "For example, “The team lead.”", "It could be “Someone who handles orders.”"],
  ["audience", /\b(?:food|drinks?|meals?|tea|coffee|breakfast|lunch)\b/i,
    "For example, “A commuter in a hurry.”", "It could be “Someone starting early.”"],
  ["audience", /\b(?:beauty|skin|skincare|cleanser|makeup|salon|hair)\b/i,
    "For example, “A first-time buyer.”", "Think of “someone with a busy morning.”"],
  ["offer", /\b(?:drink|coffee|tea|milk|juice|flavou?r|packaging|form|format)\b/i,
    "For example, “Single servings.”", "Someone might say, “A box to share.”"],
  ["offer", /\b(?:service|book|booking|lesson|class|appointment|consultation)\b/i,
    "For instance, “A one-off session.”", "Someone might say, “Weekly lessons.”"],
  ["difference", /\b(?:taste|cup|drink|coffee|food|meal|flavou?r|tea)\b/i,
    "Think of a detail like “A lighter taste.”", "For instance, “Easier to prepare.”"],
  ["need", /\b(?:cup|drink|coffee|food|meal|tea)\b/i,
    "For instance, “It takes too long to make.”", "It could be “Too hard to find nearby.”"],
];
const prefixes = [...contextual.flatMap(([, ,a,b])=>[a,b]), ...Object.values(examples).flatMap(([a,b])=>[a,b]), ...Object.values(combined).flat()];
const intro = (q: string) => q.startsWith(greeting) ? greeting : q.startsWith(visual) ? visual : "";
function split(question: string) {
  const lead = intro(question);
  const rest = question.slice(lead.length);
  const prefix = prefixes.find(p=>rest.startsWith(p+" "));
  const sample = prefix ? prefix.slice(prefix.indexOf("“")+1,prefix.indexOf("”")).replace(/[.,…]+$/u,"") : "";
  return { lead, prefix, sample, body: prefix ? rest.slice(prefix.length+1) : rest };
}

// Strip only our own known lead-ins. Preserve quoted client wording and the
// actual question when comparing two prompts for repetition.
export function withoutExample(question: string): string {
  const { lead, body } = split(question);
  return lead + body;
}

export function withExample(field: string, question: string, variant=0, maxChars=220): string {
  if (!Object.hasOwn(examples,field) || !/^[^?？\r\n]+[?？]$/.test(question)) return question;
  const { lead, prefix, body } = split(question);
  const fits = (line: string) => line.length<=Math.min(maxChars,220) && line.trim().split(/\s+/).length<30;
  if (prefix && fits(question)) return question;
  const key = field as keyof typeof groupQuestions;
  const group = Object.hasOwn(groupQuestions,key) && body===groupQuestions[key];
  const context = lead===visual ? "review" :
    /^(?:I may have misunderstood |I want to get this right\.|I may have misheard )/.test(body) ? "clarify" : field;
  const guide = examples[context];
  const match = !group && contextual.find(([kind,pattern])=>kind===context && pattern.test(body));
  const pair = group ? combined[key] : match ? [match[2],match[3]] : guide;
  const preferred = variant % 2 === 0 ? 0 : 1;
  // The visual introduction is optional. Preserve the actual approved
  // question before falling back to a shorter question in the same scope.
  const asks = [lead+pair[preferred]+" "+body,lead+pair[1-preferred]+" "+body];
  if (lead===visual) asks.push(pair[preferred]+" "+body,pair[1-preferred]+" "+body);
  if (!group && body!==guide[2]) asks.push(lead+pair[preferred]+" "+guide[2],lead+pair[1-preferred]+" "+guide[2]);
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
  const { prefix, body, sample:phrase } = split(question);
  if (!prefix) return false;
  const sample = fold(phrase);
  const words = fold(text);
  if (!words) return false;
  if ([question,body,prefix,prefix+" "+body].some(s=>fold(s)===words) || words===sample) return true;
  const answer = fold(fullAnswer);
  if (contains(answer,sample)) {
    if (contains(sample,words)) return true;
    if (words===answer && /^(?:for example|for instance|like|eg|say|you said)$/.test(answer.slice(0,answer.indexOf(sample)).trim())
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
