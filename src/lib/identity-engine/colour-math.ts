// Deterministic colour maths for Engine 23. CMYK is always approximate.
// Pantone codes are never invented; unverified strings are rejected.

import { contrastRatio, parseHex, wcagLevel } from "./validators";

const PANTONE = /\b(?:pantone|pms)\s*[0-9]{2,4}\s*[a-z]{0,3}\b/i;
const HEX = /^#?[0-9a-fA-F]{6}$/;

export function preserveHex(value: string): string {
  const trimmed = value.trim();
  if (!HEX.test(trimmed) && !/^[0-9a-fA-F]{6}$/.test(trimmed.replace(/^#/, ""))) {
    throw new Error("invalid_hex");
  }
  return trimmed.startsWith("#") ? trimmed : "#" + trimmed;
}

export function hexToRgb(hex: string): [number, number, number] {
  return parseHex(hex);
}

export function rgbToCmykApprox(rgb: [number, number, number]): {
  cmyk: [number, number, number, number];
  approximate: true;
} {
  const [r, g, b] = rgb.map((channel) => channel / 255) as [number, number, number];
  const k = 1 - Math.max(r, g, b);
  if (k >= 1 - 1e-9) return { cmyk: [0, 0, 0, 100], approximate: true };
  const c = (1 - r - k) / (1 - k);
  const m = (1 - g - k) / (1 - k);
  const y = (1 - b - k) / (1 - k);
  return {
    cmyk: [Math.round(c * 100), Math.round(m * 100), Math.round(y * 100), Math.round(k * 100)],
    approximate: true,
  };
}

export function hexToCmykApprox(hex: string): { cmyk: [number, number, number, number]; approximate: true } {
  return rgbToCmykApprox(hexToRgb(hex));
}

export function exactContrast(a: string, b: string): number {
  return Number(contrastRatio(a, b).toFixed(3));
}

export function wcagForPair(fg: string, bg: string): {
  contrast_ratio: number;
  wcag: ReturnType<typeof wcagLevel>;
  wcag_normal: "AAA" | "AA" | "fail";
  wcag_large: "AAA" | "AA" | "AA_large" | "fail";
} {
  const contrast_ratio = exactContrast(fg, bg);
  const normal = wcagLevel(contrast_ratio, false);
  const large = wcagLevel(contrast_ratio, true);
  return {
    contrast_ratio,
    wcag: normal,
    wcag_normal: normal === "AA_large" ? "fail" : normal,
    wcag_large: large,
  };
}

export function fullContrastMatrix(hexes: string[]): { a: string; b: string; ratio: number; wcag: ReturnType<typeof wcagLevel> }[] {
  const unique = [...new Set(hexes.map((hex) => hex.trim()))];
  const rows: { a: string; b: string; ratio: number; wcag: ReturnType<typeof wcagLevel> }[] = [];
  for (let i = 0; i < unique.length; i++) {
    for (let j = i + 1; j < unique.length; j++) {
      const ratio = exactContrast(unique[i], unique[j]);
      rows.push({ a: unique[i], b: unique[j], ratio, wcag: wcagLevel(ratio) });
    }
  }
  return rows;
}

export function findFabricatedPantone(values: unknown[]): string[] {
  const hits: string[] = [];
  const visit = (value: unknown) => {
    if (typeof value === "string") {
      const match = value.match(PANTONE);
      if (match) hits.push(match[0]);
    }
    else if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === "object") Object.values(value).forEach(visit);
  };
  values.forEach(visit);
  return [...new Set(hits)];
}

export function rejectFabricatedPantone(values: unknown[]): { rejected: string[]; blocked: boolean } {
  const rejected = findFabricatedPantone(values);
  return { rejected, blocked: rejected.length > 0 };
}

export function licensedPantoneLibraryAvailable(): false {
  return false;
}
