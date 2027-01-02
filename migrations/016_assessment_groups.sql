create table if not exists discovery_assessment_groups (
 session_id text not null references sessions(id) on delete cascade,
 evidence_key text not null,
 group_no integer not null check(group_no between 1 and 4),
 payload jsonb not null,
 created_at timestamptz not null default now(),
 primary key(session_id,evidence_key,group_no)
);
