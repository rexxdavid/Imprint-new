-- Keep the original identity run and all its prior receipts unchanged.
-- A campaign has its own scoped digest, budget, revisions and private assets.
alter table imprint_studio_runs
  add column parent_digest text,
  add column campaign_id text,
  add column campaign_title text,
  add column campaign_brief text,
  add constraint studio_campaign_parent foreign key (session_id,parent_digest)
    references imprint_studio_runs(session_id,identity_digest) on delete cascade,
  add constraint studio_campaign_once unique (session_id,parent_digest,campaign_id),
  add constraint studio_campaign_metadata check (
    (parent_digest is null and campaign_id is null and campaign_title is null and campaign_brief is null)
    or (parent_digest is not null and parent_digest <> identity_digest and campaign_id is not null
      and campaign_id ~ '^[a-z0-9][a-z0-9-]{0,47}$'
      and campaign_title is not null and length(campaign_title) between 1 and 80
      and campaign_brief is not null and length(campaign_brief) between 1 and 400)
  );

-- A validated result and its reservation are linked in the same transaction.
-- Existing ambiguous reservations have no trustworthy output binding.
alter table imprint_studio_dispatch
  add column output_digest text,
  add foreign key (session_id,identity_digest,output_digest)
    references imprint_studio_blobs(session_id,identity_digest,digest);
