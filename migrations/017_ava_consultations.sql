-- Additive. No historical session is enrolled or backfilled.
create table ava_consultations (
  session_id text primary key references sessions(id) on delete cascade,
  revision integer not null default 0,
  consent_revision integer,
  audio boolean not null default false,
  mode text not null default 'write' check (mode in ('voice','write')),
  memory jsonb not null,
  spoken jsonb not null default '{}',
  audit jsonb not null default '[]',
  expires_at timestamptz,
  attempts integer not null default 0,
  voice_attempts integer not null default 0,
  lease text,
  lease_until timestamptz,
  updated_at timestamptz not null default now()
);
-- Receipts survive an interrupted connection. Only the opaque UUID and accounting
-- metadata are retained here. Queries never write audio, credentials or prompts.
create table ava_receipts (
  session_id text not null references ava_consultations(session_id) on delete cascade,
  attempt_id text not null,
  revision integer not null,
  mode text not null,
  outcome text not null default 'reserved',
  usage jsonb not null default '[]',
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  primary key(session_id, attempt_id)
);
