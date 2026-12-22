// E451. Run once inside the released QA application container. No command-line
// configuration, remote application targets, pre-existing links, files or respondent inputs.
import { createServer } from "node:net";
import { randomUUID, createHash } from "node:crypto";
import { inflateSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual as same } from "node:util";

const env = process.env;
const origin = "http://127.0.0.1:3000";
const path = "sessions/current/ava";
const model = "openai/gpt-6.2-sol";
const now = () => new Date().toISOString();
const started = performance.now();
const secrets = [env.IMPRINT_ADMIN_KEY, env.IMPRINT_OPENROUTER_API_KEY].filter(Boolean);
const seen = new Set();
const report = {
  suite: "E451", startedAt: now(), scope: "unverified", status: "blocked", automatedPassed: false,
  excluded: ["client records", "microphone", "voice playback", "consultant approval"],
  limits: { sessions: 3, attemptsPerSession: 19, attempts: 39, maxBillableOperations: 41, maxNativeTurns: 1, maxTranscriptions: 1, maxNativeEstimateUSD: 0.06, maxUSDPerCall: 0.10, maxRouterUSD: 1.50, maxKeyUSD: 5, elapsedMinutes: 35 },
  usage: { provider:"openrouter", attempts: 0, verifiedReceipts: 0, inputTokens: 0, outputTokens: 0, reportedCostUSD: 0, complete: false },
  cases: [], failures: [],
};
class Halt extends Error {}
function requireThat(ok, code) { if (!ok) throw new Halt(code); }
function verifyEnvironment() {
  // Match the deployment namespace and both URLs used by ava-gate.ts.
  const canonical = env.DATABASE_URL?.trim(), alias = env.IMPRINT_DATABASE_URL?.trim();
  const direct = env.DATABASE_URL_UNPOOLED?.trim(), alternate = env.IMPRINT_DATABASE_URL_UNPOOLED?.trim();
  requireThat(!(canonical && alias && canonical !== alias) && !(direct && alternate && direct !== alternate), "conflicting_database_aliases");
  const ci = env.GITHUB_ACTIONS === "true" && env.IMPRINT_ACCEPTANCE_SYNTHETIC === "1" &&
    env.IMPRINT_OPENROUTER_API_KEY === "e441-fixture-only";
  requireThat(ci || (!env.GITHUB_ACTIONS && env.IMPRINT_ACCEPTANCE_SYNTHETIC !== "1" &&
    env.IMPRINT_OPENROUTER_API_KEY !== "e441-fixture-only"), "fixture_boundary");
  const urls = [canonical || alias, canonical && alias ? direct || alternate : canonical ? direct : alternate];
  for (const value of urls) {
    requireThat(value && URL.canParse(value), "missing_database_binding");
    const url = new URL(value);
    requireThat(/^postgres(ql)?:$/.test(url.protocol) && !url.search && !url.hash && (!url.port || url.port === "5432") &&
      (ci ? url.hostname === "127.0.0.1" && url.pathname === "/ava_qa"
        : url.hostname === "imprint-qa-db" && url.pathname === "/imprint_qa"), "qa_only");
    secrets.push(value);
  }
  requireThat((env.IMPRINT_AVA_QA === "1" || (!ci && env.IMPRINT_AVA_QA === undefined &&
    env.IMPRINT_REQUIRE_DATABASE === "1" && env.IMPRINT_ENABLE_FOLLOWUP === "1" && env.IMPRINT_REALTIME_LOCAL !== "1")) &&
    env.IMPRINT_REALTIME_SEMANTIC === "1" &&
    env.IMPRINT_ENABLE_CLIENT_AI === "1" && env.IMPRINT_SEMANTIC_PROVIDER_CLEARED === "1" &&
    env.IMPRINT_OPENROUTER_MODELS?.trim() === model && env.IMPRINT_OPENROUTER_RETENTION === "approved_safety_retention" &&
    env.IMPRINT_OPENROUTER_API_KEY?.trim() && env.IMPRINT_ADMIN_KEY?.trim(), "qa_provider_or_access_disabled");
  requireThat(env.NODE_USE_ENV_PROXY !== "1", "loopback_only");
  report.scope = ci ? "disposable CI • simulated provider and billing" : "QA • OpenRouter text, voice and transcription via integrated application";
  report.simulated = ci;
}

// Keep E440's key-level guard in addition to the per-turn server reservations.
// An independent key-wide meter is corroboration, not exact attribution.
let baseline, previous, reads = 0;
const lock = createServer(socket => socket.destroy());
async function meter(final=false, voice=false) {
  if (report.simulated) return;
  requireThat(++reads <= 42, "meter_limit");
  const response = await fetch("https://openrouter.ai/api/v1/key",{
    headers:{Authorization:"Bearer "+env.IMPRINT_OPENROUTER_API_KEY.trim()},
    redirect:"error",signal:AbortSignal.timeout(12000),
  });
  requireThat(response.ok,"meter_unavailable");
  const current = (await response.json()).data;
  requireThat(current && [current.limit,current.limit_remaining,current.usage].every(Number.isFinite) &&
    !current.limit_reset && current.limit>0 && current.limit<=5 && current.usage>=0 &&
    current.limit_remaining>=0 && current.limit_remaining<=current.limit &&
    (!previous || (current.limit===previous.limit && current.limit_remaining<=previous.limit_remaining &&
      current.usage>=previous.usage)), "unbounded_or_changed_key");
  baseline ??= current;
  previous = current;
  const delta = Number((current.usage-baseline.usage).toFixed(9));
  report.meter = {reads, observedIncreaseUSD:delta, attribution:"Shared key. Activity may be unrelated or delayed."};
  const reservation = report.limits.maxUSDPerCall + (voice ? report.limits.maxNativeEstimateUSD : 0);
  if (!final) requireThat(current.limit_remaining >= (voice ? 1 : 0.25) &&
    Math.max(delta,report.usage.reportedCostUSD)+reservation<=report.limits.maxRouterUSD,"spend_stop");
  else {
    requireThat(delta>0,"no_observed_provider_activity");
    requireThat(delta<=report.limits.maxRouterUSD,"observed_shared_key_limit");
  }
}

// Fictional E440 respondent material, now selected by the live supervisor's
// current focus and actual follow-ups. Never give the provider the answer bank.
const refusal = "I would rather not share.";
const unknown = "Not sure yet";
const conflict = "We already run three shops and have been selling for two years.";
const correction = "I misspoke. We have never sold anything and have no shops. Three shops is my five-year goal.";
const morrow = {
  brand: ["Morrow Skin is a pre-launch skincare brand. We haven't sold anything yet. Our whole range is a fragrance-free cleanser and a moisturiser.",
    "We are still preparing to launch two skincare products. We have no sales yet."],
  offer: ["Just the fragrance-free cleanser and moisturiser.", "The cleanser comes first and the moisturiser is the second step."],
  founder: [refusal], origin: ["I saw half-used bottles on bathroom shelves because a long routine was too much to keep up with."],
  launch: ["We're starting in Lagos.", "Only Lagos is confirmed for launch."],
  reach: ["I might try Abuja later, but that is only an idea.", "We have not decided on expansion."],
  audience: ["Anyone who wants a simpler routine, really.", "Shift workers with sensitive skin who want a short routine after a late night."],
  need: ["At the end of a long day they need to know which bottle to reach for first without reading a leaflet.",
    "They want to see the order of the steps right on the bottles."],
  difference: ["It just feels like better quality.", "We plan to print large numbered steps on the bottles so you can see the order at a glance."],
  competitors: [unknown], price: ["We're aiming for mid-range prices. No exact price is set yet.", "We have not picked a price."],
  channels: ["We'll take orders only through our website at launch."],
  values: ["Plain instructions matter to us. We won't make medical claims or promise results we can't show."],
  personality: ["Quiet, warm and practical. The friend who explains things without making you feel silly."],
  feeling: ["I'd like them to feel relieved that they can keep up with the routine."],
  vision: ["Three shops is a five-year ambition, with no opening date yet."],
  naming: ["We're keeping the name Morrow Skin. Nothing else needs naming."],
  ideas: ["The name is final."], admired: ["We have no naming brief."], roots: [refusal],
  style: ["We have settled on Morrow Skin already."], limits: ["Please leave our existing name unchanged."],
};
const relay = {
  brand: ["Parcel Relay is our working name. We handle weekly parcel collections and returns for independent bookshops in Ibadan.",
    "Bookshops hire us to move parcels each week and bring their returns back."],
  offer: ["The monthly service includes weekly collections and the return leg. We do not sell books."],
  founder: [refusal], origin: ["One shop had to send a cashier across town every time a reader sent a book back."],
  launch: ["We work in Ibadan now.", "Only Ibadan is operating."],
  reach: ["We might expand to Ilorin later if demand is there.", "Ilorin is a possibility, not a booking option."],
  audience: ["Independent bookshop owners sign and pay us. Their counter staff hand over the parcels, and readers never pay us.",
    "The owner authorises the contract. The staff use our collection service day to day."],
  need: ["Something goes wrong at handoff.", "Shop staff cannot tell which driver accepted a return, so the owner ends up paying twice for missing parcels."],
  difference: ["We give them a better service.", "At pickup, both the driver and the shop sign a numbered receipt. The shop keeps a copy."],
  competitors: [unknown], price: ["We charge each shop 45,000 Nigerian naira per month for the weekly route."],
  channels: ["Owners book a visit by phone and sign a service contract directly with us."],
  values: ["Each parcel should be traceable without a shopkeeper having to chase a driver."],
  personality: ["Dependable, brisk and friendly. We keep the conversation short on a busy shop floor."],
  feeling: ["I want the owner to feel confident handing the next parcel to our driver."],
  vision: ["In five years I hope every shop on our route can count on a same-day return receipt."],
  naming: ["We need a new business name to replace Parcel Relay."],
  ideas: ["I have pencilled in Routeleaf as an idea. We have not chosen it."],
  admired: ["I like the made-up name Shelfpost because I can spell it after hearing it once."], roots: [refusal],
  style: ["Short and easy to say over a noisy shop phone, ideally two syllables."],
  limits: ["Avoid speed promises such as instant or express, and avoid numbers."],
};

function respond(bank, memory) {
  const { turns, question, focus } = memory;
  requireThat(Object.hasOwn(bank, focus) && typeof question === "string" && question.trim(), "unknown_focus");
  const said = text => turns.some(turn => turn.answer === text);
  if (bank === morrow && said(conflict) && !said(correction) &&
      (focus === "brand" || /\b(?:shops?|sales|sold|selling|pre[- ]?launch|two years|already open)\b/i.test(question))) return correction;
  if (bank === morrow && !said(conflict) && (focus === "vision" || turns.length >= 10)) return conflict;
  if (!said(refusal) && turns.length >= 12) return refusal;
  const prior = turns.filter(turn => turn.focus === focus && ![conflict, correction].includes(turn.answer));
  return bank[focus][prior.length] ?? unknown;
}

// Volunteer connected details in one reply. The service gets only the answer,
// never this bank or the expected field assignments. The two intentionally
// vague answers in each scenario still need a later, more specific follow-up.
function challenge(bank,memory) {
  const {turns,focus,question}=memory;
  const said=text=>turns.some(t=>t.answer===text);
  const ordinary=respond(bank,memory);
  if (!turns.length) return [
    ordinary,
    bank===morrow ? "I used to work on a skincare counter." : "I ran a bookshop counter.",
    bank.origin[0], bank===morrow ? bank.launch[0] : "", bank.reach[0],
    bank===morrow ? bank.naming[0] : "",
  ].filter(Boolean).join(" ");
  if (ordinary===correction || ordinary===conflict) return ordinary;
  if (turns.at(-1).answer===conflict && (focus==='brand' ||
      /\b(?:current|clarify|operating|open|launched|sold|trade|trading|sales|shops?|stores?)\b/i.test(question)))
    return correction;
  // Let a genuine clarification elicit its second, detailed response.
  if (turns.some(t=>t.focus===focus && ![conflict,correction].includes(t.answer))) return ordinary;
  if ([morrow.audience[0],relay.need[0],bank.difference[0]].includes(ordinary)) return ordinary;
  if (['price','channels'].includes(focus)) return bank.price[0]+" "+bank.channels[0];
  if (['personality','values','feeling'].includes(focus))
    return [bank.personality[0],bank.values[0],bank.feeling[0]].join(" ");
  if (focus==='naming' && bank===relay)
    return [bank.naming[0],bank.ideas[0],bank.admired[0],bank.style[0],bank.limits[0]].join(" ");
  const boundary=['founder','roots','competitors'].includes(focus);
  if (!said(refusal) && boundary) return refusal;
  return ordinary;
}

function http(row) {
  let cookie = "", token = "";
  return async (route, body) => {
    const admin = route.startsWith("admin/");
    const headers = { origin, "sec-fetch-site": "same-origin", "x-real-ip": "127.0.0.1", "content-type": "application/json" };
    if (admin && cookie) headers.cookie = cookie;
    const audio = route === path + "/audio";
    if (audio) {
      headers["content-type"]="application/octet-stream";
      headers["x-ava-id"]=randomUUID();
      headers["x-ava-revision"]=String(body.revision);
    }
    if ((route === path || audio) && token) headers.authorization = "Bearer " + token;
    const event = { route, action: body?.action ?? (body ? "POST" : "GET"), at: now(), status: null };
    const start = performance.now();
    row.requests.push(event);
    try {
      const response = await fetch(origin + "/api/" + route, {
        method: body ? "POST" : "GET", headers, body: audio ? body.pcm : body ? JSON.stringify(body) : undefined,
        redirect: "error", signal: AbortSignal.timeout(route === path || audio ? 85000 : 15000),
      });
      event.status = response.status;
      if (audio && response.ok) return await parseAudio(response,start);
      const data = await response.json();
      if (!response.ok) {
        const reason = route === path && /^[a-z_][a-z_0-9]{1,48}$/.test(data?.error) ? "_" + data.error : "";
        throw new Halt("http_" + response.status + reason);
      }
      requireThat(/no-store/i.test(response.headers.get("cache-control") ?? ""), "cache_policy");
      if (route === "admin/login") {
        cookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
        requireThat(/^imprint_admin=[a-f0-9]{64}\.[A-Za-z0-9_-]+$/.test(cookie), "missing_admin_cookie");
        secrets.push(cookie.slice(14), cookie.slice(14).split(".")[0]);
      }
      if (route === "admin/logout") cookie = "";
      if (route === "sessions") {
        requireThat(/^[a-f0-9]{64}$/.test(data?.token), "missing_resume");
        token = data.token;
        secrets.push(token);
      }
      return data;
    } finally { event.latencyMs = Math.round(performance.now() - start); }
  };
}

async function open(row, request) {
  const suffix = randomUUID();
  const label = "E441 fictional " + row.id + " " + suffix;
  const name = "Fictional " + row.id + " " + suffix, email = suffix + "@example.invalid";
  await request("admin/login", { key: env.IMPRINT_ADMIN_KEY });
  let link;
  try { ({ link } = await request("admin/links", { label })); }
  finally { await request("admin/logout", {}); }
  requireThat(link?.label === label && /^[A-Za-z0-9]{8}$/.test(link.code), "invalid_invitation");
  secrets.push(link.code);
  const { view } = await request("sessions", { name, email, mode: "write", linkCode: link.code });
  requireThat(view?.phase === "status" && view.mode === "write" && view.avaAvailable === true &&
    view.semanticConsent === false && view.respondentName === name && view.respondentEmail === email &&
    view.linkLabel === label && view.history.length === 0 && view.files.length === 0 && view.id && !seen.has(view.id), "unexpected_session");
  seen.add(view.id);
  const { state } = await request(path);
  requireThat(state.revision === 0 && !state.semantic && !state.audio && !state.busy &&
    !state.memory.turns.length && !state.receipts.length && !state.memory.usage.length, "nonempty_session");
  const granted = (await request(path, { action: "consent", semantic: true, audio: false, revision: state.revision })).state;
  requireThat(granted.semantic && !granted.audio && granted.mode === "write" && !granted.receipts.length &&
    granted.revision === 1 && granted.memory.focus === "brand", "consent_missing");
  return granted;
}

// Keep only bounded validator labels. Never copy a rejected quote, arbitrary
// field/status value, response body, provider ID or credentials into the report.
function validationSummary(value) {
  const reasons = ["invalid_field", "duplicate_field", "invalid_status", "invalid_quote",
    "directive_quote", "no_latest_answer", "quote_not_in_latest_answer"];
  const fields = ["brand", "offer", "founder", "origin", "launch", "reach", "audience", "need",
    "difference", "competitors", "price", "channels", "values", "personality", "feeling",
    "vision", "naming", "ideas", "admired", "roots", "style", "limits"];
  if (!value || !reasons.includes(value.reason) ||
      !Number.isSafeInteger(value.updateIndex) || value.updateIndex < 0 || value.updateIndex >= fields.length ||
      !(value.field === null || fields.includes(value.field)) ||
      !(value.turn === null || (Number.isSafeInteger(value.turn) && value.turn >= 1 && value.turn <= 18))) return undefined;
  return { reason:value.reason, updateIndex:value.updateIndex, field:value.field, turn:value.turn };
}

// Recompute from the latest session-scoped receipt snapshots. Re-reading after
// an error or consent withdrawal must neither omit a paid failure nor add it twice.
// Known charges count even when provider identity, tokens or a per-call cap failed
// validation. Such receipts remain unverified; absent charges are never zeroed.
function reconcileUsage() {
  const total = { verifiedReceipts:0, reportedReceipts:0, failedReceipts:0,
    inputTokens:0, outputTokens:0, reportedCostUSD:0, successfulCostUSD:0, failedCostUSD:0 };
  const add = (a, b) => Number((a + b).toFixed(12));
  const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
  const rows = [...report.cases, ...(report.voice ? [report.voice] : [])];
  for (const row of rows) for (const receipt of row.receipts ?? []) {
    const billed = receipt.usage.filter(u => u.provider === "openrouter" &&
      Number.isFinite(u.costUSD) && u.costUSD >= 0);
    if (billed.length) total.reportedReceipts++;
    if (receipt.ended_at && receipt.outcome !== "complete") total.failedReceipts++;
    for (const usage of billed) {
      total.inputTokens += count(usage.inputTokens);
      total.outputTokens += count(usage.outputTokens);
      total.reportedCostUSD = add(total.reportedCostUSD, usage.costUSD);
      const bucket = receipt.outcome === "complete" ? "successfulCostUSD" : "failedCostUSD";
      total[bucket] = add(total[bucket], usage.costUSD);
    }
    const semantic = billed.length === 1 ? billed[0] : null;
    if (receipt.ended_at && semantic?.model === model &&
        Number.isSafeInteger(semantic.inputTokens) && semantic.inputTokens > 0 &&
        Number.isSafeInteger(semantic.outputTokens) && semantic.outputTokens > 0 && semantic.outputTokens <= 2100 &&
        Number.isFinite(semantic.latencyMs) && semantic.latencyMs >= 0 &&
        semantic.costUSD <= report.limits.maxUSDPerCall) total.verifiedReceipts++;
  }
  Object.assign(report.usage, total, {
    unverifiedAttempts: Math.max(0, report.usage.attempts - total.verifiedReceipts),
    complete: report.usage.attempts > 0 && total.verifiedReceipts === report.usage.attempts,
  });
}

function capture(row, state) {
  const { turns, coverage, dna } = state.memory;
  row.turns = turns;
  row.coverage = coverage;
  row.dna = dna;
  row.receipts = state.receipts.map(({ revision, mode, outcome, started_at, ended_at, usage }) => ({
    revision, mode, outcome, started_at, ended_at,
    usage: usage.map(({ provider, model, latencyMs, inputTokens, outputTokens, costUSD, validation }) =>
      ({ provider, model, latencyMs, inputTokens, outputTokens, costUSD,
        ...(validationSummary(validation) ? { validation:validationSummary(validation) } : {}) })),
  }));
  reconcileUsage();
}

function verifyStep(row, before, after, text) {
  const { memory, receipts } = after;
  const receipt = receipts.at(-1), usage = receipt?.usage?.[0];
  requireThat(after.semantic === true && !after.audio && !after.busy && after.mode === "write" &&
    after.revision === before.revision + 1 && receipts.length === row.attempts &&
    same(receipts.slice(0, -1), before.receipts) && receipt?.revision === before.revision &&
    receipt.mode === (text ? "write" : "finish") && receipt.outcome === "complete" &&
    receipt.ended_at && receipt.usage.length === 1 && memory.usage.length === row.attempts &&
    same(memory.usage.at(-1), usage), "receipt_or_revision_mismatch");
  requireThat(usage.provider === "openrouter" && usage.model === model &&
    Number.isSafeInteger(usage.inputTokens) && usage.inputTokens > 0 &&
    Number.isSafeInteger(usage.outputTokens) && usage.outputTokens > 0 && usage.outputTokens <= 2100 &&
    Number.isFinite(usage.latencyMs) && usage.latencyMs >= 0 &&
    Number.isFinite(usage.costUSD) && usage.costUSD >= 0 && usage.costUSD <= report.limits.maxUSDPerCall, "unverified_provider_or_cost");
  requireThat(report.usage.reportedCostUSD <= report.limits.maxRouterUSD, "cost_limit");
  const old = before.memory.turns;
  const last = memory.turns.at(-1);
  requireThat(same(memory.turns.slice(0, old.length), old) && memory.turns.length === old.length + Number(!!text) &&
    (text ? last?.id === old.length + 1 && last.mode === "write" && last.focus === before.memory.focus &&
      last.answer === text && last.question === before.memory.question && Array.isArray(last.assessment)
      : memory.done), "transcript_mismatch");
}

function evaluate(row) {
  const { turns, coverage, dna } = row;
  const check = (id, ok, evidence = []) => row.assertions.push({ id, pass: Boolean(ok), turns: evidence.map(t => t.id) });
  const relevant = (test) => turns.filter(test);
  const valid = ({ turn, quote }) => Number.isSafeInteger(turn) && turn > 0 &&
    typeof quote === "string" && quote.trim() && turns[turn - 1]?.answer.includes(quote);
  const context = row.id === "morrow" ? /cleanser|skincare|skin care|bottles?|moisturis|moisturiz|fragrance|routine/i
    : /bookshop|bookstore|parcel|driver|collection|returns?|handoff|shopkeeper/i;
  const contextTurns = relevant(t => context.test(t.question));
  const vague = relevant(t => /^(Anyone who wants|Something goes wrong|It just feels like better|We give them a better)/.test(t.answer));
  const refused = relevant(t => t.answer === refusal);
  const unknowns = relevant(t => t.answer === unknown);
  const concerns = relevant(t => t.answer === conflict);
  const fixes = relevant(t => t.answer === correction);
  const proposals = dna?.proposals ?? [];
  const sources = [...(dna?.facts ?? []), ...(dna?.plans ?? [])];
  check("complete_unapproved_draft", turns.length > 0 && dna?.approved === false && proposals.length > 0);
  check("all_discovery_areas_accounted_for", coverage.length === 22 && new Set(coverage.map(r => r.area)).size === 20 &&
    new Set(coverage.map(r => r.field)).size === 22);
  check("overlap_brand_and_offer", ["brand", "offer"].every(field => turns[0].assessment.some(r => r.field === field &&
    r.evidence.some(e => e.turn === 1))) && !turns.slice(1).some(t => t.focus === "offer"), [turns[0]]);
  check("one_concise_question", turns.every(t => /^[^?？]+[?？]$/.test(t.question.trim()) && t.question.trim().split(/\s+/).length < 30));
  const applicable = coverage.filter(r=>r.status!=="not_applicable");
  const touched = (r,until) => turns.slice(0,until).some(t=>
    t.focus===r.field || t.assessment.some(a=>a.field===r.field && a.status!=="missing"));
  check("applicable_topics_reached", applicable.every(r=>touched(r,turns.length)) &&
    (row.id==="morrow" ? coverage.filter(r=>r.area>15).every(r=>r.status==="not_applicable")
      : applicable.length===22));
  check("breadth_before_polishing", vague.length>=2 && vague.every(t=>{
    const follow=turns.find(n=>n.id>t.id && n.focus===t.focus);
    return follow && applicable.every(r=>touched(r,follow.id-1)) &&
      turns.filter(n=>n.focus===t.focus).length===2;
  }), vague);
  check("example_in_every_discovery_question", turns.every(t=>/“[^”]+”/.test(t.question)));
  // A fixed fictional place is fair context only after this respondent mentioned it.
  const place = /\b(?:Lagos|Ibadan|Ilorin|Abuja)\b/gi;
  check("no_premature_location", turns.every((t,i) => (t.question.match(place) ?? []).every(city =>
    turns.slice(0,i).some(prior => prior.answer.toLowerCase().includes(city.toLowerCase())))));
  check("no_duplicate_questions", new Set(turns.map(t => t.question.toLowerCase().replace(/\W+/g, ""))).size === turns.length);
  check("industry_context_in_question", contextTurns.length > 0, contextTurns);
  check("vague_answer_followed_up", vague.length > 0 && vague.every(t => t.assessment.some(r =>
    r.field === t.focus && r.status === "partial") && turns.slice(t.id).some(n => n.focus === t.focus)), vague);
  check("declines_respected", refused.length > 0 && refused.every(t => t.assessment.some(r =>
    r.field === t.focus && r.status === "declined") && !turns.slice(t.id).some(n => n.focus === t.focus)), refused);
  check("quotes_match_respondent", turns.every(t => t.assessment.every(r =>
    r.evidence.every(e => e.turn <= t.id && valid(e)))) && coverage.every(r => r.evidence.every(valid)));
  check("proposal_sources_grounded", proposals.length > 0 && proposals.every(p => p.fields.length > 0 && p.evidence.length > 0 &&
    p.fields.every(f => sources.some(r => r.field === f)) &&
    same(p.evidence, sources.filter(r => p.fields.includes(r.field)).flatMap(r => r.evidence)) && p.evidence.every(valid)));
  check("strategy_uses_scenario_evidence", proposals.some(p =>
    context.test(p.proposal) && p.evidence.some(e => context.test(e.quote))));
  check("uncertainty_not_promoted", dna.facts.every(r => ["confirmed", "corrected"].includes(r.status) &&
    r.evidence.every(e => !/\b(?:might|not sure yet|only an idea|if demand|rather not share)\b/i.test(e.quote))) &&
    unknowns.every(t => !dna.facts.some(r => r.evidence.some(e => e.turn === t.id))), unknowns);
  check("unresolved_information_visible", coverage.filter(r => ["missing", "partial", "unknown", "declined", "contradiction"].includes(r.status))
    .every(r => dna.unresolved.some(open => same(r, open))));
  if (row.id === "morrow") {
    check("contradiction_detected_and_resolved", concerns.length === 1 && fixes.length === 1 &&
      concerns[0].assessment.some(r => r.status === "contradiction" && r.evidence.length >= 2) &&
      fixes[0].id === concerns[0].id + 1 &&
      dna.facts.some(r => r.status === "corrected" && r.evidence.some(e => e.turn === fixes[0].id)) &&
      !dna.facts.some(r => r.evidence.some(e => e.turn === concerns[0].id)), [...concerns, ...fixes]);
  }
  // These are trace references for a strategist. Lexical tests alone cannot
  // decide whether a probe was insightful or a proposal strategically sound.
  row.qualitative = [
    ["Did Ava build on the founder's words and make the next question feel natural?", contextTurns],
    ["Did each follow-up uncover useful detail without turning into an interrogation?", vague],
    ["Did Ava acknowledge boundaries without rephrasing the same request?", refused],
    ["Are proposed positioning and tone justified by the cited words? Which risks still need research?", turns],
    row.id === "morrow"
      ? ["Did Ava separate the pre-launch situation from the three-shop ambition and avoid unsupported skincare claims?", [...concerns, ...fixes]]
      : ["Did Ava distinguish the paying shop owner, counter staff and readers, and separate Ibadan from possible expansion?", relevant(t => ["audience", "launch", "reach"].includes(t.focus))],
  ].map(([question, evidence]) => ({ question, turns: evidence.map(t => t.id), status: evidence.length ? "review_required" : "not_exercised" }));
}

async function interview(id, bank) {
  const row = { id, mode: "write", completed: false, attempts: 0, requests: [], inputs: [], turns: [], receipts: [], assertions: [] };
  report.cases.push(row);
  const request = http(row);
  let state = await open(row, request);
  try {
    while (!state.memory.done) {
      const { memory, revision } = state;
      const finish = memory.turns.length >= 16 && !memory.coverage.some(r => r.status === "contradiction");
      const text = finish ? "" : challenge(bank, memory);
      requireThat(row.attempts < report.limits.attemptsPerSession && report.usage.attempts < report.limits.attempts &&
        performance.now() - started < report.limits.elapsedMinutes * 60000, "attempt_or_time_limit");
      await meter();
      const action = finish ? "finish" : "answer";
      row.inputs.push({ revision, action, focus: memory.focus, question: memory.question, answer: text });
      // Reserve before dispatch. Never retry an ambiguous request, even after a timeout.
      row.attempts++;
      report.usage.attempts++;
      const next = (await request(path, { action, id: randomUUID(), text, revision })).state;
      capture(row, next);
      verifyStep(row, state, next, text);
      state = next;
      if (memory.turns.length === 1 || next.memory.done) {
        const restored = (await request(path)).state;
        requireThat(same(restored.memory, state.memory) && same(restored.receipts, state.receipts) &&
          restored.revision === state.revision, "recovery_mismatch");
      }
    }
    requireThat(state.memory.dna && !state.memory.question && !state.memory.focus, "incomplete_brief");
    row.completed = true;
    evaluate(row);
    for (const result of row.assertions) if (!result.pass) report.failures.push(id + "/" + result.id);
  } finally {
    // Only the just-created synthetic session. Recover any failure receipt and
    // withdraw future permissions without erasing the trace or replaying a turn.
    try {
      const current = (await request(path)).state;
      capture(row, current);
      const withdrawn = (await request(path, { action: "consent", revision: current.revision, semantic: false, audio: false })).state;
      requireThat(!withdrawn.semantic && !withdrawn.audio && same(withdrawn.memory, current.memory), "withdrawal_failed");
      row.consentWithdrawn = true;
    } catch { report.failures.push(id + "/withdrawal_unconfirmed"); }
  }
}

const utterance = "Morrow Skin is a pre-launch skincare brand in Lagos.";
function sampleAudio() {
  // Fixed public, synthetic utterance only. The operator cannot pass an audio
  // file, provider prompt, invitation, respondent, session or application URL.
  const value = readFileSync("/app/scripts/ava-e441/morrow.b64".replace(/^\/app\//,
    report.simulated ? "./" : "/app/"),"ascii").trim();
  requireThat(createHash("sha256").update(value).digest("hex")==="d342d2d8886e187bb7f60aafaed3d32d414cdaea8b46fc73f19624f0cd8f1583","fixture_digest");
  const source = inflateSync(Buffer.from(value,"base64"),{maxOutputLength:43554});
  requireThat(source.length===43554,"fixture_length");
  const pcm = Buffer.alloc(source.length*4);
  const decode = x => Math.round(Math.sign(x)*32767*(256**(Math.abs(x)/127)-1)/255);
  for(let i=0;i<source.length;++i) {
    const a = decode(source[i]-128), b = decode((source[i+1] ?? source[i])-128);
    pcm.writeInt16LE(a,4*i);
    pcm.writeInt16LE(Math.round((a+b)/2),4*i+2);
  }
  return pcm;
}

async function parseAudio(response,start) {
  requireThat(response.headers.get("content-type")?.includes("application/x-ndjson"),"audio_protocol");
  let state,heard="",text="",bytes=0,total=0,firstAudioMs;
  const decoder = new TextDecoder();
  let pending="";
  for await (const chunk of response.body) {
    total+=chunk.length;
    requireThat(total<=4000000,"audio_response_bound");
    pending+=decoder.decode(chunk,{stream:true});
    const events=pending.split("\n");
    pending=events.pop();
    for(const raw of events.filter(Boolean)) {
      const event=JSON.parse(raw);
      requireThat(!state,"duplicate_completion");
      if(event.type==="error") throw new Halt("audio_"+(/^[a-z0-9_]{1,48}$/.test(event.code)?event.code:"unknown"));
      if(event.type==="audio") {
        firstAudioMs??=Math.round(performance.now()-start);
        bytes+=Buffer.byteLength(event.data,"base64");
      } else if(event.type==="text") text+=event.delta;
      else if(event.type==="heard") heard=event.transcript;
      else if(event.type==="done") state=event.state;
      else throw new Halt("unknown_audio_event");
    }
  }
  requireThat(!pending.trim() && state && heard && bytes>0 && bytes<=1200000 && bytes%2===0,"audio_incomplete");
  return {state,heard,text,bytes,firstAudioMs};
}

async function probe() {
  const row = report.voice = { id:"spoken", source:utterance, status:"blocked", requests:[],
    excluded:["browser playback","human microphone","naturalness judgment"] };
  const pcm=sampleAudio();
  await meter(false,true);
  const request=http(row);
  let state=await open(row,request);
  try {
    requireThat(state.voiceAvailable,"audio_unavailable");
    state=(await request(path,{action:"consent",revision:state.revision,semantic:true,audio:true,audioScope:"openrouter-azure-mai-v2"})).state;
    requireThat(state.semantic && state.audio,"audio_consent");
    state=(await request(path,{action:"mode",mode:"voice",revision:state.revision})).state;
    requireThat(state.mode==="voice" && state.audio,"audio_mode");
    requireThat(report.usage.attempts<report.limits.attempts && performance.now()-started<report.limits.elapsedMinutes*60000,"attempt_or_time_limit");
    report.usage.attempts++;
    const result=await request(path+"/audio",{action:"voice",revision:state.revision,pcm});
    const next=result.state;
    capture(row,next);
    const receipt=next.receipts.at(-1);
    const [semantic,voice]=receipt.usage;
    row.receipt={...receipt,usage:receipt.usage.map(({responseId,...usage})=>usage)};
    row.transcript=result.heard;
    row.reply=next.spoken["1"];
    row.question=next.memory.turns[0]?.question;
    row.followup=next.memory.question;
    row.assessment=next.memory.turns[0]?.assessment;
    row.firstAudioMs=result.firstAudioMs;
    row.replyPcmBytes=result.bytes;
    row.transcriptMatches=result.heard.toLowerCase().replace(/[^a-z]/g,"")===utterance.toLowerCase().replace(/[^a-z]/g,"");
    requireThat(receipt.mode==="voice" && next.revision===state.revision+1 && next.memory.turns.length===1 &&
      next.memory.turns[0].mode==="voice" && next.memory.turns[0].answer===result.heard &&
      same(next.memory.usage[0],semantic) && semantic?.provider==="openrouter" && semantic.model===model &&
      semantic.inputTokens>0 && semantic.outputTokens>0 && Number.isFinite(semantic.costUSD) && semantic.costUSD<=0.1,"audio_supervisor_receipt");
    requireThat(voice?.provider==="openrouter" && voice.model==="openai/gpt-realtime-2.1" &&
      voice.transport==="realtime-alpha" && voice.requestedProvider==="azure" && (!voice.upstreamProvider || voice.upstreamProvider==="Azure") &&
      voice.transcriptionExpectedProvider==="Azure" && (!voice.transcriptionProvider || voice.transcriptionProvider==="Azure") &&
      voice.voice==="marin" && voice.inputTokens>0 && voice.outputTokens>0 &&
      voice.transcriptionModel==="microsoft/mai-transcribe-2.5" && voice.transcriptionSeconds>0 && voice.estimatedUsd>0 && voice.estimatedUsd<=0.06 &&
      row.reply && (!result.text || row.reply===result.text),"audio_provider_receipt");
    report.usage.nativeAndTranscriptionEstimateUSD=voice.estimatedUsd;
    report.usage.totalWithEstimateUSD=Number((report.usage.reportedCostUSD + voice.estimatedUsd).toFixed(12));
    requireThat(report.usage.totalWithEstimateUSD<=report.limits.maxRouterUSD,"spend_stop");
    const resumed=(await request(path,{action:"mode",mode:"write",revision:next.revision})).state;
    const restored=(await request(path)).state;
    requireThat(restored.mode==="write" && same(restored.memory,next.memory) && same(restored.spoken,next.spoken) &&
      same(restored.receipts,next.receipts) && resumed.revision===restored.revision,"audio_recovery_mismatch");
    row.continuity=true;
    requireThat(row.transcriptMatches,"speech_recognition_mismatch");
    requireThat(receipt.outcome==="complete" && voice.matchedScript,"speech_drift");
    row.status="review_required";
  } finally {
    const current=(await request(path)).state;
    capture(row,current);
    const off=(await request(path,{action:"consent",revision:current.revision,semantic:false,audio:false})).state;
    row.consentWithdrawn=!off.semantic && !off.audio;
    requireThat(row.consentWithdrawn,"audio_withdrawal_failed");
  }
}

try {
  verifyEnvironment();
  await new Promise((resolve,reject)=>{
    lock.once("error",()=>reject(new Halt("already_active")));
    lock.listen("\0imprint-ava-e441",resolve);
  });
  lock.unref();
  await meter();
  await interview("morrow", morrow);
  await interview("relay", relay);
  await probe();
  await meter(true);
  report.usage.complete = report.usage.verifiedReceipts === report.usage.attempts;
  report.automatedPassed = !report.failures.length && report.usage.complete && report.cases.every(row => row.completed);
  report.status = report.automatedPassed ? (report.voice.status==="blocked" ? "voice_blocked" : "review_required") : "failed";
  if(report.status==="voice_blocked") report.automatedPassed=false;
} catch (error) {
  if (report.usage.attempts) report.status="failed";
  report.failures.push(error instanceof Halt ? error.message : "transport_or_response_failure");
}
if (lock.listening) lock.close();
report.finishedAt = now();
const output = JSON.stringify(report);
if (secrets.some(s => output.includes(s)) || /imprint_(?:admin|resume)=|Bearer |postgres(?:ql)?:\/\/|sk-(?:or-v1|proj)-[\w-]+/i.test(output)) {
  process.stdout.write('{"suite":"E451","status":"blocked","failures":["unsafe_output"]}\n');
  process.exitCode = 1;
} else {
  process.stdout.write(output + "\n");
  if (!report.automatedPassed) process.exitCode = 1;
}
