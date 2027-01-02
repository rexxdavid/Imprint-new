// Deterministic glyph outlines for Track A. Production SVGs receive filled
// paths only. Live <text> is never emitted. This prototype uses constructed
// geometric outlines rather than a licensed font file; spelling is exact
// because each character is drawn from the approved name.

export interface GlyphOutline {
  char: string;
  advance: number;
  d: string;
}

const U = 8;

function n(value: number): string {
  return Number(value.toFixed(2)).toString();
}

function rect(x: number, y: number, w: number, h: number): string {
  return "M" + n(x) + " " + n(y) + "H" + n(x + w) + "V" + n(y + h) + "H" + n(x) + "Z";
}

function roundRect(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.max(0.6, Math.min(r, w / 2, h / 2));
  return [
    "M" + n(x + rr) + " " + n(y),
    "H" + n(x + w - rr),
    "Q" + n(x + w) + " " + n(y) + " " + n(x + w) + " " + n(y + rr),
    "V" + n(y + h - rr),
    "Q" + n(x + w) + " " + n(y + h) + " " + n(x + w - rr) + " " + n(y + h),
    "H" + n(x + rr),
    "Q" + n(x) + " " + n(y + h) + " " + n(x) + " " + n(y + h - rr),
    "V" + n(y + rr),
    "Q" + n(x) + " " + n(y) + " " + n(x + rr) + " " + n(y),
    "Z",
  ].join("");
}

function oval(cx: number, cy: number, rx: number, ry: number): string {
  const kx = rx * 0.5523;
  const ky = ry * 0.5523;
  return [
    "M" + n(cx) + " " + n(cy - ry),
    "C" + n(cx + kx) + " " + n(cy - ry) + " " + n(cx + rx) + " " + n(cy - ky) + " " + n(cx + rx) + " " + n(cy),
    "C" + n(cx + rx) + " " + n(cy + ky) + " " + n(cx + kx) + " " + n(cy + ry) + " " + n(cx) + " " + n(cy + ry),
    "C" + n(cx - kx) + " " + n(cy + ry) + " " + n(cx - rx) + " " + n(cy + ky) + " " + n(cx - rx) + " " + n(cy),
    "C" + n(cx - rx) + " " + n(cy - ky) + " " + n(cx - kx) + " " + n(cy - ry) + " " + n(cx) + " " + n(cy - ry),
    "Z",
  ].join("");
}

function ring(cx: number, cy: number, rx: number, ry: number, ix: number, iy: number): string {
  return oval(cx, cy, rx, ry) + oval(cx, cy, ix, iy);
}

type Style = "rounded" | "kinetic" | "neutral";

function stem(x: number, y: number, h: number, w: number, style: Style): string {
  return style === "rounded" ? roundRect(x, y, w, h, w * 0.45) : rect(x, y, w, h);
}

function glyphFor(char: string, style: Style): GlyphOutline {
  const ch = char;
  const lower = ch.toLowerCase();
  const upper = ch === ch.toUpperCase() && /[A-Z]/.test(ch);
  const weight = style === "rounded" ? 11 : style === "kinetic" ? 10 : 9;
  const top = upper ? 8 : 28;
  const base = 92;
  const height = base - top;
  const xHeightTop = 40;

  const g = (advance: number, d: string): GlyphOutline => ({ char: ch, advance, d });

  if (ch === " ") return g(28, "");

  if (lower === "i" || ch === "I") {
    const x = 10;
    const stemD = stem(x, upper ? top : xHeightTop, upper ? height : base - xHeightTop, weight, style);
    const dot = style === "rounded" ? oval(x + weight / 2, 18, 6, 6) : rect(x, 12, weight, weight);
    return g(weight + 20, upper ? stemD : stemD + dot);
  }
  if (lower === "l" || ch === "L") {
    if (ch === "L") return g(52, stem(8, top, height, weight, style) + rect(8, base - weight, 40, weight));
    return g(weight + 18, stem(10, top, height, weight, style));
  }
  if (lower === "o" || ch === "O") {
    const cy = upper ? 50 : 66;
    const ry = upper ? 40 : 26;
    return g(72, ring(36, cy, 28, ry, 16, ry - 12));
  }
  if (lower === "c" || ch === "C") {
    const cy = upper ? 50 : 66;
    const ry = upper ? 40 : 26;
    const body = ring(36, cy, 28, ry, 16, ry - 12);
    const cut = rect(40, cy - 10, 28, 20);
    return g(68, body + cut);
  }
  if (lower === "e" || ch === "E") {
    if (ch === "E") {
      return g(58, stem(8, top, height, weight, style) + rect(8, top, 42, weight) + rect(8, 46, 34, weight) + rect(8, base - weight, 42, weight));
    }
    return g(64, ring(32, 66, 24, 24, 13, 13) + rect(10, 62, 40, 8) + rect(42, 50, 16, 28));
  }
  if (lower === "a" || ch === "A") {
    if (ch === "A") {
      return g(68, "M8 92L30 8h12L64 92H50L46 74H26L22 92Z" + "M30 60h16L38 28Z");
    }
    return g(62, ring(30, 68, 22, 22, 12, 12) + stem(42, 42, 50, weight, style));
  }
  if (lower === "r" || ch === "R") {
    if (ch === "R") {
      return g(64, stem(8, top, height, weight, style) + ring(34, 30, 22, 20, 12, 10) + "M28 50L52 92H38L18 54Z");
    }
    return g(46, stem(8, xHeightTop, base - xHeightTop, weight, style) + roundRect(8, xHeightTop, 30, weight + 2, 6));
  }
  if (lower === "y" || ch === "Y") {
    if (ch === "Y") return g(64, "M8 8H22L32 40L42 8H56L38 52V92H26V52Z");
    return g(58, "M8 40H20L30 70L40 40H52L34 86L28 108H16L24 86Z");
  }
  if (lower === "u" || ch === "U") {
    const left = stem(8, upper ? top : xHeightTop, (upper ? height : base - xHeightTop) - 16, weight, style);
    const right = stem(42, upper ? top : xHeightTop, (upper ? height : base - xHeightTop) - 16, weight, style);
    const bowl = style === "rounded"
      ? roundRect(8, base - 28, 45, 28, 14)
      : rect(8, base - weight, 45, weight);
    return g(62, left + right + bowl);
  }
  if (lower === "b" || ch === "B") {
    if (ch === "B") {
      return g(62, stem(8, top, height, weight, style) + ring(34, 30, 20, 20, 10, 10) + ring(36, 70, 22, 22, 11, 11));
    }
    return g(62, stem(8, top, height, weight, style) + ring(34, 68, 22, 22, 12, 12));
  }
  if (lower === "d" || ch === "D") {
    if (ch === "D") return g(66, stem(8, top, height, weight, style) + ring(36, 50, 26, 40, 14, 28));
    return g(62, stem(44, top, height, weight, style) + ring(28, 68, 22, 22, 12, 12));
  }
  if (lower === "p" || ch === "P") {
    if (ch === "P") return g(60, stem(8, top, height, weight, style) + ring(34, 30, 22, 22, 12, 12));
    return g(62, stem(8, xHeightTop, 68, weight, style) + ring(34, 66, 22, 22, 12, 12));
  }
  if (lower === "s" || ch === "S") {
    return g(58, "M46 22C46 10 12 8 12 28C12 44 46 42 46 62C46 84 10 86 10 70H22C22 78 36 78 36 64C36 50 12 52 12 30C12 16 36 16 36 26Z");
  }
  if (lower === "t" || ch === "T") {
    if (ch === "T") return g(60, rect(6, top, 48, weight) + stem(25, top, height, weight, style));
    return g(42, stem(14, 18, 74, weight, style) + rect(6, 40, 30, 8));
  }
  if (ch === "H" || lower === "h") {
    const h = ch === "H" ? height : base - (ch === "H" ? top : top);
    if (ch === "H") return g(66, stem(8, top, height, weight, style) + stem(46, top, height, weight, style) + rect(8, 46, 49, weight));
    return g(62, stem(8, top, height, weight, style) + stem(42, xHeightTop, base - xHeightTop, weight, style) + roundRect(8, xHeightTop, 45, weight, 6));
  }
  if (ch === "N" || lower === "n") {
    if (ch === "N") return g(68, stem(8, top, height, weight, style) + stem(48, top, height, weight, style) + "M17 8L48 92H37L8 20Z");
    return g(62, stem(8, xHeightTop, base - xHeightTop, weight, style) + stem(42, xHeightTop, base - xHeightTop, weight, style) + roundRect(8, xHeightTop, 45, weight, 6));
  }
  if (ch === "M" || lower === "m") {
    if (ch === "M") return g(78, stem(6, top, height, weight, style) + stem(62, top, height, weight, style) + "M15 8L39 70L63 8H52L39 46L26 8Z");
    return g(86, stem(6, xHeightTop, base - xHeightTop, weight, style) + stem(38, xHeightTop, base - xHeightTop, weight, style) + stem(68, xHeightTop, base - xHeightTop, weight, style) + roundRect(6, xHeightTop, 73, weight, 6));
  }
  if (lower === "f" || ch === "F") {
    if (ch === "F") return g(54, stem(8, top, height, weight, style) + rect(8, top, 40, weight) + rect(8, 46, 32, weight));
    return g(40, stem(12, 16, 76, weight, style) + rect(6, 40, 28, 8) + roundRect(12, 12, 24, 12, 6));
  }
  if (lower === "g") return g(62, ring(30, 66, 22, 22, 12, 12) + stem(42, 42, 58, weight, style) + roundRect(16, 96, 36, 12, 6));
  if (lower === "j" || ch === "J") {
    if (ch === "J") return g(50, stem(28, top, 64, weight, style) + roundRect(8, 68, 31, 24, 12));
    return g(36, stem(14, xHeightTop, 58, weight, style) + oval(18, 18, 6, 6) + roundRect(4, 90, 21, 16, 8));
  }
  if (lower === "k" || ch === "K") {
    return g(62, stem(8, top, height, weight, style) + "M20 50L48 8H60L32 52L62 92H48L22 56Z");
  }
  if (lower === "q" || ch === "Q") {
    if (ch === "Q") return g(72, ring(36, 50, 28, 40, 16, 28) + "M40 70L62 96H50L32 74Z");
    return g(62, ring(28, 66, 22, 22, 12, 12) + stem(42, 42, 66, weight, style));
  }
  if (lower === "v" || ch === "V") return g(62, "M6 8H20L31 78L42 8H56L38 92H24Z");
  if (lower === "w" || ch === "W") return g(84, "M4 8H16L26 78L38 20H50L62 78L72 8H84L68 92H56L44 36L32 92H20Z");
  if (lower === "x" || ch === "X") return g(60, "M8 8H22L32 40L42 8H56L40 50L58 92H44L32 60L20 92H6L24 50Z");
  if (lower === "z" || ch === "Z") return g(56, rect(8, upper ? top : xHeightTop, 42, weight) + "M46 18L12 84H22L54 22Z" + rect(8, base - weight, 42, weight));
  if (/[0-9]/.test(ch)) return g(56, ring(28, 50, 22, 40, 12, 28));

  return g(50, stem(10, top, height, weight, style) + rect(10, top, 28, weight));
}

export function outlineGlyph(char: string, style: Style = "neutral"): GlyphOutline {
  return glyphFor(char, style);
}

export function outlineWord(text: string, style: Style = "neutral", tracking = 4): { d: string; width: number; glyphs: GlyphOutline[] } {
  const glyphs: GlyphOutline[] = [];
  let x = 0;
  const parts: string[] = [];
  for (const char of text) {
    const glyph = outlineGlyph(char, style);
    glyphs.push(glyph);
    if (glyph.d) parts.push(translatePath(glyph.d, x, 0));
    x += glyph.advance + tracking;
  }
  return { d: parts.join(" "), width: Math.max(0, x - tracking), glyphs };
}

export function translatePath(d: string, dx: number, dy: number): string {
  if (!d) return "";
  const tokens = d.match(/[MmLlHhVvCcSsQqTtAaZz]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) ?? [];
  const out: string[] = [];
  let i = 0;
  let cmd = "";
  const take = () => Number(tokens[i++]);
  while (i < tokens.length) {
    if (/^[A-Za-z]$/.test(tokens[i])) {
      cmd = tokens[i++];
      out.push(cmd);
      if (cmd === "Z" || cmd === "z") continue;
    }
    if (!cmd) break;
    const abs = cmd === cmd.toUpperCase();
    if (cmd === "H" || cmd === "h") {
      const x = take();
      out.push(n(abs ? x + dx : x));
    } else if (cmd === "V" || cmd === "v") {
      const y = take();
      out.push(n(abs ? y + dy : y));
    } else if (cmd === "C" || cmd === "c") {
      for (let k = 0; k < 3; k++) {
        const x = take();
        const y = take();
        out.push(n(abs ? x + dx : x), n(abs ? y + dy : y));
      }
    } else if (cmd === "Q" || cmd === "q" || cmd === "S" || cmd === "s") {
      for (let k = 0; k < 2; k++) {
        const x = take();
        const y = take();
        out.push(n(abs ? x + dx : x), n(abs ? y + dy : y));
      }
    } else if (cmd === "A" || cmd === "a") {
      out.push(n(take()), n(take()), n(take()), n(take()), n(take()));
      const x = take();
      const y = take();
      out.push(n(abs ? x + dx : x), n(abs ? y + dy : y));
    } else if (cmd !== "Z" && cmd !== "z") {
      const x = take();
      const y = take();
      out.push(n(abs ? x + dx : x), n(abs ? y + dy : y));
    }
  }
  return out.join(" ");
}

export const GLYPH_UNIT = U;
