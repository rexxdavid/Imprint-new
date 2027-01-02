create table if not exists discovery_submission_receipts (
 session_id text not null references sessions(id) on delete cascade,
 submission_id text not null,
 request_hash text not null,
 created_at timestamptz not null default now(),
 primary key(session_id,submission_id)
);
