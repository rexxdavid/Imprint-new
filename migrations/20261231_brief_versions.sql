-- The session is the authenticated founder boundary. A stable project key
-- separates this journey from any future projects for the same session.
create table if not exists imprint_brief_versions (
  session_id text not null references sessions(id) on delete cascade,
  project_key text not null,
  revision integer not null check (revision > 0),
  epoch integer not null check (epoch >= 0),
  interview integer not null check (interview >= 0),
  payload jsonb not null,
  saved_at timestamptz not null default now(),
  primary key (session_id,project_key,revision),
  check (jsonb_typeof(payload)='object' and payload ?& array['sessionId','revision','epoch','interview','foundation']
    and payload->>'sessionId'=session_id and (payload->>'revision')::int=revision
    and (payload->>'epoch')::int=epoch and (payload->>'interview')::int=interview
    and jsonb_typeof(payload->'foundation')='object')
);
-- Preserve legacy checkpoints for rollback. Never replace newer revisions.
insert into imprint_brief_versions(session_id,project_key,revision,epoch,interview,payload,saved_at)
select session_id,evidence_key,(payload->>'revision')::int,(payload->>'epoch')::int,
  (payload->>'interview')::int,payload,created_at
from discovery_assessment_groups where group_no=3 and evidence_key='imprint:v1:brief'
on conflict (session_id,project_key,revision) do nothing;
