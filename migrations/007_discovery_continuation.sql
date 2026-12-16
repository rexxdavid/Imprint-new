-- Dedicated continuation credentials never authorize original interview or admin APIs.
create table discovery_continuations (
 session_id text primary key references sessions(id) on delete cascade,
 code_hash text unique not null,
 access_hash text unique,
 expires_at timestamptz not null,
 access_expires_at timestamptz,
 claimed_at timestamptz,
 questions jsonb not null,
 turns jsonb not null default '[]',
 revision integer not null default 0,
 evidence_hash text not null,
 created_at timestamptz not null default now()
);
