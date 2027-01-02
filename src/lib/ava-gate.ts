import {clientTesting} from "./client-testing";
import {resolveAIProvider} from "./ai-provider";
import {namingPlan} from "./naming-engine/plan";
import * as store from "./ava-store";
import { reportText, type AvaReport } from "./ava-report";
import { approvedQaRuntime, approvedClientRuntime, avaProviderKey } from "./ava-runtime";
import { resolveDatabaseConfig } from "./database-config.mjs";
import { sql } from "./db";
import { materialExtension, validMaterialBytes, type AvaMaterials } from "./ava-materials";

export type Identity = {
  id: string; link_label: string | null; respondent_name: string; respondent_email: string;
  live_ava?: boolean;
  repeat_of_session_id?: string | null;
};

// Shared by both consent endpoints and deletion. The database lease and epoch
// remain authoritative when another server handles the request.
export const avaJobs = new Map<string, AbortController>();
const label = /^E441 fictional [a-z0-9 -]{1,64}$/i;

// Both the current checkbox and the latest saved consent event must name the
// gateway. A previous direct audio grant cannot authorize a change in recipient.
export const AVA_AUDIO_SCOPE = "openrouter-azure-mai-v2";
// Playback used to exclude all mic input. Hearing a new utterance during
// playback requires a new grant, even for an existing voice interview.
export const AVA_STREAM_SCOPE = "openrouter-azure-mai-continuous-qa-v2";
export const AVA_CLIENT_STREAM_SCOPE = "openrouter-azure-mai-continuous-client-v2";
export function clientStream(owner: Identity,env=process.env) {
  return clientIdentity(owner) && approvedClientRuntime(env) && Boolean(avaProviderKey("voice",env));
}
export function streamExercise(owner: Identity) {
  return !owner.live_ava && fictional(owner) &&
    /^E441 fictional microphone stream [a-f0-9-]{36}$/i.test(owner.link_label ?? "");
}
export function audioGranted(audio: boolean, audit: unknown, scope = AVA_AUDIO_SCOPE): boolean {
  const event = Array.isArray(audit) ? audit.at(-1) : undefined;
  return audio === true && event?.semantic === true && event.audio === true &&
    event.audioScope === scope;
}

export const hasAvaLabel = (value: string | null) => label.test(value ?? "");

// Marker comes from the stored code only. Labels, participant data and old repeat links
// do not grant eligibility. Reading the invitation must never claim it.
// Contact fields are optional. Never pass them to inference or insert them into the transcript.
export function validClientContact(name: unknown, email: unknown) {
  const safe = (value: unknown) => value === undefined || (typeof value === "string" &&
    value.length <= 200 && !/[\u0000-\u001f\u007f]/.test(value));
  if (!safe(name) || !safe(email)) return false;
  if (typeof email !== "string" || !email.trim()) return true;
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email.trim());
}
export const clientCode = /^ava1[0-9a-f]{32}$/;
export const clientProjection = "(l.code ~ '^ava1[0-9a-f]{32}$' and l.repeat_of_session_id is null) as live_ava";
export function clientIdentity(row: Identity) {
  return row.live_ava === true && !row.repeat_of_session_id;
}
export function eligible(row: Identity) {
  return clientIdentity(row) ? approvedClientRuntime() : fictional(row);
}

export async function isAvaInvitation(code: string): Promise<boolean> {
  if (clientCode.test(code)) {
    if (!approvedClientRuntime()) return false;
    return (await sql("select 1 from links where code=$1 and repeat_of_session_id is null limit 1", [code])).length === 1;
  }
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
  if (!clientIdentity(row) && !fictional(row)) return null;
  const [report] = await sql<Omit<AvaReport, "receipts" | "approval">>(`select
    payload->'memory' as memory, payload->'spoken' as spoken, payload->'audit' as audit,
    (payload->>'attempts')::int as attempts, (payload->>'voice_attempts')::int as voice_attempts,
    (payload->>'updated_at')::timestamptz as updated_at
    from discovery_assessment_groups where session_id=$1 and ${store.stateKey}`,[row.id]);
  if (!report) return null;
  const receipts = await store.receiptsFor(row.id);
  return { ...report, receipts, simulated: process.env.IMPRINT_ACCEPTANCE_SYNTHETIC === "1", approval: clientIdentity(row) ? "Client interview · consultant review required" : "Fictional QA only · consultant review required" };
}

export async function appendAva(row: Identity, record: Record<string, unknown>) {
  const report = await avaReport(row);
  if (!report) return "";
  record.ava_consultation = report;
  return reportText(report);
}

export function withinClientLimit(data: unknown, required: number) {
  const d = data as Record<string,unknown> | null;
  if (!Number.isFinite(required) || required <= 0 || !d || d.limit_reset !== null ||
      d.is_management_key !== false || typeof d.usage !== "number" ||
      !Number.isFinite(d.usage) || d.usage < 0) return false;
  // A dedicated prepaid key without a per-key limit draws on the available
  // account balance. A missing field or a mismatched meter is not permission.
  if (d.limit === null) return d.limit_remaining === null;
  return typeof d.limit === "number" && Number.isFinite(d.limit) && d.limit > 0 &&
    typeof d.limit_remaining === "number" && d.limit_remaining >= required &&
    d.limit_remaining <= d.limit && d.usage + required <= d.limit;
}

// Verify the dedicated provider key before transfer. If a finite key is still
// installed during rollout, account for all concurrent reservations.
export async function clientBudget(extra = 0) {
  if (qaEnabled()) return true;
  if(!approvedClientRuntime())return false;
  const selected=await resolveAIProvider("ava");
  const key=selected.key;
  // Direct OpenAI has no equivalent per-key prepaid balance endpoint. Existing
  // durable action reservations remain authoritative; a provider refusal is
  // surfaced as a failure, never retried through another gateway.
  if(selected.provider==="openai"||clientTesting())return true;
  try {
    const response = await fetch("https://openrouter.ai/api/v1/key", {
      headers: { Authorization: "Bearer " + key }, redirect: "error", cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return false;
    const { data } = await response.json();
    const [row] = await sql<{ cents: number }>(`select coalesce(sum(case
      when evidence_key='naming:v1:studio' then ${namingPlan.budgetCents}
      when payload->>'mode'='opening' then 6 when payload->>'mode'='voice' then 16 else 10 end),0)::int as cents
      from discovery_assessment_groups where
      (evidence_key like 'ava:v1:receipt:%' and group_no=2 and payload->>'outcome'='reserved') or
      (evidence_key='naming:v1:studio' and group_no=3 and
        (payload #>> '{pending,lease,until}')::bigint > extract(epoch from now())*1000)`);
    return withinClientLimit(data,(row.cents + extra)/100);
  } catch { return false; }
}
