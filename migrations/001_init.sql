create table links (
  id text primary key,
  code text not null unique,
  label text not null default '',
  created_at timestamptz not null default now()
);

create table sessions (
  id text primary key,
  resume_token_hash text not null unique,
  link_id text references links (id),
  respondent_name text not null default '',
  respondent_email text not null default '',
  identity_notes text not null default '',
  scope_notes text not null default '',
  creative_freedom text not null default '',
  mode text not null default 'write',
  phase text not null default 'status',
  brand_status jsonb not null default '{}',
  proposed_route jsonb not null default '{}',
  coverage jsonb not null default '{}',
  research jsonb not null default '[]',
  suggestions jsonb not null default '[]',
  followups jsonb not null default '[]',
  skips jsonb not null default '[]',
  resolved jsonb not null default '[]',
  naming_scope text not null default '',
  name_locked boolean not null default false,
  llm_used boolean not null default false,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

create table answers (
  id text primary key,
  session_id text not null references sessions (id),
  question_id int not null,
  sub_key text not null default '',
  answer text not null default '',
  source text not null default '',
  presented_lead text not null default '',
  presented_ask text not null default '',
  extraction jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (session_id, question_id, sub_key)
);

create table files (
  id text primary key,
  session_id text not null references sessions (id),
  kind text not null,
  asset_key text not null default '',
  question_id int,
  sub_key text not null default '',
  filename text not null default '',
  mime text not null,
  data text not null,
  created_at timestamptz not null default now()
);

create index files_session_idx on files (session_id);

create table admin_sessions (
  token_hash text primary key,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table login_attempts (
  bucket text primary key,
  attempts int not null,
  window_start timestamptz not null
);
