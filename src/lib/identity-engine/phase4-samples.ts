// Deterministic Phase 4 specimen proofs. These are engine outputs for visual
// review, not recovered original Early Club or SIDESTEP artwork.

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { requireIdentitySystem } from "./flag";
import { contrastRatio } from "./validators";
import type { ColourArchitectureContract, TypographyEngineContract } from "./types";

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function readableOn(bg: string, candidates: string[]): string {
  return [...candidates].sort((a, b) => contrastRatio(b, bg) - contrastRatio(a, bg))[0] ?? "#111111";
}

function role(contract: TypographyEngineContract, id: TypographyEngineContract["roles"][number]["role"]) {
  return contract.roles.find((item) => item.role === id) ?? contract.roles[0];
}

export function renderTypographyHierarchyHtml(input: {
  brand: string;
  typography: TypographyEngineContract;
  colour: ColourArchitectureContract;
  provenance_note: string;
}): string {
  const canvas = input.colour.roles.find((item) => item.role === "canvas") ?? input.colour.roles[0];
  const ink = input.colour.roles.find((item) => item.role === "ink") ?? input.colour.roles[1] ?? input.colour.roles[0];
  const display = role(input.typography, "display");
  const heading = role(input.typography, "heading");
  const sub = role(input.typography, "subheading");
  const body = role(input.typography, "body");
  const caption = role(input.typography, "caption");
  const ui = role(input.typography, "ui");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <title>${escapeHtml(input.brand)} typography hierarchy proof</title>
  <style>
    body { margin: 0; background: ${canvas.hex}; color: ${ink.hex}; }
    main { max-width: 760px; margin: 0 auto; padding: 48px 32px 64px; }
    .banner { font: 500 13px/1.4 "${ui.face.family}", sans-serif; letter-spacing: 0.04em; text-transform: uppercase; }
    .display { font-family: "${display.face.family}", sans-serif; font-weight: ${display.face.weights_used[0]}; font-size: ${display.size_scale}rem; line-height: ${display.leading}; letter-spacing: ${display.tracking_em}em; }
    .heading { font-family: "${heading.face.family}", sans-serif; font-weight: ${heading.face.weights_used[0]}; font-size: ${heading.size_scale}rem; line-height: ${heading.leading}; letter-spacing: ${heading.tracking_em}em; }
    .sub { font-family: "${sub.face.family}", sans-serif; font-weight: ${sub.face.weights_used[0]}; font-size: ${sub.size_scale}rem; line-height: ${sub.leading}; }
    .body { font-family: "${body.face.family}", sans-serif; font-weight: ${body.face.weights_used[0]}; font-size: ${Math.max(16, body.size_scale * 16)}px; line-height: ${body.leading}; max-width: 62ch; }
    .caption { font-family: "${caption.face.family}", sans-serif; font-size: ${caption.size_scale}rem; line-height: ${caption.leading}; letter-spacing: ${caption.tracking_em}em; }
  </style>
</head>
<body>
  <main>
    <p class="banner">Deterministic engine proof — not original approved artwork</p>
    <p class="caption">${escapeHtml(input.provenance_note)}</p>
    <p class="display">${escapeHtml(input.brand)}</p>
    <h1 class="heading">${escapeHtml(display.face.family)} + ${escapeHtml(body.face.family)}</h1>
    <p class="sub">${escapeHtml(input.typography.pairing_rationale)}</p>
    <p class="body">Hierarchy specimen covering display, heading, subheading, body, caption and UI. Declared families must render as specified; silent substitution is blocked.</p>
    <p class="caption">Calibration typography verification: ${escapeHtml(input.typography.calibration_typography_verification)}</p>
  </main>
</body>
</html>
`;
}

export function renderTypographyPairingSvg(input: {
  brand: string;
  typography: TypographyEngineContract;
  colour: ColourArchitectureContract;
}): string {
  const canvas = input.colour.roles.find((item) => item.role === "canvas") ?? input.colour.roles[0];
  const ink = input.colour.roles.find((item) => item.role === "ink") ?? input.colour.roles[1] ?? input.colour.roles[0];
  const display = role(input.typography, "display");
  const body = role(input.typography, "body");
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 360" role="img" aria-label="${escapeHtml(input.brand)} typography pairing proof">
  <rect width="960" height="360" fill="${canvas.hex}"/>
  <text x="48" y="56" fill="${ink.hex}" font-family="${escapeHtml(body.face.family)}" font-size="14">Deterministic engine proof — declared ${escapeHtml(display.face.family)} / ${escapeHtml(body.face.family)}</text>
  <text x="48" y="150" fill="${ink.hex}" font-family="${escapeHtml(display.face.family)}" font-size="64" font-weight="${display.face.weights_used[0]}">${escapeHtml(input.brand)}</text>
  <text x="48" y="210" fill="${ink.hex}" font-family="${escapeHtml(body.face.family)}" font-size="22">${escapeHtml(input.typography.optical_relationship_to_logo.notes)}</text>
  <text x="48" y="300" fill="${ink.hex}" font-family="${escapeHtml(body.face.family)}" font-size="14">Verification: ${escapeHtml(input.typography.calibration_typography_verification)}. Silent Newsreader/Inter substitution is blocked.</text>
</svg>
`;
}

export function renderColourBoardHtml(input: {
  brand: string;
  colour: ColourArchitectureContract;
  provenance_note: string;
}): string {
  const ink = input.colour.roles.find((item) => item.role === "ink")?.hex ?? "#111111";
  const canvas = input.colour.roles.find((item) => item.role === "canvas")?.hex ?? "#FFFFFF";
  const blocks = input.colour.roles.map((item) => {
    const width = Math.max(8, item.usage_proportion_pct);
    const fg = readableOn(item.hex, [ink, canvas, "#111111", "#FFFFFF"]);
    return `<div class="block" style="flex:${width};background:${item.hex};color:${fg}"><strong>${escapeHtml(item.name)}</strong><span>${escapeHtml(item.hex)}</span><span>${item.usage_proportion_pct}%</span><span>CMYK approx ${item.cmyk_approx.join("/")} (approximate: true)</span></div>`;
  }).join("");
  const pairs = input.colour.approved_pairs.map((pair) => `<li>${escapeHtml(pair.use)}: ${escapeHtml(pair.fg)} on ${escapeHtml(pair.bg)} — ${pair.contrast_ratio}:1 (${pair.wcag_normal} normal / ${pair.wcag_large} large)</li>`).join("");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <title>${escapeHtml(input.brand)} colour architecture proof</title>
  <style>
    body { margin: 0; font: 16px/1.5 "Source Sans 3", sans-serif; background: #f7f5f2; color: #1a1a1a; }
    main { max-width: 960px; margin: 0 auto; padding: 40px 24px 64px; }
    .board { display: flex; min-height: 180px; }
    .block { padding: 16px; display: flex; flex-direction: column; gap: 6px; }
  </style>
</head>
<body>
  <main>
    <p>Deterministic engine proof — colour architecture board, not a row of forced swatches</p>
    <p>${escapeHtml(input.provenance_note)}</p>
    <h1>${escapeHtml(input.brand)}</h1>
    <p>${escapeHtml(input.colour.architecture_rationale)}</p>
    <div class="board">${blocks}</div>
    <h2>Approved pairs and WCAG 2.1 contrast</h2>
    <ul>${pairs}</ul>
    <p>Pantone status: ${escapeHtml(input.colour.pantone.status)}. Calibration colour verification: ${escapeHtml(input.colour.calibration_colour_verification)}.</p>
  </main>
</body>
</html>
`;
}

export async function writePhase4Samples(input: {
  outDir: string;
  early: { typography: TypographyEngineContract; colour: ColourArchitectureContract };
  sidestep: { typography: TypographyEngineContract; colour: ColourArchitectureContract };
  env?: Record<string, string | undefined>;
}): Promise<{ files: string[] }> {
  requireIdentitySystem(input.env);
  await mkdir(input.outDir, { recursive: true });
  const files: { file: string; contents: string }[] = [
    {
      file: "early-club-typography-hierarchy.html",
      contents: renderTypographyHierarchyHtml({
        brand: "Early Club",
        typography: input.early.typography,
        colour: input.early.colour,
        provenance_note: "Approved families: Bricolage Grotesque ExtraBold + DM Sans. Newsreader and Inter must not be silently substituted. HEX values remain unverified.",
      }),
    },
    {
      file: "early-club-typography-pairing.svg",
      contents: renderTypographyPairingSvg({ brand: "Early Club", typography: input.early.typography, colour: input.early.colour }),
    },
    {
      file: "early-club-colour-architecture.html",
      contents: renderColourBoardHtml({
        brand: "Early Club",
        colour: input.early.colour,
        provenance_note: "Colour direction approved as Cocoa, Cream, Burnt orange, Toasted oat. Exact HEX values are proposed and unverified against original artwork.",
      }),
    },
    {
      file: "sidestep-typography-hierarchy.html",
      contents: renderTypographyHierarchyHtml({
        brand: "SIDESTEP",
        typography: input.sidestep.typography,
        colour: input.sidestep.colour,
        provenance_note: "SIDESTEP font families remain unspecified. Faces shown here are engine capability proofs, not recovered approved typography. Supporting graphics are not forced.",
      }),
    },
    {
      file: "sidestep-typography-pairing.svg",
      contents: renderTypographyPairingSvg({ brand: "SIDESTEP", typography: input.sidestep.typography, colour: input.sidestep.colour }),
    },
    {
      file: "sidestep-colour-architecture.html",
      contents: renderColourBoardHtml({
        brand: "SIDESTEP",
        colour: input.sidestep.colour,
        provenance_note: "SIDESTEP colour provenance is unspecified. This board uses capability neutrals only and does not invent recovered SIDESTEP HEX values.",
      }),
    },
  ];
  for (const item of files) await writeFile(path.join(input.outDir, item.file), item.contents, "utf8");
  const readme = [
    "# Phase 4 typography and colour proofs",
    "",
    "These HTML/SVG files are deterministic Engine 22 and Engine 23 proofs for visual review.",
    "They are **not** original approved Early Club or SIDESTEP artwork.",
    "Early Club HEX values remain **unverified**. SIDESTEP fonts and colours remain **unspecified**.",
    "SIDESTEP proofs use capability faces and neutrals only; they do not invent recovered calibration values.",
    "Supporting graphics stay optional. Silent substitution of Newsreader or Inter for Early Club is blocked.",
    "Pantone codes are not fabricated. CMYK values are approximate.",
    "",
    ...files.map((item) => "- `" + item.file + "`"),
    "",
  ].join("\n");
  await writeFile(path.join(input.outDir, "README.md"), readme, "utf8");
  return { files: [...files.map((item) => item.file), "README.md"] };
}
