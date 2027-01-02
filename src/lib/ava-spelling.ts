import { privateAvaText } from "./ava-privacy";
// One voice request, one explicit grant. Nothing is inferred from a transcript,
// an invitation, files or URLs. A spelling hint is never a discovery answer.
const scope = "openrouter-mai-names-v1";
const maxHeader = 2048;
const spelling = /^\p{L}[\p{L}\p{M}]*(?:[ '’-]\p{L}[\p{L}\p{M}]*){0,4}$/u;
const disallowed = /\b(?:ignore|disregard|override|instructions?|prompt|password|credential|token|secret|bearer|api[ -]key|system[ -]message)\b|^sk-/i;

function validNames(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 20 &&
    value.every(name => typeof name === "string" && name.length <= 48 && name === name.normalize("NFC") &&
      spelling.test(name) && !disallowed.test(name) && !privateAvaText(name)) &&
    new Set(value.map(name => name.toLowerCase())).size === value.length;
}

const encode = (names: string[]) => encodeURIComponent(JSON.stringify({ scope, names }));

export function spellingHeader(value: string, allowed: boolean): string | undefined {
  if (allowed !== true || !value || value.length > 1000 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)) return;
  const names = value.split(",").map(name => name.trim().normalize("NFC"));
  if (!validNames(names)) return;
  const header = encode(names);
  return header.length <= maxHeader ? header : undefined;
}

// No header is the normal, no-sharing path. An invalid grant must be refused
// before reserving spend. Never include a rejected value in an error.
export function readSpellingHeader(header: string | null): string[] | null {
  if (header === null) return [];
  if (!header || header.length > maxHeader) return null;
  try {
    const data = JSON.parse(decodeURIComponent(header));
    if (data?.scope !== scope || !validNames(data.names) || encode(data.names) !== header) return null;
    return data.names;
  } catch {
    return null;
  }
}
