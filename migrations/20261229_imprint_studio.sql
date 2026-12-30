-- Inherit the installation's session id type. New tables are empty by default.
-- Grants are provisioned only on the server, after reconciling an approved
-- master and a public category/market with an explicit provider allowance.
create table imprint_studio_runs as select id as session_id from sessions with no data;
alter table imprint_studio_runs
  add foreign key (session_id) references sessions(id) on delete cascade,
  add column identity_digest text not null check(identity_digest ~ '^[0-9a-f]{64}$'),
  add column proof_digest text,
  add column public_topic text not null check(length(public_topic) between 2 and 160),
  add column remaining_calls integer not null default 0 check(remaining_calls between 0 and 100),
  add column expires_at timestamptz not null,
  add column revision integer not null default 0,
  add column payload jsonb not null default '{}',
  add column worker_id text,
  add column lease_until timestamptz,
  add column stopped boolean not null default false,
  add primary key(session_id, identity_digest);

create table imprint_studio_blobs as select session_id,identity_digest from imprint_studio_runs with no data;
alter table imprint_studio_blobs
  add column digest text not null check(digest ~ '^[0-9a-f]{64}$'),
  add column kind text not null,
  add column body bytea not null check(octet_length(body) between 1 and 104857600),
  add primary key(session_id, identity_digest, digest),
  add foreign key(session_id, identity_digest) references imprint_studio_runs on delete cascade;

create table imprint_studio_dispatch as select session_id,identity_digest from imprint_studio_runs with no data;
alter table imprint_studio_dispatch
  add column revision integer not null,
  add column operation text not null,
  add column reserved_at timestamptz not null default now(),
  add primary key(session_id,identity_digest,revision,operation),
  add foreign key(session_id,identity_digest) references imprint_studio_runs on delete cascade;

-- Reuse only completed and validated work for an identical request within this grant.
-- Private research, prompts and receipts never become public asset references.
create table imprint_studio_receipts as select session_id,identity_digest from imprint_studio_runs with no data;
alter table imprint_studio_receipts
  add column request_digest text not null check(request_digest ~ '^[0-9a-f]{64}$'),
  add column digest text not null,
  add primary key(session_id,identity_digest,request_digest),
  add foreign key(session_id,identity_digest,digest) references imprint_studio_blobs on delete cascade;
