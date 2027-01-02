import { sql } from "./db";

// PostgreSQL serializes conflicting inserts/updates on the bucket key.
// One statement prevents concurrent requests from overshooting the cap.
export async function allow(bucket: string, max: number, windowMs: number): Promise<boolean> {
  if(!Number.isSafeInteger(max)||max<1||!Number.isSafeInteger(windowMs)||windowMs<1)return false;
  const rows=await sql<{hits:number}>(`
    insert into request_limits (bucket,hits,window_start) values ($1,1,now())
    on conflict (bucket) do update set
      hits=case when request_limits.window_start <= now()-($3::double precision * interval '1 millisecond') then 1 else request_limits.hits+1 end,
      window_start=case when request_limits.window_start <= now()-($3::double precision * interval '1 millisecond') then now() else request_limits.window_start end
    where request_limits.hits<$2 or request_limits.window_start <= now()-($3::double precision * interval '1 millisecond')
    returning hits
  `,[bucket,max,windowMs]);
  return rows.length===1;
}
