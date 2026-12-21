import { approvedQaRuntime } from "./ava-runtime";
import { resolveDatabaseConfig } from "./database-config.mjs";
import { sql } from "./db";

export type Identity = {
  id: string; link_label: string | null; respondent_name: string; respondent_email: string;
};

// A client deployment, an arbitrary invitation and a pre-existing interview
// must each be insufficient, even if a provider key is accidentally present.
export function qaEnabled(env = process.env): boolean {
  if (!approvedQaRuntime(env)) return false;
  try {
    const { runtimeUrl, migrationUrl } = resolveDatabaseConfig(env);
    if (!runtimeUrl || !migrationUrl || new URL(runtimeUrl).hostname !== new URL(migrationUrl).hostname) return false;
    return [runtimeUrl, migrationUrl].every(value => {
      const u = new URL(value);
      if (!/^postgres(ql)?:$/.test(u.protocol) || u.search || u.hash || (u.port && u.port !== "5432")) return false;
      return (!env.GITHUB_ACTIONS && !env.IMPRINT_ACCEPTANCE_SYNTHETIC && u.hostname === "imprint-qa-db" && u.pathname === "/imprint_qa") ||
        (u.hostname === "127.0.0.1" && u.pathname === "/ava_qa" && env.GITHUB_ACTIONS === "true" &&
         env.IMPRINT_ACCEPTANCE_SYNTHETIC === "1" && env.IMPRINT_OPENROUTER_API_KEY === "e441-fixture-only" &&
         env.IMPRINT_OPENAI_API_KEY === "e441-fixture-only");
    });
  } catch { return false; }
}

export function fictional(row: Identity) {
  return qaEnabled() && /^E441 fictional [a-z0-9 -]{1,64}$/i.test(row.link_label ?? "") &&
    /^Fictional [a-z0-9 -]{1,60}$/i.test(row.respondent_name) &&
    /^[a-z0-9.+_-]{1,80}@example\.invalid$/i.test(row.respondent_email);
}

export async function avaReport(row: Identity) {
  if (!fictional(row)) return null;
  const [report] = await sql(`select memory, spoken, audit, attempts, voice_attempts, updated_at from ava_consultations where session_id=$1`,[row.id]);
  if (!report) return null;
  const receipts = await sql(`select revision,mode,outcome,usage,started_at,ended_at from ava_receipts where session_id=$1 order by started_at`, [row.id]);
  return { ...report, receipts, approval: "Fictional QA only · consultant review required" };
}

export async function appendAva(row: Identity, record: Record<string, unknown>) {
  const report = await avaReport(row);
  if (!report) return "";
  record.ava_consultation = report;
  return "\n\nAVA · FICTIONAL QA · UNAPPROVED\n" + JSON.stringify(report, null, 2);
}
