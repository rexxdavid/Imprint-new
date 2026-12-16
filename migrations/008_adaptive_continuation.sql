alter table discovery_continuations add column adaptive boolean not null default false;
alter table discovery_continuations add column assessment jsonb;
alter table discovery_continuations add column assessment_state text not null default 'manual';
create table discovery_continuation_snapshots (
 session_id text not null references discovery_continuations(session_id) on delete cascade,
 revision integer not null,
 snapshot jsonb not null,
 created_at timestamptz not null default now(),
 primary key(session_id,revision)
);
