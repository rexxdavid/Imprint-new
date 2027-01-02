import { keepLogoMustNotRedraw } from "./assets";
import type { AssetLock, TechnicalCheck, TechnicalValidation } from "./types";

const HEX = /^#?[0-9a-fA-F]{6}$/;

export function parseHex(value: string): [number, number, number] {
  const hex = value.trim().replace(/^#/, "");
  if (!HEX.test(value.trim()) && !/^[0-9a-fA-F]{6}$/.test(hex)) throw new Error("invalid_hex");
  return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
}

function channel(value: number): number {
  const s = value / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(a: string, b: string): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function wcagLevel(ratio: number, largeText = false): "AAA" | "AA" | "AA_large" | "fail" {
  if (ratio >= 7) return "AAA";
  if (ratio >= 4.5) return largeText ? "AAA" : "AA";
  if (ratio >= 3) return "AA_large";
  return "fail";
}

export function contrastMatrix(colours: string[]): { a: string; b: string; ratio: number; wcag: ReturnType<typeof wcagLevel> }[] {
  const unique = [...new Set(colours.map((c) => c.trim()))];
  const rows: { a: string; b: string; ratio: number; wcag: ReturnType<typeof wcagLevel> }[] = [];
  for (let i = 0; i < unique.length; i++) {
    for (let j = i + 1; j < unique.length; j++) {
      const ratio = Number(contrastRatio(unique[i], unique[j]).toFixed(3));
      rows.push({ a: unique[i], b: unique[j], ratio, wcag: wcagLevel(ratio) });
    }
  }
  return rows;
}

const ALLOWED_TAGS = new Set([
  "svg", "g", "path", "circle", "rect", "ellipse", "line", "polyline", "polygon",
  "defs", "clippath", "mask", "lineargradient", "radialgradient", "stop", "title", "desc",
  "text",
]);
const PRODUCTION_FORBIDDEN = new Set(["text", "image", "script", "foreignobject", "iframe"]);
const UNSAFE = /<\s*script|javascript:|data:text\/html|on[a-z]+\s*=|<\s*foreignObject|<\s*iframe|xlink:href\s*=\s*["']\s*https?:|href\s*=\s*["']\s*https?:/i;

function tagsOf(svg: string): string[] {
  return [...svg.matchAll(/<\/?\s*([A-Za-z][\w:-]*)/g)].map((match) => match[1].toLowerCase());
}

// A plain symbol and an unknown spelling keep the existing 400-command cap.
// Count only letters from the approved name, not marks, spaces, country,
// requested naming language, SVG metadata or operator notes. Bound work even
// for long names. Ideographs have many contours, connected scripts often
// need extra curved strokes and separate dots or conjuncts.
const denseScript = /[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const shapedScript = /[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Thai}\p{Script=Lao}\p{Script=Tibetan}\p{Script=Ethiopic}]/u;

export function outlineNodeLimit(approvedName = ""): number {
  let limit = 400;
  for (const ch of approvedName.normalize("NFC")) {
    if (!/\p{L}/u.test(ch)) continue;
    limit += denseScript.test(ch) ? 80 : shapedScript.test(ch) ? 40 : 0;
    if (limit >= 1024) return 1024;
  }
  return limit;
}

export function pathNodeCount(svg: string): number {
  let nodes = 0;
  for (const match of svg.matchAll(/\sd\s*=\s*["']([^"']+)["']/gi)) {
    nodes += (match[1].match(/[MmLlHhVvCcSsQqTtAaZz]/g) ?? []).length;
  }
  return nodes;
}

export function validateSvg(svg: string, mode: "draft" | "production" = "draft", approvedName?: string): TechnicalValidation {
  const checks: TechnicalCheck[] = [];
  const tags = tagsOf(svg);
  const unsafe = UNSAFE.test(svg) || tags.includes("script");
  checks.push({
    id: "svg_allowlist_hygiene",
    passed: !unsafe && tags.every((tag) => ALLOWED_TAGS.has(tag) || (mode === "draft" && tag === "text")),
    detail: unsafe ? "unsafe_svg_construct" : tags.filter((tag) => !ALLOWED_TAGS.has(tag)).join(",") || "allowlist_ok",
  });
  const embedded = /<\s*image[\s>]/i.test(svg);
  checks.push({ id: "no_embedded_image", passed: !embedded, detail: embedded ? "embedded_image" : "no_embedded_image" });
  const liveText = /<\s*text[\s>]/i.test(svg);
  checks.push({
    id: "no_live_text_in_production",
    passed: mode === "draft" ? true : !liveText,
    detail: liveText ? (mode === "production" ? "live_text_forbidden" : "live_text_allowed_in_draft") : "no_live_text",
  });
  if (mode === "production") {
    const forbidden = tags.filter((tag) => PRODUCTION_FORBIDDEN.has(tag));
    if (forbidden.length) {
      checks[0] = { ...checks[0], passed: false, detail: "production_forbidden:" + forbidden.join(",") };
    }
  }
  const nodes = pathNodeCount(svg);
  const pathData = [...svg.matchAll(/\sd\s*=\s*["']([^"']+)["']/gi)].map((match) => match[1]).join(" ");
  const degenerate = /[Mm]\s*[Mm]|[Ll]\s*[Ll]/.test(pathData);
  checks.push({
    id: "path_node_hygiene",
    passed: nodes <= outlineNodeLimit(approvedName) && !degenerate,
    detail: "nodes=" + nodes + (degenerate ? ";degenerate" : ""),
  });
  const viewBox = svg.match(/viewBox\s*=\s*["']\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s*["']/i);
  const width = viewBox ? Number(viewBox[3]) : NaN;
  const height = viewBox ? Number(viewBox[4]) : NaN;
  checks.push({
    id: "viewbox_bounds",
    passed: !!viewBox && width > 0 && height > 0 && width <= 4096 && height <= 4096,
    detail: viewBox ? viewBox[0] : "missing_viewbox",
  });
  return { status: checks.every((check) => check.passed) ? "pass" : "fail", checks };
}

export function verifyDeclaredFont(declared: string, rendered: string): TechnicalCheck {
  const normalize = (value: string) => value.trim().toLowerCase().replace(/["']/g, "").replace(/\s+/g, " ");
  const left = normalize(declared);
  const right = normalize(rendered);
  const fallback = /^(serif|sans-serif|monospace|system-ui|ui-sans-serif|cursive|fantasy)$/.test(right);
  const passed = !!left && left === right && !fallback;
  return {
    id: "rendered_font_verification",
    passed,
    detail: passed ? "declared_matches_rendered" : "declared=" + declared + ";rendered=" + rendered,
  };
}

export function recordFontLicence(licence: { type?: string; verified?: boolean; source?: string }): TechnicalCheck {
  const passed = !!licence.type && licence.verified === true && !!licence.source?.trim();
  return {
    id: "font_licence_recorded",
    passed,
    detail: passed ? licence.type + ":" + licence.source : "licence_unverified",
  };
}

export function guardKeepInvariants(lock: AssetLock, proposed: {
  geometry_digest?: string;
  original_geometry_digest?: string;
  hex?: string[];
  original_hex?: string[];
  family?: string;
  original_family?: string;
  spelling?: string;
  original_spelling?: string;
  redrew?: boolean;
  regenerated?: boolean;
}): TechnicalValidation {
  const checks: TechnicalCheck[] = [];
  if (lock.disposition !== "keep") {
    return { status: "pass", checks: [{ id: "keep_invariants", passed: true, detail: "not_keep" }] };
  }
  if (lock.asset === "logo") {
    const redraw = keepLogoMustNotRedraw(lock, proposed);
    const geometry = !proposed.original_geometry_digest || proposed.geometry_digest === proposed.original_geometry_digest;
    checks.push({
      id: "keep_invariants",
      passed: redraw.passed && geometry,
      detail: !redraw.passed ? redraw.detail : geometry ? "logo_geometry_preserved" : "logo_geometry_changed",
    });
  } else if (lock.asset === "colours") {
    const same = JSON.stringify(proposed.hex ?? []) === JSON.stringify(proposed.original_hex ?? []);
    checks.push({ id: "keep_invariants", passed: same, detail: same ? "exact_hex_preserved" : "kept_colours_changed" });
  } else if (lock.asset === "typography") {
    const same = (proposed.family ?? "") === (proposed.original_family ?? "");
    checks.push({ id: "keep_invariants", passed: same, detail: same ? "exact_family_preserved" : "kept_typography_changed" });
  } else if (lock.asset === "name") {
    const same = (proposed.spelling ?? "") === (proposed.original_spelling ?? "");
    checks.push({ id: "keep_invariants", passed: same, detail: same ? "exact_spelling_preserved" : "kept_name_changed" });
  } else {
    checks.push({ id: "keep_invariants", passed: true, detail: "keep_recorded" });
  }
  return { status: checks.every((check) => check.passed) ? "pass" : "fail", checks };
}

export function guardRefineConstraints(lock: AssetLock, changed: string[]): TechnicalValidation {
  if (lock.disposition !== "refine") {
    return { status: "pass", checks: [{ id: "refine_preserve_list", passed: true, detail: "not_refine" }] };
  }
  const may = new Set(lock.refine?.may_change ?? []);
  const preserve = new Set(lock.refine?.must_preserve ?? []);
  const outside = changed.filter((item) => !may.has(item));
  const touched = changed.filter((item) => preserve.has(item));
  const passed = outside.length === 0 && touched.length === 0;
  return {
    status: passed ? "pass" : "fail",
    checks: [{
      id: "refine_preserve_list",
      passed,
      detail: passed ? "refine_within_allowlist" : "outside=" + outside.join(",") + ";preserved_touched=" + touched.join(","),
    }],
  };
}

export function validateContrastPairs(pairs: { fg: string; bg: string; min?: number }[]): TechnicalValidation {
  const checks = pairs.map((pair, index) => {
    const ratio = contrastRatio(pair.fg, pair.bg);
    const min = pair.min ?? 4.5;
    return {
      id: "wcag_contrast_matrix" as const,
      passed: ratio + 1e-9 >= min,
      detail: "pair" + index + "=" + ratio.toFixed(3),
    };
  });
  if (!checks.length) checks.push({ id: "wcag_contrast_matrix", passed: true, detail: "no_pairs" });
  return { status: checks.every((check) => check.passed) ? "pass" : "fail", checks };
}
