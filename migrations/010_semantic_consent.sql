alter table sessions add column if not exists semantic_consent boolean not null default false;
