create table if not exists request_limits (
  bucket text primary key,
  hits int not null,
  window_start timestamptz not null
);

alter table sessions add column if not exists llm_calls int not null default 0;
