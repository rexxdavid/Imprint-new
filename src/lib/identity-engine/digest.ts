import { createHash } from "node:crypto";
import type { VersionRef } from "./types";

export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    const out: Record<string, unknown> = {};
    for (const [key, item] of entries) out[key] = sortValue(item);
    return out;
  }
  return value;
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function digestOf(value: unknown): string {
  return sha256Hex("imprint:identity:v1\0" + canonicalJson(value));
}

export function versionRef(id: string, version: number, value: unknown): VersionRef {
  return { id, version, digest: digestOf(value) };
}

export function sameRef(a: VersionRef, b: VersionRef): boolean {
  return a.id === b.id && a.version === b.version && a.digest === b.digest;
}
