-- E411 Core memory. No live read/write path is enabled by this migration alone.
-- Append-only provenance records. The application must authorize brand access.
create table if not exists imprint_core_memory (
  id text primary key,
  brand_id text,
  scope text not null check (scope in ('brand','global-method')),
  kind text not null check (kind in ('brief','identity','asset','feedback','research','method')),
  revision text not null,
  status text not null check (status in ('draft','proposed','approved','rejected')),
  source_id text not null,
  source_sha256 text not null check (source_sha256 ~ '^[0-9a-f]{64}$'),
  approval_evidence_id text,
  supersedes text,
  body text not null,
  created_at timestamptz not null default now(),
  constraint imprint_core_memory_tenant_scope_check check (
    (scope = 'brand' and brand_id is not null and length(brand_id) > 0) or
    (scope = 'global-method' and brand_id is null and kind = 'method')
  ),
  constraint imprint_core_memory_approval_check check (
    status <> 'approved' or (approval_evidence_id is not null and length(approval_evidence_id) > 0)
  )
);
create index if not exists imprint_core_memory_brand_idx
  on imprint_core_memory (brand_id, created_at);
-- Database role must not be given UPDATE or DELETE permissions on this table
-- in production; app layer exposes INSERT and SELECT only.
