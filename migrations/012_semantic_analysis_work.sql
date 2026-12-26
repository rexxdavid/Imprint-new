create table if not exists discovery_analysis_work (
 session_id text not null references sessions(id) on delete cascade,
 question_id integer not null check(question_id between 1 and 20),
 sub_key text not null,
 evidence_key text not null,
 state text not null check(state in ('pending','running','complete','unavailable','cancelled')),
 attempts integer not null default 0 check(attempts>=0),
 lease_until timestamptz,
 updated_at timestamptz not null default now(),
 primary key(session_id,question_id,sub_key,evidence_key)
);
create index if not exists discovery_analysis_work_pending on discovery_analysis_work(session_id,state,updated_at);
