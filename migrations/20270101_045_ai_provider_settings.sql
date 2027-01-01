-- Runtime configuration contains model identifiers only. Credentials remain
-- in server environment variables and never enter settings or audit rows.
create table if not exists imprint_ai_settings (
  id integer primary key check (id=1),
  revision integer not null check (revision>=0),
  active_provider text not null check (active_provider in ('openai','openrouter')),
  models jsonb not null,
  changed_at timestamptz not null default now(),
  changed_by text not null
);
create table if not exists imprint_ai_settings_audit (
  revision integer primary key,
  actor text not null,
  changed_at timestamptz not null default now(),
  before_settings jsonb not null,
  after_settings jsonb not null
);
