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

export const FREEDOM_LEAD = "A quick one about your name.";
export const FREEDOM_ASK = "How free should we be with your name ideas?";
export const FOLLOW_LEAD = "Just one more thing.";
export const AUDIENCE_LEAD = "I love that you've already told me about the people you're building this for.";
export const AUDIENCE_ASK = "What would make them fall in love with your brand?";
export const RESEARCH_LINE = "We'll look into the other brands in this space ourselves, so you don't have to have that list ready.";
export const FROM_SCRATCH = "We'll build this from the ground up.";
export const KEEP_GENERIC = "Thanks. I'll keep in mind what you already have, and I won't treat it as finished unless you said you want to keep it.";
export const Q6_MANY = "Who are your different customers, and who comes first?";
export const Q6_B2B = "What kind of people or businesses do you want to work with?";
export const Q15_NEW = "What are we naming: your business, a product, or something else?";
export const Q15_KEEP = "We'll keep your brand name. Do you need any other names, perhaps for a product or collection?";
export const Q15_REFINE = "You want to change your name a little. What are we naming?";
export const Q5_REACH = "Where else would you love to sell one day?";
export const Q5_START = "Where will your brand start?";
export const Q5_START_ALT = "Where will the brand start?";

const FOLLOW_UPS = [
  "Any names come to mind? If not, we can look into it.",
  "Is there anything else you'd like me to know about you?",
  "Can you picture someone buying from you? It's fine if you're not sure.",
  "How should people feel before they buy?",
  "What do you sell or do, and who is it for?",
  "Can you tell me a little more? It's fine if you're not sure.",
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
