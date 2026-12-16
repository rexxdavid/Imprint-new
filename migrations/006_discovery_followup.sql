-- Isolated post-discovery follow-up revisions. Original answers are never updated.
create table discovery_followup_sessions (
 session_id text primary key references sessions(id) on delete cascade,
 revision integer not null default 1,
 evidence_hash text not null,
 assessment jsonb not null,
 turns jsonb not null default '[]',
 provider text not null,
 state text not null check (state in ('active','review','assessment_unavailable')),
 consent_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table discovery_followup_snapshots (
 session_id text not null references sessions(id) on delete cascade,
 revision integer not null,
 snapshot jsonb not null,
 recorded_at timestamptz not null default now(),
 primary key(session_id,revision)
);
