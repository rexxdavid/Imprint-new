import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { sql } from "./db";
import { sha256, safeEqual, type Visitor } from "./http";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 10;
const GLOBAL_BUCKET = "admin-login";
const MIN_KEY = 24;

export function configuredAdminKey(): string | null {
  const key = process.env.IMPRINT_ADMIN_KEY?.trim() ?? "";
  return key && key.length >= MIN_KEY ? key : null;
}

export async function loginAdmin(password: string, visitor?: Visitor): Promise<{ ok: true; token: string } | { ok: false; status: number; error: string }> {
  const raw = process.env.IMPRINT_ADMIN_KEY?.trim() ?? "";
  if (!raw || raw.length < MIN_KEY) {
    console.error("studio sign-in refused: IMPRINT_ADMIN_KEY is missing or shorter than 24 characters");
    return { ok: false, status: 503, error: "Studio sign-in is not configured yet." };
  }
  if (visitor && !visitor.trusted) {
    console.error("studio sign-in refused: no platform client address");
    return { ok: false, status: 403, error: "Studio sign-in is not available from this connection." };
  }
  if (await tooMany(GLOBAL_BUCKET)) return { ok: false, status: 429, error: "Too many attempts. Wait a few minutes and try again." };
  if (!safeEqual(password, raw)) {
    await recordFailure(GLOBAL_BUCKET);
    console.error("studio sign-in failed");
    return { ok: false, status: 401, error: "That key did not match." };
  }
  const token = randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
  await sql("insert into admin_sessions (token_hash, expires_at) values ($1, $2)", [sha256(token), expires]);
  return { ok: true, token };
}

export function signAdminSession(token: string): string {
  const key = process.env.IMPRINT_ADMIN_KEY?.trim() ?? "";
  const mac = createHmac("sha256", key).update(token).digest("base64url");
  return `${token}.${mac}`;
}

export function openAdminSession(value: string): string | null {
  const key = process.env.IMPRINT_ADMIN_KEY?.trim() ?? "";
  if (!key || key.length < MIN_KEY) return null;
  const dot = value.lastIndexOf(".");
  if (dot <= 0) return null;
  const token = value.slice(0, dot);
  const mac = value.slice(dot + 1);
  const expected = createHmac("sha256", key).update(token).digest("base64url");
  const left = Buffer.from(mac);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  return token;
}

export async function adminSessionValid(token: string): Promise<boolean> {
  if (!token || !configuredAdminKey()) return false;
  const rows = await sql<{ ok: boolean }>("select expires_at > now() as ok from admin_sessions where token_hash = $1", [sha256(token)]);
  return rows[0]?.ok === true;
}

export async function logoutAdmin(token: string): Promise<void> {
  if (!token) return;
  await sql("delete from admin_sessions where token_hash = $1", [sha256(token)]);
}

async function tooMany(bucket: string): Promise<boolean> {
  const rows = await sql<{ attempts: number; window_start: string }>("select attempts, window_start from login_attempts where bucket = $1", [bucket]);
  const row = rows[0];
  if (!row) return false;
  if (Date.now() - new Date(row.window_start).getTime() > WINDOW_MS) return false;
  return row.attempts >= MAX_ATTEMPTS;
}

async function recordFailure(bucket: string): Promise<void> {
  const rows = await sql<{ attempts: number; window_start: string }>("select attempts, window_start from login_attempts where bucket = $1", [bucket]);
  const row = rows[0];
  if (!row || Date.now() - new Date(row.window_start).getTime() > WINDOW_MS) {
    await sql(
      "insert into login_attempts (bucket, attempts, window_start) values ($1, 1, now()) on conflict (bucket) do update set attempts = 1, window_start = now()",
      [bucket],
    );
    return;
  }
  await sql("update login_attempts set attempts = attempts + 1 where bucket = $1", [bucket]);
}
