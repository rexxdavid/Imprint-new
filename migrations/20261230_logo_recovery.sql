-- Only short-lived sealed replies, no project, prompt or billing fields.
create table if not exists imprint_logo_redraw_replies (
  hold_key text primary key,
  binding text not null,
  sealed text,
  expires_at timestamptz not null default (now() + interval '2 hours')
);
create index if not exists imprint_redraw_expiry on imprint_logo_redraw_replies(expires_at);
