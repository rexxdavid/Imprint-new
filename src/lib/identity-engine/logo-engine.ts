import { digestOf, sha256Hex } from "./digest";
import { analyseLetterforms } from "./letterforms";
import { renderLogoArt, supportedLogoName } from "./logo-art";
import { validateProductionSvg } from "./production-validator";
import type { LogoBrief, LogoDirection, LogoLayout, LogoStyle, LogoMotif } from "./logo-contract";
import type { LogoSource } from "./logo-source";

export class LogoError extends Error {
  constructor(readonly code: string, message: string, readonly status = 400) { super(message); }
}

export function ensure(condition: unknown, message: string, code = "invalid_logo_request", status = 400): asserts condition {
  if (!condition) throw new LogoError(code, message, status);
}

export function object(value: unknown): Record<string, unknown> {
  ensure(value && typeof value === "object" && !Array.isArray(value), "Check your logo details.");
  return value as Record<string, unknown>;
}

const styles: LogoStyle[] = ["editorial", "kinetic", "geometric", "warm"];
const layouts: LogoLayout[] = ["horizontal", "stacked", "monogram", "symbol"];
const symbolism: Record<LogoMotif, [RegExp, string]> = {
  arch: [/door|welcome|rise|home|morning|shelter|arch|threshold|bridge|bakery/i, "an arch suggests an entrance"],
  orbit: [/orbit|circle|cycle|travel|world|return|round|planet|together|repeat/i, "a circular gesture suggests return"],
  weave: [/hand|craft|cloth|connect|collective|community|thread|heritage|weav|sewn|woven/i, "interlocking forms suggest connection"],
  fold: [/print|page|book|fold|paper|light|angle|turn|layer|space/i, "a fold turns a flat surface into depth"],
  spark: [/spark|bright|energy|sun|star|joy|glow|shine|fire|idea/i, "a burst of light draws the eye to a single point"],
  stride: [/move|step|sport|stride|pace|forward|running|speed|shift|motion/i, "a forward rhythm suggests movement"],
};
const motifs = Object.keys(symbolism) as LogoMotif[];
const character: Record<LogoStyle, { cues: RegExp; title: string; story: string; inks: string[] }> = {
  editorial: { cues:/quiet|premium|precise|editorial|lux|elegan|gallery|book|heritage|art\b|fashion|fine|restrain|classic/i,
    title:"The signature", story:"Give each letter more presence, as if the name were a title on a first edition.",
    inks:["#33242E","#24362D","#382B66"] },
  warm: { cues:/joy|family|human|tactile|organic|friendly|welcom|community|warm|hand|kind|food|care|coffee|bakery/i,
    title:"A familiar face", story:"Soften the rhythm of the name so it feels familiar on the first encounter.",
    inks:["#A33519","#663345","#674325"] },
  kinetic: { cues:/active|street|sport|play|fast|speed|bold|loud|confiden|youth|move|energy|expressive|motion|daring/i,
    title:"Forward motion", story:"Lead the eye from left to right with a lean that makes the name feel in motion.",
    inks:["#253BC6","#AC3029","#4925A6"] },
  geometric: { cues:/precis|simple|minimal|clean|technical|architect|modern|balance|structure|trust|system|digital|engineer|design/i,
    title:"Common measure", story:"Build recognition through a shared geometry that holds the letters together.",
    inks:["#00594C","#1F3659","#243035"] },
};
const formats: Record<LogoLayout,string> = { horizontal:"wordmark", stacked:"stack", monogram:"initials", symbol:"emblem" };
const mandatory = ["name","business","audience","personality","use"];
const fields = ["name","business","audience","personality","meaning","positioning","research","avoid","use"] as const;

function choice<T extends string>(value: unknown, allowed: T[]): T {
  ensure(typeof value === "string" && allowed.includes(value as T), "Choose an available drawing style or layout.");
  return value as T;
}
export function initialBrief(source?: LogoSource): LogoBrief {
  const brief: LogoBrief = {name:"",business:"",audience:"",personality:"",meaning:"",positioning:"",
    research:"",avoid:"",use:"",preference:"open",format:"open"};
  if (source) for (const key of fields) {
    if (key !== "use") brief[key] = key === "name" ? source.name : source[key].slice(0, key === "research" ? 800 : 320);
  }
  return brief;
}
export function readDesignBrief(raw: unknown): LogoBrief {
  const input = object(raw);
  const brief = initialBrief();
  for (const key of fields) {
    const value = input[key] ?? "";
    ensure(typeof value === "string" && value.length <= (key === "name" ? 48 : key === "research" ? 800 : 320)
      && !/[\p{Cf}\p{Cs}\u0000-\u0008\u000B\u000C\u000E-\u001F]/u.test(value), "Check the " + key + " field.");
    brief[key] = key==="name" ? value.normalize("NFC").trim().replace(/[\t\r\n]+/g," ") : value.normalize("NFC").trim().replace(/\s+/gu," ");
    ensure(!mandatory.includes(key) || brief[key], "Please complete the " + key + " field.");
  }
  brief.preference = input.preference === "open" ? "open" : choice(input.preference, styles);
  brief.format = input.format === "open" ? "open" : choice(input.format, layouts);
  return brief;
}
export function readBrief(raw: unknown): LogoBrief {
  const brief=readDesignBrief(raw);
  ensure(supportedLogoName(brief.name), "This lettering set cannot draw every character in the name yet. Keep the approved spelling and request a custom drawing.", "unsupported_lettering", 422);
  return brief;
}

type Drawing = Pick<LogoDirection, "id" | "style" | "layout" | "spacing" | "ink"> & { motif: LogoMotif; seed: number };
export type LogoDraft = { brief: LogoBrief; round: number; choices: Drawing[]; explored: number; approvedId: string | null };
export type Study = { id: string; style: LogoStyle; layout: LogoLayout; motif: LogoMotif; score: number; reason: string };
function validLayout(layout: LogoLayout, brief: LogoBrief) {
  const words = brief.name.split(" ").length;
  return !(layout === "monogram" && words > 3) && !(layout === "stacked" && words < 2);
}
function settings(data: Record<string,unknown>, brief: LogoBrief) {
  const style = choice(data.style,styles);
  const layout = choice(data.layout,layouts);
  const {spacing,ink} = data;
  ensure(validLayout(layout,brief), "Choose a layout that suits the number of words in the name.");
  ensure(typeof ink === "string" && /^#[0-9a-fA-F]{6}$/.test(ink), "Choose a six-digit ink colour.");
  ensure(typeof spacing === "number" && Number.isInteger(spacing) && spacing >= -2 && spacing <= 6, "Adjust the letter spacing between −2 and 6.");
  return {style, layout, spacing, ink:ink.toUpperCase()};
}

// Preview state is untrusted. Only reconstruct bounded drawing parameters, never SVG or approval data.
export function previewDraft(raw: unknown): LogoDraft {
  const {brief:input,round,choices,explored} = object(raw);
  const brief = readBrief(input);
  ensure(typeof round === "number" && Number.isSafeInteger(round) && round > 0 && round <= 1000000
    && typeof explored === "number" && Number.isInteger(explored) && explored >= 3 && explored <= 24
    && Array.isArray(choices) && choices.length === 3, "Start a new test brief.");
  const safe = choices.map(item => {
    const data = object(item);
    const {seed,id} = data;
    ensure(typeof seed === "number" && Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff &&
      typeof id === "string" && /^[0-9a-f]{16}$/.test(id), "Start another test.");
    return {id,seed,motif:choice(data.motif,motifs),...settings(data,brief)};
  });
  ensure(new Set(safe.map(x=>x.id)).size === safe.length,"Start another test.");
  return {brief, round, choices:safe, explored, approvedId:null};
}

function draw(brief: LogoBrief, d: Drawing, ink = d.ink) {
  let svg: string;
  try { svg = renderLogoArt({...d, name:brief.name, ink}); }
  catch (error) {
    if (error instanceof Error && /^logo_(path_budget_exceeded|invalid_geometry)$/.test(error.message))
      throw new LogoError("drawing_too_complex","This drawing needs custom lettering. Try a simpler layout.",422);
    throw error;
  }
  const report = validateProductionSvg(svg);
  ensure(report.status === "pass", "That drawing exceeds the checks for a clean vector. Try another layout or style.", "drawing_needs_review", 422);
  return {svg, aspect:report.aspect_ratio ?? 1};
}
const seedFor = (value: unknown) => parseInt(digestOf(value).slice(0,8),16);
const compact = /stamp|label|cap\b|seal|icon|avatar|favicon|tag\b|stitch|embroider|small|emboss|cup|impression/i;
const wide = /header|sign|fascia|awning|banner|storefront|billboard|wide/i;
const accent = (s:string) => /\p{M}/u.test(s.normalize("NFD"));

function excluded(brief: LogoBrief, d: Drawing): boolean {
  const avoid = brief.avoid;
  if (new RegExp("\\b(" + d.style + "|" + d.layout + ")s?\\b","i").test(avoid)) return true;
  if (d.layout === "monogram" && /initials?|abbreviat/i.test(avoid)) return true;
  if (d.layout === "symbol" && (/icons?|emblems?|pictograms?|badges?|decorat/i.test(avoid)
    || symbolism[d.motif][0].test(avoid))) return true;
  return false;
}

// Assess the geometry against the intended surface before writing presentation copy.
function fit(b: LogoBrief, d: Drawing, aspect:number) {
  const cue = character[d.style].cues;
  let points = 40;
  for (const [key,weight] of [["personality",15],["positioning",8],["meaning",10],["research",6],["business",6],["audience",5]] as const)
    if (cue.test(b[key])) points += weight;
  if (b.preference === d.style) points += 16;
  if (b.format === d.layout) points += 20;
  const shape = compact.test(b.use) ? 1.35 : wide.test(b.use) ? 5 : 3;
  points -= Math.min(20,Math.round(8 * Math.abs(Math.log(aspect/shape))));
  if (d.layout === "monogram") points += compact.test(b.use) ? 6 : -16;
  if (d.layout === "horizontal") points += b.name.length < 10 ? 7 : 2;
  if (d.layout === "stacked" && b.name.length >= 8) points += 7;
  if (d.layout === "symbol") {
    const cue = symbolism[d.motif][0];
    if (cue.test(b.meaning)) points += 14;
    else if (cue.test(b.positioning+" "+b.research+" "+b.business)) points += 8;
    else points -= 4;
    if (/minimal|restrain|quiet/i.test(b.personality)) points -= 6;
  }
  const letters = analyseLetterforms(b.name);
  if (letters.repeated_letters.length && d.style === "geometric") points += 4;
  if (letters.counters.length && compact.test(b.use) && d.spacing > 0) points += 4;
  if (accent(b.name) && d.layout !== "monogram" && d.spacing > 0) points += 5;
  return points;
}

export function explore(brief: LogoBrief, round: number) {
  const studies: Study[] = [];
  const pool: { drawing: Drawing; score: number; shape: string; study: Study }[] = [];
  const start = seedFor({brief,round});
  const relevant = motifs.map(m => ({m,weight: (symbolism[m][0].test(brief.meaning) ? 4:0)
    + (symbolism[m][0].test([brief.positioning,brief.business,brief.research].join(" ")) ? 2:0),
    tie:seedFor([start,m])})).sort((a,b)=>b.weight-a.weight || a.tie-b.tie);
  for (const [n,style] of styles.entries()) {
    const options: LogoLayout[] = ["horizontal","stacked","monogram","symbol","symbol"];
    for (const [j,layout] of options.entries()) {
      if (!validLayout(layout,brief)) continue;
      const motif = relevant[j === 4 ? 1 + (n + round) % 5 : 0].m;
      const seed = seedFor({start,style,layout,motif});
      const inks = character[style].inks;
      const spacing = (style === "kinetic" ? -1 : style === "editorial" ? 2 : 0) + (seed % 3);
      const ink = /black|mono(chrome)?|one.colou?r/i.test(brief.personality) || /colou?rs?|bright|red|blue|green|purple|orange|brown/i.test(brief.avoid)
        ? "#181818" : inks[(n + seed) % inks.length];
      const id = digestOf({seed,style,layout,motif}).slice(0,16);
      const drawing = {id,style,layout,seed,ink,spacing,motif};
      const study: Study = {id,style,layout,motif,score:0,reason:"excluded_by_brief"};
      studies.push(study);
      if (excluded(brief,drawing)) continue;
      try {
        const {svg, aspect} = draw(brief,drawing);
        study.score = fit(brief,drawing,aspect);
        study.reason = "lower_fit_or_similar_silhouette";
        pool.push({drawing,score:study.score,shape:sha256Hex(svg.replace(/#[0-9a-f]{6}/gi,"#000000")),study});
      } catch (e) {
        if (!(e instanceof LogoError)) throw e;
        study.reason = e.code;
      }
    }
  }
  // Rank candidates as before, but try the next combination if the first
  // two leave no qualifying third option. Never relax the fit threshold or
  // replace an excluded drawing simply to make up the count.
  function select(picks:typeof pool):typeof pool|undefined {
    if(picks.length===3)return picks.some(p=>p.drawing.layout!=="monogram")?picks:undefined;
    const rank = (x:typeof pool[number]) => x.score
      - (picks.some(p=>p.drawing.style === x.drawing.style) ? 20 : 0)
      - (picks.some(p=>p.drawing.layout === x.drawing.layout) ? 12 : 0);
    const options=pool.filter(x=>rank(x)>=22 && !picks.some(p=>p.shape===x.shape ||
      (p.drawing.layout===x.drawing.layout && p.drawing.style===x.drawing.style)))
      .sort((a,b)=>rank(b)-rank(a) || a.drawing.id.localeCompare(b.drawing.id));
    for(const next of options){
      const complete=select([...picks,next]);
      if(complete)return complete;
    }
  }
  const picks=select([]);
  ensure(picks,"We couldn't produce three distinct, clean drawings within these constraints. Review exclusions or request custom lettering.", "insufficient_directions",422);
  for(const p of picks)p.study.reason="selected";
  const draft: LogoDraft = {brief,round,choices:picks.map(x=>x.drawing),explored:studies.length,approvedId:null};
  return {draft,studies};
}

function excerpt(value:string) {
  return value.length <= 90 ? value : value.slice(0,87).replace(/\s+\S*$/, "") + "…";
}
function direction(brief: LogoBrief, d: Drawing): LogoDirection {
  const svg = draw(brief,d).svg;
  const black = draw(brief,d,"#000000").svg;
  const white = draw(brief,d,"#FFFFFF").svg;
  const letters = analyseLetterforms(brief.name);
  const {id,style,layout,ink,spacing} = d;
  const title = character[style].title + " / " + formats[layout];
  const beat = letters.repeated_letters.length ? "Use the repeated " + letters.repeated_letters.join(", ").toUpperCase()
    + " to set the rhythm." : "Keep the distinctive outline of “" + brief.name + "” intact.";
  const intent = brief.meaning || brief.positioning || brief.personality;
  const link = "The brief calls for “" + excerpt(brief.personality) + "”. ";
  const surface = compact.test(brief.use) ? "The shorter width leaves room for larger letters on a small surface."
    : "The two lines give the name a clear reading order with less horizontal space.";
  const story = layout === "symbol" ? "For “" + excerpt(intent) + "”, " + symbolism[d.motif][1] + ". The full name remains beside it."
    : layout === "monogram" ? "Distil “" + brief.name + "” into a small signature for repeat encounters. Pair it with the full name on first contact."
    : layout === "stacked" ? "Set “" + brief.name + "” in two lines. " + surface
    : "Keep “" + brief.name + "” on one line so the entire name reads in a single glance. " + beat;
  const rationale = link + character[style].story + " " + (spacing > 1 ? "The wider spacing gives the shapes room to breathe."
    : "Close spacing ties the shapes into a single silhouette.");
  const review = "Try the intended use (“" + excerpt(brief.use).replace(/[.!?]$/,"") + "”). " +
    (layout === "monogram" ? "Can someone who knows the brand recognise it from the initials alone?"
      : accent(brief.name) ? "Check every accent and dot against “" + brief.name + "” at the smallest size."
      : layout === "symbol" ? "Does the emblem still read beside the word at a distance?"
      : layout === "stacked" ? "Check the reading order and the gap between lines."
      : compact.test(brief.use) ? "Check the smallest gaps after printing at actual size."
      : "Check how quickly someone can read the full name from a distance.");
  return {id,style,layout,ink,spacing,title,story,rationale,review,svg,black,white,
    digest:digestOf({brief,d,svg,black,white})};
}
export function present(draft: LogoDraft) {
  return draft.choices.map(d=>direction(draft.brief,d));
}
export function revise(draft:LogoDraft, data:Record<string,unknown>): LogoDraft {
  // Historical approvals may still be read or restored. A new decision
  // requires three genuinely different drawings, even for a browser recipe.
  ensure(draft.choices.length===3,"Explore three directions before choosing.","insufficient_directions",422);
  const selected = draft.choices.find(x=>x.id === data.id);
  ensure(selected,"Select one of the current directions.");
  function verifyTrio(choices:Drawing[]){
    ensure(choices.some(c=>c.layout!=="monogram")&&
      new Set(choices.map(c=>c.layout+"."+c.style)).size===3&&
      new Set(choices.map(c=>draw(draft.brief,c,"#000000").svg)).size===3,
      "Keep three different drawings and at least one with the full name.","insufficient_directions",422);
  }
  if (data.action === "approve") {
    verifyTrio(draft.choices);
    const proof = direction(draft.brief,selected);
    ensure(data.confirmed === true, "Confirm that you have reviewed the artwork.");
    ensure(data.digest === proof.digest, "Reload and review the latest artwork.", "stale_artwork",409);
    return {...draft,approvedId:selected.id};
  }
  ensure(data.action === "refine","Choose a valid action.");
  const updated = {...selected,...settings(data,draft.brief)};
  ensure(!excluded(draft.brief,updated),"This change conflicts with your exclusions. Edit your brief first.");
  const choices=draft.choices.map(x=>x===selected?updated:x);
  verifyTrio(choices);
  return {...draft,approvedId:null,choices};
}
