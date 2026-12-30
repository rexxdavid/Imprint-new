// Deterministic, dependency-free raster proofs for 16×16 px, 32×32 px and
// monochrome variants. Pixel metrics feed Gate 4 and production readiness.
// No new packages and no network calls.

import { sha256Hex } from "./digest";
import { contrastRatio } from "./validators";
import { deriveMonochromeVariant, parseViewBox, validateProductionSvg } from "./production-validator";

export const RENDER_PROOF_VERSION = "render-proofs/v1" as const;

export type ProofVerdict = "pass" | "warning" | "fail";

export interface RenderProofDefect {
  id: string;
  severity: "blocking" | "warning";
  detail: string;
}

export interface RenderProofMetrics {
  width: number;
  height: number;
  ink_coverage: number;
  bbox_fill_ratio: number;
  edge_clipping: number;
  contrast_ratio: number;
  unique_ink_rows: number;
  unique_ink_cols: number;
}

export interface RenderProofResult {
  kind: "px16" | "px32" | "mono_black_on_white" | "mono_white_on_black";
  verdict: ProofVerdict | "info";
  metrics: RenderProofMetrics;
  defects: RenderProofDefect[];
  raster_sha256: string;
}

export interface RenderProofSuite {
  schema: typeof RENDER_PROOF_VERSION;
  status: ProofVerdict;
  proofs: RenderProofResult[];
  information?: Pick<RenderProofDefect, "id" | "detail">[];
  defects: RenderProofDefect[];
}

interface Point { x: number; y: number }
interface Matrix { a: number; b: number; c: number; d: number; e: number; f: number }
interface Shape {
  fill: string;
  subpaths: Point[][];
}

const IDENTITY: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

function multiply(left: Matrix, right: Matrix): Matrix {
  return {
    a: left.a * right.a + left.c * right.b,
    b: left.b * right.a + left.d * right.b,
    c: left.a * right.c + left.c * right.d,
    d: left.b * right.c + left.d * right.d,
    e: left.a * right.e + left.c * right.f + left.e,
    f: left.b * right.e + left.d * right.f + left.f,
  };
}

function apply(matrix: Matrix, point: Point): Point {
  return {
    x: matrix.a * point.x + matrix.c * point.y + matrix.e,
    y: matrix.b * point.x + matrix.d * point.y + matrix.f,
  };
}

function parseTransform(value: string | undefined): Matrix {
  if (!value) return IDENTITY;
  let matrix = IDENTITY;
  const commands = [...value.matchAll(/(matrix|translate|scale|rotate)\s*\(([^)]*)\)/gi)];
  for (const command of commands) {
    const args = command[2].trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (args.some((item) => !Number.isFinite(item))) continue;
    const kind = command[1].toLowerCase();
    let next = IDENTITY;
    if (kind === "matrix" && args.length >= 6) next = { a: args[0], b: args[1], c: args[2], d: args[3], e: args[4], f: args[5] };
    if (kind === "translate") next = { a: 1, b: 0, c: 0, d: 1, e: args[0] ?? 0, f: args[1] ?? 0 };
    if (kind === "scale") next = { a: args[0] ?? 1, b: 0, c: 0, d: args[1] ?? args[0] ?? 1, e: 0, f: 0 };
    if (kind === "rotate") {
      const rad = ((args[0] ?? 0) * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const rot = { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 };
      if (args.length >= 3) {
        const to = { a: 1, b: 0, c: 0, d: 1, e: args[1], f: args[2] };
        const back = { a: 1, b: 0, c: 0, d: 1, e: -args[1], f: -args[2] };
        next = multiply(to, multiply(rot, back));
      } else next = rot;
    }
    matrix = multiply(matrix, next);
  }
  return matrix;
}

function attr(tag: string, name: string): string | undefined {
  const match = tag.match(new RegExp("\\s" + name + "\\s*=\\s*[\"']([^\"']*)[\"']", "i"));
  return match?.[1];
}

function num(tag: string, name: string, fallback = 0): number {
  const value = Number(attr(tag, name) ?? fallback);
  return Number.isFinite(value) ? value : fallback;
}

function flattenCubic(p0: Point, p1: Point, p2: Point, p3: Point, out: Point[], depth = 0): void {
  const dx = p3.x - p0.x;
  const dy = p3.y - p0.y;
  const d1 = Math.abs((p1.x - p3.x) * dy - (p1.y - p3.y) * dx);
  const d2 = Math.abs((p2.x - p3.x) * dy - (p2.y - p3.y) * dx);
  if ((d1 + d2) ** 2 < 0.15 * (dx * dx + dy * dy) || depth > 8) {
    out.push(p3);
    return;
  }
  const p01 = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
  const p12 = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  const p23 = { x: (p2.x + p3.x) / 2, y: (p2.y + p3.y) / 2 };
  const p012 = { x: (p01.x + p12.x) / 2, y: (p01.y + p12.y) / 2 };
  const p123 = { x: (p12.x + p23.x) / 2, y: (p12.y + p23.y) / 2 };
  const mid = { x: (p012.x + p123.x) / 2, y: (p012.y + p123.y) / 2 };
  flattenCubic(p0, p01, p012, mid, out, depth + 1);
  flattenCubic(mid, p123, p23, p3, out, depth + 1);
}

function flattenQuad(p0: Point, p1: Point, p2: Point, out: Point[]): void {
  const c1 = { x: p0.x + (2 / 3) * (p1.x - p0.x), y: p0.y + (2 / 3) * (p1.y - p0.y) };
  const c2 = { x: p2.x + (2 / 3) * (p1.x - p2.x), y: p2.y + (2 / 3) * (p1.y - p2.y) };
  flattenCubic(p0, c1, c2, p2, out);
}

function tokenizePath(d: string): (string | number)[] {
  const tokens: (string | number)[] = [];
  const re = /([MmLlHhVvCcSsQqTtAaZz])|([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(d))) {
    if (match[1]) tokens.push(match[1]);
    else tokens.push(Number(match[2]));
  }
  return tokens;
}

function flattenPath(d: string): Point[][] {
  const tokens = tokenizePath(d);
  const subpaths: Point[][] = [];
  let current: Point[] = [];
  let cx = 0;
  let cy = 0;
  let startX = 0;
  let startY = 0;
  let lastC: Point | null = null;
  let lastQ: Point | null = null;
  let i = 0;
  const take = () => {
    const value = tokens[i++];
    return typeof value === "number" ? value : NaN;
  };
  const push = (x: number, y: number) => {
    current.push({ x, y });
    cx = x;
    cy = y;
  };
  while (i < tokens.length) {
    const token = tokens[i++];
    if (typeof token !== "string") continue;
    const rel = token === token.toLowerCase();
    const cmd = token.toUpperCase();
    if (cmd === "M") {
      if (current.length) subpaths.push(current);
      const x = take();
      const y = take();
      const nx = rel ? cx + x : x;
      const ny = rel ? cy + y : y;
      current = [];
      push(nx, ny);
      startX = nx;
      startY = ny;
      lastC = lastQ = null;
      while (i < tokens.length && typeof tokens[i] === "number") {
        const lx = take();
        const ly = take();
        push(rel ? cx + lx : lx, rel ? cy + ly : ly);
      }
    } else if (cmd === "L") {
      while (i < tokens.length && typeof tokens[i] === "number") {
        const x = take();
        const y = take();
        push(rel ? cx + x : x, rel ? cy + y : y);
      }
      lastC = lastQ = null;
    } else if (cmd === "H") {
      while (i < tokens.length && typeof tokens[i] === "number") {
        const x = take();
        push(rel ? cx + x : x, cy);
      }
      lastC = lastQ = null;
    } else if (cmd === "V") {
      while (i < tokens.length && typeof tokens[i] === "number") {
        const y = take();
        push(cx, rel ? cy + y : y);
      }
      lastC = lastQ = null;
    } else if (cmd === "C") {
      while (i < tokens.length && typeof tokens[i] === "number") {
        const x1 = take(); const y1 = take(); const x2 = take(); const y2 = take(); const x = take(); const y = take();
        const p1 = { x: rel ? cx + x1 : x1, y: rel ? cy + y1 : y1 };
        const p2 = { x: rel ? cx + x2 : x2, y: rel ? cy + y2 : y2 };
        const p3 = { x: rel ? cx + x : x, y: rel ? cy + y : y };
        flattenCubic({ x: cx, y: cy }, p1, p2, p3, current);
        cx = p3.x; cy = p3.y; lastC = p2; lastQ = null;
      }
    } else if (cmd === "S") {
      while (i < tokens.length && typeof tokens[i] === "number") {
        const x2 = take(); const y2 = take(); const x = take(); const y = take();
        const p1 = lastC ? { x: 2 * cx - lastC.x, y: 2 * cy - lastC.y } : { x: cx, y: cy };
        const p2 = { x: rel ? cx + x2 : x2, y: rel ? cy + y2 : y2 };
        const p3 = { x: rel ? cx + x : x, y: rel ? cy + y : y };
        flattenCubic({ x: cx, y: cy }, p1, p2, p3, current);
        cx = p3.x; cy = p3.y; lastC = p2; lastQ = null;
      }
    } else if (cmd === "Q") {
      while (i < tokens.length && typeof tokens[i] === "number") {
        const x1 = take(); const y1 = take(); const x = take(); const y = take();
        const p1 = { x: rel ? cx + x1 : x1, y: rel ? cy + y1 : y1 };
        const p2 = { x: rel ? cx + x : x, y: rel ? cy + y : y };
        flattenQuad({ x: cx, y: cy }, p1, p2, current);
        cx = p2.x; cy = p2.y; lastQ = p1; lastC = null;
      }
    } else if (cmd === "T") {
      while (i < tokens.length && typeof tokens[i] === "number") {
        const x = take(); const y = take();
        const p1: Point = lastQ ? { x: 2 * cx - lastQ.x, y: 2 * cy - lastQ.y } : { x: cx, y: cy };
        const p2 = { x: rel ? cx + x : x, y: rel ? cy + y : y };
        flattenQuad({ x: cx, y: cy }, p1, p2, current);
        cx = p2.x; cy = p2.y; lastQ = p1; lastC = null;
      }
    } else if (cmd === "A") {
      while (i < tokens.length && typeof tokens[i] === "number") {
        take(); take(); take(); take(); take();
        const x = take(); const y = take();
        push(rel ? cx + x : x, rel ? cy + y : y);
      }
      lastC = lastQ = null;
    } else if (cmd === "Z") {
      push(startX, startY);
      if (current.length) subpaths.push(current);
      current = [];
      lastC = lastQ = null;
    }
  }
  if (current.length) subpaths.push(current);
  return subpaths;
}

function ellipsePoints(cx: number, cy: number, rx: number, ry: number): Point[] {
  const points: Point[] = [];
  const steps = 32;
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    points.push({ x: cx + Math.cos(t) * rx, y: cy + Math.sin(t) * ry });
  }
  return points;
}

function parseShapes(svg: string): Shape[] {
  const shapes: Shape[] = [];
  const stack: { fill: string; matrix: Matrix }[] = [{ fill: "#000000", matrix: IDENTITY }];
  const tags = [...svg.matchAll(/<\/?([A-Za-z][\w:-]*)\b([^>]*)\/?>/g)];
  for (const match of tags) {
    const raw = match[0];
    const name = match[1].toLowerCase();
    const closing = raw.startsWith("</");
    const selfClosing = /\/>$/.test(raw);
    if (closing) {
      if (name === "g" && stack.length > 1) stack.pop();
      continue;
    }
    const parent = stack[stack.length - 1];
    const fill = (attr(raw, "fill") ?? parent.fill).trim().toLowerCase();
    const matrix = multiply(parent.matrix, parseTransform(attr(raw, "transform")));
    if (name === "g" || name === "svg") {
      if (!selfClosing) stack.push({ fill, matrix });
      continue;
    }
    if (fill === "none") continue;
    let subpaths: Point[][] = [];
    if (name === "path") subpaths = flattenPath(attr(raw, "d") ?? "");
    else if (name === "rect") {
      const x = num(raw, "x"); const y = num(raw, "y"); const w = num(raw, "width"); const h = num(raw, "height");
      subpaths = [[{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }, { x, y }]];
    } else if (name === "circle") {
      subpaths = [ellipsePoints(num(raw, "cx"), num(raw, "cy"), num(raw, "r"), num(raw, "r"))];
    } else if (name === "ellipse") {
      subpaths = [ellipsePoints(num(raw, "cx"), num(raw, "cy"), num(raw, "rx"), num(raw, "ry"))];
    } else if (name === "polygon" || name === "polyline") {
      const pts = (attr(raw, "points") ?? "").trim().split(/[\s,]+/).map(Number);
      const points: Point[] = [];
      for (let i = 0; i + 1 < pts.length; i += 2) points.push({ x: pts[i], y: pts[i + 1] });
      if (points.length) {
        points.push(points[0]);
        subpaths = [points];
      }
    } else if (name === "line") {
      continue;
    }
    if (!subpaths.length) continue;
    shapes.push({
      fill,
      subpaths: subpaths.map((path) => path.map((point) => apply(matrix, point))),
    });
  }
  return shapes;
}

function pointInEvenOdd(x: number, y: number, subpaths: Point[][]): boolean {
  let inside = false;
  for (const path of subpaths) {
    for (let i = 0, j = path.length - 1; i < path.length; j = i++) {
      const xi = path[i].x; const yi = path[i].y;
      const xj = path[j].x; const yj = path[j].y;
      const intersect = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi);
      if (intersect) inside = !inside;
    }
  }
  return inside;
}

function hexOf(fill: string): string {
  const value = fill.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(value)) return "#" + value.slice(1).replace(/./g, "$&$&").toUpperCase();
  if (/^#?[0-9a-fA-F]{6}$/.test(value)) return value.startsWith("#") ? value.toUpperCase() : "#" + value.toUpperCase();
  if (value === "black") return "#000000";
  if (value === "white") return "#FFFFFF";
  return "#000000";
}

export function rasterizeSvg(svg: string, size: number, background = "#FFFFFF"): {
  pixels: Uint8Array;
  width: number;
  height: number;
  content: { x: number; y: number; w: number; h: number };
} {
  const viewBox = parseViewBox(svg);
  if (!viewBox) throw new Error("render_proof_requires_viewbox");
  const pixels = new Uint8Array(size * size * 3);
  const bg = hexOf(background);
  const br = parseInt(bg.slice(1, 3), 16);
  const bgG = parseInt(bg.slice(3, 5), 16);
  const bb = parseInt(bg.slice(5, 7), 16);
  for (let i = 0; i < size * size; i++) {
    pixels[i * 3] = br;
    pixels[i * 3 + 1] = bgG;
    pixels[i * 3 + 2] = bb;
  }
  const shapes = parseShapes(svg);
  const scale = Math.min(size / viewBox.width, size / viewBox.height);
  const offsetX = (size - viewBox.width * scale) / 2;
  const offsetY = (size - viewBox.height * scale) / 2;
  const content = {
    x: Math.max(0, Math.floor(offsetX)),
    y: Math.max(0, Math.floor(offsetY)),
    w: Math.max(1, Math.min(size, Math.ceil(viewBox.width * scale))),
    h: Math.max(1, Math.min(size, Math.ceil(viewBox.height * scale))),
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sx = viewBox.minX + (x + 0.5 - offsetX) / scale;
      const sy = viewBox.minY + (y + 0.5 - offsetY) / scale;
      if (sx < viewBox.minX || sy < viewBox.minY || sx > viewBox.minX + viewBox.width || sy > viewBox.minY + viewBox.height) continue;
      let colour = bg;
      for (const shape of shapes) {
        if (pointInEvenOdd(sx, sy, shape.subpaths)) colour = hexOf(shape.fill);
      }
      const idx = (y * size + x) * 3;
      pixels[idx] = parseInt(colour.slice(1, 3), 16);
      pixels[idx + 1] = parseInt(colour.slice(3, 5), 16);
      pixels[idx + 2] = parseInt(colour.slice(5, 7), 16);
    }
  }
  return { pixels, width: size, height: size, content };
}

function luminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function measure(
  pixels: Uint8Array,
  size: number,
  background: string,
  content: { x: number; y: number; w: number; h: number },
  inkMask?: Uint8Array,
): RenderProofMetrics {
  const bg = hexOf(background);
  const br = parseInt(bg.slice(1, 3), 16);
  const bgG = parseInt(bg.slice(3, 5), 16);
  const bb = parseInt(bg.slice(5, 7), 16);
  const bgLum = luminance(br, bgG, bb);
  let ink = 0;
  let edgeInk = 0;
  let minX = size;
  let minY = size;
  let maxX = -1;
  let maxY = -1;
  const rows = new Set<number>();
  const cols = new Set<number>();
  let contrastSum = 0;
  let contrastCount = 0;
  const x1 = content.x + content.w - 1;
  const y1 = content.y + content.h - 1;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 3;
      const r = pixels[idx];
      const g = pixels[idx + 1];
      const b = pixels[idx + 2];
      const delta = Math.abs(luminance(r, g, b) - bgLum);
      const isInk = delta > 18;
      if (!isInk) continue;
      if (inkMask) inkMask[y * size + x] = 1;
      ink++;
      rows.add(y);
      cols.add(x);
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
      if (x <= content.x || y <= content.y || x >= x1 || y >= y1) edgeInk++;
      const fg = "#" + [r, g, b].map((channel) => channel.toString(16).padStart(2, "0")).join("");
      contrastSum += contrastRatio(fg, bg);
      contrastCount++;
    }
  }
  const bboxW = maxX >= minX ? maxX - minX + 1 : 0;
  const bboxH = maxY >= minY ? maxY - minY + 1 : 0;
  const bboxArea = bboxW * bboxH;
  const contentArea = Math.max(1, content.w * content.h);
  return {
    width: size,
    height: size,
    ink_coverage: Number((ink / contentArea).toFixed(4)),
    bbox_fill_ratio: bboxArea ? Number((ink / bboxArea).toFixed(4)) : 0,
    edge_clipping: ink ? Number((edgeInk / ink).toFixed(4)) : 0,
    contrast_ratio: contrastCount ? Number((contrastSum / contrastCount).toFixed(3)) : 1,
    unique_ink_rows: rows.size,
    unique_ink_cols: cols.size,
  };
}

function verdictOf(defects: RenderProofDefect[]): ProofVerdict {
  if (defects.some((item) => item.severity === "blocking")) return "fail";
  if (defects.length) return "warning";
  return "pass";
}

function evaluateRaster(kind: RenderProofResult["kind"], svg: string, size: number, background: string, inkMask?: Uint8Array): RenderProofResult {
  const raster = rasterizeSvg(svg, size, background);
  const metrics = measure(raster.pixels, size, background, raster.content, inkMask);
  const defects: RenderProofDefect[] = [];
  if (metrics.ink_coverage <= 0.01) defects.push({ id: "empty_mark", severity: "blocking", detail: "ink_coverage=" + metrics.ink_coverage });
  else if (metrics.ink_coverage < 0.04) defects.push({ id: "low_coverage", severity: size === 16 ? "warning" : "blocking", detail: "ink_coverage=" + metrics.ink_coverage });
  else if (metrics.ink_coverage < 0.08) defects.push({ id: "low_coverage", severity: "warning", detail: "ink_coverage=" + metrics.ink_coverage });
  if (metrics.ink_coverage > 0.88) defects.push({ id: "over_dense", severity: "blocking", detail: "ink_coverage=" + metrics.ink_coverage });
  else if (metrics.ink_coverage > 0.72) defects.push({ id: "over_dense", severity: "warning", detail: "ink_coverage=" + metrics.ink_coverage });
  if (metrics.bbox_fill_ratio > 0 && metrics.bbox_fill_ratio < 0.08) defects.push({ id: "sparse_bbox", severity: "warning", detail: "bbox_fill_ratio=" + metrics.bbox_fill_ratio });
  if (metrics.edge_clipping > 0.18) defects.push({ id: "edge_clipping", severity: "blocking", detail: "edge_clipping=" + metrics.edge_clipping });
  else if (metrics.edge_clipping > 0.04) defects.push({ id: "edge_clipping", severity: "warning", detail: "edge_clipping=" + metrics.edge_clipping });
  if (metrics.contrast_ratio < 3) defects.push({ id: "low_contrast", severity: "blocking", detail: "contrast_ratio=" + metrics.contrast_ratio });
  else if (metrics.contrast_ratio < 4.5) defects.push({ id: "low_contrast", severity: "warning", detail: "contrast_ratio=" + metrics.contrast_ratio });
  const minRows = Math.max(2, Math.ceil(raster.content.h * (size === 16 ? 0.25 : 0.35)));
  const minCols = Math.max(3, Math.ceil(raster.content.w * 0.2));
  if (metrics.unique_ink_rows < minRows || metrics.unique_ink_cols < minCols) {
    defects.push({ id: "small_size_illegible", severity: size === 16 ? "warning" : "blocking", detail: "span=" + metrics.unique_ink_cols + "x" + metrics.unique_ink_rows });
  }
  return {
    kind,
    verdict: verdictOf(defects),
    metrics,
    defects,
    raster_sha256: sha256Hex(Buffer.from(raster.pixels).toString("hex")),
  };
}

// Registration, recovery and all standalone marks use strict proofs. A final
// primary wordmark can be previewed at favicon size, but only an independent
// icon can qualify for that use. Never waive a blocking artwork defect.
export function evaluateRenderProofs(svg: string, paper = "#FFFFFF", usage: "strict" | "wordmark" = "strict", approvedName?: string): RenderProofSuite {
  const hygiene = validateProductionSvg(svg, approvedName);
  const defects: RenderProofDefect[] = [];
  if (hygiene.status !== "pass") {
    defects.push({ id: "production_svg_invalid", severity: "blocking", detail: hygiene.checks.filter((item) => !item.passed).map((item) => item.id).join(",") });
  }
  // Do not invent contrast values for unsupported paint. Retain diagnostic
  // raster hashes for over-budget paths so a simpler outline can be compared.
  if (hygiene.checks.some(c => c.id === "flat_opaque_paint" && !c.passed)) return {schema: RENDER_PROOF_VERSION, status:"fail", proofs:[], defects};
  const black = deriveMonochromeVariant(svg, "black_on_white");
  const white = deriveMonochromeVariant(svg, "white_on_black");
  // Edge proximity alone can be a sampling effect on a wide preview.
  // Require identical ink at every pixel across all three 32px renderings.
  const masks = usage === "wordmark" && hygiene.status === "pass" && (hygiene.aspect_ratio ?? 0) > 1
    ? Array.from({length: 3}, () => new Uint8Array(32 * 32)) : undefined;
  const proofs = [
    evaluateRaster("px16", svg, 16, paper),
    evaluateRaster("px32", svg, 32, paper, masks?.[0]),
    evaluateRaster("mono_black_on_white", black.svg, 32, "#FFFFFF", masks?.[1]),
    evaluateRaster("mono_white_on_black", white.svg, 32, "#000000", masks?.[2]),
  ];
  const edgePreview = masks && proofs[0].verdict !== "fail" && proofs.slice(1).every(p =>
    p.defects.length === 1 && p.defects[0].severity === "warning" && p.defects[0].id === "edge_clipping"
  ) && masks[0].every((ink, i) => ink === masks[1][i] && ink === masks[2][i]);
  const information: RenderProofSuite["information"] = [];
  for (const proof of proofs) {
    const findings = proof.defects.map(item => ({ ...item, id: proof.kind + ":" + item.id }));
    const favicon = proof.kind === "px16";
    if (usage === "wordmark" && (favicon ? proof.verdict !== "fail" : edgePreview)) {
      information.push(...findings.map(({id,detail}) => ({id,detail})));
      // Retain the three 32px pass records and their measured edge ratios.
      proof.verdict = favicon ? "info" : "pass";
      proof.defects = [];
    } else defects.push(...findings);
  }
  return { schema: RENDER_PROOF_VERSION, status: verdictOf(defects), proofs, defects,
    ...(usage === "wordmark" ? {information} : {}) };
}

export function renderProofsPass(suite: RenderProofSuite): boolean {
  return suite.status !== "fail";
}

export type SmallSizeUse = "icon_required" | "unavailable" | "review_icon" | "use_icon";

// Compact primary summaries may contain a preview instead of a strict
// 16 px proof. Either form can require a separate icon. Neither can act as one.
export function smallSizeGuidance(primary?: ReturnType<typeof compactProofSummary>, icon?: ProofVerdict): SmallSizeUse {
  if (icon) return icon === "pass" ? "use_icon" : "review_icon";
  const unclear = (id:string) => /(?:^|:)(?:small_size_illegible|low_coverage)$/.test(id);
  return primary?.wordmark_16px?.information.some(d => unclear(d.id)) ||
    primary?.proofs.some(p => (p.kind === "px16" || p.kind === "px32") && p.defects.some(d => unclear(d.id)))
    ? "icon_required" : "unavailable";
}

export function compactProofSummary(suite: RenderProofSuite, include32 = false) {
  const preview = suite.proofs.find(proof => proof.verdict === "info");
  const information = suite.information ?? [];
  const at32 = information.filter(item => !item.id.startsWith("px16:"));
  return {
    schema: suite.schema,
    status: suite.status,
    ...(preview ? {wordmark_16px: {
      verdict: preview.verdict, metrics: preview.metrics, raster_sha256: preview.raster_sha256,
      information: information.filter(item => item.id.startsWith("px16:")),
    }} : {}),
    ...(at32.length ? {wordmark_32px: {information: at32}} : {}),
    proofs: suite.proofs.filter(proof => proof.verdict !== "info").map((proof) => ({
      ...(proof.kind === "px16" || (include32 && proof.kind === "px32") ? {raster_sha256: proof.raster_sha256} : {}),
      kind: proof.kind,
      verdict: proof.verdict,
      ink_coverage: proof.metrics.ink_coverage,
      bbox_fill_ratio: proof.metrics.bbox_fill_ratio,
      edge_clipping: proof.metrics.edge_clipping,
      contrast_ratio: proof.metrics.contrast_ratio,
      defects: proof.defects,
    })),
  };
}
