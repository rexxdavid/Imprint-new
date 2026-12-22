import * as store from "./ava-store";
import { reportText, type AvaReport } from "./ava-report";
import { approvedQaRuntime } from "./ava-runtime";
import { resolveDatabaseConfig } from "./database-config.mjs";
import { sql } from "./db";
import { materialExtension, validMaterialBytes, type AvaMaterials } from "./ava-materials";

export type Identity = {
  id: string; link_label: string | null; respondent_name: string; respondent_email: string;
  repeat_of_session_id?: string | null;
};

// Shared by both consent endpoints and deletion. The database lease and epoch
// remain authoritative when another server handles the request.
export const avaJobs = new Map<string, AbortController>();
const label = /^E441 fictional [a-z0-9 -]{1,64}$/i;

// Both the current checkbox and the latest saved consent event must name the
// gateway. A previous direct audio grant cannot authorize a change in recipient.
export const AVA_AUDIO_SCOPE = "openrouter-azure-mai-v2";
export function audioGranted(audio: boolean, audit: unknown): boolean {
  const event = Array.isArray(audit) ? audit.at(-1) : undefined;
  return audio === true && event?.semantic === true && event.audio === true &&
    event.audioScope === AVA_AUDIO_SCOPE;
}

export const hasAvaLabel = (value: string | null) => label.test(value ?? "");

export async function isAvaInvitation(code: string): Promise<boolean> {
  if (!qaEnabled() || !/^[a-zA-Z0-9]{8}$/.test(code)) return false;
  const rows = await sql("select 1 from links where code=$1 and label ~* $2 and repeat_of_session_id is null limit 1",
    [code, label.source]);
  return rows.length === 1;
}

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
      return (!env.GITHUB_ACTIONS && !env.IMPRINT_ACCEPTANCE_SYNTHETIC &&
        env.IMPRINT_OPENROUTER_API_KEY?.trim() !== "e441-fixture-only" && u.hostname === "imprint-qa-db" && u.pathname === "/imprint_qa") ||
        (u.hostname === "127.0.0.1" && u.pathname === "/ava_qa" && env.GITHUB_ACTIONS === "true" &&
         env.IMPRINT_ACCEPTANCE_SYNTHETIC === "1" && env.IMPRINT_OPENROUTER_API_KEY === "e441-fixture-only");
    });
  } catch { return false; }
}

export function fictional(row: Identity) {
  return qaEnabled() && !row.repeat_of_session_id && hasAvaLabel(row.link_label) &&
    /^Fictional [a-z0-9 -]{1,60}$/i.test(row.respondent_name) &&
    /^[a-z0-9.+_-]{1,80}@example\.invalid$/i.test(row.respondent_email);
}

// Files supplied through the legacy path never qualify. The server binds a
// per-file marker to the generated UUID and checks the persisted upload ledger.
export async function onlyMaterialFiles(sessionId: string): Promise<boolean> {
  const [row] = await sql<{ ok: boolean }>(
    "select count(*)=0 or (count(*)<=3 and bool_and((kind='asset' and sub_key='ava-'||left(id::text,16)) is true) " +
    `and count(*)=(select jsonb_array_length(payload->'memory'->'materials'->'uploads')
      from discovery_assessment_groups where session_id=$1 and ${store.stateKey})) as ok ` +
    "from files where session_id=$1", [sessionId]);
  return row?.ok === true;
}

export function materialName(index: number, upload: AvaMaterials["uploads"][number]) {
  return "ava-" + (index + 1) + "-" + upload.kind + "." + materialExtension(upload.type);
}

// Never look up a file by a user-supplied identifier. Both session and ledger
// come from the consent-checked server snapshot, and the index is zero-based.
export async function storedMaterial(sessionId: string, index: number, materials?: AvaMaterials) {
  if (!Number.isSafeInteger(index) || index < 0 || index >= 3 || !materials?.uploads[index]) return null;
  const entry = materials.uploads[index];
  const rows = await sql<{ id: string; mime: string; data: string }>(
    "select id,mime,data from files where session_id=$1 and kind='asset' and asset_key=$2 " +
    "and sub_key='ava-'||left(id::text,16) and filename=$3 and mime=$4 limit 2",
    [sessionId, entry.kind, materialName(index, entry), entry.type]);
  if (rows.length !== 1) return null;
  const bytes = Buffer.from(rows[0].data, "base64");
  return bytes.length === entry.bytes && validMaterialBytes(entry.type, bytes) ? rows[0] : null;
}

export async function avaReport(row: Identity) {
  if (!fictional(row)) return null;
  const [report] = await sql<Omit<AvaReport, "receipts" | "approval">>(`select
    payload->'memory' as memory, payload->'spoken' as spoken, payload->'audit' as audit,
    (payload->>'attempts')::int as attempts, (payload->>'voice_attempts')::int as voice_attempts,
    (payload->>'updated_at')::timestamptz as updated_at
    from discovery_assessment_groups where session_id=$1 and ${store.stateKey}`,[row.id]);
  if (!report) return null;
  const receipts = await store.receiptsFor(row.id);
  return { ...report, receipts, simulated: process.env.IMPRINT_ACCEPTANCE_SYNTHETIC === "1", approval: "Fictional QA only · consultant review required" };
}

export async function appendAva(row: Identity, record: Record<string, unknown>) {
  const report = await avaReport(row);
  if (!report) return "";
  record.ava_consultation = report;
  return reportText(report);
}
