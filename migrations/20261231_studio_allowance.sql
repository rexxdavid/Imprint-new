-- The dispatch records upstream work, including replies rejected in validation.
-- Absent usage or provider-reported cost is unknown, never zero by inference.
alter table imprint_studio_dispatch
  add column if not exists received_at timestamptz,
  add column if not exists provider_usage jsonb,
  add column if not exists provider_cost_usd numeric check(provider_cost_usd >= 0);

-- Inherit the installed session id type. One event per decision, independent
-- of provider receipts. An edition can have multiple explicit top-ups over time.
create table if not exists imprint_studio_adjustments as
  select session_id,identity_digest from imprint_studio_runs with no data;
alter table imprint_studio_adjustments
  add column if not exists request_id text not null,
  add column if not exists revision integer not null check(revision>=0),
  add column if not exists kind text not null check(kind in ('invalid','unfulfilled','topup')),
  add column if not exists amount integer not null check(amount between 1 and 20),
  add column if not exists balance integer not null check(balance between 1 and 100),
  add column if not exists actor text not null,
  add column if not exists created_at timestamptz not null default clock_timestamp();
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid='imprint_studio_adjustments'::regclass and contype='p') then
    alter table imprint_studio_adjustments
      add primary key(session_id,identity_digest,request_id),
      add foreign key(session_id,identity_digest) references imprint_studio_runs on delete cascade;
  end if;
end $$;
create unique index if not exists studio_single_topup
  on imprint_studio_adjustments(session_id,identity_digest,revision) where kind='topup';
