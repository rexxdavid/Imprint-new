// Validated vector drawing system for Brand DNA illustrations.
// GPT may propose a composition; only sanitised shapes reach the page.
// Raw SVG, scripts, links and event handlers are never accepted.

export const VIEWBOX = "0 0 285 264";
export const ILLUSTRATION_LIMITS = {layers:48, depth:4, path:420, text:48} as const;

export type Paint = string;
export type Shape =
  | {t:"circle"; cx:number; cy:number; r:number; fill?:Paint; stroke?:Paint; sw?:number; opacity?:number}
  | {t:"ellipse"; cx:number; cy:number; rx:number; ry:number; fill?:Paint; stroke?:Paint; sw?:number; opacity?:number}
  | {t:"rect"; x:number; y:number; w:number; h:number; rx?:number; fill?:Paint; stroke?:Paint; sw?:number; opacity?:number}
  | {t:"path"; d:string; fill?:Paint; stroke?:Paint; sw?:number; opacity?:number; cap?:boolean}
  | {t:"g"; transform?:string; opacity?:number; children:Shape[]};

export type IllustrationPalette = {
  ink:string; paper:string; accent:string; warm:string; gold:string; shadow:string; wash:string;
};
export type IllustrationComposition = {
  viewBox:typeof VIEWBOX;
  subject:string;
  personality:string;
  palette:IllustrationPalette;
  layers:Shape[];
};
export type ApprovedIllustration = {
  key:string;
  source:"gpt"|"local";
  review:"gpt"|"local";
  composition:IllustrationComposition;
};

const HEX = /^#[0-9a-fA-F]{6}$/;
const PATH = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]+$/;
const TRANSFORM = /^(?:(?:translate|rotate|scale)\(\s*-?\d+(?:\.\d+)?(?:\s+-?\d+(?:\.\d+)?){0,2}\s*\)\s*)+$/;
const UNSAFE = /<|>|javascript:|data:|url\(|expression|script|on\w+\s*=|foreignObject|iframe/i;

const num = (value:unknown, min:number, max:number) =>
  typeof value==="number" && Number.isFinite(value) && value>=min && value<=max ? value : null;
const paint = (value:unknown):Paint|undefined =>
  value==="none" ? "none" : typeof value==="string" && HEX.test(value) ? value.toLowerCase() : undefined;
const text = (value:unknown, max:number) => {
  if (typeof value!=="string") return "";
  const clean = value.trim().normalize("NFC").replace(/\s+/gu, " ");
  return clean && clean.length<=max && !UNSAFE.test(clean) ? clean : "";
};

function shape(value:unknown, depth:number): Shape | null {
  if (!value || typeof value!=="object" || Array.isArray(value) || depth>ILLUSTRATION_LIMITS.depth) return null;
  const row = value as Record<string, unknown>;
  const opacity = row.opacity===undefined ? undefined : num(row.opacity, 0, 1) ?? undefined;
  const sw = row.sw===undefined ? undefined : num(row.sw, 0.4, 24) ?? undefined;
  const fill = paint(row.fill), stroke = paint(row.stroke);
  if (row.t==="circle") {
    const cx=num(row.cx,-20,305), cy=num(row.cy,-20,284), r=num(row.r,1,160);
    return cx===null||cy===null||r===null ? null : {t:"circle",cx,cy,r,fill,stroke,sw,opacity};
  }
  if (row.t==="ellipse") {
    const cx=num(row.cx,-20,305), cy=num(row.cy,-20,284), rx=num(row.rx,1,170), ry=num(row.ry,1,170);
    return cx===null||cy===null||rx===null||ry===null ? null : {t:"ellipse",cx,cy,rx,ry,fill,stroke,sw,opacity};
  }
  if (row.t==="rect") {
    const x=num(row.x,-20,285), y=num(row.y,-20,264), w=num(row.w,1,285), h=num(row.h,1,264);
    const rx = row.rx===undefined ? undefined : num(row.rx,0,80) ?? undefined;
    return x===null||y===null||w===null||h===null ? null : {t:"rect",x,y,w,h,rx,fill,stroke,sw,opacity};
  }
  if (row.t==="path") {
    const d = typeof row.d==="string" ? row.d.trim() : "";
    if (!d || d.length>ILLUSTRATION_LIMITS.path || !PATH.test(d) || UNSAFE.test(d)) return null;
    return {t:"path", d, fill, stroke, sw, opacity, cap:row.cap===true};
  }
  if (row.t==="g") {
    const transform = typeof row.transform==="string" ? row.transform.trim() : "";
    if (transform && (!TRANSFORM.test(transform) || UNSAFE.test(transform))) return null;
    if (!Array.isArray(row.children) || row.children.length>ILLUSTRATION_LIMITS.layers) return null;
    const children = row.children.map(child => shape(child, depth+1));
    if (children.some(child => !child) || !children.length) return null;
    return {t:"g", transform:transform||undefined, opacity, children:children as Shape[]};
  }
  return null;
}

export function sanitizePalette(value:unknown): IllustrationPalette | null {
  if (!value || typeof value!=="object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const keys = ["ink","paper","accent","warm","gold","shadow","wash"] as const;
  const palette = {} as IllustrationPalette;
  for (const key of keys) {
    const colour = paint(row[key]);
    if (!colour) return null;
    palette[key] = colour;
  }
  return palette;
}

export function sanitizeComposition(value:unknown): IllustrationComposition | null {
  if (!value || typeof value!=="object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const subject = text(row.subject, 80), personality = text(row.personality, 80);
  const palette = sanitizePalette(row.palette);
  if (!subject || !personality || !palette || !Array.isArray(row.layers)) return null;
  if (row.layers.length<1 || row.layers.length>ILLUSTRATION_LIMITS.layers) return null;
  const layers = row.layers.map(layer => shape(layer, 1));
  if (layers.some(layer => !layer)) return null;
  return {viewBox:VIEWBOX, subject, personality, palette, layers:layers as Shape[]};
}

function walk(layers:Shape[], visit:(shape:Shape)=>void) {
  for (const layer of layers) {
    visit(layer);
    if (layer.t==="g") walk(layer.children, visit);
  }
}

export function reviewComposition(composition:IllustrationComposition, dna:string): {ok:boolean; reasons:string[]} {
  const reasons:string[] = [];
  const colours = new Set<string>();
  let fills = 0, paths = 0, depthCue = false;
  walk(composition.layers, layer => {
    if (layer.t==="g") { if (layer.transform) depthCue = true; return; }
    if (layer.fill) { colours.add(layer.fill); fills++; }
    if (layer.stroke) colours.add(layer.stroke);
    if (layer.t==="path") paths++;
    if (layer.opacity!==undefined && layer.opacity<1) depthCue = true;
  });
  if (fills<3) reasons.push("flat");
  if (colours.size<3) reasons.push("palette");
  if (paths<1 && composition.layers.length<6) reasons.push("subject");
  if (!depthCue) reasons.push("dimension");
  const hay = (composition.subject+" "+dna).toLowerCase();
  const coffee = /\b(?:coffee|espresso|latte|cappuccino|cafe|café)\b/.test(hay) && !/\bcoffee[- ]tables?\b/.test(hay);
  const bakery = /\b(?:baker(?:y|ies)|bread|pastr(?:y|ies)|baked goods)\b/.test(hay);
  if (!coffee && /\b(?:coffee cup|espresso|latte)\b/.test(composition.subject.toLowerCase())) reasons.push("mismatch");
  if (!bakery && /\b(?:bread|pastry|loaf)\b/.test(composition.subject.toLowerCase())) reasons.push("mismatch");
  if (composition.palette.accent===composition.palette.paper) reasons.push("contrast");
  return {ok:!reasons.length, reasons};
}

export function illustrationKey(parts:{subject:string; market:string; character:string; evidence:string[]}) {
  return [parts.subject, parts.market, parts.character, ...parts.evidence].join("|").toLowerCase().normalize("NFC");
}

const circle = (cx:number, cy:number, r:number, fill:string, extra:Partial<Extract<Shape,{t:"circle"}>>={}):Shape =>
  ({t:"circle", cx, cy, r, fill, ...extra});
const ellipse = (cx:number, cy:number, rx:number, ry:number, fill:string, extra:Partial<Extract<Shape,{t:"ellipse"}>>={}):Shape =>
  ({t:"ellipse", cx, cy, rx, ry, fill, ...extra});
const path = (d:string, extra:Partial<Extract<Shape,{t:"path"}>>={}):Shape => ({t:"path", d, cap:true, ...extra});
const group = (transform:string, children:Shape[]):Shape => ({t:"g", transform, children});

export function defaultPalette(kind:string, cultural=false): IllustrationPalette {
  if (kind==="bakery") return {ink:"#293e36", paper:"#fff6df", accent:"#293e36", warm:"#c9683c", gold:"#f2bd51", shadow:"#e9ceb4", wash:"#f2f4ea"};
  if (kind==="coffee" && cultural) return {ink:"#22241e", paper:"#faf4df", accent:"#ae4c2b", warm:"#79361f", gold:"#e9ceb4", shadow:"#e9ceb4", wash:"#f2f4ea"};
  if (kind==="coffee") return {ink:"#22241e", paper:"#faf4df", accent:"#005e58", warm:"#79361f", gold:"#f0c54d", shadow:"#efc7a2", wash:"#f2f4ea"};
  if (kind==="skincare") return {ink:"#30261f", paper:"#fff6df", accent:"#923952", warm:"#c9683c", gold:"#f2bd51", shadow:"#e9ceb4", wash:"#f7eef2"};
  if (kind==="fashion") return {ink:"#30261f", paper:"#fff6df", accent:"#693f67", warm:"#c9683c", gold:"#f2bd51", shadow:"#e9ceb4", wash:"#f4eef4"};
  if (kind==="architecture") return {ink:"#22241e", paper:"#fff6df", accent:"#155780", warm:"#c9683c", gold:"#f2bd51", shadow:"#e9ceb4", wash:"#eef3f6"};
  if (kind==="fintech") return {ink:"#22241e", paper:"#fff6df", accent:"#155780", warm:"#293e36", gold:"#d6f36a", shadow:"#e9ceb4", wash:"#eef3f6"};
  if (kind==="food") return {ink:"#30261f", paper:"#fff6df", accent:"#9d3f24", warm:"#c9683c", gold:"#f2bd51", shadow:"#e9ceb4", wash:"#f2f4ea"};
  if (kind==="tech") return {ink:"#22241e", paper:"#fff6df", accent:"#155780", warm:"#c9683c", gold:"#f2bd51", shadow:"#e9ceb4", wash:"#eef3f6"};
  if (kind==="travel") return {ink:"#22241e", paper:"#fff6df", accent:"#155780", warm:"#c9683c", gold:"#f2bd51", shadow:"#e9ceb4", wash:"#eef3f6"};
  return {ink:"#22241e", paper:"#fff6df", accent:cultural?"#9d3f24":"#22241e", warm:"#c9683c", gold:"#d6f36a", shadow:"#e9ceb4", wash:"#f2f4ea"};
}

function coffeeLayers(p:IllustrationPalette): Shape[] {
  return [
    ellipse(135,134,118,117,p.gold),
    circle(129,125,112,p.accent),
    circle(129,125,104,"none",{stroke:p.shadow,sw:0.9}),
    path("M188 147c93 7 52 73-11 43",{stroke:"#77351e",sw:21}),
    path("M192 135c93 7 52 73-11 43",{stroke:p.paper,sw:19}),
    ellipse(126,138,81,82,p.warm),
    circle(129,125,82,p.paper),
    circle(129,125,71,"#392016"),
    path("M65 132a65 65 0 0 1 124-32c-23-34-74-36-104-3-20 23-15 61 12 81-18-9-28-24-32-46Z",{fill:"#9e4c2c"}),
    path("M81 149c-15-36 13-66 45-62 31 4 36 40 12 45-26 6-35-27-6-32",{stroke:"#e2a66e",sw:3}),
    path("M167 83c35 25 25 78-9 93-24 10-47 1-55-14 21 16 56 7 58-21-12 11-35 14-49 4 48 15 81-39 40-65l15 3Z",{fill:"#b95e35"}),
    path("M94 80a60 60 0 0 1 69-1M116 184c39 9 73-20 74-55",{stroke:"#f4c78a",sw:2}),
    circle(103,82,3,"#eabb83"), circle(111,77,1.8,"#eabb83"), circle(158,176,2.5,"#eabb83"),
  ];
}

function bakeryLayers(p:IllustrationPalette): Shape[] {
  return [group("rotate(-20 142 132)", [
    circle(142,132,112,p.accent),
    circle(142,132,101,"none",{stroke:p.gold,sw:2}),
    path("M24 150c0-51 53-77 117-77s118 26 118 77q0 55-118 55T24 150Z",{fill:p.ink,opacity:0.36}),
    path("M21 143C21 96 70 63 141 63s116 33 116 80q0 51-116 51T21 143Z",{fill:p.warm}),
    path("M21 135C21 94 77 58 141 58s116 32 116 77q0 35-116 35T21 135Z",{fill:p.gold}),
    group("translate(81 0)", [path("M9 73Q-33 101-8 148 29 123 9 73Z",{fill:p.warm}), path("M9 73Q-17 113-8 148 29 123 9 73Z",{fill:p.paper})]),
    group("translate(136 0)", [path("M9 73Q-33 101-8 148 29 123 9 73Z",{fill:p.warm}), path("M9 73Q-17 113-8 148 29 123 9 73Z",{fill:p.paper})]),
    group("translate(191 0)", [path("M9 73Q-33 101-8 148 29 123 9 73Z",{fill:p.warm}), path("M9 73Q-17 113-8 148 29 123 9 73Z",{fill:p.paper})]),
    path("m45 125 4-2m-6 11 5 1m62-51 4-3m50 49 5-2m-62 13 4 3m117-14 5-1m-10-9 4-1",{stroke:p.paper,sw:3}),
  ])];
}

function skincareLayers(p:IllustrationPalette): Shape[] {
  return [
    circle(160,126,108,p.shadow),
    path("M76 208C20 159 22 101 41 78c34 32 52 81 35 130Z",{fill:p.accent}),
    path("M75 206Q16 208 9 155q45 6 66 51Z",{fill:p.accent}),
    path("M202 207q12-76 69-80-17 57-69 80Z",{fill:p.accent}),
    group("rotate(12 145 132)", [
      {t:"rect",x:121,y:9,w:42,h:72,rx:21,fill:p.ink},
      {t:"rect",x:105,y:54,w:74,h:34,rx:7,fill:p.gold},
      path("M116 87v8q-31 8-31 34v94q0 17 17 17h80q17 0 17-17v-94q0-26-31-34v-8Z",{fill:p.accent}),
      path("M116 104q-19 8-19 25M135 20q-6 2-6 14",{stroke:p.paper,sw:5,opacity:0.66}),
      {t:"rect",x:85,y:137,w:114,h:75,fill:p.paper},
      path("M142 149q-32 43 0 46 32-3 0-46Z",{fill:p.accent}),
    ]),
  ];
}

function fashionLayers(p:IllustrationPalette): Shape[] {
  return [group("rotate(-10 142 132)", [
    path("M112 35 43 63l-19 55 42 19 11-17-3 103q68 24 137 0l-3-103 12 17 42-19-19-55-69-28Z",{fill:p.shadow}),
    path("M112 35 43 63l-19 55 42 19 11-17-3 103q68 24 137 0l-3-103 12 17 42-19-19-55-69-28Z",{fill:p.accent}),
    path("M105 34q37-15 74 0l-36 38Z",{fill:p.ink}),
    path("m104 32-16 16 18 46 37-22-19-17Zm75 0 17 16-17 46-36-22 19-17Z",{fill:p.paper}),
    path("M142 74v157",{stroke:p.paper,sw:1.6,opacity:0.6}),
    {t:"rect",x:159,y:105,w:35,h:31,fill:p.ink,opacity:0.32},
    {t:"rect",x:159,y:105,w:35,h:7,fill:p.gold},
    circle(142,117,3.5,p.paper), circle(142,144,3.5,p.paper), circle(142,171,3.5,p.paper),
  ])];
}

function architectureLayers(p:IllustrationPalette): Shape[] {
  return [
    path("M44 235V120a99 99 0 0 1 198 0v115Z",{fill:p.shadow}),
    circle(180,79,33,p.gold),
    path("m28 141 93-77 72 57 60 7v108H28Z",{fill:p.accent}),
    path("m121 64 72 57v115h-72Z",{fill:p.ink,opacity:0.28}),
    path("M52 235v-76a27 27 0 0 1 54 0v76",{fill:p.paper}),
    {t:"rect",x:141,y:136,w:28,h:44,fill:p.paper},
    {t:"rect",x:213,y:150,w:21,h:30,fill:p.paper},
    path("m18 143 103-86 78 62",{stroke:p.warm,sw:8}),
    path("M165 235v-29h47v29",{fill:p.gold}),
  ];
}

function fintechLayers(p:IllustrationPalette): Shape[] {
  return [
    circle(148,132,112,p.shadow),
    group("rotate(-8 142 132)", [
      {t:"rect",x:48,y:58,w:188,h:148,rx:18,fill:p.accent},
      {t:"rect",x:62,y:74,w:160,h:116,rx:10,fill:p.paper},
      {t:"rect",x:78,y:92,w:78,h:10,rx:4,fill:p.gold},
      path("M78 124h128M78 146h96M78 168h110",{stroke:p.ink,sw:4}),
      circle(196,168,16,p.gold),
      path("M190 168h12M196 162v12",{stroke:p.ink,sw:3}),
    ]),
    path("M42 214h70",{stroke:p.warm,sw:8}),
  ];
}

function foodLayers(p:IllustrationPalette): Shape[] {
  return [group("rotate(-12 142 132)", [
    circle(149,142,109,p.shadow),
    circle(142,132,109,p.accent),
    circle(142,132,89,p.paper),
    path("M84 101q20-53 66-41c37 10 23 43 47 51s36 64-7 84c-35 15-40-11-77-1s-60-61-29-93Z",{fill:p.gold}),
    path("M117 174c-37-10-43-42-17-51 37-13 67 14 91-6",{stroke:p.warm,sw:8}),
    circle(99,157,11,"#b53e21"), circle(172,176,14,"#b53e21"),
  ])];
}

function techLayers(p:IllustrationPalette): Shape[] {
  return [group("rotate(-10 142 132)", [
    {t:"rect",x:37,y:55,w:222,h:169,rx:23,fill:p.shadow},
    {t:"rect",x:30,y:45,w:222,h:169,rx:23,fill:p.accent},
    path("M31 80h220",{stroke:p.paper,sw:1.8}),
    circle(50,63,4,p.paper), circle(64,63,4,p.paper), circle(78,63,4,p.paper),
    path("m68 151 48-39 40 46 60-51",{stroke:p.paper,sw:5}),
    circle(68,151,11,p.gold), circle(116,112,11,p.gold), circle(216,107,11,p.gold),
  ])];
}

function travelLayers(p:IllustrationPalette): Shape[] {
  return [group("rotate(-12 142 132)", [
    circle(151,140,111,p.shadow),
    circle(143,132,111,p.accent),
    path("m29 88 225-17-128 119-9-53Z",{fill:p.paper}),
    path("m117 137 137-66-116 82-12 37Z",{fill:p.gold}),
    path("m254 71-116 82 74 60Z",{fill:p.paper}),
  ])];
}

function genericLayers(p:IllustrationPalette, motif:string): Shape[] {
  const tilt = motif.length%2 ? "rotate(-11 142 132)" : "rotate(9 142 132)";
  return [
    ellipse(150,140,112,110,p.shadow),
    circle(136,126,108,p.accent),
    group(tilt, [
      {t:"rect",x:78,y:78,w:128,h:118,rx:22,fill:p.paper},
      {t:"rect",x:96,y:98,w:92,h:14,rx:6,fill:p.gold},
      path("M104 138h76M104 160h58",{stroke:p.ink,sw:5}),
      circle(188,176,18,p.warm),
    ]),
    path("M46 214c28-18 62-10 86 8",{stroke:p.gold,sw:6}),
  ];
}

export type Motif = "coffee"|"bakery"|"skincare"|"fashion"|"architecture"|"fintech"|"food"|"tech"|"travel"|"property"|"services"|"general";

export function composeLocal(kind:Motif, subject:string, personality:string, cultural=false): IllustrationComposition {
  const palette = defaultPalette(kind, cultural);
  const motif =
    kind==="coffee" ? coffeeLayers(palette) :
    kind==="bakery" ? bakeryLayers(palette) :
    kind==="skincare" ? skincareLayers(palette) :
    kind==="fashion" ? fashionLayers(palette) :
    kind==="architecture" || kind==="property" ? architectureLayers(palette) :
    kind==="fintech" || kind==="services" ? fintechLayers(palette) :
    kind==="food" ? foodLayers(palette) :
    kind==="tech" ? techLayers(palette) :
    kind==="travel" ? travelLayers(palette) :
    genericLayers(palette, subject);
  const layers = [ellipse(150,140,118,116,palette.shadow), circle(136,126,112,palette.wash,{opacity:0.35}), ...motif];
  return {viewBox:VIEWBOX, subject, personality, palette, layers};
}

export function approveLocal(kind:Motif, subject:string, personality:string, key:string, dna:string, cultural=false): ApprovedIllustration {
  const composition = composeLocal(kind, subject, personality, cultural);
  const checked = sanitizeComposition(composition);
  if (!checked || !reviewComposition(checked, dna).ok) {
    const fallback = composeLocal("general", subject || "A distinctive object", personality || "Clear and considered", cultural);
    return {key, source:"local", review:"local", composition:sanitizeComposition(fallback)!};
  }
  return {key, source:"local", review:"local", composition:checked};
}
