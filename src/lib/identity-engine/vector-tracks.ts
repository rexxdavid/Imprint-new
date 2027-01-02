// Four-track deterministic SVG construction. Track A outlines glyphs from the
// approved spelling. Track B emits parametric closed geometry. Track C records
// a curve-fitting blueprint and stays blocked from production until human
// inspection. Track D assembles optical lockups. Production SVGs contain no
// live <text> and no <image>.

import { outlineWord, translatePath } from "./glyph-outlines";
import { validateSvg } from "./validators";
import type {
  GeometrySpec,
  LockupSpec,
  ReconstructionBlueprint,
  ReconstructionTrack,
  VectorModification,
} from "./types";

export interface TrackBuild {
  track: ReconstructionTrack;
  svg: string;
  blueprint: ReconstructionBlueprint;
  modifications: VectorModification[];
}

function svgWrap(viewBox: string, body: string, fill: string, title: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" role="img"><title>${escapeXml(title)}</title><g fill="${fill}">${body}</g></svg>`;
}

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function path(d: string): string {
  return d ? `<path d="${d}"/>` : "";
}

export function buildTrackAWordmark(input: {
  name: string;
  style?: "rounded" | "kinetic" | "neutral";
  stacked?: boolean;
  fill?: string;
  title?: string;
}): TrackBuild {
  const style = input.style ?? "neutral";
  const fill = input.fill ?? "#1A1A1A";
  const modifications: VectorModification[] = [];
  let body = "";
  let width = 0;
  let height = 120;

  if (input.stacked) {
    const words = input.name.trim().split(/\s+/);
    const lines = words.length > 1 ? words : [input.name];
    let y = 8;
    let maxW = 0;
    const drawn = lines.map((line) => outlineWord(style === "rounded" ? line.toLowerCase() : line, style, style === "rounded" ? 2 : 3));
    maxW = Math.max(...drawn.map((item) => item.width));
    for (const line of drawn) {
      const dx = (maxW - line.width) / 2;
      body += path(translatePath(line.d, 16 + dx, y));
      y += 112;
    }
    width = maxW + 32;
    height = y + 8;
    modifications.push({
      id: "stack-1",
      kind: "stack_align",
      target: input.name,
      params: { lines: lines.length, align: "optical_centre" },
      reason: "Stacked wordmark composition recorded from the approved direction.",
    });
  } else {
    const tracking = style === "kinetic" ? -1 : style === "rounded" ? 2 : 4;
    const drawn = outlineWord(style === "rounded" ? input.name.toLowerCase() : input.name, style, tracking);
    body = path(translatePath(drawn.d, 16, 8));
    width = drawn.width + 32;
    modifications.push({
      id: "kern-1",
      kind: "optical_kerning",
      target: input.name,
      params: { tracking, style },
      reason: "Optical tracking chosen for the wordmark construction.",
    });
    if (style === "kinetic") {
      modifications.push({
        id: "join-1",
        kind: "join_stroke",
        target: input.name,
        params: { tracking },
        reason: "Tight tracking supports an interconnected custom wordmark reading.",
      });
    }
    if (style === "rounded") {
      modifications.push({
        id: "term-1",
        kind: "terminal_cut",
        target: input.name,
        params: { terminals: "soft_rounded" },
        reason: "Chunky rounded terminals recorded as a construction edit, not live text.",
      });
    }
  }

  const viewBox = `0 0 ${Math.ceil(width)} ${Math.ceil(height)}`;
  const svg = svgWrap(viewBox, body, fill, input.title ?? input.name + " wordmark reconstruction proof");
  return {
    track: "A",
    svg,
    modifications,
    blueprint: {
      track: "A",
      base_typeface: {
        family: "constructed-outline-prototype",
        weight: style === "rounded" ? 800 : 700,
        licence: "internal_prototype_not_a_font_file",
        structural_match_reason: "Deterministic outlines constructed from the approved spelling; not a silent substitute for an approved family.",
        verification: "unverified",
      },
      planned_modifications: modifications,
      risks: ["Prototype outlines are reconstruction proofs, not original approved artwork."],
    },
  };
}

export function buildTrackBMark(input: {
  kind: "six_petal" | "shared_table" | "kinetic_bar" | "geometric_ring";
  fill?: string;
  title?: string;
}): TrackBuild {
  const fill = input.fill ?? "#1A1A1A";
  const geometry: GeometrySpec = {
    viewBox: "0 0 120 120",
    grid: 8,
    primitives: [],
    symmetry: "rotational",
    construction_notes: [],
  };
  let body = "";
  if (input.kind === "six_petal") {
    const petals: string[] = [];
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI / 3) * i - Math.PI / 2;
      const cx = 60 + Math.cos(angle) * 22;
      const cy = 60 + Math.sin(angle) * 22;
      petals.push(`<ellipse cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" rx="14" ry="20" transform="rotate(${(i * 60).toFixed(1)} ${cx.toFixed(2)} ${cy.toFixed(2)})"/>`);
      geometry.primitives.push({ kind: "ellipse", params: { i, cx, cy } });
    }
    body = petals.join("") + `<circle cx="60" cy="60" r="10"/>`;
    geometry.construction_notes.push("Six-petal construction on a 60-degree rotational grid.");
  } else if (input.kind === "shared_table") {
    body = `<ellipse cx="60" cy="70" rx="40" ry="16"/><rect x="28" y="36" width="10" height="34"/><rect x="82" y="36" width="10" height="34"/>`;
    geometry.symmetry = "vertical";
    geometry.primitives.push({ kind: "ellipse", params: { cx: 60, cy: 70 } });
    geometry.construction_notes.push("Abstract shared-table mark; not a coffee cup or sunrise.");
  } else if (input.kind === "kinetic_bar") {
    body = `<path d="M18 78L78 22H102L42 78Z"/>`;
    geometry.symmetry = "none";
    geometry.primitives.push({ kind: "polygon", params: { skew: 28 } });
    geometry.construction_notes.push("Engine capability proof only. SIDESTEP rejected forced symbols and standalone marks.");
  } else {
    body = `<circle cx="60" cy="60" r="40"/><circle cx="60" cy="60" r="22" fill="#ffffff"/>`;
    geometry.primitives.push({ kind: "ring", params: { r: 40, inner: 22 } });
  }
  const svg = svgWrap(geometry.viewBox, body, fill, input.title ?? "geometric mark reconstruction proof");
  return {
    track: "B",
    svg,
    modifications: [],
    blueprint: { track: "B", geometry_spec: geometry, risks: ["Parametric mark; compare against the approved sketch overlay before promotion."] },
  };
}

export function buildTrackCOrganic(input: { fill?: string; title?: string }): TrackBuild {
  const fill = input.fill ?? "#1A1A1A";
  const d = "M20 70C18 40 40 18 64 22C92 26 108 48 100 72C94 92 70 104 46 98C28 94 22 84 20 70Z";
  const svg = svgWrap("0 0 120 120", path(d), fill, input.title ?? "organic curve-fit reconstruction draft");
  return {
    track: "C",
    svg,
    modifications: [],
    blueprint: {
      track: "C",
      curve_fitting: {
        method: "deterministic_cubic_fit",
        inspection_required: true,
        notes: ["Naive tracing is not used.", "Human/admin inspection is mandatory before production_ready."],
      },
      risks: ["Organic curve fit remains a draft until human inspection passes."],
    },
  };
}

export function buildTrackDLockup(input: {
  wordmark: TrackBuild;
  mark: TrackBuild;
  layout: "horizontal" | "stacked";
  fill?: string;
  title?: string;
}): TrackBuild {
  const fill = input.fill ?? "#1A1A1A";
  const wordView = input.wordmark.svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  const wordW = wordView ? Number(wordView[1]) : 240;
  const wordH = wordView ? Number(wordView[2]) : 120;
  const markSize = 120;
  const clear = 24;
  const lockup: LockupSpec = {
    layout: input.layout,
    clearspace_units: clear,
    clearspace_measure: "x_height",
    symbol_to_wordmark_ratio: Number((markSize / Math.max(wordH, 1)).toFixed(2)),
    optical_notes: ["Clearspace equals one x-height unit.", "Round marks receive a small optical lift."],
  };
  let viewBox = "";
  let body = "";
  const wordInner = innerGraphics(input.wordmark.svg);
  const markInner = innerGraphics(input.mark.svg);
  if (input.layout === "horizontal") {
    const height = Math.max(wordH, markSize) + 16;
    const wordY = (height - wordH) / 2;
    const markY = (height - markSize) / 2 - 2;
    viewBox = `0 0 ${Math.ceil(markSize + clear + wordW + 16)} ${Math.ceil(height)}`;
    body = `<g transform="translate(8 ${markY.toFixed(2)})">${markInner}</g><g transform="translate(${(markSize + clear).toFixed(2)} ${wordY.toFixed(2)})">${wordInner}</g>`;
  } else {
    const width = Math.max(wordW, markSize) + 16;
    viewBox = `0 0 ${Math.ceil(width)} ${Math.ceil(markSize + clear + wordH + 16)}`;
    const markX = (width - markSize) / 2;
    const wordX = (width - wordW) / 2;
    body = `<g transform="translate(${markX.toFixed(2)} 8)">${markInner}</g><g transform="translate(${wordX.toFixed(2)} ${(markSize + clear).toFixed(2)})">${wordInner}</g>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" role="img"><title>${escapeXml(input.title ?? "combination lockup reconstruction proof")}</title><g fill="${fill}">${body}</g></svg>`;
  return {
    track: "D",
    svg,
    modifications: [],
    blueprint: {
      track: "D",
      lockup,
      planned_modifications: input.wordmark.modifications,
      geometry_spec: input.mark.blueprint.geometry_spec,
      risks: ["Lockup proofs do not authorise attaching a supporting device to immutable approved artwork."],
    },
  };
}

function innerGraphics(svg: string): string {
  const match = svg.match(/<g fill="[^"]*">([\s\S]*)<\/g><\/svg>/);
  return match ? match[1] : svg.replace(/<\/?svg[^>]*>/g, "").replace(/<title>[\s\S]*?<\/title>/, "");
}

export function assertProductionHygiene(svg: string): ReturnType<typeof validateSvg> {
  const report = validateSvg(svg, "production");
  if (report.status !== "pass") {
    throw new Error("svg_hygiene_failed:" + report.checks.filter((check) => !check.passed).map((check) => check.id).join(","));
  }
  if (/<\s*text[\s>]/i.test(svg) || /<\s*image[\s>]/i.test(svg)) throw new Error("production_svg_contains_live_text_or_image");
  return report;
}
