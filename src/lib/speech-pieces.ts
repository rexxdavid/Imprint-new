export function coverWithClips(text: string, known: string[]): string[] | null {
  const sorted = [...new Set(known.map((line) => line.trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > 0) {
    const hit = sorted.find((line) => rest === line || rest.startsWith(`${line} `) || rest.startsWith(`${line}\n`));
    if (!hit) return null;
    out.push(hit);
    rest = rest.slice(hit.length).trim();
  }
  return out.length > 0 ? out : null;
}

export function speechPieces(text: string, known: string[]): string[] {
  const whole = coverWithClips(text, known);
  if (whole) return whole;
  const sentences = text.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g)?.map((part) => part.trim()).filter(Boolean) ?? [text.trim()];
  const pieces: string[] = [];
  for (const sentence of sentences) {
    const covered = coverWithClips(sentence, known);
    if (covered) pieces.push(...covered);
    else if (sentence) pieces.push(sentence);
  }
  return pieces.filter(Boolean);
}