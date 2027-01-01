import type { NamingBrief, NamingHero, NamingRound } from "./naming-types";
import {
  RENDERER_VERSION, illustrationCacheKey, reviewPlan, validatePlan,
  type ApprovedIllustration, type IllustrationBrief, type IllustrationPlan, type PaintToken, type PlanLayer, type PlanShape,
} from "./naming-illustration";

export type ArtDirection = {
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
  motif: string;
};

type BriefLike = Pick<NamingBrief, "scope"|"mode"|"evidence"|"language"> & {
  preferences?: NamingBrief["preferences"];
  evidenceIds?: string[];
};

const excerpt = (line:string) => line.split(" · ").slice(2).join(" · ").trim();
const evidenceId = (line:string, index:number) => {
  const field = line.split(" · ")[0]?.trim().toLowerCase().replace(/\s+/g, "-") || "evidence";
  return field+"-"+index;
};

function haystack(brief:BriefLike) {
  return [
    brief.scope.subcategory, brief.scope.businessModel, brief.scope.job, brief.scope.character,
    brief.scope.audience, brief.scope.channels, brief.preferences?.notes ?? "",
    ...brief.evidence.map(excerpt),
  ].join(" ");
}
function offerText(brief:BriefLike) {
  return [brief.scope.subcategory, brief.scope.businessModel, brief.scope.job, brief.scope.channels].join(" ");
}

const OBJECTS: [RegExp, string][] = [
  [/\b(?:coffee|espresso|latte|cappuccino|cafe|café)\b(?![- ]tables?)/i, "cup"],
  [/\b(?:cake|wedding cake)\b/i, "cake"],
  [/\b(?:baker(?:y|ies)|bread|loaf|pastr(?:y|ies))\b/i, "loaf"],
  [/\b(?:serum|skincare|bottle)\b/i, "bottle"],
  [/\b(?:fashion|garment|shirt|dress|clothing)\b/i, "garment"],
  [/\b(?:architect(?:ure)?|courtyard|building)\b/i, "structure"],
  [/\b(?:fintech|ledger|till|bookkeeping|receipt)\b/i, "ledger"],
  [/\b(?:telescope|telescopes)\b/i, "instrument"],
  [/\bmushrooms?\b/i, "mushroom"],
  [/\bpianos?\b/i, "keys"],
  [/\b(?:sensor|crate|cold[- ]chain|temperature)\b/i, "crate"],
  [/\b(?:bicycle|courier|bike)\b/i, "wheel"],
  [/\b(?:software|screen|apps?|tech|productivity)\b/i, "screen"],
];

export function buildIllustrationBrief(brief:BriefLike): IllustrationBrief | null {
  const evidenceIds = brief.evidenceIds ?? brief.evidence.map(evidenceId);
  if (!brief.evidence.length || !brief.scope.subcategory.trim()) return null;
  const text = offerText(brief);
  const objects = OBJECTS.filter(([pattern]) => pattern.test(text)).map(([, name]) => name);
  const offer = brief.scope.subcategory.trim();
  // A café can be where a bar is sold. It does not make the product a drink.
  const bar=/\b(?:chocolate[ -]bars?|bars? of (?:dark |milk |white )?chocolate)\b/i;
  const chocolate=/\bchocolate\b/i;
  if (chocolate.test(offer) && !/\b(?:cake|cookies?|biscuit|drink|hot|ice cream|milkshake|powder|spread|syrup|truffles?)\b/i.test(offer) &&
      brief.evidence.some(row=>/^(?:Offer|Business) · /.test(row) && chocolate.test(excerpt(row)) &&
        (bar.test(excerpt(row)) || bar.test(offer) || bar.test(brief.scope.businessModel))) &&
      !/\b(?:chocolate|bars?)\b/i.test(brief.scope.avoid) &&
      !/\b(?:avoid|without|exclude|no|never|not|don['’]t|do not)\b[^.?!]{0,38}\b(?:chocolate|bars?)\b/i.test(haystack(brief))) {
    objects.unshift("chocolate bar");
  }
  // Require a toy rental offer and a direct toy mention. A toy in a
  // founder’s background, a rail service or a preference is not sufficient.
  if (/\b(?:toy[ -](?:rentals?|library|subscription|swap)|(?:rent|borrow|swap)(?:ing)? toys)\b/i.test(offer) &&
      brief.evidence.some(row=>/^(?:Offer|Business) · /.test(row)&&/\btoys?\b/i.test(excerpt(row))) &&
      !/\b(?:trains?|toys?|railways?)\b/i.test(brief.scope.avoid) &&
      !/\b(?:avoid|without|exclude|no|never|not|don['’]t|do not)\b[^.?!]{0,45}\b(?:trains?|toys?|railways?)\b/i.test(haystack(brief))) {
    objects.unshift("toy train");
  }
  return {
    offer,
    audience: brief.scope.audience.trim(),
    job: brief.scope.job.trim(),
    market: brief.scope.market.trim(),
    outcome: brief.scope.job.trim() || offer,
    objects,
    personality: brief.scope.character.trim() || "Clear and considered",
    culturalPermission: brief.mode==="cultural" ? brief.language : "",
    exclusions: brief.scope.avoid.split(",").map(s => s.trim()).filter(Boolean),
    evidenceIds,
    moment: brief.scope.job.trim() || "A customer asks for it by name",
    subject: objects[0] || offer,
    supportingDetail: brief.scope.market.trim() || brief.scope.channels.trim() || "everyday use",
    surface: objects.includes("bag") || objects.includes("loaf") ? "bag" : "pack",
  };
}

function paletteFor(brief:IllustrationBrief): PaintToken[] {
  if (brief.subject==="chocolate bar") return ["cocoa","clay","cream","gold","ink","lime","shadow"];
  if (brief.subject==="toy train") return ["clay","gold","lime","cream","ink"];
  if (brief.objects.includes("cup")) return ["teal","warm","cocoa","cream","ink"];
  if (brief.objects.includes("loaf") || brief.objects.includes("cake")) return ["forest","gold","clay","cream","ink"];
  if (brief.objects.includes("bottle")) return ["berry","gold","cream","shadow","ink"];
  if (brief.objects.includes("garment")) return ["plum","gold","cream","ink","paper"];
  if (brief.objects.includes("structure") || brief.objects.includes("ledger") || brief.objects.includes("instrument"))
    return ["ocean","gold","cream","shadow","ink"];
  return ["ink","lime","cream","shadow","paper"];
}

const ellipse = (cx:number, cy:number, rx:number, ry:number, fillToken:PaintToken): PlanShape =>
  ({kind:"ellipse", points:[cx,cy,rx,ry], fillToken});
const rect = (x:number, y:number, w:number, h:number, fillToken:PaintToken, rx?:number): PlanShape =>
  ({kind:"rect", points:rx===undefined?[x,y,w,h]:[x,y,w,h,rx], fillToken});
const poly = (points:number[], fillToken:PaintToken): PlanShape => ({kind:"polygon", points, fillToken});
const line = (x1:number, y1:number, x2:number, y2:number, strokeToken:PaintToken, width=4): PlanShape =>
  ({kind:"line", points:[x1,y1,x2,y2], strokeToken, width});
const curve = (points:number[], strokeToken:PaintToken, width=4): PlanShape =>
  ({kind:"bezier", points, strokeToken, width});

function subjectLayers(brief:IllustrationBrief, paint:PaintToken[]): PlanLayer[] {
  const accent = paint[0], gold = "gold", cream = "cream";
  const wash: PlanLayer = {role:"base", shapes:[ellipse(140,215,88,10,"shadow")]};
  const object = brief.objects[0];
  if (object==="toy train") return [wash,
    {role:"subject",shapes:[
      rect(21,113,86,40,accent),rect(16,108,94,11,gold,4),
      rect(134,79,65,64,accent),rect(125,68,80,14,gold,5),
      rect(149,92,32,30,cream,6),rect(198,104,56,39,"lime",6),rect(122,140,143,15,gold,4)]},
    {role:"detail",shapes:[ellipse(40,169,18,18,"ink"),ellipse(87,169,18,18,"ink"),
      ellipse(163,160,27,27,"ink"),ellipse(226,168,19,19,"ink")]},
    {role:"accent",shapes:[ellipse(208,35,24,14,cream),ellipse(166,26,9,6,cream)]}];
  if (object==="chocolate bar") {
    const tilt="rotate(16 143 132)";
    const square=(x:number,y:number)=>[
      rect(x,y,32,34,"cocoa",4),
      poly([x+2,y+3,x+29,y+3,x+24,y+8,x+8,y+8,x+8,y+25,x+2,y+31],"clay"),
      poly([x+8,y+25,x+24,y+25,x+24,y+8,x+29,y+3,x+29,y+31,x+2,y+31],"ink")
    ];
    return [
      {role:"base",shapes:[ellipse(137,239,80,7,"shadow")]},
      {role:"subject",transform:tilt,shapes:[
        rect(84,28,118,200,"ink",5),
        ...[89,126,163].flatMap(x=>[33,72].flatMap(y=>square(x,y))),
        poly([79,107,106,90,127,108,148,95,168,106,204,88,204,228,79,228],cream),
        poly([79,110,94,118,116,105,142,116,173,106,204,96,204,228,79,228],gold),
        poly([79,125,111,138,158,117,204,129,204,228,79,228],"lime"),
        rect(79,220,125,8,"ink",1),line(87,214,196,214,"cocoa",2)
      ]},
      {role:"detail",transform:tilt,shapes:[
        ellipse(141,167,34,37,"cocoa"),
        curve([141,143,173,149,165,184,141,191],gold,3),
        curve([141,143,110,151,118,184,141,191],gold,3),
        curve([141,143,126,155,135,186,141,191],gold,2),
        curve([141,143,156,155,147,186,141,191],gold,2),
        line(141,143,145,136,gold,3),
        ...square(212,155)
      ]},
      {role:"accent",shapes:[
        line(62,67,82,80,"clay",4),line(51,97,75,98,"clay",4),line(83,46,93,63,"clay",4),
        poly([230,127,233,141,245,144,232,147,228,160,225,148,212,144,226,140],gold)
      ]}
    ];
  }
  if (object==="cup") {
    const tilt="rotate(-8 142 132)";
    return [wash,
      {role:"subject",transform:tilt,shapes:[
        ellipse(142,132,100,100,accent), curve([188,128,230,132,228,176,188,168],cream,14),
        ellipse(142,132,73,73,"ink"), ellipse(142,128,73,73,cream), ellipse(142,128,62,62,"cocoa"),
        curve([100,128,109,64,187,76,189,118],"warm",4)
      ]},
      {role:"detail",transform:tilt,shapes:[
        // The four leaves of the milk rosetta open as the cup settles.
        poly([140,131,128,126,120,117,118,106,129,109,137,118],cream),
        poly([144,131,156,126,164,117,166,106,155,109,147,118],cream),
        poly([141,154,126,150,115,142,109,129,123,131,135,140],cream),
        poly([143,154,158,150,169,142,175,129,161,131,149,140],cream)
      ]},
      {role:"accent",shapes:[
        poly([214,39,218,55,233,59,218,63,214,78,210,63,195,59,210,55],"warm")
      ]}
    ];
  }
  if (object==="loaf") return [wash, {role:"subject", transform:"rotate(-16 142 132)", shapes:[
    ellipse(142,148,92,42,"clay"), ellipse(142,128,92,40,gold),
    poly([90,118,108,86,126,118], cream), poly([132,112,150,78,168,112], cream),
  ]}];
  if (object==="cake") return [wash, {role:"subject", shapes:[
    rect(72,112,140,90,"clay",12),rect(78,118,128,78,cream,10), rect(78,108,128,22,"berry",8), ellipse(142,108,64,16,gold),
  ]}];
  if (object==="bottle") {
    const tilt="rotate(10 142 132)";
    return [wash,
      {role:"subject",transform:tilt,shapes:[
        rect(130,17,24,45,"ink",12),rect(116,46,52,27,gold,5),
        rect(123,71,38,16,accent,5),rect(98,80,88,132,accent,21),
        rect(98,115,88,65,cream),curve([108,105,110,91,123,90],cream,3)
      ]},
      {role:"detail",transform:tilt,shapes:[
        // Four petals open on the paper label as the bottle settles.
        poly([142,145,135,134,142,124,149,134],accent),
        poly([144,147,155,140,165,147,155,154],accent),
        poly([142,149,149,160,142,170,135,160],accent),
        poly([140,147,129,154,119,147,129,140],accent)
      ]},
      {role:"accent",shapes:[
        poly([206,76,210,92,225,96,210,100,206,115,202,100,187,96,202,92],gold),
        curve([54,193,62,208,77,209,88,206],accent,3)
      ]}];
  }
  if (object==="garment") return [wash, {role:"subject", transform:"rotate(-10 142 132)", shapes:[
    poly([112,48,58,78,78,128,108,112,104,206,180,206,176,112,206,128,226,78,172,48], accent),
    poly([112,48,142,86,172,48], "ink"),
  ]}];
  if (object==="structure") return [wash, {role:"subject", shapes:[
    poly([48,196,142,78,236,196], accent), rect(118,132,48,64, cream), ellipse(188,86,22,22, gold),
  ]}];
  if (object==="ledger") return [wash, {role:"subject", transform:"rotate(-8 142 132)", shapes:[
    rect(62,70,160,124, accent, 14), rect(78,86,128,92, cream, 8),
    line(94,112,186,112,"ink",4), line(94,136,168,136,"ink",4), ellipse(176,164,12,12,gold),
  ]}];
  if (object==="instrument") return [wash, {role:"subject", transform:"rotate(-18 142 132)", shapes:[
    rect(78,108,128,28, accent, 12), ellipse(206,122,16,16, gold),
    line(118,136,96,196,"ink",5), line(142,136,142,200,"ink",5), line(166,136,188,196,"ink",5),
  ]}];
  if (object==="mushroom") return [wash, {role:"subject",shapes:[
    rect(125,95,30,104,"clay",14),rect(129,101,21,87,cream,9),
    ellipse(140,93,65,46,"cocoa"),ellipse(140,113,61,26,"shadow"),
    curve([82,113,115,98,171,115,198,112],"cocoa",4),
    rect(60,165,158,45,"gold",4),line(67,176,211,176,"clay",5),
  ]}];
  if (object==="keys") return [wash, {role:"subject", shapes:[
    rect(52,112,182,84, "ink", 8),rect(58,118,170,72, cream, 6), rect(78,118,16,44,"ink"), rect(118,118,16,44,"ink"), rect(158,118,16,44,"ink"),
    line(196,78,214,118, gold, 6),
  ]}];
  if (object==="crate") return [wash, {role:"subject", shapes:[
    rect(70,108,146,92, accent, 8), rect(86,124,114,60, cream, 4), rect(168,86,42,28, gold, 4),
    line(176,100,202,100,"ink",3),
  ]}];
  if (object==="wheel") return [wash, {role:"subject", shapes:[
    ellipse(142,140,54,54,"none"), 
    {kind:"ellipse", points:[142,140,54,54], strokeToken:accent, width:8},
    line(142,140,186,108, "ink", 5), line(142,140,104,176, "ink", 5),
  ]}];
  if (object==="screen") return [wash, {role:"subject", transform:"rotate(-8 142 132)", shapes:[
    rect(58,72,170,120, accent, 16), rect(72,88,142,78, cream, 6), line(88,128,150,108, gold, 5),
  ]}];
  // A missing scene may be filled from the already approved naming pass.
  // A paper card would give unrelated businesses the same identity.
  return [];
}

export function composePlan(brief:BriefLike): IllustrationPlan | null {
  const illustration = buildIllustrationBrief(brief);
  if (!illustration?.objects.length) return null;
  const paints = paletteFor(illustration);
  const direction = directArt(brief);
  return {
    version: RENDERER_VERSION,
    evidenceIds: illustration.evidenceIds,
    subject: illustration.subject,
    action: illustration.job || illustration.offer,
    setting: illustration.market || "the first market",
    supportingDetail: illustration.supportingDetail,
    headline: direction.title+" "+direction.emphasis,
    customerMoment: direction.scenario,
    altText: illustration.subject+" for "+illustration.offer,
    paletteTokens: paints,
    viewBox: [0,0,285,264],
    layers: subjectLayers(illustration, paints),
    nameArea: {x:78, y:168, width:128, height:42, angle:-8},
  };
}

function headline(brief:BriefLike) {
  const text = offerText(brief);
  const market = brief.scope.market.trim() || "your city";
  if (classifyMotif(brief)==="chocolate bar")
    return {title:"One square", emphasis:"or two?", scenario:"You break off a square for a friend. Which name would you tell them to look for next time?"};
  if (/\btelescopes?\b/i.test(text))
    return {title:"Clear skies", emphasis:"tonight?", scenario:"A friend wants to see the moon up close. Where would you tell them to rent a telescope?"};
  if (/\bmushrooms?\b/i.test(text))
    return {title:"What’s growing", emphasis:"up there?", scenario:"A grower asks who delivers your mushroom spawn. Which name would you pass on?"};
  if (/\bpianos?\b/i.test(text))
    return {title:"Who keeps you", emphasis:"in tune?", scenario:"The piano needs work before the next lesson. Who would you call?"};
  if (/\b(?:cold[- ]chain|temperature sensor)\b/i.test(text))
    return {title:"Still cold", emphasis:"on arrival?", scenario:"A driver wants a way to check the temperature on the road. Which name would you suggest?"};
  if (/\bcake\b/i.test(text))
    return {title:"Who made", emphasis:"the cake?", scenario:"Someone at the table wants to order one too. What name would you give them?"};
  if (/\b(?:baker(?:y|ies)|bread|pastr(?:y|ies)|cake)\b/i.test(text))
    return {title:"What’s in", emphasis:"the bag?", scenario:"Someone asks where it came from. Which name would you say out loud?"};
  if (/\b(?:coffee|espresso|latte|cafe|café)\b/i.test(text) && !/\bcoffee[- ]tables?\b/i.test(text))
    return {title:"What’s in", emphasis:"your cup?", scenario:"You’re texting a friend who’s at the shop. Which coffee would you ask for by name?"};
  if (/\b(?:skin ?care|serum|beauty)\b/i.test(text))
    return {title:"What’s on", emphasis:"your shelf?", scenario:"You’re sharing a favourite find. Which name would they recognise later?"};
  if (/\b(?:fashion|clothing|garment)\b/i.test(text))
    return {title:"Who are", emphasis:"you wearing?", scenario:"Someone asks where you found it. Picture each name on the label."};
  if (/\b(?:architect|architecture|courtyard)\b/i.test(text))
    return {title:"Who shaped", emphasis:"this space?", scenario:"A guest asks who brought the rooms together. Which name would they remember?"};
  if (/\b(?:fintech|ledger|till|bookkeeping)\b/i.test(text))
    return {title:"Who closes", emphasis:"the books?", scenario:"A shop owner asks who you trust with the day’s figures."};
  const offer=brief.scope.subcategory.trim().toLocaleLowerCase("en");
  return {title:"Who would you", emphasis:"recommend?", scenario:offer
    ? "A friend in "+market+" asks about "+offer+". Which name would you send them?"
    : "A friend needs a recommendation. Which name comes to mind first?"};
}

export function classifyMotif(brief:BriefLike) {
  return buildIllustrationBrief(brief)?.objects[0] || "object";
}

export function directArt(brief:BriefLike, collectionCount=2): ArtDirection {
  const subject = brief.scope.subcategory.trim() || "this business";
  const personality = brief.scope.character.trim() || brief.preferences?.styles[0] || "Clear and considered";
  const scene = headline(brief);
  const job = brief.scope.job.trim();
  const market = brief.scope.market.trim();
  return {
    motif: classifyMotif(brief),
    subject, personality, ...scene,
    intro: "IMPRINT already has your discovery conversation. Check the details we’ll use to name your "+subject.toLowerCase()+".",
    congratulations: "Congratulations! You’ve named your "+subject.toLowerCase()+".",
    packTop: subject,
    packBottom: market || "Made for everyday use",
    groups: [job || "First impression", market ? "In "+market : "Word of mouth", personality, "Worth coming back for"].slice(0, Math.max(1, collectionCount)),
    palette: brief.mode==="cultural" ? "clay" : "forest",
    dna: haystack(brief),
    key: illustrationCacheKey({
      session: JSON.stringify(brief.evidence),
      briefVersion: JSON.stringify([Object.entries(brief.scope).sort(), brief.language, brief.preferences?.styles, brief.preferences?.notes]),
      direction: brief.mode,
    }),
  };
}

export function localIllustration(brief:BriefLike, cached?:ApprovedIllustration|null): ApprovedIllustration {
  const direction = directArt(brief);
  if (cached?.key===direction.key && cached.plan) {
    const allowed=buildIllustrationBrief(brief)?.evidenceIds ?? [];
    const plan=validatePlan(cached.plan, allowed, direction.dna);
    if (plan && reviewPlan(plan, direction.dna).ok) return {...cached,plan};
  }
  const plan = composePlan(brief);
  const allowed = plan?.evidenceIds ?? [];
  const valid = plan && validatePlan(plan, allowed, direction.dna);
  if (!valid || !reviewPlan(valid, direction.dna).ok)
    return {key:direction.key, renderer:RENDERER_VERSION, source:"fallback", fallback:true, plan:null};
  return {key:direction.key, renderer:RENDERER_VERSION, source:"local", fallback:false, plan:valid};
}

export function illustrationForRound(round:NamingRound): ApprovedIllustration {
  return localIllustration(round, round.plan.illustration ?? null);
}

export function artDirectorJob(brief:BriefLike) {
  const illustration = buildIllustrationBrief(brief);
  return {
    role: "artDirector" as const,
    system: "Return only a valid IllustrationPlan JSON for this brief. Use paint tokens, numeric shapes and the approved evidence IDs. No SVG markup.",
    data: illustration,
  };
}

export function acceptDirectedArt(value:unknown, brief:BriefLike): ApprovedIllustration | null {
  const illustration = buildIllustrationBrief(brief);
  if (!illustration) return null;
  const plan = validatePlan(value, illustration.evidenceIds, haystack(brief));
  if (!plan || !reviewPlan(plan, haystack(brief)).ok) return null;
  return {key:directArt(brief).key, renderer:RENDERER_VERSION, source:"repair", fallback:false, plan};
}
