import { PUBLIC_CLIENT_ORIGIN } from "./public-client-links";
import { createHash, timingSafeEqual } from "node:crypto";

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function safeEqual(a: string, b: string): boolean {
  const left = createHash("sha256").update(a).digest();
  const right = createHash("sha256").update(b).digest();
  return timingSafeEqual(left, right);
}

export function json(data: unknown, status = 200, headers?: Headers): Response {
  const out = headers ?? new Headers();
  out.set("content-type", "application/json; charset=utf-8");
  out.set("cache-control", "no-store");
  return new Response(JSON.stringify(data), { status, headers: out });
}

function forwardedHttps(request:Request):boolean {
  return request.headers.get("x-forwarded-proto")?.split(",")[0].trim().toLowerCase()==="https";
}

function sameOriginFallback(request:Request):boolean {
  const origin=request.headers.get("origin");
  // A supplied invalid or opaque Origin must not be replaced with a Referer.
  const source=origin??request.headers.get("referer");
  if(!source)return false;
  try {
    const from=new URL(source);
    if(!["http:","https:"].includes(from.protocol)||from.username||from.password)return false;
    if(origin!==null && source!==from.origin)return false;
    const target=new URL(request.url);
    if(forwardedHttps(request))target.protocol="https:";
    if(from.origin===target.origin)return true;
    // Only the configured public client origin can stand in for an
    // internal proxy URL. Arbitrary forwarded hosts are never trusted.
    const external=(request.headers.get("x-forwarded-host")??request.headers.get("host"))?.toLowerCase();
    return forwardedHttps(request) && from.origin===PUBLIC_CLIENT_ORIGIN && external===from.host;
  } catch {return false;}
}

// Strict routes require positive evidence. Only fall back for older
// browsers that omitted Fetch Metadata, never for a conflicting value.
export function isSameOriginRequest(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  return site === "same-origin" || (site === null && sameOriginFallback(request));
}

export function assertSameOrigin(request: Request): Response | null {
  if (request.headers.get("sec-fetch-site") === "none" || isSameOriginRequest(request)) return null;
  return json({ error: "Forbidden" }, 403);
}

export function cookie(name: string, value: string, request: Request, maxAge: number): string {
  const secure = new URL(request.url).protocol === "https:" || forwardedHttps(request) ? "; Secure" : "";
  return `${name}=${encodeURIComponent(value)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function adminCookie(name: string, value: string, maxAge: number): string {
  return `${name}=${encodeURIComponent(value)}; HttpOnly; Path=/; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}

export function clearCookie(name: string, request: Request): string {
  return cookie(name, "", request, 0);
}

export function readCookie(request: Request, name: string): string {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) {
      try { return decodeURIComponent(rest.join("=")); }
      catch { return ""; } // Treat malformed credentials as absent.
    }
  }
  return "";
}

export function clientToken(request: Request): string {
  const header = request.headers.get("authorization") ?? "";
  const match = header.match(/^Bearer\s+(\S+)$/i);
  if (match) return match[1];
  return readCookie(request, "imprint_resume");
}

export type Visitor = { trusted: boolean; id: string };

const PLATFORM_ADDRESS = ["cf-connecting-ip", "x-real-ip", "fly-client-ip", "true-client-ip", "fastly-client-ip"];

export function visitorKey(request: Request): Visitor {
  for (const name of PLATFORM_ADDRESS) {
    const address = request.headers.get(name)?.trim() ?? "";
    if (/^[0-9a-fA-F:.]+$/.test(address)) return { trusted: true, id: sha256(address) };
  }
  return { trusted: false, id: "none" };
}

export function asVisitor(visitor: Visitor | string = "test"): Visitor {
  if (typeof visitor === "string") return { trusted: true, id: visitor };
  return visitor;
}

export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = (await request.json()) as unknown;
    if (!body || typeof body !== "object" || Array.isArray(body)) return null;
    return body as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function clipText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
