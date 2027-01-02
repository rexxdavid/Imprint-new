import { sql } from "./db";
import type { AvaMemory } from "./ava-supervisor";
import type { AvaReceipt } from "./ava-report";
import { AUDIO_LIMIT_SECONDS } from "./ava-voice-policy";

// Migration 016 already stores session-scoped JSON checkpoints. Assessment
// keys are SHA-256 hex. These versioned keys cannot match those checkpoints.
// Every read and mutation also constrains the group and session. The existing
// session FK supplies deletion. Only call inside the gated interview paths.
export const stateKey = "evidence_key='ava:v1:state' and group_no=1";
const receiptKey = "evidence_key like 'ava:v1:receipt:%' and group_no=2";
const whereState = `session_id=$1 and ${stateKey}`;
const increment = "'revision',(payload->>'revision')::integer+1,'updated_at',now()";

export async function ensureState(session:string, memory:AvaMemory) {
  await sql(`insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload)
    values ($1,'ava:v1:state',1,$2::jsonb || jsonb_build_object('updated_at',now()))
    on conflict(session_id,evidence_key,group_no) do nothing`, [session,JSON.stringify({
      revision:0, consent_revision:null, audio:false, mode:"write", memory, spoken:{}, audit:[],
      expires_at:null, attempts:0, voice_attempts:0, lease:null, lease_until:null,
    })]);
}

// Lock the physical state row. The sessions row is locked first in snapshot().
// Cast absolute times back to timestamptz for the same pg Date behaviour.
export const readState = `select
  (payload->>'revision')::int as revision,(payload->>'consent_revision')::int as consent_revision,
  payload->>'mode' as mode,(payload->>'audio')::boolean as audio,payload->'memory' as memory,
  (payload->>'attempts')::int as attempts,(payload->>'voice_attempts')::int as voice_attempts,
  payload->>'lease' as lease,coalesce((payload->>'lease_until')::timestamptz>now(),false) as busy,
  payload->'spoken' as spoken,(payload->>'expires_at')::timestamptz as expires_at,payload->'audit' as audit
  from discovery_assessment_groups where ${whereState}`;

export function receiptsFor(session:string) {
  return sql<AvaReceipt>(`select (payload->>'revision')::int as revision,payload->>'mode' as mode,
    payload->>'outcome' as outcome,payload->'usage' as usage,created_at as started_at,
    (payload->>'ended_at')::timestamptz as ended_at
    from discovery_assessment_groups where session_id=$1 and ${receiptKey} order by created_at,evidence_key`,[session]);
}

export async function reviewed(session:string, slot:string) {
  return (await sql(`select 1 from discovery_assessment_groups where session_id=$1 and ${receiptKey}
    and payload->>'mode'=$2 limit 1`,[session,slot])).length>0;
}

export async function beginReceipt(session:string,id:string,revision:number,mode:string,usage:unknown[]=[]) {
  const rows=await sql(`insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload)
    values($1,'ava:v1:receipt:' || $2::text,2,$3::jsonb)
    on conflict(session_id,evidence_key,group_no) do nothing returning 1`,
    [session,id,JSON.stringify({revision,mode,usage,outcome:"reserved",ended_at:null})]);
  return rows.length===1;
}

export async function endReceipt(session:string,id:string,outcome:string,usage?:unknown[]) {
  const rows=await sql(`update discovery_assessment_groups set payload=payload ||
    jsonb_build_object('outcome',$3::text,'usage',coalesce($4::jsonb,payload->'usage'),'ended_at',now())
    where session_id=$1 and evidence_key='ava:v1:receipt:' || $2::text and group_no=2
      and payload->>'outcome'='reserved' returning 1`,
    [session,id,outcome,usage ? JSON.stringify(usage) : null]);
  if (rows.length!==1) throw new Error("receipt_unavailable");
}

export async function withdraw(session:string, memory:AvaMemory) {
  await ensureState(session,memory);
  await sql(`update discovery_assessment_groups set payload=payload || jsonb_build_object(
    ${increment},'consent_revision',null,'audio',false,'mode','write','lease',null,'lease_until',null)
    where ${whereState}`,[session]);
  await sql(`update discovery_assessment_groups set payload=payload || jsonb_build_object('outcome','cancelled','ended_at',now())
    where session_id=$1 and ${receiptKey} and payload->>'outcome'='reserved'`,[session]);
}

export function setGrant(session:string,revision:number|null,audio:boolean,semantic:boolean,scope:string|null,prepare:boolean,providerScope?:string) {
  return sql(`update discovery_assessment_groups set payload=payload || jsonb_build_object(
    ${increment},'consent_revision',$2::int,'audio',$3::boolean,
    'mode',case when $3 then payload->>'mode' else 'write' end,'lease',null,'lease_until',null,
    'expires_at',case when $2::integer is null or $6::boolean then (payload->>'expires_at')::timestamptz
      else coalesce((payload->>'expires_at')::timestamptz,clock_timestamp()+interval '5 minutes') end,
    'audit',(payload->'audit') || jsonb_build_array(jsonb_build_object(
      'time',now(),'semantic',$4::boolean,'audio',$3::boolean,'audioScope',$5::text,'providerScope',$7::text)))
    where ${whereState}`,[session,revision,audio,semantic,scope,prepare,providerScope??null]);
}

export function beginClock(session:string) {
  return sql(`update discovery_assessment_groups set payload=payload || jsonb_build_object(
    ${increment},'expires_at',clock_timestamp()+interval '5 minutes')
    where ${whereState} and payload->>'expires_at' is null`,[session]);
}

export function changeMode(session:string,mode:"write"|"voice") {
  return sql(`update discovery_assessment_groups set payload=payload ||
    jsonb_build_object(${increment},'mode',$2::text) where ${whereState}`,[session,mode]);
}

export function replaceIntake(session:string,memory:AvaMemory) {
  return sql(`update discovery_assessment_groups set payload=payload ||
    jsonb_build_object(${increment},'memory',$2::jsonb) where ${whereState}`,[session,JSON.stringify(memory)]);
}

// Count failed attempts too. Files have their own single-use receipt and quota.
export function lease(session:string,id:string,kind:"file"|"voice"|"write") {
  return sql(`update discovery_assessment_groups set payload=payload || jsonb_build_object(
    'attempts',(payload->>'attempts')::integer+$3::int,
    'voice_attempts',(payload->>'voice_attempts')::integer+$4::int,
    'lease',$2::text,'lease_until',now()+make_interval(secs => $5::int),'updated_at',now())
    where ${whereState}`,[session,id,kind==="file"?0:1,kind==="voice"?1:0,kind==="file"?60:kind==="voice"?AUDIO_LIMIT_SECONDS+60:90]);
}

export async function releaseLease(session:string,id:string,memory?:AvaMemory,spoken?:string) {
  const delta=memory && spoken ? { [memory.turns.length]:spoken } : {};
  const rows=await sql(`update discovery_assessment_groups set payload=payload || jsonb_build_object(
    ${increment},'memory',coalesce($3::jsonb,payload->'memory'),'spoken',(payload->'spoken') || $4::jsonb,
    'lease',null,'lease_until',null) where ${whereState} and payload->>'lease'=$2 returning 1`,
    [session,id,memory ? JSON.stringify(memory) : null,JSON.stringify(delta)]);
  return rows.length===1;
}
