import { IDENTITY_SCHEMA_VERSION, type IdentityState } from "./types";

export type IdentityDb = {
  sql<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  transaction<T>(work: () => Promise<T>): Promise<T>;
};

export const IDENTITY_STATE_KEY = "identity:v1:state";
export const IDENTITY_STATE_GROUP = 3;
export const IDENTITY_LEDGER_GROUP = 4;
export const IDENTITY_ROW_BUDGET = 50_000;
export const IDENTITY_KEY_PREFIX = "identity:v1:";

export class IdentityStoreError extends Error {
  constructor(readonly code: string, readonly status = 409) {
    super(code);
    this.name = "IdentityStoreError";
  }
}

export function freshIdentityState(): IdentityState {
  return {
    schema: IDENTITY_SCHEMA_VERSION,
    revision: 0,
    assets: [],
    influence_traces: [],
    cost_ledger: { schema: "identity-cost-ledger/v1", cap_usd: 5, reserved_usd: 0, spent_usd: 0, entries: [] },
    stale_decisions: [],
  };
}

export function snapshotKey(kind: string, version: number): string {
  if (!/^[a-z0-9_-]{1,40}$/.test(kind) || !Number.isSafeInteger(version) || version < 1) {
    throw new IdentityStoreError("invalid_snapshot_key", 400);
  }
  return IDENTITY_KEY_PREFIX + "snapshot:" + kind + ":v" + version;
}

export function previewKey(sketchId: string): string {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(sketchId)) throw new IdentityStoreError("invalid_preview_key", 400);
  return IDENTITY_KEY_PREFIX + "preview:" + sketchId;
}

function payloadBytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}

function assertBudget(value: unknown): void {
  if (payloadBytes(value) > IDENTITY_ROW_BUDGET) throw new IdentityStoreError("row_budget_exceeded", 413);
}

function assertIdentityKey(key: string): void {
  if (!key.startsWith(IDENTITY_KEY_PREFIX) || key.length > 160) throw new IdentityStoreError("invalid_identity_key", 400);
}

export function createIdentityStore(sessionId: string, db: IdentityDb) {
  if (!sessionId.trim() || sessionId.length > 160) throw new IdentityStoreError("invalid_session", 400);

  async function readState(lock = false): Promise<IdentityState> {
    const [row] = await db.sql<{ payload: IdentityState }>(
      "select payload from discovery_assessment_groups where session_id=$1 and evidence_key=$2 and group_no=$3" + (lock ? " for update" : ""),
      [sessionId, IDENTITY_STATE_KEY, IDENTITY_STATE_GROUP],
    );
    return row?.payload ?? freshIdentityState();
  }

  async function writeState(expectedRevision: number, next: IdentityState): Promise<IdentityState> {
    return db.transaction(async () => {
      const current = await readState(true);
      if (current.revision !== expectedRevision) throw new IdentityStoreError("stale_revision", 409);
      const stored: IdentityState = { ...next, schema: IDENTITY_SCHEMA_VERSION, revision: current.revision + 1 };
      assertBudget(stored);
      await db.sql(
        `insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload)
         values($1,$2,$3,$4::jsonb) on conflict(session_id,evidence_key,group_no)
         do update set payload=excluded.payload`,
        [sessionId, IDENTITY_STATE_KEY, IDENTITY_STATE_GROUP, JSON.stringify(stored)],
      );
      return stored;
    });
  }

  async function putSnapshot(kind: string, version: number, payload: unknown): Promise<{ key: string; inserted: boolean }> {
    const key = snapshotKey(kind, version);
    assertBudget(payload);
    const rows = await db.sql<{ evidence_key: string }>(
      `insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload)
       values($1,$2,$3,$4::jsonb)
       on conflict(session_id,evidence_key,group_no) do nothing
       returning evidence_key`,
      [sessionId, key, IDENTITY_LEDGER_GROUP, JSON.stringify(payload)],
    );
    return { key, inserted: rows.length === 1 };
  }

  async function getSnapshot<T = unknown>(kind: string, version: number): Promise<T | null> {
    const key = snapshotKey(kind, version);
    const [row] = await db.sql<{ payload: T }>(
      "select payload from discovery_assessment_groups where session_id=$1 and evidence_key=$2 and group_no=$3 and octet_length(payload::text)<=$4",
      [sessionId, key, IDENTITY_LEDGER_GROUP, IDENTITY_ROW_BUDGET],
    );
    return row?.payload ?? null;
  }

  async function putPreview(sketchId: string, payload: unknown): Promise<void> {
    const key = previewKey(sketchId);
    assertIdentityKey(key);
    assertBudget(payload);
    await db.sql(
      `insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload)
       values($1,$2,$3,$4::jsonb) on conflict(session_id,evidence_key,group_no)
       do update set payload=excluded.payload`,
      [sessionId, key, IDENTITY_LEDGER_GROUP, JSON.stringify(payload)],
    );
  }

  async function listIdentityKeys(): Promise<string[]> {
    const rows = await db.sql<{ evidence_key: string }>(
      "select evidence_key from discovery_assessment_groups where session_id=$1 and evidence_key like $2 order by evidence_key",
      [sessionId, IDENTITY_KEY_PREFIX + "%"],
    );
    return rows.map((row) => row.evidence_key);
  }

  return { readState, writeState, putSnapshot, getSnapshot, putPreview, listIdentityKeys };
}
