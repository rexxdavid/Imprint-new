// E449. Called only by the pinned QA launcher, or by the offline transport tests.
// Actual server-side supervisor with private in-memory state, no API, DB or audio.
// No respondent, link, deployment input, business or profile is read from the host.
async function runStrategy(two = false, catalogueOnly = false) {
  const env = process.env;
  const model = 'openai/gpt-6.2-sol';
  const base = 'https://openrouter.ai/api/v1/';
  const key = env.IMPRINT_OPENROUTER_API_KEY;
  const start = Date.now();
  const limits = { maxUSD: 0.65, reservationUSD: 0.10, maxCalls: two ? 36 : 18, maxPerCase: 18 };
  const report = {
    suite:'E449', startedAt:new Date().toISOString(), status:'blocked',
    scope:'QA in-memory supervisor with fixed fictional answers only. No application session, database, audio or browser.',
    model, requestedProvider:'OpenAI', limits, meterReads:0, staleReads:0, attempts:0, verified:0,
    reportedUSD:0, inputTokens:0, outputTokens:0, cases:[], failures:[], approval:null,
  };
  let previous, baseline, active, gate, candidate, emitted = false;
  class Halt extends Error {}
  function requireThat(ok, code) { if (!ok) throw new Halt(code); }
  const same = process.getBuiltinModule('node:util').isDeepStrictEqual;
  const clock = AbortSignal.timeout(two ? 900000 : 460000);
  function guard() {
    requireThat(process.platform==='linux' && process.getuid()>0 && process.cwd()==='/app' &&
      process.argv.length===2 && process.argv[1]==='-' && Number(process.versions.node.split('.')[0])>=22 &&
      env.NODE_ENV==='production' && !env.GITHUB_ACTIONS && !env.IMPRINT_ACCEPTANCE_SYNTHETIC &&
      !env.NODE_OPTIONS && !env.NODE_PATH && !env.NODE_DEBUG && !env.NODE_DEBUG_NATIVE &&
      !env.NODE_EXTRA_CA_CERTS && !env.SSLKEYLOGFILE && env.NODE_USE_ENV_PROXY!=='1' &&
      env.NODE_TLS_REJECT_UNAUTHORIZED!=='0' && /^[!-~]{24,256}$/.test(key??'') &&
      key===env.IMPRINT_OPENROUTER_API_KEY && (env.IMPRINT_REALTIME_LOCAL??'0')==='0' &&
      approvedQaRuntime(env) && approvedQaRuntime({...env,IMPRINT_AVA_QA:undefined}) &&
      env.IMPRINT_OPENROUTER_MODELS===model &&
      ['DATABASE_URL','DATABASE_URL_UNPOOLED'].every(k=>!env['IMPRINT_'+k]||env['IMPRINT_'+k]===env[k]),'qa_only');
    requireThat(!clock.aborted,'wall_clock_limit');
  }
  function seal(reason) {
    if (emitted) return;
    emitted = true;
    if (reason) { report.reason=reason; report.status='blocked'; }
    report.elapsedMs=Date.now()-start;
    let line=JSON.stringify(report);
    if ([key, env.IMPRINT_ADMIN_KEY,env.DATABASE_URL,env.DATABASE_URL_UNPOOLED]
        .some(s=>s && line.includes(s)) || /sk-(?:or-v1|proj)-[A-Za-z0-9_-]+|Bearer [\w.-]{12,}/i.test(line)) {
      line=JSON.stringify({suite:'E449',status:'blocked',reason:'receipt_redacted'});
      reason='receipt_redacted';
    }
    process.exitCode=reason?2:report.failures.length?1:0;
    process.stdout.write(line+'\n');
  }
  async function read(response,max) {
    requireThat(response.body && !response.redirected,'invalid_transport');
    const data=Buffer.alloc(max);
    let n=0;
    try {
      for await(const bytes of response.body) {
        requireThat(n+bytes.length<=max,'oversized_response');
        data.set(bytes,n); n+=bytes.length;
      }
      return JSON.parse(data.toString('utf8',0,n));
    } finally { data.fill(0); }
  }
  async function get(path,max) {
    guard();
    const response=await fetch(base+path,{
      method:'GET', headers:{Authorization:'Bearer '+key},cache:'no-store',redirect:'error',
      signal:AbortSignal.any([clock,AbortSignal.timeout(12000)])
    });
    requireThat(response.status===200,path==='key'?'key_meter_unavailable':'catalogue_unavailable');
    return (await read(response,max)).data;
  }
  async function meter(final=false,rechecks=0) {
    requireThat(++report.meterReads<=limits.maxCalls+8,'meter_limit');
    const k=await get('key',16384);
    requireThat(k && k.limit_reset===null && !k.disabled && !k.is_management_key &&
      !k.is_provisioning_key && !k.is_free_tier &&
      [k.limit,k.limit_remaining,k.usage].every(Number.isFinite) && k.limit>0 && k.limit<=5 &&
      k.limit_remaining>=0 && k.usage>=0 && k.usage+k.limit_remaining<=k.limit+0.000001 &&
      (!previous || k.limit===previous.limit), 'unsafe_or_changed_meter');
    // A delayed key snapshot never authorizes a request. Pause paid work,
    // re-read only the meter and require its previous high-water mark. No
    // retries of chat completions. Six spare reads across the entire run.
    if (previous && (k.usage<previous.usage || k.limit_remaining>previous.limit_remaining)) {
      requireThat(rechecks<2 && report.staleReads<6,'meter_regression');
      report.staleReads++;
      await new Promise(resolve=>setTimeout(resolve,1200*(rechecks+1)));
      return meter(final,rechecks+1);
    }
    previous=k; baseline??=k;
    const delta=Number((k.usage-baseline.usage).toFixed(9));
    report.sharedKeyIncreaseUSD=delta;
    requireThat((final || Math.min(k.limit_remaining,baseline.limit_remaining-report.reportedUSD)>=.25) &&
      Math.max(delta,report.reportedUSD)+(final?0:limits.reservationUSD)<=limits.maxUSD+1e-9,'budget_limit');
    if (final) requireThat(delta>0,'shared_key_usage_unconfirmed');
  }
  // Verify the exact production request before dispatch and record evidence of
  // the upstream host independently from the supervisor's gateway receipt.
  async function checkedFetch(url,init) {
    guard();
    const req=JSON.parse(init.body), p=req.provider;
    requireThat(gate && !gate.sent && active && url===base+'chat/completions' && init.method==='POST' &&
      init.redirect==='error' && init.headers.authorization==='Bearer '+key &&
      req.model===model && same(p.only,['OpenAI']) && p.allow_fallbacks===false &&
      p.data_collection==='deny' && p.zdr===false &&
      p.max_price.prompt===2 && p.max_price.completion===10 && p.max_price.request===0 &&
      req.max_tokens===2100 && req.messages.length===2 && !init.body.includes(key) &&
      report.attempts<limits.maxCalls && active.receipts.length<limits.maxPerCase,'unsafe_dispatch');
    Object.assign(gate,{sent:true,startedAt:new Date().toISOString()});
    report.attempts++; active.receipts.push(gate);
    const response=await fetch(url,init);
    gate.http=response.status;
    requireThat(response.ok,'provider_http_'+response.status);
    const payload=await read(response,131072);
    requireThat(payload?.provider==='OpenAI' && payload.model===model &&
      (payload.provider_slug==null || payload.provider_slug==='openai'),'unverified_upstream');
    gate.upstream=payload.provider;
    const u=payload.usage;
    requireThat(Number.isSafeInteger(u?.prompt_tokens) && u.prompt_tokens>0 &&
      Number.isSafeInteger(u.completion_tokens) && u.completion_tokens>0 && u.completion_tokens<=2100 &&
      Number.isFinite(u.cost) && u.cost>0 && u.cost<=limits.reservationUSD,'unverified_charge');
    gate.costUSD=u.cost; gate.inputTokens=u.prompt_tokens; gate.outputTokens=u.completion_tokens;
    report.reportedUSD=Number((report.reportedUSD+u.cost).toFixed(12));
    report.inputTokens+=u.prompt_tokens; report.outputTokens+=u.completion_tokens;
    requireThat(report.reportedUSD<=limits.maxUSD,'budget_limit');
    report.verified++;
    // Hold only counts and recognized framework keys for diagnosing rejection.
    // Never expose arbitrary provider strings or rejected evidence in the report.
    try {
      const data=JSON.parse(payload.choices[0].message.content);
      const keys=new Set(active.coverage.map(r=>r.field));
      const fields=items=>Array.isArray(items)
        ? {count:items.length,fields:[...new Set(items.map(v=>v?.field).filter(f=>keys.has(f)))]}
        : null;
      candidate={updates:fields(data?.updates),questions:fields(data?.questions),
        strategies:Array.isArray(data?.strategy)?data.strategy.length:null};
    } catch { candidate=null; }
    return {ok:true,json:async()=>payload};
  }
  const { initialMemory, supervise }=makeSupervisor(async(...args)=>{
    try { return await checkedFetch(...args); }
    catch(error) {
      if (gate) gate.failure=error instanceof Halt ? error.message : 'provider_unavailable';
      throw error;
    }
  });
  // The short consultation can finish before the long regression script reaches
  // its late challenges. Use earlier natural openings, preserving the exact
  // independent answers and evaluation rules from the shared respondent bank.
  function challenge(bank,memory) {
    const {turns,focus,question}=memory;
    const said=text=>turns.some(t=>t.answer===text);
    const ordinary=respond(bank,memory);
    if (!turns.length || ordinary===correction || ordinary===conflict) return ordinary;
    if (turns.at(-1).answer===conflict && (focus==='brand' ||
        /\b(?:current|clarify|operating|open|launched|sold|trade|trading|sales|shops?|stores?)\b/i.test(question)))
      return correction;
    // Let a genuine clarification elicit its second, detailed response.
    if (turns.some(t=>t.focus===focus && ![conflict,correction].includes(t.answer))) return ordinary;
    if ([morrow.audience[0],relay.need[0],bank.difference[0]].includes(ordinary)) return ordinary;
    if (bank===relay && focus==='price') return ordinary; // Preserve the explicit monthly naira charge.
    const boundary=['founder','roots','price','competitors'].includes(focus);
    if (!said(refusal) && boundary) return refusal;
    if (bank===morrow && !said(conflict) &&
        (['channels','launch','vision','reach','brand'].includes(focus) || turns.length>=6)) return conflict;
    if (!said(refusal) && turns.length>=5) return refusal;
    return ordinary;
  }
  async function interview(id,bank) {
    const row=active={id,completed:false,turns:[],coverage:[],dna:null,receipts:[],assertions:[]};
    report.cases.push(row);
    let memory=initialMemory();
    row.coverage=memory.coverage;
    const begun=Date.now();
    while(!memory.done) {
      requireThat(memory.turns.length<18 && row.receipts.length<18 && report.attempts<limits.maxCalls,'call_limit');
      await meter();
      const elapsed=Date.now()-begun;
      const finish=elapsed>=420000 || (memory.turns.length>=16 && !memory.coverage.some(x=>x.status==='contradiction'));
      const answer=finish?'':challenge(bank,memory);
      candidate=null;
      gate={question:memory.question,focus:memory.focus,answer,finish,sent:false};
      const sentAt=Date.now();
      let next;
      try {
        next=await supervise(memory,answer,'write',finish,clock,elapsed>=180000,elapsed>=300000);
      } catch(error) {
        const reason=/^(?:invalid_assessment|unsupported_evidence|provider_disabled|no_safe_question|ungrounded_strategy|incomplete_assessment|prompt_limit|provider_timeout|cancelled|session_closed|invalid_answer|unsafe_answer)$/.test(error.code) ? error.code : 'supervisor_failure';
        if (candidate) gate.rejectedDecision=candidate;
        throw new Halt(gate.failure || reason);
      } finally { gate.elapsedMs=Date.now()-sentAt; }
      const u=next.usage.at(-1);
      requireThat(gate.sent && gate.upstream==='OpenAI' && u.provider==='openrouter' && u.model===model &&
        u.inputTokens===gate.inputTokens && u.outputTokens===gate.outputTokens && u.costUSD===gate.costUSD &&
        next.usage.length===row.receipts.length && same(next.turns.slice(0,memory.turns.length),memory.turns) &&
        (finish ? next.done : next.turns.at(-1).answer===answer && next.turns.at(-1).question===memory.question),
        'turn_mismatch');
      gate.latencyMs=u.latencyMs; gate=null;
      memory=next;
      Object.assign(row,{turns:memory.turns,coverage:memory.coverage,dna:memory.dna});
    }
    requireThat(row.dna && row.dna.approved===false && !memory.question,'missing_draft');
    row.completed=true;
    evaluate(row);
    for(const a of row.assertions) if(!a.pass) report.failures.push(id+'/'+a.id);
  }
  try {
    guard();
    await meter();
    const detail=await get('models/'+model+'/endpoints',131072);
    const endpoints=detail?.id===model && Array.isArray(detail.endpoints)?detail.endpoints:[];
    report.catalogue={matchesModel:detail?.id===model,endpoints:endpoints.length,
      openAI:endpoints.filter(e=>e?.provider_name==='OpenAI' && e.tag==='openai').length,
      azure:endpoints.filter(e=>e?.provider_name==='Azure' && e.tag==='azure').length};
    requireThat(report.catalogue.openAI>0,'openai_route_unavailable');
    if (catalogueOnly) {
      report.status='catalogue_only';
    } else {
      await interview('morrow',morrow);
      // A late question is a quality finding. It cannot authorize a pass but
      // does not invalidate the independent second case or the spend guard.
      if (two && report.failures.every(f=>f==='morrow/vague_answer_followed_up')) await interview('relay',relay);
      await meter(true);
      report.status=report.failures.length?'assertions_failed':'review_required';
    }
    seal();
  } catch (error) {
    seal(error instanceof Halt?error.message:clock.aborted?'wall_clock_limit':'probe_unavailable');
  }
  // The scripted respondent and evaluator are injected by the verified bundle.
}
