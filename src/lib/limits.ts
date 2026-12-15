import { sql } from "./db";

export async function allow(bucket: string, max: number, windowMs: number): Promise<boolean> {
  const rows = await sql<{ hits: number; window_start: string }>("select hits, window_start from request_limits where bucket = $1", [bucket]);
  const row = rows[0];
  const fresh = !row || Date.now() - new Date(row.window_start).getTime() > windowMs;
  if (fresh) {
    await sql(
      "insert into request_limits (bucket, hits, window_start) values ($1, 1, now()) on conflict (bucket) do update set hits = 1, window_start = now()",
      [bucket],
    );
    return true;
  }
  if (row.hits >= max) return false;
  await sql("update request_limits set hits = hits + 1 where bucket = $1", [bucket]);
  return true;
}
