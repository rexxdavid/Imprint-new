export type Guide = { tips: string[]; example: string };

export type QuestionDef = {
  id: number;
  ask: string;
  hint: string;
  /** mp3 key for the question line, when the shipped clip matches this wording. */
  clip: string | null;
  fields: string[];
  optional?: boolean;
  voiceParts?: { key: string; ask: string; hint: string; clip: string | null }[];
};

export const FIELD_LABELS: Record<string, string> = {
  brand: "What the brand is",
  offer: "Products and services",
  founder: "Founder background",
  origin: "Why it started",
  launch: "Where it starts",
  reach: "How far it could reach",
  audience: "Customers",
  need: "What's missing for customers",
  difference: "Why people should pick it",
  competitors: "Similar brands",
  price: "Price position",
  channels: "Where customers buy",
  values: "What the brand stands for",
  personality: "Personality",
  feeling: "How people should feel",
  vision: "Five-year picture",
  naming: "What we're naming",
  ideas: "Name ideas",
  admired: "Names they admire",
  roots: "Personal or cultural connection",
  style: "Name style",
  limits: "Words or styles to avoid",
};

export const QUESTIONS: QuestionDef[] = [
  {
    id: 1,
    ask: "Tell me about the brand you're building. What is it, and what's it all about?",
    hint: "Just talk about it the way you would to a friend: what you sell or do, who it's for, how it started. A rough answer is totally fine.",
    clip: "q0",
    fields: ["brand"],
  },
  {
    id: 2,
    ask: "What products or services will your brand offer people? Tell me a bit about each one.",
    hint: "Maybe it's clothing, food, beauty, a service, or an experience. Just list whatever comes to mind, even if the range isn't final yet.",
    clip: "q1",
    fields: ["offer"],
  },
  {
    id: 3,
    ask: "Tell me a little about yourself, the person behind this brand. What's your background, and what experiences have shaped you?",
    hint: "Share only what feels relevant, such as work you've done or experiences that led here. Private details can stay private.",
    clip: "nq3",
    fields: ["founder"],
    optional: true,
  },
  {
    id: 4,
    ask: "Is there a story behind why you started this brand?",
    hint: "It might be a moment, a memory, a person or a place, and if there isn't a big story, that's completely okay.",
    clip: "q3",
    fields: ["origin"],
    optional: true,
  },
  {
    id: 5,
    ask: "Where will your brand start, and how far would you eventually love it to reach?",
    hint: "Start with where the first customers will be, then say how far you'd love it to go. One city and a bigger dream is a perfect answer.",
    clip: "nq5",
    fields: ["launch", "reach"],
  },
  {
    id: 6,
    ask: "Who is the ideal customer for your brand? Describe what they're like.",
    hint: "Their age, their lifestyle, what they care about, or even one real person you picture buying from you.",
    clip: "q5",
    fields: ["audience"],
  },
  {
    id: 7,
    ask: "What's missing in your customers' lives that you want your brand to provide?",
    hint: "Think about the gap they feel, whether that's quality, price, style, or how a business buyer is treated. It can be different from what makes you stand out.",
    clip: "nq7",
    fields: ["need"],
  },
  {
    id: 8,
    ask: "When someone is choosing between your brand and another one, why should they pick yours?",
    hint: "Don't hold back here. Say what makes your brand special, even if it feels like bragging.",
    clip: "q7",
    fields: ["difference"],
  },
  {
    id: 9,
    ask: "Which other brands or businesses are doing something similar to yours?",
    hint: "Name any competitors or brands that come to mind, and if you're not sure, just say so.",
    clip: "q8",
    fields: ["competitors"],
    optional: true,
  },
  {
    id: 10,
    ask: "Let's talk about price. Will your brand be affordable, high-end, or somewhere in the middle? And where will customers buy from you?",
    hint: "Online, in a shop, at pop-ups, or through Instagram, wherever you picture your customers finding you.",
    clip: null,
    fields: ["price", "channels"],
    voiceParts: [
      {
        key: "price",
        ask: "Let's talk about price. Will your brand be affordable, high-end, or somewhere in the middle?",
        hint: "Affordable, high-end, or somewhere in the middle is enough. You don't need a finished price list.",
        clip: "nq10a",
      },
      {
        key: "channel",
        ask: "And where will customers buy from you?",
        hint: "Online, in a shop, at pop-ups, or through Instagram, wherever you picture your customers finding you.",
        clip: "nq10b",
      },
    ],
  },
  {
    id: 11,
    ask: "Besides making money, what do you want your brand to stand for?",
    hint: "Maybe it's honesty, community, sustainability, or something else you'd love people to say about you.",
    clip: "q10",
    fields: ["values"],
  },
  {
    id: 12,
    ask: "If your brand were a person walking into a room, what would people notice about them?",
    hint: "Maybe they turn heads, earn quiet respect, or make everyone feel at home. Describe it however you like.",
    clip: "q11",
    fields: ["personality"],
  },
  {
    id: 13,
    ask: "After someone has bought from your brand or worked with you, how do you want them to feel?",
    hint: "A word or two is enough, like happy, confident or cared for. You can also include how you want the experience to feel before they buy.",
    clip: "q12",
    fields: ["feeling"],
  },
  {
    id: 14,
    ask: "Let's dream a little. Imagine it's five years from now and your brand has done really well. What does it look like?",
    hint: "Where is it, who's buying from it, and what are people saying about it?",
    clip: "q13",
    fields: ["vision"],
  },
  {
    id: 15,
    ask: "Does your brand already have a name, or are we creating something new? What exactly are we naming?",
    hint: "If you already have a name you're keeping, say so. If we're naming something, tell me whether it's the whole business, a product, or a collection.",
    clip: "nq15",
    fields: ["naming"],
  },
  {
    id: 16,
    ask: "Do you already have any name ideas for your brand?",
    hint: "Even half-ideas, words you like, or sounds you keep coming back to are worth sharing. A finished name is not required.",
    clip: "q15",
    fields: ["ideas"],
    optional: true,
  },
  {
    id: 17,
    ask: "Which brand names do you love and wish you'd come up with, and what do you like about them?",
    hint: "They can be from any industry, like fashion, food, tech or anything else, and you can share as many as you like.",
    clip: "q16",
    fields: ["admired"],
  },
  {
    id: 18,
    ask: "Would you like your brand name to have a personal or cultural connection, or are you open to something completely different?",
    hint: "A family name, a word from your language, or a place is welcome, and so is something with no personal story at all.",
    clip: "nq18",
    fields: ["roots"],
    optional: true,
  },
  {
    id: 19,
    ask: "What kind of name feels right for your brand? Short and punchy, bold and expressive, or elegant and a little mysterious?",
    hint: "Pick one of those, mix them together, or describe a style of your own. You're not limited to those three.",
    clip: "q18",
    fields: ["style"],
  },
  {
    id: 20,
    ask: "Are there any words, sounds or styles you'd never want in your brand name?",
    hint: "Tell me anything that's a firm no for you, even small things, so we can steer clear of them.",
    clip: "q19",
    fields: ["limits"],
  },
];

export const LEAD: [string, string][] = [
  ["Great, let's begin!", "I'll start with the basics."],
  ["Thanks.", "Let's stay with your brand for a moment."],
  ["Okay, thank you.", "Now let's turn to you for a bit."],
  ["Lovely.", "Let's stay with you a little longer."],
  ["Thanks for sharing.", "One more about where your brand is headed."],
  ["Thank you, that's the foundations done.", "Now let's talk about the people you're doing this for."],
  ["Okay, thanks.", "Let's stay with your customers a little longer."],
  ["Lovely.", "Now, a question about what makes you stand out."],
  ["Thanks.", "Let's look at the other brands around yours for a moment."],
  ["Okay.", "Now a practical question about price and where people buy."],
  ["That's the people part done.", "Now for the fun bit: your brand's personality."],
  ["Thank you.", "Let's look at your brand's personality from another angle."],
  ["Lovely.", "This one's about the feeling behind it all."],
  ["Thanks for that.", "Let's look a little further ahead."],
  ["That's the personality part done.", "Now we're at the final stretch: names!"],
  ["Okay, thank you.", "Let's get into some ideas."],
  ["Lovely.", "Let's talk about some inspiration."],
  ["Thanks.", "This one's about where the name comes from."],
  ["Okay.", "Nearly there. Two to go."],
  ["Thank you.", "Last one, I promise."],
];

export const SKIP_REPLIES = [
  "No problem, we can circle back to that later.",
  "That's fine, you can come back to it any time.",
  "Okay, we'll leave that one.",
];
export const SKIP_KEYS = ["", "Not sure yet", "Not applicable"];

export const INTRO =
  "Hi, I'm Ava from Imprint! I'm going to ask you 20 questions about your brand. It usually takes about 15 minutes, and there are no wrong answers. Say as much or as little as you like, and skip anything you're not sure about.";
export const WRAP =
  "And that's everything. Thank you for taking the time. Next you can read back through your answers, change anything you like, and download the file to send to your Imprint consultant.";
export const NAME_KEPT_CLOSE =
  "You've already got a name you're keeping, so I've left the rest of the naming questions.";
export const Q12_FOLLOW_DEFAULT =
  "If you had to choose three words for how your brand comes across, what would they be? warm, clear and confident is only a starting point. Use it, change it, or give me three of your own.";

export const CHAPTERS = [
  { name: "Foundation", start: 1, end: 5 },
  { name: "Audience", start: 6, end: 10 },
  { name: "Personality", start: 11, end: 14 },
  { name: "Naming", start: 15, end: 20 },
];

export const FREEDOM_CHOICES = [
  "Stay close to my ideas",
  "Use my ideas as inspiration",
  "Surprise me",
  "Not sure yet",
] as const;

const EXAMPLE = "Example, fictional brand Harbour & Clay";

export const GUIDES: Record<number, Guide> = {
  1: {
    tips: [
      "Say what it is in one sentence, then who it's for.",
      "A rough origin is enough. You don't need the whole history.",
      "If the offer is still shifting, say so.",
    ],
    example: `${EXAMPLE}. "It's everyday ceramic tableware for people who want meals to feel a bit more considered. I started it in Lagos after I got tired of heavy imported sets."`,
  },
  2: {
    tips: [
      "Name each product or service, even if the list isn't final.",
      "One line on what each one is for helps a lot.",
      "Include services, not only physical things.",
    ],
    example: `${EXAMPLE}. "A dinner set, a smaller breakfast set, and a short commission for restaurants that want their own glaze."`,
  },
  3: {
    tips: [
      "This one is optional. Share only what you'd put on an about page.",
      "Work, training, or a relevant experience is plenty.",
      "You don't owe anyone a private story.",
    ],
    example: `${EXAMPLE}. "I trained in ceramics and spent years buying homeware for a retailer. That buying work showed me what was missing on the shelf."`,
  },
  4: {
    tips: [
      "A single moment is enough, and no story is a fine answer.",
      "It can be a person, a place, or a frustration.",
      "Skip it if you'd rather not go there.",
    ],
    example: `${EXAMPLE}. "I kept repairing the same cracked bowls in my kitchen and realised I wanted a set made for how we actually eat."`,
  },
  5: {
    tips: [
      "Separate where the first customers are from the bigger dream.",
      "A city, a country, or 'online first' all work.",
      "You can want a small start and a wide future.",
    ],
    example: `${EXAMPLE}. "We'll start with Lagos and a simple online shop. Eventually I'd love it in a few West African cities, not everywhere at once."`,
  },
  6: {
    tips: [
      "Describe one kind of customer, or more than one if you have them.",
      "Business buyers count. Say if you sell to people, companies, or both.",
      "Age, lifestyle, or one person you picture is enough.",
    ],
    example: `${EXAMPLE}. "Mostly people in their thirties setting up a first home, and a few small restaurants that want quiet, sturdy plates."`,
  },
  7: {
    tips: [
      "Talk about the gap they feel, not only what you sell.",
      "Quality, price, style, service, or being overlooked all count.",
      "This can be different from why you're better than a competitor.",
    ],
    example: `${EXAMPLE}. "Good everyday ceramics are either fragile imports or wedding-gift formal. People want something they can actually use on a Tuesday."`,
  },
  8: {
    tips: [
      "Say the reason you'd give a friend who was choosing.",
      "A specific detail beats a slogan.",
      "It's all right to be proud of it.",
    ],
    example: `${EXAMPLE}. "The clay body is made for hot water and daily washing, and the shapes stack in a small kitchen. It looks calm without being precious."`,
  },
  9: {
    tips: [
      "Names are useful, and 'I'm not sure' is a complete answer.",
      "They can be local or international.",
      "If you don't know the field yet, say so. Imprint can research it.",
    ],
    example: `${EXAMPLE}. "I admire a couple of European tableware studios, but I don't know the Lagos set well enough to name them yet."`,
  },
  10: {
    tips: [
      "Pick a feel for the price: accessible, middle, or high-end.",
      "Then say where someone actually buys it.",
      "A shop, a site, Instagram, markets, and trade orders can all be true.",
    ],
    example: `${EXAMPLE}. "Middle of the market, not luxury gifting. People will buy from the website, weekend markets, and a few stockists."`,
  },
  11: {
    tips: [
      "Choose what you'd want someone to repeat about you.",
      "One belief is enough. A few is fine.",
      "It doesn't have to sound like a poster.",
    ],
    example: `${EXAMPLE}. "Care for ordinary meals, honest materials, and making things that can be repaired instead of replaced."`,
  },
  12: {
    tips: [
      "Three words are a great answer if a scene feels hard.",
      "Say what people notice first: pace, warmth, confidence, quiet.",
      "You can reject a mood that doesn't fit.",
    ],
    example: `${EXAMPLE}. "Calm, capable, and a little bit formal. Not loud, and not cute."`,
  },
  13: {
    tips: [
      "A feeling after they've bought is enough.",
      "You can also say how you want it to feel before they decide.",
      "One word works. A tiny scene works too.",
    ],
    example: `${EXAMPLE}. "Before they buy, unhurried. Afterwards, proud of their table and sure the pieces will last."`,
  },
  14: {
    tips: [
      "Picture a normal good year, not a fantasy headline.",
      "Where is it, who buys, and what do people say?",
      "Rough is welcome.",
    ],
    example: `${EXAMPLE}. "A small studio in Lagos, two stockists in other cities, and people describing it as the set they use every day."`,
  },
  15: {
    tips: [
      "Say if a name already exists, and if you're keeping it.",
      "Say what the name has to cover: business, product, or collection.",
      "If nothing needs naming, say that plainly.",
    ],
    example: `${EXAMPLE}. "Harbour & Clay is the business name and we're keeping it. We might still name a hospitality line later."`,
  },
  16: {
    tips: [
      "Loose words, sounds, and half-ideas count.",
      "A finished name is not required.",
      "If you have no ideas yet, that's fine. Naming comes after discovery and research.",
    ],
    example: `${EXAMPLE}. "I keep coming back to short words about water and clay. Nothing I'd print yet."`,
  },
  17: {
    tips: [
      "Any industry is useful.",
      "Say what you like: the sound, the meaning, or how it looks.",
      "A few names are better than a long list you don't care about.",
    ],
    example: `${EXAMPLE}. "I love Aesop for the restraint, and a local bakery name that sounds like a person. Both feel specific."`,
  },
  18: {
    tips: [
      "A personal or cultural link is welcome, not required.",
      "You can want something with no private story.",
      "Mention language or pronunciation if that matters.",
    ],
    example: `${EXAMPLE}. "Open to either. If there's a link, I'd like it to be easy to say in English and Yoruba, but it doesn't have to come from my family."`,
  },
  19: {
    tips: [
      "Describe the style in your own words if the examples don't fit.",
      "You can mix short, bold, and elegant.",
      "You'll also choose how much freedom Imprint should take.",
    ],
    example: `${EXAMPLE}. "Short and calm. Two words at most. Not a pun, and not something that sounds like a luxury fashion house."`,
  },
  20: {
    tips: [
      "List firm nos: words, sounds, jokes, or styles.",
      "Small nos are useful.",
      "Not sure yet is fine.",
    ],
    example: `${EXAMPLE}. "No baby-talk, no 'artisan' as the name itself, and nothing that sounds like a beach club."`,
  },
};

export const ANSWER_PLACEHOLDERS: Record<number, string> = {
  1: "e.g. North & Nectar is a small honey company for people who want a jar that feels like a gift, even on a weekday.",
  2: "e.g. We make two honeys, a set of beeswax candles, and a short tasting at weekend markets.",
  3: "e.g. I kept bees with my uncle, then spent years in food retail. That is the part that shaped this.",
  4: "e.g. A neighbour asked to buy the jar from our kitchen table, and it grew from there. A short story is enough.",
  5: "e.g. We will start in one city, and I would love it in a few shops across the country later.",
  6: "e.g. People in their thirties setting up a first home, plus a few small cafes that want something local.",
  7: "e.g. Good honey is either a souvenir or a luxury gift. They want a jar they can actually use on toast.",
  8: "e.g. The flavour is specific to our hives, and the jar is meant to be used, not kept on a shelf.",
  9: "e.g. I keep thinking of a few local honey stalls and one calm food brand. I am not sure of every name.",
  10: "e.g. Middle of the market. People buy from the website, weekend markets, and a few independent shops.",
  11: "e.g. Care for the bees, honesty about where the honey comes from, and a product people finish rather than display.",
  12: "e.g. Calm, capable, and a little bit generous. Not loud, and not cute.",
  13: "e.g. Before they buy, unhurried. Afterwards, pleased they chose something they will use.",
  14: "e.g. A small workshop, two other cities stocking it, and people calling it the honey they actually finish.",
  15: "e.g. North & Nectar is the business name and we are keeping it. We might still name a seasonal line.",
  16: "e.g. Short words about light and nectar. Nothing I would print yet.",
  17: "e.g. I love Aesop for the restraint, and a bakery name that sounds like a person.",
  18: "e.g. Open to either. If there is a link, I want it easy to say, and it does not have to come from my family.",
  19: "e.g. Short and calm. Two words at most. Not a pun.",
  20: "e.g. No baby-talk, and nothing that sounds like a luxury fashion house.",
};

export const PRICE_PLACEHOLDER = "e.g. Middle of the market, closer to a nice gift than a luxury set.";
export const CHANNEL_PLACEHOLDER = "e.g. From the website, weekend markets, and a few independent shops.";
export const STATUS_PLACEHOLDERS = {
  name: "e.g. North & Nectar",
  website: "e.g. https://northandnectar.example",
  social: "e.g. Instagram @northandnectar",
};

export function questionById(id: number): QuestionDef {
  const found = QUESTIONS.find((item) => item.id === id);
  if (!found) throw new Error(`unknown question ${id}`);
  return found;
}

export function standardLead(id: number, previousAnswer: string): { text: string; clips: (string | null)[] } {
  const index = id - 1;
  const [ack, line] = LEAD[index];
  const skipAt = SKIP_KEYS.indexOf(previousAnswer.trim());
  if (id > 1 && skipAt >= 0) {
    return { text: `${SKIP_REPLIES[skipAt]} ${line}`.trim(), clips: [`s${skipAt}`, `l${index}`] };
  }
  return { text: `${ack} ${line}`.trim(), clips: [`a${index}`, `l${index}`] };
}

export function chapterFor(id: number): { name: string; index: number } {
  const index = CHAPTERS.findIndex((chapter) => id >= chapter.start && id <= chapter.end);
  return { name: CHAPTERS[Math.max(0, index)].name, index: Math.max(0, index) };
}
