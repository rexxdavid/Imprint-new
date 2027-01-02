alter table links add column if not exists repeat_of_session_id text references sessions(id) on delete set null;
create index if not exists links_repeat_of_session_idx on links(repeat_of_session_id);
