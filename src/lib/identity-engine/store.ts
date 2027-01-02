import {clientTesting} from "../client-testing";
import {journal} from "../journey-log";
import {advanceIdentity} from "../shared-brief-store";
import {sha256Hex} from "./digest";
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

// Keep long vector paths byte-for-byte without increasing the size of any
// identity row. This reference exists in storage only, never in the client API.
type MasterRef = {hash:string; parts:number};
type StoredIdentity = IdentityState & {artworkRef?:MasterRef;iconRef?:MasterRef};
const partSize=36_000;
const maxParts=40;
const partName=(hash:string)=>"svg-"+hash.slice(0,36);

// Only compact metadata if the state is still over budget with the master
// stored separately. A larger drawing must not change the approved palette.
export function needsMetadataCompaction(state:IdentityState):boolean {
  if(payloadBytes(state)<=IDENTITY_ROW_BUDGET)return false;
  if(state.approved_icon?.svg)state={...state,approved_icon:{...state.approved_icon,svg:""},
    iconRef:{hash:"0".repeat(64),parts:maxParts}} as StoredIdentity;
  if(!state.reconstruction?.svg)return payloadBytes(state)>IDENTITY_ROW_BUDGET;
  return payloadBytes({...state,reconstruction:{...state.reconstruction,svg:""},
    artworkRef:{hash:"0".repeat(64),parts:maxParts}})>IDENTITY_ROW_BUDGET;
}

export function createIdentityStore(sessionId: string, db: IdentityDb) {
  if (!sessionId.trim() || sessionId.length > 160) throw new IdentityStoreError("invalid_session", 400);

  async function saveArtwork(svg:string):Promise<MasterRef>{
    const hash=sha256Hex(svg), bytes=Buffer.from(svg,"utf8");
    const parts=Math.ceil(bytes.length/partSize);
    if(!parts||parts>maxParts)throw new IdentityStoreError("row_budget_exceeded",413);
    for(let i=0;i<parts;i++){
      const data=bytes.subarray(i*partSize,(i+1)*partSize).toString("base64");
      const saved=await putSnapshot(partName(hash),i+1,{data});
      if(!saved.inserted&&(await getSnapshot<{data:string}>(partName(hash),i+1))?.data!==data)
        throw new IdentityStoreError("master_conflict");
    }
    return {hash,parts};
  }
  async function loadArtwork({hash,parts}:MasterRef){
    if(!/^[a-f0-9]{64}$/.test(hash)||!Number.isSafeInteger(parts)||parts<1||parts>maxParts)
      throw new IdentityStoreError("invalid_master_ref");
    const buffers:Buffer[]=[];
    for(let i=1;i<=parts;i++){
      const chunk=await getSnapshot<{data:string}>(partName(hash),i);
      if(typeof chunk?.data!=="string")throw new IdentityStoreError("master_part_missing");
      buffers.push(Buffer.from(chunk.data,"base64"));
    }
    const svg=Buffer.concat(buffers).toString("utf8");
    if(sha256Hex(svg)!==hash)throw new IdentityStoreError("master_changed");
    return svg;
  }

  async function readState(lock = false): Promise<IdentityState> {
    const [row] = await db.sql<{ payload: StoredIdentity }>(
      "select payload from discovery_assessment_groups where session_id=$1 and evidence_key=$2 and group_no=$3" + (lock ? " for update" : ""),
      [sessionId, IDENTITY_STATE_KEY, IDENTITY_STATE_GROUP],
    );
    if(!row?.payload)return freshIdentityState();
    const {artworkRef,iconRef,...state}=row.payload;
    if(iconRef){
      if(!state.approved_icon||state.approved_icon.svg!=="")throw new IdentityStoreError("conflicting_master");
      state.approved_icon={...state.approved_icon,svg:await loadArtwork(iconRef)};
    }
    if(artworkRef){
      if(!state.reconstruction||state.reconstruction.svg!=="")throw new IdentityStoreError("conflicting_master");
      state.reconstruction={...state.reconstruction,svg:await loadArtwork(artworkRef)};
    }
    return state;
  }

  async function writeState(expectedRevision: number, next: IdentityState): Promise<IdentityState> {
    return db.transaction(async () => {
      const current = await readState(true);
      if (current.revision !== expectedRevision) throw new IdentityStoreError("stale_revision", 409);
      const stored: IdentityState = { ...next, schema: IDENTITY_SCHEMA_VERSION, revision: current.revision + 1 };
      let row:StoredIdentity=stored;
      if(stored.reconstruction?.svg&&payloadBytes(stored)>IDENTITY_ROW_BUDGET){
        const artworkRef=await saveArtwork(stored.reconstruction.svg);
        row={...stored,reconstruction:{...stored.reconstruction,svg:""},artworkRef};
      }
      if(stored.approved_icon?.svg&&payloadBytes(row)>IDENTITY_ROW_BUDGET){
        const iconRef=await saveArtwork(stored.approved_icon.svg);
        row={...row,approved_icon:{...stored.approved_icon,svg:""},iconRef};
      }
      assertBudget(row);
      await advanceIdentity(db.sql,sessionId,stored,current);
      await db.sql(
        `insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload)
         values($1,$2,$3,$4::jsonb) on conflict(session_id,evidence_key,group_no)
         do update set payload=excluded.payload`,
        [sessionId, IDENTITY_STATE_KEY, IDENTITY_STATE_GROUP, JSON.stringify(row)],
      );
      if(clientTesting())await journal(sessionId,{kind:"identity",revision:stored.revision,
        stage:stored.production_handoff?"handoff":stored.registration?"registered":stored.reconstruction?.status??"design",
        decisions:[...(stored.context?.approved_decisions??[]).map(d=>d.stage+" · "+d.decision),
          ...(stored.approvals?.customer??[]).map(a=>a.kind+" · founder approved")],
        palette:(stored.colour?.roles??[]).map(c=>c.name+" "+c.hex),
        fonts:(stored.typography?.roles??[]).map(r=>r.role+" · "+r.face.family)},undefined,stored.registration?.brief?.epoch);
      return stored;
    });
  }

  async function putSnapshot(kind: string, version: number, payload: unknown): Promise<{ key: string; inserted: boolean }> {
    const key = snapshotKey(kind, version);
    if(kind==="recon"&&payloadBytes(payload)>IDENTITY_ROW_BUDGET){
      const svg=(payload as {svg?:unknown})?.svg;
      if(typeof svg==="string"&&svg)payload={...payload as object,svg:"",artworkRef:await saveArtwork(svg)};
    }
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
    if(kind==="recon"&&row?.payload&&typeof row.payload==="object"&&"artworkRef" in row.payload){
      const {artworkRef,...rest}=row.payload;
      return {...rest,svg:await loadArtwork(artworkRef as MasterRef)} as T;
    }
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
