import type { NamingBrief, NamingHero, NamingRound } from "./naming-types";
import {
  approveLocal, illustrationKey, reviewComposition, sanitizeComposition,
  type ApprovedIllustration, type Motif,
} from "./naming-illustration";

export type ArtDirection = {
  motif: Motif;
  subject: string;
  personality: string;
  title: string;
  emphasis: string;
  scenario: string;
  intro: string;
  congratulations: string;
  packTop: string;
  packBottom: string;
  groups: string[];
  palette: NamingHero["palette"];
  dna: string;
  key: string;
};

type BriefLike = Pick<NamingBrief, "scope"|"mode"|"evidence"|"language"> & {
  preferences?: NamingBrief["preferences"];
};

const excerpt = (line:string) => line.split(" · ").slice(2).join(" · ").trim();

function haystack(brief:BriefLike) {
  return [
    brief.scope.subcategory, brief.scope.businessModel, brief.scope.job, brief.scope.character,
    brief.scope.audience, brief.scope.channels, brief.preferences?.notes ?? "",
    ...brief.evidence.map(excerpt),
  ].join(" ");
}

export function classifyMotif(brief:BriefLike): Motif {
  const subject = brief.scope.subcategory.trim();
  const text = haystack(brief);
  if (/\b(?:furniture|coffee[- ]tables?)\b/i.test(subject)) return "property";
  if (/\b(?:architects?|architecture|architectural|interiors?|building design)\b/i.test(subject+" "+text)) return "architecture";
  if (/\b(?:property|real estate|construction|housing)\b/i.test(subject)) return "property";
  if (/\b(?:baker(?:y|ies)|bread|pastr(?:y|ies)|baked goods|cakes?|croissants?)\b/i.test(subject)) return "bakery";
  if (/\b(?:coffee|espresso|latte|cappuccino|cafe)\b|\bcafé(?!\p{L})/iu.test(subject)) return "coffee";
  if (/\b(?:snacks?|chips|crisps|confectionery|biscuits?|chocolates?|popcorn|peanuts?)\b/i.test(subject)) return "food";
  if (/\b(?:food|meals?|restaurants?|catering|takeaway|dining|groceries|drinks?|juice|beverages?)\b/i.test(subject)) return "food";
  if (/\b(?:fintech|payments?|finance|financial|banking|lending|insurance|accounting|bookkeeping)\b/i.test(subject+" "+text)) return "fintech";
  if (/\b(?:software|apps?|ai|productivity|technology|tech|saas|platform|digital tools?)\b/i.test(subject)) return "tech";
  if (/\b(?:fashion|clothing|footwear|apparel|accessories|jewell?ery|shoes?|bags?)\b/i.test(subject)) return "fashion";
  if (/\b(?:skin ?care|hair ?care|beauty|cosmetics|makeup|fragrance|perfume)\b/i.test(subject)) return "skincare";
  if (/\b(?:travel|tourism|hotels?|hospitality|holidays?|tours?|flights?)\b/i.test(subject)) return "travel";
  if (/\b(?:services?|consulting|legal|agency|logistics|cleaning|education)\b/i.test(subject)) return "services";
  return "general";
}

function headline(motif:Motif, brief:BriefLike): {title:string; emphasis:string; scenario:string} {
  const market = brief.scope.market.trim() || "your city";
  const job = brief.scope.job.trim();
  if (motif==="bakery") return {title:"What’s in", emphasis:"the bag?", scenario: job
    ? "Someone asks where the warm loaf came from. Which name would you say while "+job.toLowerCase()+"?"
    : "You bring something warm to the table and a friend asks where you got it. Which name do you say out loud?"};
  if (motif==="coffee") return {title:"What’s in", emphasis:"your cup?", scenario:
    "You’re texting a friend who’s at the shop. Which coffee would you ask for by name?"};
  if (motif==="skincare") return {title:"What’s on", emphasis:"your shelf?", scenario:
    "You’re sharing a favourite find with a friend. Which name would they recognise on the shelf later?"};
  if (motif==="fashion") return {title:"Who are", emphasis:"you wearing?", scenario:
    "Someone stops you to ask where you found it. Picture each name on the label as you answer."};
  if (motif==="architecture") return {title:"Who shaped", emphasis:"this space?", scenario:
    "A guest stops in the doorway and asks who brought the rooms together. Which name would they remember tomorrow?"};
  if (motif==="fintech") return {title:"Who closes", emphasis:"the books?", scenario:
    "A shop owner asks who you trust with the day’s figures. Try each name in a recommendation you’d give in person."};
  if (motif==="food") return {title:"What shall", emphasis:"we order?", scenario:
    "It’s your turn to choose. Say each name as if you were sending a voice note with your pick."};
  if (motif==="tech") return {title:"What’s open", emphasis:"on your screen?", scenario:
    "A teammate sees you finish a task early and asks what you used. Which name is easy to say and easy to find?"};
  if (motif==="travel") return {title:"Where to", emphasis:"next?", scenario:
    "A friend is planning a trip. Which name would you send them with a note saying you’d book again?"};
  if (motif==="property") return {title:"Who made", emphasis:"this space?", scenario:
    "A guest stops to admire the room. You tell them who brought it together. Which name would they remember tomorrow?"};
  return {title:"What will", emphasis:"they remember?", scenario:
    "Picture someone in "+market+" asking a friend for a recommendation. Say each name out loud. Which one would they remember the next day?"};
}

function collectionNames(brief:BriefLike, count:number, motif:Motif) {
  const job = brief.scope.job.trim();
  const market = brief.scope.market.trim();
  const first = job ? job.replace(/^\w/, c => c.toUpperCase()) : motif==="bakery" ? "At the counter" : "First impression";
  const second = market ? "In "+market : "Word of mouth";
  const third = brief.scope.character.trim() ? "The feeling" : "A closer look";
  const fourth = "Worth coming back for";
  return [first, second, third, fourth].slice(0, Math.max(1, count));
}

export function directArt(brief:BriefLike, collectionCount=2): ArtDirection {
  const motif = classifyMotif(brief);
  const subject = brief.scope.subcategory.trim() || "this business";
  const personality = brief.scope.character.trim() || brief.preferences?.styles[0] || "Clear and considered";
  const scene = headline(motif, brief);
  const offer = subject.toLowerCase();
  const cultural = brief.mode==="cultural";
  return {
    motif, subject, personality, ...scene,
    intro: "IMPRINT already has your discovery conversation. Check the details we’ll use to name your "+offer+".",
    congratulations: "You’ve named your "+offer+". Here’s how it might sound the first time someone asks for it.",
    packTop: subject,
    packBottom: brief.scope.market.trim() || "Made for everyday use",
    groups: collectionNames(brief, collectionCount, motif),
    palette: cultural ? (motif==="coffee"||motif==="bakery"?"clay":"berry") :
      motif==="fashion"||motif==="skincare" ? "plum" :
      motif==="fintech"||motif==="architecture"||motif==="tech"||motif==="travel" ? "ocean" :
      motif==="food" ? "clay" : "forest",
    dna: haystack(brief),
    key: illustrationKey({subject, market:brief.scope.market, character:personality, evidence:brief.evidence}),
  };
}

export function localIllustration(brief:BriefLike, cached?:ApprovedIllustration|null): ApprovedIllustration {
  const direction = directArt(brief);
  if (cached?.key===direction.key && sanitizeComposition(cached.composition) && reviewComposition(cached.composition, direction.dna).ok)
    return cached;
  return approveLocal(direction.motif, direction.subject, direction.personality, direction.key, direction.dna, brief.mode==="cultural");
}

export function artDirectorJob(brief:BriefLike) {
  const direction = directArt(brief);
  return {
    role: "artDirector" as const,
    system: [
      "You are IMPRINT’s art director. Return only JSON.",
      "Invent an original editorial vector illustration for this exact business. Never default an unrelated business to coffee or bakery imagery.",
      "Use the attached IMPRINT visual language: playful dimensional shapes, a circular wash, warm paper highlights, a rotated still life and a limited palette.",
      "Return {\"subject\":\"...\",\"personality\":\"...\",\"palette\":{\"ink\":\"#22241e\",\"paper\":\"#fff6df\",\"accent\":\"#005e58\",\"warm\":\"#79361f\",\"gold\":\"#f0c54d\",\"shadow\":\"#e9ceb4\",\"wash\":\"#f2f4ea\"},\"layers\":[...]}",
      "Layers may only use t=circle|ellipse|rect|path|g. Colours must be #RRGGBB. Paths may only contain SVG path commands and numbers. No scripts, links, text, images or event handlers.",
    ].join(" "),
    data: {
      offer: brief.scope.subcategory, model: brief.scope.businessModel, market: brief.scope.market,
      job: brief.scope.job, character: brief.scope.character, audience: brief.scope.audience,
      motifHint: direction.motif, evidence: brief.evidence.slice(0, 8),
    },
  };
}

export function visualReviewJob(composition:unknown, brief:BriefLike) {
  return {
    role: "visualReview" as const,
    system: [
      "You are an independent visual reviewer. Return only JSON.",
      "Judge whether the illustration matches this Brand DNA, uses a clear subject, and stays in IMPRINT’s editorial vector language.",
      "Reject coffee or bakery imagery unless the business actually sells coffee or baked goods.",
      "Return {\"pass\":true,\"reason\":\"...\"} or {\"pass\":false,\"reason\":\"...\"}.",
    ].join(" "),
    data: {offer: brief.scope.subcategory, job: brief.scope.job, character: brief.scope.character, composition},
  };
}

export function acceptDirectedArt(value:unknown, brief:BriefLike, review:"gpt"|"local"): ApprovedIllustration | null {
  const direction = directArt(brief);
  const composition = sanitizeComposition(value);
  if (!composition || !reviewComposition(composition, direction.dna).ok) return null;
  return {key: direction.key, source:"gpt", review, composition};
}

export function illustrationForRound(round:NamingRound): ApprovedIllustration {
  return localIllustration(round, round.plan.illustration ?? null);
}
