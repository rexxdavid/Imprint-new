create table if not exists imprint_usage_events (
  id text primary key,
  session_id text references sessions(id) on delete cascade,
  run_id text not null,
  brand_name text not null default '',
  engine text not null check(engine in ('ava','naming','logo','core','studio','foundation')),
  step text not null,
  provider text not null,
  model text not null,
  status text not null check(status in ('running','succeeded','failed','held')),
  started_at timestamptz not null,
  ended_at timestamptz,
  duration_ms bigint not null default 0 check(duration_ms>=0),
  attempt integer not null default 1 check(attempt>0),
  units jsonb not null default '{}',
  image_size text not null default '',
  usage_known boolean not null default false,
  error_code text
);
create index if not exists imprint_usage_session_date on imprint_usage_events(session_id,started_at);
create index if not exists imprint_usage_engine_date on imprint_usage_events(engine,started_at);
create table if not exists imprint_usage_prices (
  provider text not null, model text not null, unit text not null, variant text not null default '',
  per numeric not null check(per>0), usd numeric not null check(usd>=0),
  updated_at timestamptz not null default now(), updated_by text not null,
  primary key(provider,model,unit,variant),
  check(unit in ('inputTokens','outputTokens','cachedInputTokens','inputAudioTokens','outputAudioTokens','inputImageTokens','outputImageTokens','cachedAudioTokens','cachedImageTokens','images','searchCredits','audioSeconds'))
);
create table if not exists imprint_usage_price_audit (
  id bigserial primary key, actor text not null, changed_at timestamptz not null default now(),
  before_rule jsonb, after_rule jsonb not null
);

-- Standard text rates verified 2027-01-01 against official model pages:
-- https://developers.openai.com/api/docs/models/gpt-4.1
-- https://developers.openai.com/api/docs/models/gpt-5.4
-- https://openrouter.ai/openai/gpt-4.1
-- https://openrouter.ai/openai/gpt-5.4
-- Editable estimates, not invoices. Unconfigured units remain explicitly
-- unpriced. Account-specific Firecrawl prices are set by the admin.
insert into imprint_usage_prices(provider,model,unit,variant,per,usd,updated_by) values
('openai','gpt-4.1','inputTokens','',1000000,2,'reviewed-default'),
('openai','gpt-4.1','outputTokens','',1000000,8,'reviewed-default'),
('openai','gpt-4.1','cachedInputTokens','',1000000,0.5,'reviewed-default'),
('openai','gpt-5.4','inputTokens','',1000000,2.5,'reviewed-default'),
('openai','gpt-5.4','outputTokens','',1000000,15,'reviewed-default'),
('openai','gpt-5.4','cachedInputTokens','',1000000,0.25,'reviewed-default'),
('openrouter','openai/gpt-4.1','inputTokens','',1000000,2,'reviewed-default'),
('openrouter','openai/gpt-4.1','outputTokens','',1000000,8,'reviewed-default'),
('openrouter','openai/gpt-4.1','cachedInputTokens','',1000000,0.5,'reviewed-default'),
('openrouter','openai/gpt-5.4','inputTokens','',1000000,2.5,'reviewed-default'),
('openrouter','openai/gpt-5.4','outputTokens','',1000000,15,'reviewed-default'),
('openrouter','openai/gpt-5.4','cachedInputTokens','',1000000,0.25,'reviewed-default') on conflict do nothing;

-- Official OpenAI model pages, same review date. Token modalities are separate.
-- /api/docs/models/gpt-realtime, /gpt-4o-transcribe, /gpt-4o-mini-tts,
-- /gpt-image-2.6-flare. Unknown OpenRouter media rates require admin configuration.
insert into imprint_usage_prices(provider,model,unit,variant,per,usd,updated_by) values
('openai','gpt-realtime','inputTokens','',1000000,4,'reviewed-default'),
('openai','gpt-realtime','outputTokens','',1000000,16,'reviewed-default'),
('openai','gpt-realtime','cachedInputTokens','',1000000,0.4,'reviewed-default'),
('openai','gpt-realtime','inputAudioTokens','',1000000,32,'reviewed-default'),
('openai','gpt-realtime','outputAudioTokens','',1000000,64,'reviewed-default'),
('openai','gpt-realtime','cachedAudioTokens','',1000000,0.4,'reviewed-default'),
('openai','gpt-realtime','inputImageTokens','',1000000,5,'reviewed-default'),
('openai','gpt-realtime','cachedImageTokens','',1000000,0.5,'reviewed-default'),
('openai','gpt-4o-transcribe','inputTokens','',1000000,2.5,'reviewed-default'),
('openai','gpt-4o-transcribe','inputAudioTokens','',1000000,6,'reviewed-default'),
('openai','gpt-4o-transcribe','outputTokens','',1000000,10,'reviewed-default'),
('openai','gpt-4o-mini-tts','inputTokens','',1000000,0.6,'reviewed-default'),
('openai','gpt-4o-mini-tts','outputAudioTokens','',1000000,12,'reviewed-default'),
('openai','gpt-image-2.6-flare','inputTokens','',1000000,5,'reviewed-default'),
('openai','gpt-image-2.6-flare','cachedInputTokens','',1000000,1.25,'reviewed-default'),
('openai','gpt-image-2.6-flare','inputImageTokens','',1000000,8,'reviewed-default'),
('openai','gpt-image-2.6-flare','cachedImageTokens','',1000000,2,'reviewed-default'),
('openai','gpt-image-2.6-flare','outputImageTokens','',1000000,30,'reviewed-default') on conflict do nothing;
