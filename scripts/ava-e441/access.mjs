// Stdin-only E439 QA preflight. One key meter read, one model lookup and at most one ephemeral
// OpenRouter connection. No conversation events, media, inference or retries.
// https://openrouter.ai/docs/guides/overview/multimodal/realtime
const env = process.env;
const model = 'openai/gpt-realtime-2.1';
const route = { only: ['azure'], order: ['azure'], allow_fallbacks: false };
const endpoint = 'wss://openrouter.ai/api/alpha/realtime?model=' + model +
  '&provider=' + encodeURIComponent(JSON.stringify(route));
const pcm = { type: 'audio/pcm', rate: 24000 };
const update = JSON.stringify({ type: 'session.update', session: {
  type: 'realtime', output_modalities: ['audio'], max_output_tokens: 384,
  audio: {
    input: { format: pcm, turn_detection: null, transcription: null },
    output: { format: pcm, voice: 'marin' },
  },
} });
const catalogueOnly = process.argv.length === 3 && process.argv[2] === '--catalog-only';
const receipt = {
  check: 'E447 OpenRouter QA voice access', scope: catalogueOnly ? 'Catalog only' : 'Session configuration only',
  model, voice: 'marin', route: 'Azure only', status: 'blocked',
  catalogHttp: null, listed: null, openaiListed: null, upgradeHttp: null, opened: false,
  transportCode: null, node: process.versions.node, undici: process.versions.undici ?? null,
  keyReads: 0, keyGuardVerified: false, connections: 0, sessionCreated: false,
  updates: 0, settingsVerified: false, cleanClose: false,
  contentSent: false, transcriptionTested: false, playbackTested: false,
  accountBalanceVerified: false, actualCostVerified: false,
};
const started = Date.now();
let finished = false, socket;
const timer = setTimeout(() => finish('wall_clock_limit'), 36000);
function finish(reason) {
  if (finished) return;
  finished = true;
  clearTimeout(timer);
  try { if (socket && socket.readyState < 2) socket.close(); } catch {}
  if (reason) receipt.reason = reason;
  else receipt.status = catalogueOnly ? 'catalog_verified' : 'session_verified';
  receipt.elapsedMs = Date.now() - started;
  // Emit only allowlisted fields. Never log provider payloads, errors, IDs or credentials.
  process.stdout.write(JSON.stringify(receipt) + '\n', () => process.exit(reason ? 2 : 0));
}
process.once('uncaughtException', () => finish('runtime_error'));
process.once('unhandledRejection', () => finish('runtime_error'));

function qaOnly() {
  if (process.platform !== 'linux' || !(process.getuid() > 0) || process.cwd() !== '/app' ||
      (!catalogueOnly && process.argv.length !== 2) || process.argv[1] !== '-' || Number(process.versions.node.split('.')[0]) < 22 ||
      typeof WebSocket !== 'function' || typeof fetch !== 'function' ||
      env.NODE_ENV !== 'production' || env.GITHUB_ACTIONS || env.IMPRINT_ACCEPTANCE_SYNTHETIC ||
      env.NODE_OPTIONS || env.NODE_PATH || env.NODE_USE_ENV_PROXY === '1' || env.NODE_TLS_REJECT_UNAUTHORIZED === '0' ||
      env.NODE_DEBUG || env.NODE_DEBUG_NATIVE || env.SSLKEYLOGFILE || env.NODE_EXTRA_CA_CERTS ||
      (env.IMPRINT_AVA_QA !== undefined && env.IMPRINT_AVA_QA !== '1')) return false;
  if (!['IMPRINT_REQUIRE_DATABASE', 'IMPRINT_ENABLE_FOLLOWUP', 'IMPRINT_ENABLE_CLIENT_AI',
        'IMPRINT_REALTIME_SEMANTIC', 'IMPRINT_SEMANTIC_PROVIDER_CLEARED'].every(k => env[k] === '1') ||
      (env.IMPRINT_REALTIME_LOCAL ?? '0') !== '0' || env.IMPRINT_OPENROUTER_MODELS !== 'openai/gpt-6.2-sol' ||
      env.IMPRINT_OPENROUTER_RETENTION !== 'approved_safety_retention' ||
      !/^[!-~]{24,256}$/.test(env.IMPRINT_OPENROUTER_API_KEY ?? '')) return false;
  return ['DATABASE_URL', 'DATABASE_URL_UNPOOLED'].every(name => {
    const value = env[name], alias = env['IMPRINT_' + name];
    if (!value || (alias && alias !== value) || !URL.canParse(value)) return false;
    const url = new URL(value);
    return /^postgres(ql)?:$/.test(url.protocol) && url.hostname === 'imprint-qa-db' &&
      url.pathname === '/imprint_qa' && (!url.port || url.port === '5432') && !url.search && !url.hash;
  });
}

async function meter(headers) {
  ++receipt.keyReads;
  const res = await fetch('https://openrouter.ai/api/v1/key', {
    method: 'GET', headers, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(8000),
  });
  if (res.status !== 200 || res.redirected || !res.body) return 'key_meter_unavailable';
  const reader = res.body.getReader();
  const bytes = new Uint8Array(16384);
  let used = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    if (used + part.value.length > bytes.length) {
      void reader.cancel().catch(() => {});
      return 'key_meter_invalid';
    }
    bytes.set(part.value, used);
    used += part.value.length;
  }
  const key = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, used))).data;
  if (!key || key.limit_reset !== null || key.disabled || key.is_management_key || key.is_provisioning_key ||
      ![key.limit, key.limit_remaining, key.usage].every(Number.isFinite) ||
      key.limit <= 0 || key.limit > 5 || key.usage < 0 || key.usage > key.limit ||
      key.limit_remaining < 0 || key.limit_remaining > key.limit ||
      key.usage + key.limit_remaining > key.limit + 0.000001) return 'unsafe_key_limit';
  // A $0.50 hold ordinarily needs about $1 in available account credit.
  // Key headroom is a separate constraint. OpenRouter checks the actual hold.
  if (key.limit_remaining < 1 || key.is_free_tier === true) return 'insufficient_key_headroom';
  receipt.keyGuardVerified = true;
}

function capKind(value) {
  if (value === undefined) return 'absent';
  if (value === null || value === 'inf') return 'unbounded';
  if (Number.isInteger(value) && value >= 0 && value <= 65536) return value;
  if (value === '384') return '384';
  return 'other';
}
function capVerified(session) {
  const caps = [session.max_output_tokens, session.max_response_output_tokens].filter(v => v !== undefined);
  return caps.length > 0 && caps.every(v => v === 384 || v === '384');
}
function checkAudio(session) {
  const input = session.audio?.input, output = session.audio?.output;
  return session.type === 'realtime' && capVerified(session) &&
    session.output_modalities?.length === 1 && session.output_modalities[0] === 'audio' &&
    [input, output].every(side => side?.format?.type === pcm.type && side.format.rate === pcm.rate) &&
    input.turn_detection === null && input.transcription == null && output.voice === 'marin';
}

// A successful key check cannot establish whether this key may use Realtime.
// Do not leak a catalog, error message, link, provider payload or raw headers.
async function discover(headers) {
  const response = await fetch('https://openrouter.ai/api/alpha/realtime/models/' + model, {
    method: 'GET', headers, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(8000),
  });
  receipt.catalogHttp = response.status;
  if (!response.body || response.redirected) return 'catalog_unavailable';
  const bytes = new Uint8Array(65536);
  let used = 0;
  for await (const part of response.body) {
    if (used + part.length > bytes.length) return 'catalog_oversize';
    bytes.set(part, used);
    used += part.length;
  }
  if (response.status !== 200) {
    // Only fixed diagnostic labels, never a verbatim server response.
    const body = new TextDecoder().decode(bytes.subarray(0,used));
    if (response.status === 403) {
      if (/required.preset|preset.required/i.test(body)) return 'catalog_preset_required';
      if (/region|residency/i.test(body)) return 'catalog_region_restriction';
      if (/guardrail|moderation|workspace policy/i.test(body)) return 'catalog_policy_restriction';
      if (/not enabled|no access|early access|not have access|not available to|preview access|not yet allowed|allowlist|waitlist/i.test(body)) return 'catalog_access_restricted';
    }
    return 'catalog_http_' + response.status;
  }
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(0, used)));
  const candidates = Array.isArray(json.data) ? json.data : [json.data ?? json];
  const exact = candidates.find(item => item?.id === model);
  receipt.listed = Boolean(exact);
  if (!exact) return 'catalog_model_missing';
  if (!Array.isArray(exact.endpoints) || !exact.endpoints.every(e => typeof e?.provider_slug === 'string'))
    return 'catalog_routes_unknown';
  const slugs = exact.endpoints.map(e => e.provider_slug.toLowerCase());
  receipt.endpointCount = slugs.length;
  receipt.openaiListed = slugs.includes('openai');
  receipt.openaiVariant = slugs.some(s => s.startsWith('openai/'));
  receipt.azureListed = slugs.includes('azure');
  if (!slugs.length) return 'catalog_no_routes';
  if (!receipt.azureListed) return 'catalog_azure_unavailable';
}

// Listen only in this short-lived probe after the two HTTP reads have ended.
// Node's WebSocket error event normally hides the HTTP upgrade status.
function watchUpgrade() {
  const diagnostics = process.getBuiltinModule('node:diagnostics_channel');
  diagnostics.subscribe('undici:request:headers', ({ response }) => {
    const n = response?.statusCode;
    if (Number.isInteger(n) && n >= 100 && n <= 599) receipt.upgradeHttp = n;
  });
  diagnostics.subscribe('undici:request:error', ({ error }) => {
    const code = error?.code ?? error?.cause?.code;
    if (['ENOTFOUND','EAI_AGAIN','ECONNREFUSED','ECONNRESET','ETIMEDOUT','EHOSTUNREACH',
      'UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET','CERT_HAS_EXPIRED','ERR_TLS_CERT_ALTNAME_INVALID',
      'UNABLE_TO_VERIFY_LEAF_SIGNATURE'].includes(code)) receipt.transportCode = code;
  });
}

function connect(headers) {
  watchUpgrade();
  ++receipt.connections;
  try { socket = new WebSocket(endpoint, { headers }); }
  catch { return finish('socket_constructor'); }
  let seen = 0, firstModel;
  const expiry = setTimeout(() => finish('socket_timeout'), 16000);
  socket.onopen = () => { receipt.opened = true; };
  socket.onerror = () => finish(receipt.upgradeHttp && receipt.upgradeHttp !== 101 ?
    'upgrade_http_' + receipt.upgradeHttp : receipt.opened ? 'socket_after_open' : 'socket_unavailable');
  socket.onclose = event => {
    clearTimeout(expiry);
    if (finished) return;
    receipt.cleanClose = event.code === 1000 && event.wasClean === true;
    finish(receipt.settingsVerified && receipt.cleanClose ? null : 'socket_closed_unverified');
  };
  socket.onmessage = event => {
    if (finished || receipt.settingsVerified) return;
    try {
      if (++seen > 8 || typeof event.data !== 'string' || event.data.length > 65536)
        return finish('invalid_session_event');
      const frame = JSON.parse(event.data);
      if (frame.type === 'openrouter.keepalive' || frame.type === 'rate_limits.updated') return;
      if (frame.type === 'error') {
        const known = ['unsupported_option', 'unpriced_option', 'unknown_parameter', 'budget_exhausted', 'invalid_session'];
        return finish(known.includes(frame.error?.code) ? frame.error.code : 'configuration_rejected');
      }
      const session = frame.session;
      // Classify a noncanonical session without printing private deployment
      // identifiers, untrusted event text, provider errors or account data.
      receipt.phase = ['session.created','session.updated','conversation.created','openrouter.session.created',
        'session.started','session.welcome','openrouter.metadata','session.ready','session.configured'].includes(frame.type)
        ? frame.type : 'other';
      const label = session?.model;
      receipt.modelEcho = label == null ? 'missing' : typeof label !== 'string' ? 'invalid' :
        /^(?:(?:azure|openai)\/)?gpt-(?:realtime|live)(?:[-.](?:mini|preview|audio|realtime|latest|[0-9]{1,4})){0,8}$/i.test(label)
        ? label.toLowerCase() : /gpt[-_.]?realtime[-_.]?2[._-]1(?![0-9])/i.test(label) ? 'deployment_contains_2_1' : 'unrecognized';
      receipt.modelAtRoot = frame.model === model || frame.model === 'gpt-realtime-2.1';
      receipt.realtimeSession = session?.type === 'realtime';
      if (![frame.provider, frame.provider_slug, session?.provider, session?.provider_slug].every(value => value == null || value === 'Azure' || value === 'azure'))
        return finish('provider_mismatch');
      // A relay may send informational control frames before session.created.
      // They are never authorization. Wait for the exact session handshake.
      if (!receipt.sessionCreated && frame.type !== 'session.created' && frame.type !== 'session.updated' &&
          !session && !frame.model && !frame.response && !frame.error && !frame.delta &&
          !frame.item && typeof frame.type === 'string' && !/error|fail|audio|response|close/i.test(frame.type)) {
        receipt.introFrames = (receipt.introFrames ?? 0) + 1;
        if (receipt.introFrames > 3) return finish('unexpected_session_event');
        return;
      }
      if (typeof session?.model !== 'string' ||
          !/^(?:openai\/)?gpt-realtime-2\.1(?:-\d{4}-\d{2}-\d{2})?$/.test(session.model))
        return finish('model_mismatch');
      if (!receipt.sessionCreated && frame.type === 'session.created') {
        firstModel = session.model;
        receipt.sessionCreated = true;
        ++receipt.updates;
        socket.send(update);
        return;
      }
      if (!receipt.sessionCreated || frame.type !== 'session.updated') return finish('unexpected_session_event');
      if (session.model !== firstModel) return finish('model_mismatch');
      receipt.cap = capKind(session.max_output_tokens);
      receipt.alternateCap = capKind(session.max_response_output_tokens);
      if (!checkAudio(session)) {
        receipt.formatMatches = [session.audio?.input,session.audio?.output].every(side =>
          side?.format?.type === pcm.type && side?.format?.rate === pcm.rate);
        receipt.marin = session.audio?.output?.voice === 'marin';
        receipt.outputCap = capVerified(session);
        receipt.noTranscription = session.audio?.input?.transcription == null;
        receipt.manualTurns = session.audio?.input?.turn_detection === null;
        receipt.audioOnly = session.output_modalities?.length === 1 && session.output_modalities[0] === 'audio';
        return finish('configuration_mismatch');
      }
      receipt.settingsVerified = true;
      socket.close(1000);
    } catch { finish('invalid_session_event'); }
  };
}

if (!qaOnly()) finish('qa_only');
else {
  const headers = { Authorization: 'Bearer ' + env.IMPRINT_OPENROUTER_API_KEY };
  const blocked = await meter(headers).catch(() => 'key_meter_unavailable');
  if (blocked) finish(blocked);
  else if (!finished) {
    const error = await discover(headers).catch(() => 'catalog_unavailable');
    if (error) finish(error);
    else if (catalogueOnly) finish();
    else if (!finished) connect(headers);
  }
}
