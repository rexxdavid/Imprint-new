import { createHash } from "node:crypto";
import {
  FIELD_LABELS,
  FREEDOM_CHOICES,
  INTRO,
  LEAD,
  NAME_KEPT_CLOSE,
  Q12_FOLLOW_DEFAULT,
  QUESTIONS,
  SKIP_REPLIES,
  WRAP,
  standardLead,
} from "./questions";
import { STATUS_HEADING, STATUS_SPOKEN, STATUS_SUB } from "./status";

export const FREEDOM_LEAD = "One last thing about naming.";
export const FREEDOM_ASK = "How much creative freedom should Imprint have with the name?";
export const FOLLOW_LEAD = "One more, only if it's useful.";
export const AUDIENCE_LEAD = "I love that you've already told me about the people you're building this for.";
export const AUDIENCE_ASK = "What would make them fall in love with your brand?";
export const RESEARCH_LINE = "We'll look into the other brands in this space ourselves, so you don't have to have that list ready.";
export const FROM_SCRATCH = "We'll build this from the ground up.";
export const KEEP_GENERIC = "Thanks. I'll keep in mind what you already have, and I won't treat it as finished unless you said you want to keep it.";
export const Q6_MANY = "You might be speaking to more than one kind of customer. Who are they, and which matters most right now?";
export const Q6_B2B = "Who is the ideal client for your brand? If you serve more than one kind of business or person, describe each.";
export const Q15_NEW = "We'll create a new name. What should it cover: the whole business, one product, a collection, or something else?";
export const Q15_KEEP = "We'll keep your brand name. Do you also need a name for a product, a collection, or anything else?";
export const Q15_REFINE = "You'd like to refine the name you have. Are we working on the whole brand, a product, or a collection?";
export const Q5_REACH = "How far would you eventually love it to reach?";
export const Q5_START = "Where will your brand start?";
export const Q5_START_ALT = "Where will the brand start?";

const FOLLOW_UPS = [
  "Any names, even rough ones? If you're not sure, say so and Imprint will research the field.",
  "If you'd like, add a little relevant background. If you'd rather not, say so and we'll leave it.",
  "That's completely fine. You might picture an age group, a neighbourhood, or a kind of business. Is there anyone you can see buying this? If not, we can leave it.",
  "Before they buy, how do you want that experience to feel? A word or two is enough.",
  "What do you sell or do, and who is it for? A rough answer is perfect.",
  "Tell me a little more, even if it's rough. Or say not sure yet.",
];

export function fixedVoiceLines(): string[] {
  const lines = new Set<string>([
    INTRO,
    WRAP,
    NAME_KEPT_CLOSE,
    Q12_FOLLOW_DEFAULT,
    STATUS_HEADING,
    STATUS_SUB,
    STATUS_SPOKEN,
    FREEDOM_LEAD,
    FREEDOM_ASK,
    `${FREEDOM_LEAD} ${FREEDOM_ASK}`,
    FOLLOW_LEAD,
    AUDIENCE_LEAD,
    AUDIENCE_ASK,
    RESEARCH_LINE,
    FROM_SCRATCH,
    KEEP_GENERIC,
    Q6_MANY,
    Q6_B2B,
    Q15_NEW,
    Q15_KEEP,
    Q15_REFINE,
    Q5_REACH,
    Q5_START,
    Q5_START_ALT,
    ...FOLLOW_UPS,
    ...FREEDOM_CHOICES,
  ]);
  for (const question of QUESTIONS) {
    lines.add(question.ask);
    for (const part of question.voiceParts ?? []) lines.add(part.ask);
  }
  for (const label of Object.values(FIELD_LABELS)) {
    lines.add(`Is there anything else about ${label.toLowerCase()} that I should hear?`);
  }
  for (let id = 1; id <= 20; id++) {
    lines.add(standardLead(id, "\u0000").text);
    for (const reply of ["", "Not sure yet", "Not applicable"]) lines.add(standardLead(id, reply).text);
  }
  for (const reply of SKIP_REPLIES) lines.add(reply);
  for (const [ack, line] of LEAD) {
    lines.add(ack);
    lines.add(line);
    lines.add(`${ack} ${line}`.trim());
  }
  return [...lines].filter((line) => line.trim().length > 0);
}

export function voiceHash(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}
