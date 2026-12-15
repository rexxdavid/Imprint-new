alter table sessions add column if not exists llm_coverage jsonb not null default '{}';
alter table sessions add column if not exists extraction_source text not null default '';
alter table sessions add column if not exists llm_error text not null default '';
