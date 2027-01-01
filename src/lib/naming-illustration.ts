// N06 IllustrationPlan contract. The renderer may use a fixed shape vocabulary.
// Subjects stay open. Arbitrary SVG, markup, URLs and scripts are rejected.

export const RENDERER_VERSION = "n07.1";
export const VIEWBOX = [0, 0, 285, 264] as const;
export const PLAN_LIMITS = {layers:12, shapes:48, points:64, text:80} as const;

export const PAINT_TOKENS = {
  ink:"#22241e", paper:"#fffefa", lime:"#d6f36a", wash:"#f2f4ea",
  cream:"#fff6df", gold:"#f2bd51", clay:"#c9683c", forest:"#293e36",
  teal:"#005e58", cocoa:"#79361f", berry:"#923952", plum:"#693f67",
  ocean:"#155780", shadow:"#e9ceb4", warm:"#f0c54d", none:"none",
} as const;
export type PaintToken = keyof typeof PAINT_TOKENS;

export type PlanShape =
  | {kind:"rect"; points:number[]; fillToken?:PaintToken; strokeToken?:PaintToken; width?:number}
  | {kind:"ellipse"; points:number[]; fillToken?:PaintToken; strokeToken?:PaintToken; width?:number}
  | {kind:"polygon"; points:number[]; fillToken?:PaintToken; strokeToken?:PaintToken; width?:number}
  | {kind:"line"; points:number[]; fillToken?:PaintToken; strokeToken?:PaintToken; width?:number}
  | {kind:"bezier"; points:number[]; fillToken?:PaintToken; strokeToken?:PaintToken; width?:number};

export type PlanLayer = {role:string; transform?:string; shapes:PlanShape[]};
export type IllustrationPlan = {
  version: typeof RENDERER_VERSION;
  evidenceIds: string[];
  subject: string;
  action: string;
  setting: string;
  supportingDetail: string;
  headline: string;
  customerMoment: string;
  altText: string;
  paletteTokens: PaintToken[];
  viewBox: typeof VIEWBOX;
  layers: PlanLayer[];
  nameArea: {x:number; y:number; width:number; height:number; angle:number};
};

export type IllustrationBrief = {
  offer: string;
  audience: string;
  job: string;
  market: string;
  outcome: string;
  objects: string[];
  personality: string;
  culturalPermission: string;
  exclusions: string[];
  evidenceIds: string[];
  moment: string;
  subject: string;
  supportingDetail: string;
  surface: string;
};

export type ApprovedIllustration = {
  key: string;
  renderer: typeof RENDERER_VERSION;
  titleLines?: [string,string];
  source: "local"|"directed"|"repair"|"fallback";
  fallback: boolean;
  plan: IllustrationPlan | null;
};

const UNSAFE = /<|>|javascript:|data:|url\(|expression|script|https?:|www\.|on\w+\s*=|foreignObject|iframe/i;
const TRANSFORM = /^(?:(?:translate|rotate|scale)\(\s*-?\d+(?:\.\d+)?(?:(?:\s*,\s*|\s+)-?\d+(?:\.\d+)?){0,2}\s*\)\s*)*$/;
const CULTURE = /\b(?:yoruba|igbo|hausa|pidgin|ankara|gele|kente|hijab|church|mosque|bible|quran)\b/i;

const finite = (value:unknown, min:number, max:number) =>
  typeof value==="number" && Number.isFinite(value) && value>=min && value<=max ? value : null;
const clean = (value:unknown, max:number) => {
  if (typeof value!=="string") return "";
  const text = value.trim().normalize("NFC").replace(/\s+/gu, " ");
  return text && text.length<=max && !UNSAFE.test(text) ? text : "";
};
const token = (value:unknown): PaintToken | undefined =>
  typeof value==="string" && Object.hasOwn(PAINT_TOKENS,value) ? value as PaintToken : undefined;

function shape(value:unknown): PlanShape | null {
  if (!value || typeof value!=="object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (typeof row.kind!=="string" || !["rect","ellipse","polygon","line","bezier"].includes(String(row.kind))) return null;
  if (!Array.isArray(row.points) || row.points.length<4 || row.points.length>PLAN_LIMITS.points) return null;
  const points = row.points.map(n => finite(n, -40, 330));
  if (points.some(n => n===null)) return null;
  if (row.kind==="rect" && points.length!==4 && points.length!==5) return null;
  if (row.kind==="ellipse" && points.length!==4) return null;
  if (row.kind==="line" && points.length!==4) return null;
  if ((row.kind==="ellipse" || row.kind==="rect") && (!(points[2]!>0) || !(points[3]!>0))) return null;
  if (row.kind==="bezier" && points.length!==6 && points.length!==8) return null;
  if (row.kind==="polygon" && (points.length<6 || points.length%2)) return null;
  const fillToken = row.fillToken===undefined ? undefined : token(row.fillToken);
  const strokeToken = row.strokeToken===undefined ? undefined : token(row.strokeToken);
  if (row.fillToken!==undefined && !fillToken) return null;
  if (row.strokeToken!==undefined && !strokeToken) return null;
  const width = row.width===undefined ? undefined : finite(row.width, 0.4, 24) ?? undefined;
  if (row.width!==undefined && width===undefined) return null;
  return {kind:row.kind as PlanShape["kind"], points:points as number[], fillToken, strokeToken, width};
}

export function validatePlan(value:unknown, allowedEvidence:string[], briefText=""): IllustrationPlan | null {
  if (!value || typeof value!=="object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (row.version!==RENDERER_VERSION) return null;
  if (!Array.isArray(row.viewBox) || row.viewBox.length!==4 || row.viewBox.some((v,i)=>v!==VIEWBOX[i])) return null;
  const evidenceIds = Array.isArray(row.evidenceIds) && row.evidenceIds.every(id=>typeof id==="string") ? row.evidenceIds : [];
  if (!evidenceIds.length || evidenceIds.some(id => !allowedEvidence.includes(id))) return null;
  const subject=clean(row.subject, PLAN_LIMITS.text), action=clean(row.action, PLAN_LIMITS.text);
  const setting=clean(row.setting, PLAN_LIMITS.text), supportingDetail=clean(row.supportingDetail, PLAN_LIMITS.text);
  const headline=clean(row.headline, PLAN_LIMITS.text), customerMoment=clean(row.customerMoment, 160);
  const altText=clean(row.altText, 160);
  if (!subject || !action || !setting || !headline || !customerMoment || !altText) return null;
  const hay = [subject, action, setting, supportingDetail, headline, customerMoment, altText, briefText].join(" ");
  // A language label alone never authorizes unrelated cultural imagery.
  for(const [term] of hay.normalize("NFD").replace(/\p{M}/gu,"").matchAll(new RegExp(CULTURE.source,"gi"))) {
    if (!new RegExp("\\b"+term+"\\b","i").test(briefText.normalize("NFD").replace(/\p{M}/gu,""))) return null;
  }
  if (!Array.isArray(row.paletteTokens) || !row.paletteTokens.length || row.paletteTokens.some(t => !token(t))) return null;
  if (!Array.isArray(row.layers) || row.layers.length<2 || row.layers.length>PLAN_LIMITS.layers) return null;
  const layers: PlanLayer[] = [];
  let shapes = 0;
  for (const layer of row.layers) {
    if (!layer || typeof layer!=="object" || Array.isArray(layer)) return null;
    const item = layer as Record<string, unknown>;
    const role = clean(item.role, 32);
    const transform = typeof item.transform==="string" ? item.transform.trim() : "";
    if (!role || (transform && (!TRANSFORM.test(transform) || UNSAFE.test(transform)))) return null;
    if (!Array.isArray(item.shapes) || !item.shapes.length) return null;
    const next = item.shapes.map(shape);
    if (next.some(s => !s)) return null;
    shapes += next.length;
    if (shapes>PLAN_LIMITS.shapes) return null;
    layers.push({role, transform:transform||undefined, shapes:next as PlanShape[]});
  }
  const area = row.nameArea;
  if (!area || typeof area!=="object" || Array.isArray(area)) return null;
  const box = area as Record<string, unknown>;
  const x=finite(box.x,0,285), y=finite(box.y,0,264), width=finite(box.width,8,200), height=finite(box.height,8,120), angle=finite(box.angle,-30,30);
  if (x===null||y===null||width===null||height===null||angle===null) return null;
  return {
    version:RENDERER_VERSION, evidenceIds, subject, action, setting, supportingDetail,
    headline, customerMoment, altText, paletteTokens:row.paletteTokens as PaintToken[],
    viewBox:VIEWBOX, layers, nameArea:{x,y,width,height,angle},
  };
}

export function reviewPlan(plan:IllustrationPlan, briefText:string) {
  const reasons:string[] = [];
  if (plan.layers.length<2) reasons.push("layers");
  if (plan.paletteTokens.length<3) reasons.push("palette");
  const coffee = /\b(?:coffee|espresso|latte|cafe|café)\b/i.test(briefText) && !/\bcoffee[- ]tables?\b/i.test(briefText);
  const bakery = /\b(?:baker(?:y|ies)|bread|pastr(?:y|ies)|cake)\b/i.test(briefText);
  if (!coffee && /\b(?:coffee cup|espresso|latte)\b/i.test(plan.subject+" "+plan.altText)) reasons.push("mismatch");
  if (!bakery && /\b(?:bread|pastry|loaf)\b/i.test(plan.subject+" "+plan.altText)) reasons.push("mismatch");
  if (plan.nameArea.width<24 || plan.nameArea.height<12) reasons.push("nameArea");
  return {ok:!reasons.length, reasons};
}

export function illustrationCacheKey(parts:{
  session:string; briefVersion:string; direction:string; renderer?:string;
}) {
  // A change detector inside an already session-scoped round, never a
  // cross-session lookup or authority. Avoid echoing quotes in the key.
  const bytes=JSON.stringify([parts.session,parts.briefVersion,parts.direction]);
  let id=2166136261;
  for(let i=0;i<bytes.length;i++)id=Math.imul(id^bytes.charCodeAt(i),16777619);
  return (parts.renderer??RENDERER_VERSION)+"-"+(id>>>0).toString(36);

}

export function paint(token?:PaintToken) {
  return token ? PAINT_TOKENS[token] : "none";
}

export function shapePath(shape:PlanShape) {
  const p = shape.points;
  if (shape.kind==="line") return `M${p[0]} ${p[1]}L${p[2]} ${p[3]}`;
  if (shape.kind==="bezier" && p.length===6) return `M${p[0]} ${p[1]}Q${p[2]} ${p[3]} ${p[4]} ${p[5]}`;
  if (shape.kind==="bezier") return `M${p[0]} ${p[1]}C${p[2]} ${p[3]} ${p[4]} ${p[5]} ${p[6]} ${p[7]}`;
  if (shape.kind==="polygon") return `M${p[0]} ${p[1]}`+p.slice(2).reduce((d,_,i)=>i%2?d:`${d}L${p[i+2]} ${p[i+3]}`,"")+"Z";
  return "";
}
