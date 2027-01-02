create table if not exists discovery_interview_state (
 session_id text primary key references sessions(id) on delete cascade,
 revision integer not null default 0 check (revision >= 0),
 evidence_hash text not null default '',
 pending jsonb,
 assessment jsonb not null default '[]'::jsonb,
 updated_at timestamptz not null default now()
);
create table if not exists discovery_interview_receipts (
 session_id text not null references sessions(id) on delete cascade,
 revision integer not null check (revision >= 0),
 created_at timestamptz not null default now(),
 primary key(session_id, revision)
);
