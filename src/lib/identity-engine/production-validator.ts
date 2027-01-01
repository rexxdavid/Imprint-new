// Strict production SVG validation for promotion and Studio handoff.
// Sketch and reconstructed_draft assets cannot become production_ready
// or enter a handoff unless this suite and Gate 4 both pass, except
// where a logged admin exception covers a raster-only Keep logo or
// Track C inspection.

import { sha256Hex } from "./digest";
import { validateSvg, outlineNodeLimit, pathNodeCount } from "./validators";
import type { AdminExceptionKind, AssetRegistryStatus, LogoStatus, Phase3AssetStatus } from "./types";

export const PRODUCTION_VALIDATOR_VERSION = "production-svg-validator/v1" as const;

export type ProductionAssetStatus = Phase3AssetStatus | LogoStatus | AssetRegistryStatus | string;

export interface ProductionCheck {
  id: string;
  passed: boolean;
  detail: string;
}

export interface ProductionSvgReport {
  schema: typeof PRODUCTION_VALIDATOR_VERSION;
  status: "pass" | "fail";
  sha256: string;
  viewBox: { minX: number; minY: number; width: number; height: number } | null;
  aspect_ratio: number | null;
  checks: ProductionCheck[];
}

export interface MonochromeVariant {
  mode: "black_on_white" | "white_on_black";
  ink: "#000000" | "#FFFFFF";
  background: "#000000" | "#FFFFFF";
  svg: string;
  sha256: string;
}

export interface MonochromeVerification {
  status: "pass" | "fail";
  black_on_white: ProductionSvgReport;
  white_on_black: ProductionSvgReport;
  checks: ProductionCheck[];
}

const PRODUCTION_TAGS = new Set([
  "svg", "g", "path", "circle", "rect", "ellipse", "line", "polyline", "polygon",
  "defs", "clippath", "mask", "lineargradient", "radialgradient", "stop", "title", "desc",
]);

const FORBIDDEN_TAGS = /<\s*(text|image|script|foreignObject|iframe|use|animate|set|handler)\b/i;
const EVENT_HANDLER = /\son[a-z]+\s*=/i;
const EXTERNAL_REF = /(?:href|xlink:href)\s*=\s*["']\s*(?:https?:|\/\/|data:|javascript:)/i;
const URL_FUNC = /url\s*\(\s*['"]?\s*(?:https?:|\/\/|data:|javascript:)/i;
const LOCAL_URL = /url\s*\(\s*['"]?\s*#/i;

function check(id: string, passed: boolean, detail: string): ProductionCheck {
  return { id, passed, detail };
}

function finite(value: number): boolean {
  return Number.isFinite(value);
}

export function parseViewBox(svg: string): { minX: number; minY: number; width: number; height: number } | null {
  const match = svg.match(/viewBox\s*=\s*["']\s*([^\s"']+)\s+([^\s"']+)\s+([^\s"']+)\s+([^\s"']+)\s*["']/i);
  if (!match) return null;
  const minX = Number(match[1]);
  const minY = Number(match[2]);
  const width = Number(match[3]);
  const height = Number(match[4]);
  if (![minX, minY, width, height].every(finite) || width <= 0 || height <= 0) return null;
  return { minX, minY, width, height };
}

function tagsOf(svg: string): string[] {
  return [...svg.matchAll(/<\/?\s*([A-Za-z][\w:-]*)/g)].map((match) => match[1].toLowerCase());
}

function numericTokens(svg: string): number[] {
  const values: number[] = [];
  // A paint such as #1E3962 is a valid colour, not a floating-point
  // coordinate. Read geometric attributes, excluding titles, IDs and paint.
  const geometry = /\s(viewBox|d|points|x[12]?|y[12]?|c[xy]|r[xy]?|f[xyr]|width|height|pathLength|transform|gradientTransform|stroke-(?:width|dasharray|dashoffset|miterlimit)|style)\s*=\s*(["'])(.*?)\2/gis;
  for (const [, attribute, , raw] of svg.matchAll(geometry)) {
    const value = attribute.toLowerCase() === "style" ? raw.replace(/#[a-f\d]{3,8}\b/gi, "") : raw;
    if (/NaN|Infinity/i.test(value)) return [NaN];
    for (const match of value.matchAll(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g)) {
      values.push(Number(match[0]));
    }
  }
  return values;
}

function fillsOf(svg: string): string[] {
  return [...svg.matchAll(/\sfill\s*=\s*["']([^"']+)["']/gi)].map((match) => match[1].trim());
}

export function sha256Svg(svg: string): string {
  return sha256Hex(svg);
}

// The proof renderer supports opaque solid ink. Reject paint that it cannot
// measure faithfully instead of silently treating it as solid black.
export function flatProductionPaint(svg: string): boolean {
  if (/<\s*(?:linearGradient|radialGradient|mask|filter|pattern|style)\b|\s(?:style|mask|filter)\s*=|url\s*\(/i.test(svg)) return false;
  for (const [, , raw] of svg.matchAll(/\s(?:opacity|fill-opacity|stroke-opacity)\s*=\s*(["'])(.*?)\1/gis)) {
    if (!/^(?:1(?:\.0+)?|100(?:\.0+)?%)$/.test(raw.trim())) return false;
  }
  for (const [, , raw] of svg.matchAll(/\s(?:fill|stroke)\s*=\s*(["'])(.*?)\1/gis)) {
    if (!/^(?:#(?:[0-9a-f]{3}|[0-9a-f]{6})|black|white|none)$/i.test(raw.trim())) return false;
  }
  return true;
}

export function validateProductionSvg(svg: string, approvedName?: string): ProductionSvgReport {
  const checks: ProductionCheck[] = [];
  const trimmed = svg.trim();
  checks.push(check("svg_root", /^<svg[\s>]/i.test(trimmed) && /<\/svg>\s*$/i.test(trimmed), trimmed ? "svg_root_present" : "empty_svg"));

  const viewBox = parseViewBox(svg);
  const aspect = viewBox ? viewBox.width / viewBox.height : null;
  const aspectOk = !!viewBox && aspect !== null && aspect >= 0.05 && aspect <= 20
    && viewBox.width <= 4096 && viewBox.height <= 4096;
  checks.push(check(
    "viewbox_aspect_ratio",
    aspectOk,
    viewBox ? "viewBox=" + viewBox.minX + " " + viewBox.minY + " " + viewBox.width + " " + viewBox.height + ";aspect=" + aspect!.toFixed(4) : "missing_or_invalid_viewbox",
  ));

  const numbers = numericTokens(svg);
  const finiteOk = numbers.length > 0 && numbers.every(finite);
  checks.push(check("finite_coordinates", finiteOk, finiteOk ? "coordinates_finite" : "non_finite_or_missing_coordinates"));

  const liveText = /<\s*text[\s>]/i.test(svg);
  checks.push(check("no_live_text", !liveText, liveText ? "live_text_forbidden" : "no_live_text"));

  const embedded = /<\s*image[\s>]/i.test(svg);
  checks.push(check("no_embedded_image", !embedded, embedded ? "embedded_image" : "no_embedded_image"));

  const script = /<\s*script[\s>]/i.test(svg) || /javascript:/i.test(svg);
  checks.push(check("no_script", !script, script ? "script_forbidden" : "no_script"));

  const handlers = EVENT_HANDLER.test(svg);
  checks.push(check("no_event_handlers", !handlers, handlers ? "event_handler_forbidden" : "no_event_handlers"));

  const external = EXTERNAL_REF.test(svg) || URL_FUNC.test(svg);
  checks.push(check("no_external_references", !external, external ? "external_href_or_url" : "no_external_references"));

  const tags = tagsOf(svg);
  const unknown = tags.filter((tag) => !PRODUCTION_TAGS.has(tag));
  const forbidden = FORBIDDEN_TAGS.test(svg);
  const allowlistOk = unknown.length === 0 && !forbidden;
  checks.push(check("svg_allowlist_hygiene", allowlistOk, allowlistOk ? "allowlist_ok" : "forbidden_or_unknown:" + [...new Set(unknown)].join(",")));

  if (!flatProductionPaint(svg)) {
    checks.push(check("flat_opaque_paint", false, "solid_opaque_ink_required"));
  }
  const nodes = pathNodeCount(svg);
  const pathData = [...svg.matchAll(/\sd\s*=\s*["']([^"']+)["']/gi)].map((match) => match[1]).join(" ");
  const degenerate = /[Mm]\s*[Mm]|[Ll]\s*[Ll]/.test(pathData);
  const hasGeometry = /<(?:path|circle|rect|ellipse|line|polyline|polygon)\b/i.test(svg);
  const hygieneOk = hasGeometry && nodes <= outlineNodeLimit(approvedName) && !degenerate;
  checks.push(check("path_node_hygiene", hygieneOk, "nodes=" + nodes + (degenerate ? ";degenerate" : "") + (hasGeometry ? "" : ";missing_geometry")));

  const localUrlOnly = !URL_FUNC.test(svg) || LOCAL_URL.test(svg);
  checks.push(check("url_references_local_only", localUrlOnly && !URL_FUNC.test(svg), URL_FUNC.test(svg) ? "url_function_present" : "no_url_function"));

  const draft = validateSvg(svg, "production", approvedName);
  checks.push(check("legacy_production_hygiene", draft.status === "pass", draft.status === "pass" ? "legacy_hygiene_ok" : draft.checks.filter((item) => !item.passed).map((item) => item.id).join(",")));

  return {
    schema: PRODUCTION_VALIDATOR_VERSION,
    status: checks.every((item) => item.passed) ? "pass" : "fail",
    sha256: sha256Svg(svg),
    viewBox,
    aspect_ratio: aspect,
    checks,
  };
}

function replaceFills(svg: string, ink: string): string {
  return svg.replace(/\sfill\s*=\s*["'][^"']*["']/gi, ` fill="${ink}"`);
}

function ensureRootFill(svg: string, ink: string): string {
  if (/\sfill\s*=/.test(svg)) return svg;
  return svg.replace(/<svg\b/i, `<svg fill="${ink}"`);
}

export function deriveMonochromeVariant(svg: string, mode: "black_on_white" | "white_on_black"): MonochromeVariant {
  const viewBox = parseViewBox(svg);
  if (!viewBox) throw new Error("monochrome_requires_viewbox");
  const ink = mode === "black_on_white" ? "#000000" : "#FFFFFF";
  const background = mode === "black_on_white" ? "#FFFFFF" : "#000000";
  let next = replaceFills(svg, ink);
  next = ensureRootFill(next, ink);
  next = next.replace(/\sstroke\s*=\s*["'][^"']*["']/gi, ` stroke="${ink}"`);
  const paper = (fill: string) =>
    `<rect data-production-background="1" x="${viewBox.minX}" y="${viewBox.minY}" width="${viewBox.width}" height="${viewBox.height}" fill="${fill}"/>`;
  // Re-proofing a generated mono master must not treat its paper as ink.
  // Only restore the exact full-viewBox rectangle emitted by this function.
  if (next.includes(paper(ink))) {
    next = next.replace(paper(ink), paper(background));
  } else if (!/<rect\b[^>]*data-production-background=/i.test(next)) {
    next = next.replace(/<svg\b([^>]*)>/i, `<svg$1>${paper(background)}`);
  }
  return { mode, ink, background, svg: next, sha256: sha256Svg(next) };
}

export function verifyMonochromeVariants(svg: string, approvedName?: string): MonochromeVerification {
  const black = deriveMonochromeVariant(svg, "black_on_white");
  const white = deriveMonochromeVariant(svg, "white_on_black");
  const blackReport = validateProductionSvg(black.svg, approvedName);
  const whiteReport = validateProductionSvg(white.svg, approvedName);
  const blackFills = fillsOf(black.svg).map((value) => value.toUpperCase());
  const whiteFills = fillsOf(white.svg).map((value) => value.toUpperCase());
  const blackOk = blackFills.length > 0 && blackFills.every((value) => value === "#000000" || value === "#FFFFFF")
    && blackFills.includes("#000000") && blackFills.includes("#FFFFFF");
  const whiteOk = whiteFills.length > 0 && whiteFills.every((value) => value === "#000000" || value === "#FFFFFF")
    && whiteFills.includes("#000000") && whiteFills.includes("#FFFFFF");
  const againBlack = deriveMonochromeVariant(svg, "black_on_white");
  const againWhite = deriveMonochromeVariant(svg, "white_on_black");
  const deterministic = againBlack.svg === black.svg && againWhite.svg === white.svg;
  const checks = [
    check("mono_black_on_white_hygiene", blackReport.status === "pass", blackReport.status),
    check("mono_white_on_black_hygiene", whiteReport.status === "pass", whiteReport.status),
    check("mono_black_on_white_palette", blackOk, blackFills.join(",")),
    check("mono_white_on_black_palette", whiteOk, whiteFills.join(",")),
    check("mono_derivation_deterministic", deterministic, deterministic ? "stable" : "nondeterministic"),
  ];
  return {
    status: checks.every((item) => item.passed) ? "pass" : "fail",
    black_on_white: blackReport,
    white_on_black: whiteReport,
    checks,
  };
}

const BLOCKED_PROMOTION = new Set(["sketch", "reconstructed_draft", "vector_draft", "needs_review"]);

export function canPromoteToProductionReady(input: {
  status: ProductionAssetStatus;
  approvedName?: string;
  svg?: string;
  raster_only_keep?: boolean;
  track?: "A" | "B" | "C" | "D";
  track_c_inspected?: boolean;
  gate4_passed: boolean;
  admin_exceptions?: { kind: AdminExceptionKind; approved: boolean }[];
}): { ok: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const exceptions = input.admin_exceptions ?? [];
  const rasterException = exceptions.some((item) => item.kind === "raster_only_keep_logo" && item.approved);
  const trackCException = exceptions.some((item) => item.kind === "track_c_human_inspection" && item.approved);

  if (BLOCKED_PROMOTION.has(String(input.status))) {
    reasons.push("status_blocks_production:" + input.status);
  }
  if (input.status !== "reviewed" && input.status !== "validated_vector" && input.status !== "production_ready" && input.status !== "approved") {
    if (!BLOCKED_PROMOTION.has(String(input.status))) reasons.push("status_not_ready_for_production:" + input.status);
  }
  if (input.raster_only_keep && !rasterException) reasons.push("raster_only_keep_requires_admin_exception");
  if (input.track === "C" && !input.track_c_inspected && !trackCException) reasons.push("track_c_requires_human_inspection");
  if (!input.gate4_passed) reasons.push("gate4_not_passed");

  if (input.raster_only_keep && rasterException) {
    return { ok: reasons.length === 0, reasons };
  }
  if (!input.svg) reasons.push("production_svg_missing");
  else {
    const report = validateProductionSvg(input.svg, input.approvedName);
    if (report.status !== "pass") reasons.push("production_svg_invalid");
    const mono = verifyMonochromeVariants(input.svg, input.approvedName);
    if (mono.status !== "pass") reasons.push("monochrome_verification_failed");
  }
  return { ok: reasons.length === 0, reasons };
}

export function assertProductionPromotion(input: {
  from: ProductionAssetStatus;
  approvedName?: string;
  to: ProductionAssetStatus;
  svg: string;
}): void {
  if (input.to !== "production_ready" && input.to !== "approved") return;
  if (input.from === "sketch" || input.from === "reconstructed_draft" || input.from === "vector_draft" || input.from === "needs_review") {
    throw new Error("status_blocks_production:" + input.from);
  }
  const report = validateProductionSvg(input.svg, input.approvedName);
  if (report.status !== "pass") throw new Error("production_svg_invalid");
  const mono = verifyMonochromeVariants(input.svg, input.approvedName);
  if (mono.status !== "pass") throw new Error("monochrome_verification_failed");
}
