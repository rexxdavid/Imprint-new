-- Preserve the submitted transcript separately from the editable answer.
alter table answers add column raw_transcript text not null default '';
create table answer_revisions (
  id bigserial primary key,
  session_id text not null references sessions(id) on delete cascade,
  question_id int not null,
  sub_key text not null,
  answer text not null,
  source text not null,
  raw_transcript text not null default '',
  presented_lead text not null,
  presented_ask text not null,
  event text not null,
  recorded_at timestamptz not null default now()
);
create index answer_revisions_session_idx on answer_revisions(session_id,id);
insert into answer_revisions(session_id,question_id,sub_key,answer,source,raw_transcript,presented_lead,presented_ask,event,recorded_at)
select session_id,question_id,sub_key,answer,source,raw_transcript,presented_lead,presented_ask,'legacy baseline (earlier versions unavailable)',updated_at from answers;
create function imprint_record_answer_revision() returns trigger language plpgsql as $$
begin
  if TG_OP = 'DELETE' then
    insert into answer_revisions(session_id,question_id,sub_key,answer,source,raw_transcript,presented_lead,presented_ask,event)
    values(OLD.session_id,OLD.question_id,OLD.sub_key,OLD.answer,OLD.source,OLD.raw_transcript,OLD.presented_lead,OLD.presented_ask,'deleted');
    return OLD;
  end if;
  insert into answer_revisions(session_id,question_id,sub_key,answer,source,raw_transcript,presented_lead,presented_ask,event)
  values(NEW.session_id,NEW.question_id,NEW.sub_key,NEW.answer,NEW.source,NEW.raw_transcript,NEW.presented_lead,NEW.presented_ask,case when TG_OP = 'INSERT' then 'submitted' else 'revised' end);
  return NEW;
end $$;
create trigger imprint_answer_revision after insert or update or delete on answers for each row execute function imprint_record_answer_revision();
-- Keep review drafts separate from discovery evidence. Never infer approval.
create table discovery_review_drafts (
  session_id text primary key references sessions(id) on delete cascade,
  evidence_hash text not null,
  draft jsonb not null,
  updated_at timestamptz not null default now()
);

create table discovery_followup_history (
  id bigserial primary key,
  session_id text not null references sessions(id) on delete cascade,
  question_id int not null,
  prior_followups jsonb not null,
  recorded_at timestamptz not null default now()
);
