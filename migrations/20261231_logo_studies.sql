-- Each founder's interview owns its studies. source_revision pins the exact
-- project brief. Resume tokens and local encryption keys stay out of storage.
create table if not exists imprint_logo_studies (
  session_id text not null references sessions(id) on delete cascade,
  study_id text not null check (study_id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  revision integer not null check (revision > 0),
  source_revision text not null check (source_revision ~ '^[a-f0-9]{64}$'),
  consent_revision integer not null check (consent_revision >= 0),
  saved_at timestamptz not null default clock_timestamp(),
  digest text not null check (digest ~ '^[a-f0-9]{64}$'),
  payload jsonb not null check (
    jsonb_typeof(payload) = 'object' and payload ?& array['schema','id','revision','clientStudy','source','brief']
    and payload->>'schema' = 'imprint-logo-study/1' and payload->'clientStudy' = 'true'::jsonb
    and payload->>'id' = study_id and (payload->>'revision')::integer = revision
    and payload#>>'{source,sourceRevision}' is not null and payload#>>'{source,sourceRevision}' = source_revision
  ),
  primary key (session_id,study_id,revision)
);
