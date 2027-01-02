alter table sessions add column if not exists semantic_consent_revision integer not null default 0;
