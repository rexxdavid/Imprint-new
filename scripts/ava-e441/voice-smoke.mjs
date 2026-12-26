// E448 single synthetic, owner-authorized probe. Append only the verified QA
// runtime, production adapter and fixed fixture before calling this function.
async function runSyntheticVoice(catalogueOnly = false, trial = false, compare = false, context = false) {
  const env = process.env;
  const start = Date.now();
  const utterance = 'Morrow Skin is a pre-launch skincare brand in Lagos.';
  const prompt = 'Who do you hope will reach for Morrow Skin first?';
  const digest = 'd342d2d8886e187bb7f60aafaed3d32d414cdaea8b46fc73f19624f0cd8f1583';
  const result = {
    check: 'E448', scope: 'One fixed synthetic Morrow Skin voice turn', status: 'blocked',
    route: 'OpenRouter', model: 'openai/gpt-realtime-2.1', requestedProvider: 'azure', voice: 'marin',
    transcriptionModel: 'microsoft/mai-transcribe-2.5', transcriptionExpectedProvider: 'Azure',
    meterReads: 0, keyGuardVerified: false, turnAttempts: 0, transfersAuthorized: 0,
    maxEstimatedUSD: 0.06, transcriptMatches: false, replyMatches: false,
    replyBytes: 0, peakPCM16: 0, firstAudioMs: null, playbackTested: false, microphoneTested: false,
    actualBillingVerified: false, adaptiveInterviewTested: false,
  };
  if (trial) result.scope = 'Six fixed speech samples and one Morrow turn';
  if (trial && compare) result.scope = 'Twelve fixed samples and one Morrow turn';
  if (catalogueOnly) result.scope = 'Transcription catalogues only';
  const terms = context ? ["Morrow Skin","Parcel Relay","Abeokuta","Abuja","Benin City","Calabar","Enugu","Ibadan","Ilorin","Jos","Kaduna","Kano","Lagos","Port Harcourt","Uyo","Warri"] : [];
  if (context) result.glossary = terms;
  let input, stage = 'qa_only', done = false;
  const timeout = setTimeout(() => finish('wall_clock_limit', true), 260000);
  function finish(reason, force = false) {
    if (done) return;
    done = true;
    clearTimeout(timeout);
    input?.fill(0);
    if (reason) result.reason = reason;
    else result.status = catalogueOnly ? 'catalogues_verified' : 'voice_turn_verified';
    if (trial) result.phraseStatus = result.sampleMatches === (compare?12:6) ? 'matched' : result.sampleAttempts === (compare?12:6) && result.samples?.length === result.sampleAttempts ? 'review_required' : 'incomplete';
    result.elapsedMs = Date.now() - start;
    process.exitCode = reason ? 2 : 0;
    process.stdout.write(JSON.stringify(result) + '\n', () => { if (force) process.exit(2); });
  }
  const abort = () => finish('runtime_error', true);
  process.once('uncaughtException', abort);
  process.once('unhandledRejection', abort);
  function requireSafe(ok) { if (!ok) throw new Error('blocked'); }
  function guard() {
    requireSafe(process.platform === 'linux' && process.getuid() > 0 && process.cwd() === '/app' &&
      process.argv.length === 2 && process.argv[1] === '-' && Number(process.versions.node.split('.')[0]) >= 22 &&
      env.NODE_ENV === 'production' && typeof WebSocket === 'function' && typeof fetch === 'function' &&
      !env.GITHUB_ACTIONS && !env.IMPRINT_ACCEPTANCE_SYNTHETIC && !env.NODE_OPTIONS && !env.NODE_PATH &&
      !env.NODE_DEBUG && !env.NODE_DEBUG_NATIVE && !env.NODE_EXTRA_CA_CERTS && !env.SSLKEYLOGFILE &&
      env.NODE_USE_ENV_PROXY !== '1' && env.NODE_TLS_REJECT_UNAUTHORIZED !== '0' &&
      /^[!-~]{24,256}$/.test(env.IMPRINT_OPENROUTER_API_KEY ?? '') &&
      (env.IMPRINT_REALTIME_LOCAL ?? '0') === '0' && approvedQaRuntime(env) &&
      approvedQaRuntime({ ...env, IMPRINT_AVA_QA: undefined }));
    for (const key of ['DATABASE_URL', 'DATABASE_URL_UNPOOLED']) {
      requireSafe(!env['IMPRINT_' + key] || env['IMPRINT_' + key] === env[key]);
    }
    requireSafe(MODEL === result.model && VOICE === 'marin' && TRANSCRIBE === result.transcriptionModel &&
      SPEECH_PROVIDER === 'azure' && STT_PROVIDER === 'Azure' && MAX_OUTPUT === 384 &&
      ROUTING.allow_fallbacks === false && ['only', 'order'].every(k =>
        ROUTING[k].length === 1 && ROUTING[k][0] === 'azure'));
  }
  const canonical = text => typeof text === 'string' && /^[a-zA-Z\s.,!?'’-]+$/.test(text)
    ? text.toLowerCase().replace(/[.,!?'’]/g, '').replace(/[-\s]+/g, ' ').trim() : '';
  const recognized = text => /^morrow ?skin is a pre ?launch skin ?care brand in lagos$/.test(canonical(text));
  try {
    guard();
    requireSafe(!context || (!catalogueOnly && (trial === compare)));
    stage = 'fixture_integrity';
    const blob = syntheticFixture().trim();
    requireSafe(process.getBuiltinModule('node:crypto').createHash('sha256').update(blob).digest('hex') === digest);
    const source = process.getBuiltinModule('node:zlib').inflateSync(Buffer.from(blob, 'base64'), { maxOutputLength: 43554 });
    requireSafe(source.length === 43554);
    input = Buffer.alloc(source.length * 4);
    const decode = x => Math.round(Math.sign(x) * 32767 * (256 ** (Math.abs(x) / 127) - 1) / 255);
    for (let i = 0; i < source.length; ++i) {
      const a = decode(source[i] - 128), b = decode((source[i + 1] ?? source[i]) - 128);
      input.writeInt16LE(a, i * 4);
      input.writeInt16LE(Math.round((a + b) / 2), i * 4 + 2);
    }
    result.fixtureVerified = true;
    result.inputBytes = input.length;
    stage = 'key_meter_unavailable';
    ++result.meterReads;
    const response = await fetch('https://openrouter.ai/api/v1/key', {
      method: 'GET', headers: { Authorization: 'Bearer ' + env.IMPRINT_OPENROUTER_API_KEY },
      signal: AbortSignal.timeout(8000), redirect: 'error', cache: 'no-store',
    });
    requireSafe(response.status === 200 && !response.redirected && response.body);
    const data = Buffer.alloc(16384);
    let used = 0;
    for await (const chunk of response.body) {
      requireSafe(used + chunk.length <= data.length);
      data.set(chunk, used);
      used += chunk.length;
    }
    const key = JSON.parse(data.toString('utf8', 0, used)).data;
    data.fill(0);
    stage = 'unsafe_key_limit';
    requireSafe(key && key.limit_reset === null && !key.disabled && !key.is_management_key && !key.is_provisioning_key &&
      !key.is_free_tier && [key.limit, key.usage, key.limit_remaining].every(Number.isFinite) &&
      key.limit > 0 && key.limit <= 5 && key.usage >= 0 && key.limit_remaining >= 1 &&
      key.usage + key.limit_remaining <= key.limit + 0.000001);
    result.keyGuardVerified = true;
    // STT does not support per-request provider selection. Re-check the
    // model catalogue before any transfer. Never treat a listing as access.
    stage = 'transcription_catalog_unavailable';
    const signal = AbortSignal.timeout(18000);
    const detail = await transcriptionRoute(env.IMPRINT_OPENROUTER_API_KEY,signal);
    result.modelLookup = detail;
    if (catalogueOnly) {
      result.transcriptionList = await transcriptionRoute(env.IMPRINT_OPENROUTER_API_KEY,signal,true);
      return finish(detail.verified && result.transcriptionList.verified ? null : 'transcription_catalog_mismatch');
    }
    stage = 'transcription_catalog_mismatch';
    requireSafe(detail.verified);
    if (trial) {
      result.transcriptionList = await transcriptionRoute(env.IMPRINT_OPENROUTER_API_KEY,signal,true);
      requireSafe(result.transcriptionList.verified);
      stage = 'sample_test_failed';
      await phrases448({guard,result,requireSafe,compare,terms});
      stage = 'budget_recheck';
      guard();
      ++result.meterReads;
      const again=await fetch('https://openrouter.ai/api/v1/key',{
        method:'GET', headers:{Authorization:'Bearer '+env.IMPRINT_OPENROUTER_API_KEY},
        signal:AbortSignal.timeout(8000),redirect:'error',cache:'no-store',
      });
      requireSafe(again.status===200 && again.body && !again.redirected);
      let n=0;
      for await (const bytes of again.body) {
        requireSafe(n+bytes.length<=data.length);
        data.set(bytes,n); n+=bytes.length;
      }
      const current=JSON.parse(data.toString('utf8',0,n)).data;
      data.fill(0);
      requireSafe(current.limit===key.limit && current.limit_reset===null && !current.is_free_tier &&
        !current.disabled && !current.is_management_key && !current.is_provisioning_key &&
        [current.usage,current.limit_remaining].every(Number.isFinite) &&
        current.usage>=key.usage && current.usage-key.usage<=result.maxSampleEstimateUSD && current.limit_remaining>=1 &&
        current.limit_remaining<=key.limit_remaining && current.usage+current.limit_remaining<=current.limit+.000001);
      result.budgetRechecked=true;
    }
    stage = 'native_turn_failed';
    const turnStart = Date.now();
    ++result.turnAttempts;
    const turn = await realtimeTurn({
      audio: input, recognitionTerms:terms, signal: AbortSignal.timeout(66000),
      beforeTransfer: async () => {
        guard();
        requireSafe(!done && result.keyGuardVerified && result.transfersAuthorized < 3 &&
          (result.transfersAuthorized < 2 || result.transcriptMatches));
        ++result.transfersAuthorized;
      },
      supervise: async transcript => {
        if (trial || context) result.heard = printable448(transcript,env.IMPRINT_OPENROUTER_API_KEY);
        if (result.transcriptMatches || !recognized(transcript)) {
          stage = 'fixture_transcript_mismatch';
          throw new Error('blocked');
        }
        result.transcriptMatches = true;
        result.canonicalAnswer = utterance;
        result.transcriptMs = Date.now() - turnStart;
        return prompt;
      },
      onIssue: issue => { result.issue = issue; },
      onAudio: chunk => {
        const pcm = Buffer.from(chunk, 'base64');
        result.firstAudioMs ??= Date.now() - turnStart;
        result.replyBytes += pcm.length;
        for (let i = 0; i < pcm.length; i += 2) result.peakPCM16 = Math.max(result.peakPCM16, Math.abs(pcm.readInt16LE(i)));
        pcm.fill(0);
      },
    });
    const u = turn.usage;
    stage = 'invalid_receipt';
    requireSafe(result.transfersAuthorized === 3 && result.transcriptMatches && recognized(turn.transcript) &&
      u.provider === 'openrouter' && u.transport === 'realtime-alpha' && u.model === result.model &&
      u.voice === 'marin' && u.requestedProvider === 'azure' && [null, 'Azure'].includes(u.upstreamProvider) &&
      u.transcriptionModel === result.transcriptionModel && u.transcriptionExpectedProvider === 'Azure' &&
      [null, 'Azure'].includes(u.transcriptionProvider) && u.inputTokens > 0 && u.outputTokens > 0 &&
      u.transcriptionSeconds > 0 && u.estimatedUsd > 0 && u.estimatedUsd <= result.maxEstimatedUSD);
    result.upstreamProvider = u.upstreamProvider;
    result.transcriptionProvider = u.transcriptionProvider;
    result.usage = {};
    for (const name of ['inputTokens', 'outputTokens', 'inputAudio', 'outputAudio', 'inputText', 'outputText',
      'cachedTokens', 'transcriptionSeconds', 'transcriptionTokens', 'transcriptionInputTokens',
      'transcriptionOutputTokens', 'transcriptionCostUsd', 'transcriptionEstimatedUsd', 'realtimeCostUsd',
      'estimatedUsd', 'latencyMs', 'sessionReadyMs', 'transcriptMs', 'firstAudioMs']) {
      requireSafe(u[name] == null || (Number.isFinite(u[name]) && u[name] >= 0 && u[name] <= 10000000));
      result.usage[name] = u[name] ?? null;
    }
    stage = 'silent_or_short_reply';
    requireSafe(result.replyBytes >= 12000 && result.peakPCM16 > 64);
    stage = 'speech_drift';
    requireSafe(u.matchedScript && canonical(turn.reply) === canonical(prompt));
    result.replyMatches = true;
    result.canonicalQuestion = prompt;
    finish();
  } catch (error) {
    const known = ['realtime_connection', 'realtime_timeout', 'realtime_aborted', 'realtime_transcription',
      'realtime_transcription_catalog', 'realtime_disconnected', 'realtime_provider_error', 'invalid_realtime_event', 'realtime_unavailable'];
    finish(['sample_test_failed','native_turn_failed'].includes(stage) && (known.includes(error?.message) || /^realtime_transcription_http_[45][0-9]{2}(?:_(?:privacy|workspace|region|route|model|unknown))?$/.test(error?.message)) ? error.message : stage);
  }
}
