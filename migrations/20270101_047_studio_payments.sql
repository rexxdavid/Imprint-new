-- Entitlement records, not a payment processor. Only a trusted admin verifies
-- an existing receipt. No client flag, generation credit or allowance is payment.
create table if not exists imprint_studio_payments (
  session_id text primary key references sessions(id) on delete cascade,
  status text not null check (status='confirmed'),
  reference text not null unique,
  confirmed_at timestamptz not null default now(),
  confirmed_by text not null
);
create table if not exists imprint_studio_payment_audit (
  id bigint generated always as identity primary key,
  session_id text not null references sessions(id) on delete cascade,
  actor text not null,
  changed_at timestamptz not null default now(),
  event text not null check (event='payment_confirmed'),
  reference text not null
);
create index if not exists imprint_studio_payment_audit_session
  on imprint_studio_payment_audit(session_id,changed_at);
