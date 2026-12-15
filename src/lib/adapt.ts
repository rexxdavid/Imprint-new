import {
  ANSWER_PLACEHOLDERS,
  CHAPTERS,
  FIELD_LABELS,
  FREEDOM_CHOICES,
  GUIDES,
  INTRO,
  LEAD,
  NAME_KEPT_CLOSE,
  Q12_FOLLOW_DEFAULT,
  QUESTIONS,
  WRAP,
  questionById,
  standardLead,
  type Guide,
} from "./questions";
import { assetOf, nameIsKept, wantsNewName, type BrandStatus, emptyStatus } from "./status";

export type Mode = "write" | "voice";

export type SavedAnswer = {
  questionId: number;
  subKey: string;
  answer: string;
  source: string;
  presentedLead: string;
  presentedAsk: string;
  rawTranscript?: string;
};

export type Followup = {
  questionId: number;
  subKey: string;
  prompt: string;
  answer: string;
  source?: string;
  rawTranscript?: string;
};

export type ResearchFlag = { topic: string; note: string; questionId: number };
export type Suggestion = { text: string; questionId: number };

export type CoverageCell = { confidence: number; value: string; fromQuestion: number };
export type Coverage = Record<string, CoverageCell>;

export type VoiceStep = { clip?: string; say?: string };

export type Prompt = {
  phase: "question" | "followup" | "freedom" | "review";
  questionId: number;
  subKey: string;
  chapter: string;
  lead: string;
  ask: string;
  hint: string;
  steps: VoiceStep[];
  spoken: string;
  guide: Guide | null;
  choices: string[] | null;
  input: "text" | "split10" | "choice" | "none";
  aside: string;
  playIntro: boolean;
  placeholder: string;
};

export type HistoryItem = {
  questionId: number;
  lead: string;
  ask: string;
  answer: string;
  source: string;
  deferred: boolean;
  subs: { key: string; answer: string; source: string }[];
  followups: { prompt: string; answer: string }[];
};

export type SkipNote = { questionId: number; reason: string };

export type Derived = {
  coverage: Coverage;
  research: ResearchFlag[];
  suggestions: Suggestion[];
  nameLocked: boolean;
  namingScope: string;
  resolved: number[];
  skips: SkipNote[];
  history: HistoryItem[];
  prompt: Prompt;
  alsoNaming: boolean;
};

const AUDIENCE_LEAD = "I love that you've already told me about the people you're building this for.";
const AUDIENCE_ASK = "What would make them fall in love with your brand?";

export function isSkip(text: string): boolean {
  return /^(not sure( yet)?|n\/?a|not applicable|skip(ped)?( for now)?|unsure|i don't know|i dont know|don't know|do not know|no idea|idk|nothing|none)\.?$/i.test(
    text.trim(),
  );
}

function words(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function put(coverage: Coverage, key: string, confidence: number, value: string, fromQuestion: number) {
  if (confidence <= 0) return;
  const prev = coverage[key];
  if (!prev || confidence >= prev.confidence) {
    coverage[key] = { confidence, value: value.replace(/\s+/g, " ").trim().slice(0, 240), fromQuestion };
  }
}

function scan(text: string): Record<string, number> {
  const t = text.toLowerCase();
  const w = words(text);
  if (w < 6 || isSkip(text)) return {};
  const out: Record<string, number> = {};
  const add = (key: string, n: number) => {
    out[key] = Math.max(out[key] ?? 0, n);
  };
  if (/\b(we sell|we offer|i sell|i make|products?|services?|made-to-measure|ready-to-wear)\b/.test(t)) add("offer", 0.86);
  if (/\b(professionals|customers?|clients?|parents|students|women|men|restaurants|businesses)\b/.test(t)) add("audience", 0.86);
  if (/\b(affordable|luxury|premium|high-end|high end|mid-range|middle)\b/.test(t)) add("price", 0.86);
  if (/\b(instagram|online|website|shop|store|pop-up|popup|market|whatsapp|stockists?)\b/.test(t)) add("channels", 0.86);
  if (/\b(start|starting|launch|based in|first customers|open in)\b/.test(t)) add("launch", 0.84);
  if (/\b(eventually|worldwide|global|international|everywhere|expand|countries|other cities)\b/.test(t)) add("reach", 0.84);
  if (/\b(competitor|similar to|brands like|i admire)\b/.test(t)) add("competitors", 0.8);
  if (/\b(i trained|i studied|i spent|spent years|my background|before i began|years buying|years working|i worked as|ceramicist)\b/.test(t)) add("founder", 0.74);
  if (/\b(people i picture|neighbours|neighbors|first flat|first home|in their thirties|in their twenties|in their forties|ideal buyer)\b/.test(t)) add("audience", 0.74);
  if (/\b(wishing i had|wish i had|names i keep|thought of first|other brands|brands i like)\b/.test(t)) add("competitors", 0.74);
  const ignoreName = new Set(["This", "That", "They", "When", "With", "From", "Your", "Have", "Been", "Lagos", "London", "Paris", "Tuesday", "Monday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]);
  const namedBrands = [...text.matchAll(/\b[A-Z][a-z]{3,}\b/g)].map((match) => match[0]).filter((word) => !ignoreName.has(word));
  if (namedBrands.length > 0 && /\b(bakery|brand|studio|label|house|names)\b/.test(t)) add("competitors", 0.74);
  if (/\b(stand for|honesty|community|sustainab|believe in)\b/.test(t)) add("values", 0.8);
  return out;
}

function unknownCompetitors(text: string): boolean {
  return /don't know|do not know|not sure|no idea|none i|no competitors|i'm not sure|im not sure|don't have|do not have/i.test(text);
}

export function interpretNaming(text: string, status: BrandStatus): { locked: boolean; scope: string; alsoNaming: boolean } {
  const t = text.trim().toLowerCase();
  if (!t) return { locked: false, scope: "", alsoNaming: false };
  const product = /\b(product|collection|sub-brand|subbrand|line|sku)\b/.test(t);
  const nothingElse = /\b(nothing else|only the brand|just the brand|that's all|that is all|no need|don't need|do not need|keeping the name|keep the name|name is settled)\b/.test(t);
  const lockedPhrase = /\b(already (have|has) (a |the )?name|name is (already )?(locked|decided|approved|final)|keeping (the|our) name|not naming|don't need a name|do not need a name|no naming)\b/.test(t);
  const no = /^(no|nope|nothing|none)\b/.test(t);
  if (nameIsKept(status) && product && !nothingElse) return { locked: false, scope: "product", alsoNaming: true };
  if (nameIsKept(status) && (isSkip(text) || no || nothingElse || !product)) return { locked: true, scope: "none", alsoNaming: false };
  if (lockedPhrase && !product) return { locked: true, scope: "none", alsoNaming: false };
  if (product) return { locked: false, scope: /\bcollection\b/.test(t) ? "collection" : "product", alsoNaming: true };
  if (isSkip(text)) return { locked: false, scope: "", alsoNaming: false };
  return { locked: false, scope: "business", alsoNaming: wantsNewName(status) || nameIsKept(status) === false };
}

function rowsFor(answers: SavedAnswer[], questionId: number, subKey?: string): SavedAnswer[] {
  return answers.filter((row) => row.questionId === questionId && (subKey === undefined || row.subKey === subKey));
}

function realRow(answers: SavedAnswer[], questionId: number, subKey = ""): SavedAnswer | undefined {
  return rowsFor(answers, questionId, subKey).find((row) => row.source !== "deferred" && row.answer.trim() !== "");
}

function isDeferred(answers: SavedAnswer[], questionId: number): boolean {
  return rowsFor(answers, questionId).some((row) => row.source === "deferred") && !realRow(answers, questionId) && !realRow(answers, questionId, "price");
}

function corpus(answers: SavedAnswer[], followups: Followup[]): string {
  return [...answers.map((row) => row.answer), ...followups.map((item) => item.answer)].join("\n");
}

function absorbAnswer(coverage: Coverage, row: SavedAnswer) {
  if (row.source === "deferred" || isSkip(row.answer)) return;
  const question = questionById(row.questionId);
  const confidence = words(row.answer) >= 12 ? 0.9 : words(row.answer) >= 5 ? 0.72 : 0.45;
  if (row.questionId === 5) {
    const launch = /\b(start|starting|launch|based|first|locally|neighbourhood|neighborhood|city|lagos|online)\b/i.test(row.answer);
    const reach = /\b(eventually|world|global|international|everywhere|expand|countries|later|one day|far|cities)\b/i.test(row.answer);
    if (launch) put(coverage, "launch", 0.88, row.answer, 5);
    if (reach) put(coverage, "reach", 0.88, row.answer, 5);
    if (!launch && !reach && words(row.answer) >= 12) {
      put(coverage, "launch", 0.8, row.answer, 5);
      put(coverage, "reach", 0.8, row.answer, 5);
    }
  } else if (row.questionId === 10) {
    const field = row.subKey === "channel" ? "channels" : row.subKey === "price" ? "price" : "";
    if (field) put(coverage, field, Math.max(confidence, 0.72), row.answer, 10);
    if (!field) {
      for (const key of ["price", "channels"]) put(coverage, key, confidence, row.answer, 10);
    }
  } else {
    for (const field of question.fields) put(coverage, field, confidence, row.answer, row.questionId);
  }
  for (const [key, value] of Object.entries(scan(row.answer))) put(coverage, key, value, row.answer, row.questionId);
}

function followupText(q: number, answer: string, coverage: Coverage, all: string): string | null {
  if (isSkip(answer)) return null;
  const w = words(answer);
  const question = questionById(q);
  if (q === 4 || q === 16 || q === 18) return null;
  if (q === 9) {
    if (unknownCompetitors(answer)) return null;
    if (w < 4) return "Any names, even rough ones? If you're not sure, say so and Imprint will research the field.";
    return null;
  }
  if (q === 3 && w > 0 && w < 4) {
    return "If you'd like, add a little relevant background. If you'd rather not, say so and we'll leave it.";
  }
  if (q === 6 && (w < 5 || /^(people|everyone|anyone|customers?|all ages|everybody)\.?$/i.test(answer.trim()))) {
    return "That's completely fine. You might picture an age group, a neighbourhood, or a kind of business. Is there anyone you can see buying this? If not, we can leave it.";
  }
  if (q === 12 && w < 8) {
    const found = ["calm", "bold", "warm", "honest", "playful", "elegant", "modern", "local", "simple", "quiet", "sharp", "kind"].filter((word) =>
      new RegExp(`\\b${word}\\b`, "i").test(all),
    );
    const offer = found.length >= 3 ? found.slice(0, 3).join(", ") : "";
    if (!offer) return Q12_FOLLOW_DEFAULT;
    return `If you had to choose three words for how your brand comes across, what would they be? ${offer} is only a starting point. Use it, change it, or give me three of your own.`;
  }
  if (q === 13 && w < 10 && !/\b(happy|confident|cared|calm|proud|safe|excited|welcome|trusted|special|ease|relaxed|joy|seen|respected|unhurried|before)\b/i.test(answer)) {
    return "Before they buy, how do you want that experience to feel? A word or two is enough.";
  }
  if (q === 5) {
    const launch = coverage.launch?.confidence ?? 0;
    const reach = coverage.reach?.confidence ?? 0;
    if (launch >= 0.8 && reach < 0.55) return "How far would you eventually love it to reach?";
    if (reach >= 0.8 && launch < 0.55) return "Where will the brand start?";
  }
  if (q === 1 && w < 5) return "What do you sell or do, and who is it for? A rough answer is perfect.";
  if (!question.optional && w < 3) return "Tell me a little more, even if it's rough. Or say not sure yet.";
  return null;
}

function contentWords(text: string): string[] {
  const stop = new Set("about brand would could their there which where something people really already have from with your this that they them into just like more than then when what your".split(" "));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/[^A-Za-z]+/)) {
    const word = raw.trim();
    const key = word.toLowerCase();
    if (word.length < 4 || stop.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(word[0].toUpperCase() + word.slice(1).toLowerCase());
  }
  return out.slice(0, 4);
}

function makeSuggestions(text: string, questionId: number): Suggestion {
  const wordsFound = contentWords(text);
  if (wordsFound.length < 2) {
    return {
      questionId,
      text: "There isn't enough in the answers yet to combine into rough name ideas. Your consultant will explore names with you. Nothing here is saved as your answer.",
    };
  }
  const [a, b, c] = [wordsFound[0], wordsFound[1], wordsFound[2] ?? wordsFound[0]];
  return {
    questionId,
    text: `Rough combinations only, not a recommendation and not your answer: ${a}, ${a} & ${b}, ${b} ${c}.`,
  };
}

function q15Script(status: BrandStatus): { ask: string; hint: string } {
  const name = assetOf(status, "name");
  const detail = name.detail.trim();
  const base = questionById(15);
  if (wantsNewName(status)) {
    return {
      ask: "We'll create a new name. What should it cover: the whole business, one product, a collection, or something else?",
      hint: "If you're not sure yet, say so. We'll still keep going.",
    };
  }
  if (name.disposition === "keep") {
    return {
      ask: detail
        ? `We'll keep ${detail}. Do you also need a name for a product, a collection, or anything else?`
        : "We'll keep your brand name. Do you also need a name for a product, a collection, or anything else?",
      hint: "If this name is the only one you need, say so and we'll leave the naming questions.",
    };
  }
  if (name.disposition === "refine") {
    return {
      ask: detail
        ? `You'd like to refine ${detail}. Are we renaming the whole brand, or shaping a product or collection around it?`
        : "You'd like to refine the name you have. Are we working on the whole brand, a product, or a collection?",
      hint: base.hint,
    };
  }
  return { ask: base.ask, hint: base.hint };
}

function q6Ask(all: string): string {
  if (/\b(both|as well as|two kinds|another group|and also)\b/i.test(all)) {
    return "You might be speaking to more than one kind of customer. Who are they, and which matters most right now?";
  }
  if (/\b(b2b|businesses|companies|hotels|restaurants|retailers|wholesale|corporate|clients)\b/i.test(all)) {
    return "Who is the ideal client for your brand? If you serve more than one kind of business or person, describe each.";
  }
  return questionById(6).ask;
}

function clipSteps(text: string, clip: string | null): VoiceStep[] {
  return [clip ? { clip, say: text } : { say: text }];
}

function stepsForLead(questionId: number, previous: string, customLead: string | null): { lead: string; steps: VoiceStep[] } {
  if (customLead) return { lead: customLead, steps: [{ say: customLead }] };
  const standard = standardLead(questionId, previous);
  return { lead: standard.text, steps: standard.clips.filter((clip): clip is string => Boolean(clip)).map((clip) => ({ clip })) };
}

function withSpoken(prompt: Omit<Prompt, "spoken" | "placeholder"> & { placeholder?: string }): Prompt {
  const spoken = [prompt.lead, prompt.ask].filter(Boolean).join(" ");
  return { placeholder: prompt.placeholder ?? ANSWER_PLACEHOLDERS[prompt.questionId] ?? "", ...prompt, spoken };
}

export function fieldReport(questionId: number, coverage: Coverage) {
  const fields = questionById(questionId).fields.map((key) => ({
    key,
    label: FIELD_LABELS[key] ?? key,
    confidence: coverage[key]?.confidence ?? 0,
    value: coverage[key]?.value ?? "",
    fromQuestion: coverage[key]?.fromQuestion ?? 0,
  }));
  return { fields, missing: fields.filter((field) => field.confidence < 0.55).map((field) => field.label) };
}

export function derive(input: {
  answers: SavedAnswer[];
  followups: Followup[];
  freedom: string;
  mode: Mode;
  status?: BrandStatus;
  suggestions?: Suggestion[];
  coverageBoost?: Coverage;
}): Derived {
  const status = input.status ?? emptyStatus();
  const answers = input.answers;
  const followups = input.followups;
  const coverage: Coverage = {};
  for (const row of [...answers].sort((a, b) => a.questionId - b.questionId || a.subKey.localeCompare(b.subKey))) absorbAnswer(coverage, row);
  for (const item of followups) {
    if (!isSkip(item.answer)) {
      const row = realRow(answers, item.questionId, item.subKey) ?? realRow(answers, item.questionId);
      if (row) absorbAnswer(coverage, { ...row, answer: `${row.answer} ${item.answer}` });
    }
  }
  if (input.coverageBoost) {
    for (const [key, cell] of Object.entries(input.coverageBoost)) {
      if (!FIELD_LABELS[key]) continue;
      put(coverage, key, cell.confidence, cell.value, cell.fromQuestion);
    }
  }

  const q15 = realRow(answers, 15);
  const naming = q15 ? interpretNaming(q15.answer, status) : { locked: false, scope: "", alsoNaming: false };
  const nameLocked = Boolean(q15 && naming.locked && !naming.alsoNaming);
  const alsoNaming = Boolean(q15 && naming.alsoNaming);
  const all = corpus(answers, followups);
  const research: ResearchFlag[] = [];
  const q9 = realRow(answers, 9);
  if (q9 && unknownCompetitors(q9.answer)) {
    research.push({
      topic: "competitors",
      questionId: 9,
      note: "Client isn't sure which brands are similar. Imprint should research this rather than press for names.",
    });
  }

  let suggestions = [...(input.suggestions ?? [])];
  const askedForIdeas = [...answers.map((row) => row.answer), ...followups.map((item) => item.answer)].some((text) =>
    /\b(suggest|suggestion|what should (i|we) (call|name)|give me (a |some )?(names|ideas)|you (choose|pick|name))\b/i.test(text),
  );
  const q16 = realRow(answers, 16);
  const surprise = input.freedom === "Surprise me" && q16 && (isSkip(q16.answer) || /^(no|none|nothing|not yet)\b/i.test(q16.answer.trim()));
  if ((askedForIdeas || surprise) && suggestions.length === 0) {
    suggestions = [makeSuggestions(all, q16?.questionId ?? 16)];
  }

  const skips: SkipNote[] = [];
  const resolved: number[] = [];
  const hasFollow = (questionId: number, subKey = "") => followups.some((item) => item.questionId === questionId && item.subKey === subKey && item.answer.trim());

  const previousText = (questionId: number) => {
    const row = [...rowsFor(answers, questionId - 1)].sort((a, b) => a.subKey.localeCompare(b.subKey)).at(-1);
    if (!row) return "\u0000";
    return row.answer.trim();
  };

  const covered = (field: string, min = 0.82) => (coverage[field]?.confidence ?? 0) >= min;

  function skipReason(questionId: number): string | null {
    if (questionId === 1 || questionId === 15 || questionId === 10) return null;
    if (questionId >= 16 && nameLocked) return "The brand name is settled, and nothing else needs naming.";
    const fields = questionById(questionId).fields;
    if (fields.length > 0 && fields.every((field) => covered(field))) {
      return `Already covered: ${fields.map((field) => FIELD_LABELS[field]).join(", ")}.`;
    }
    return null;
  }

  function statusBridge(): string | null {
    if (status.startingFromScratch) return "We'll build this from the ground up.";
    const kept = status.assets.filter((item) => item.exists && item.disposition === "keep").map((item) => item.label.toLowerCase());
    if (kept.length) return `Thanks. I'll treat ${kept.slice(0, 3).join(", ")} as kept, and I won't ask you to start those from zero.`;
    if (status.assets.some((item) => item.exists)) {
      return "Thanks. I'll keep in mind what you already have, and I won't treat it as finished unless you said you want to keep it.";
    }
    return null;
  }

  function questionPrompt(questionId: number, subKey: string, leadCustom: string | null, ask: string, hint: string, clip: string | null, inputMode: Prompt["input"]): Prompt {
    const lead = stepsForLead(questionId, previousText(questionId), leadCustom);
    const passed = skips.filter((item) => item.questionId < questionId).slice(-2);
    const passedBridge =
      !leadCustom && passed.length > 0
        ? `You've already told me about ${passed
            .map((item) => (FIELD_LABELS[questionById(item.questionId).fields[0]] ?? "that").toLowerCase())
            .join(" and ")}, so I won't ask you to repeat it.`
        : null;
    const opening = questionId === 1 && !leadCustom ? statusBridge() : null;
    const researchLine =
      q9 &&
      unknownCompetitors(q9.answer) &&
      questionId > 9 &&
      !answers.some((row) => row.questionId > 9 && row.questionId < questionId && row.source !== "deferred" && row.answer.trim())
        ? "We'll look into the other brands in this space ourselves, so you don't have to have that list ready."
        : null;
    const askClip = clip && (ask === questionById(questionId).ask || questionById(questionId).voiceParts?.some((part) => part.ask === ask)) ? clip : null;
    const steps = [...lead.steps, ...clipSteps(ask, askClip)];
    for (const line of [researchLine, opening, passedBridge].filter((line): line is string => Boolean(line)).reverse()) steps.unshift({ say: line });
    const chapter = CHAPTERS.find((item) => questionId >= item.start && questionId <= item.end)?.name ?? "";
    const leadText = [researchLine, opening, passedBridge, lead.lead].filter(Boolean).join(" ");
    return withSpoken({
      phase: "question",
      questionId,
      subKey,
      chapter,
      lead: leadText,
      ask,
      hint,
      steps,
      guide: GUIDES[questionId] ?? null,
      choices: null,
      input: inputMode,
      aside: suggestions[0]?.text ?? "",
      playIntro: questionId === 1 && !answers.some((row) => row.answer.trim() && row.source !== "deferred"),
    });
  }

  let prompt: Prompt | null = null;

  const consider = (questionId: number) => {
    if (prompt) return;
    const reason = skipReason(questionId);
    const real = realRow(answers, questionId);
    if (reason && !real) {
      if (!resolved.includes(questionId)) {
        skips.push({ questionId, reason });
        resolved.push(questionId);
      }
      if (questionId === 19 && !nameLocked && !input.freedom) prompt = freedomPrompt(suggestions[0]?.text ?? "");
      return;
    }
    if (!real) {
      if (isDeferred(answers, questionId)) return;
      prompt = buildQuestion(questionId);
      return;
    }
    const follow = followupText(questionId, [real.answer, ...rowsFor(answers, questionId).map((row) => row.answer)].join(" "), coverage, all);
    if (follow && !hasFollow(questionId, real.subKey) && !hasFollow(questionId, "")) {
      prompt = withSpoken({
        phase: "followup",
        questionId,
        subKey: real.subKey,
        chapter: CHAPTERS.find((item) => questionId >= item.start && questionId <= item.end)?.name ?? "",
        lead: "One more, only if it's useful.",
        ask: follow,
        hint: questionById(questionId).hint,
        steps: [{ say: follow }],
        guide: GUIDES[questionId] ?? null,
        choices: null,
        input: "text",
        aside: "",
        playIntro: false,
      });
      return;
    }
    if (questionId === 19 && !input.freedom && !nameLocked) {
      prompt = freedomPrompt(suggestions[0]?.text ?? "");
      return;
    }
    resolved.push(questionId);
  };

  function buildQuestion(questionId: number): Prompt {
    const question = questionById(questionId);
    if (questionId === 7 && covered("audience") && !realRow(answers, 6)) {
      return questionPrompt(7, "", AUDIENCE_LEAD, AUDIENCE_ASK, question.hint, null, "text");
    }
    if (questionId === 15) {
      const script = q15Script(status);
      const clip = script.ask === question.ask ? question.clip : null;
      return questionPrompt(15, "", null, script.ask, script.hint, clip, "text");
    }
    if (questionId === 6 && !covered("audience", 0.55)) {
      const ask = q6Ask(all);
      return questionPrompt(6, "", null, ask, question.hint, ask === question.ask ? question.clip : null, "text");
    }
    if (questionId === 5 && covered("launch", 0.8) && !covered("reach", 0.55)) {
      return questionPrompt(5, "", null, "How far would you eventually love it to reach?", question.hint, null, "text");
    }
    if (questionId === 5 && covered("reach", 0.8) && !covered("launch", 0.55)) {
      return questionPrompt(5, "", null, "Where will your brand start?", question.hint, null, "text");
    }
    const partial = question.fields.find((field) => {
      const value = coverage[field]?.confidence ?? 0;
      return value >= 0.55 && value < 0.82;
    });
    if (partial && question.fields.length === 1) {
      return questionPrompt(questionId, "", null, `Is there anything else about ${FIELD_LABELS[partial].toLowerCase()} that I should hear?`, question.hint, null, "text");
    }
    const scopeNote = alsoNaming && questionId >= 16 ? "For this extra naming task, " : "";
    const ask = scopeNote ? `${scopeNote}${question.ask.charAt(0).toLowerCase()}${question.ask.slice(1)}` : question.ask;
    return questionPrompt(questionId, "", null, ask, question.hint, scopeNote ? null : question.clip, "text");
  }

  function freedomPrompt(aside: string): Prompt {
    return withSpoken({
      phase: "freedom",
      questionId: 19,
      subKey: "freedom",
      chapter: "Naming",
      lead: "One last thing about naming.",
      ask: "How much creative freedom should Imprint have with the name?",
      hint: "This sits beside the style you described. It doesn't limit you to the examples in the question.",
      steps: [{ say: "One last thing about naming. How much creative freedom should Imprint have with the name?" }],
      guide: null,
      choices: [...FREEDOM_CHOICES],
      input: "choice",
      aside,
      playIntro: false,
    });
  }

  for (const question of QUESTIONS) {
    if (prompt) break;
    if (question.id === 10) {
      const priceDone = Boolean(realRow(answers, 10, "price")) || covered("price");
      const channelDone = Boolean(realRow(answers, 10, "channel")) || covered("channels");
      const whole = rowsFor(answers, 10, "")[0];
      if (whole?.source === "deferred") continue;
      if (whole && whole.source !== "deferred" && whole.answer.trim()) {
        resolved.push(10);
        continue;
      }
      if (priceDone && channelDone) {
        if (!rowsFor(answers, 10).some((row) => row.source !== "deferred")) {
          skips.push({ questionId: 10, reason: "Price and where people buy were already covered." });
        }
        resolved.push(10);
        continue;
      }
      if (!priceDone && !channelDone && !rowsFor(answers, 10).length) {
        if (input.mode === "voice") {
          const part = question.voiceParts![0];
          prompt = questionPrompt(10, "price", null, part.ask, part.hint, part.clip, "text");
        } else {
          prompt = questionPrompt(10, "", null, question.ask, question.hint, null, "split10");
        }
        break;
      }
      if (!priceDone) {
        const part = question.voiceParts![0];
        prompt = questionPrompt(10, "price", null, part.ask, part.hint, part.clip, "text");
        break;
      }
      const part = question.voiceParts![1];
      const channelLead = input.mode === "voice" ? null : null;
      prompt = questionPrompt(10, "channel", channelLead, part.ask, part.hint, part.clip, "text");
      break;
    }
    consider(question.id);
  }

  if (!prompt) {
    const prefix = nameLocked ? NAME_KEPT_CLOSE : "";
    prompt = withSpoken({
      phase: "review",
      questionId: 20,
      subKey: "",
      chapter: "Naming",
      lead: prefix,
      ask: WRAP,
      hint: "",
      steps: prefix ? [{ say: prefix }, { clip: "wrap" }] : [{ clip: "wrap" }],
      guide: null,
      choices: null,
      input: "none",
      aside: suggestions[0]?.text ?? "",
      playIntro: false,
    });
  }

  const frontier = prompt.phase === "review" ? 21 : prompt.questionId;
  const history: HistoryItem[] = [];
  for (const question of QUESTIONS) {
    const showBecauseFollow = prompt.phase !== "question" && prompt.phase !== "review" && question.id === prompt.questionId;
    if (question.id > frontier) continue;
    if (question.id === frontier && !showBecauseFollow) continue;
    const group = rowsFor(answers, question.id);
    if (group.length === 0) continue;
    const main = group.find((row) => row.subKey === "") ?? group[0];
    const subs = group
      .filter((row) => row.subKey === "price" || row.subKey === "channel")
      .map((row) => ({ key: row.subKey, answer: row.answer, source: row.source }));
    const deferred = group.every((row) => row.source === "deferred" || !row.answer.trim());
    const combined = subs.length
      ? subs.map((sub) => `${sub.key === "price" ? "Price" : "Where they buy"}: ${sub.answer}`).join("\n")
      : main.answer;
    history.push({
      questionId: question.id,
      lead: main.presentedLead,
      ask: main.presentedAsk || question.ask,
      answer: deferred ? "" : combined,
      source: deferred ? "deferred" : main.source,
      deferred,
      subs,
      followups: followups.filter((item) => item.questionId === question.id).map((item) => ({ prompt: item.prompt, answer: item.answer })),
    });
  }

  return {
    coverage,
    research,
    suggestions,
    nameLocked,
    namingScope: naming.scope,
    resolved,
    skips,
    history,
    prompt,
    alsoNaming,
  };
}

export { INTRO, LEAD, WRAP };
