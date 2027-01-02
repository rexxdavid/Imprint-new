-- A CHECK succeeds on SQL UNKNOWN. JSON null extracted with ->> can therefore
-- slip past a text comparison. Check typed JSON values and require TRUE.
-- Validate existing rows as well. Never rewrite a founder's stored history.
alter table imprint_brief_versions add constraint imprint_brief_version_binding check ((
  payload->'version' = '1'::jsonb
  and payload->'sessionId' = to_jsonb(session_id)
  and payload->'revision' = to_jsonb(revision)
  and payload->'epoch' = to_jsonb(epoch)
  and payload->'interview' = to_jsonb(interview)
  and jsonb_typeof(payload->'foundation') = 'object'
) is true);

alter table imprint_logo_studies add constraint imprint_logo_study_binding check ((
  payload->'schema' = '"imprint-logo-study/1"'::jsonb
  and payload->'id' = to_jsonb(study_id)
  and payload->'revision' = to_jsonb(revision)
  and jsonb_typeof(payload->'brief') = 'object'
  and jsonb_typeof(payload#>'{brief,name}') = 'string'
  and length(btrim(payload#>>'{brief,name}')) between 1 and 140
) is true);
