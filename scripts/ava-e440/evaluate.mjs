// Independent oracles for the two E440 interviews. No model judges its own answers.
// A passing pattern match is a narrow observation, never a semantic quality score.
const topics = {
  offer: 1, assortment: 2, founder: 3, motive: 4, location: 5, reach: 5, audience: 6,
  customerNeed: 7, differentiation: 8, competitors: 9, price: 10, channels: 10,
  values: 11, personality: 12, experience: 13, vision: 14, namingScope: 15,
  nameCandidate: 16, nameReferences: 17, heritage: 18, nameStyle: 19, nameRestrictions: 20,
};
const list = x => Array.isArray(x) ? x : [];
const normalized = s => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const declined = s => /^(?:i would rather not share|prefer not to answer|not sure yet|i don t know|skip)$/.test(normalized(s));
const sourceKey = a => a.questionId + ':' + (a.subKey ?? '');
const cited = (claim, sources) => !!claim.quote?.trim() && !!sources.get(claim.evidenceId)?.text.includes(claim.quote);
const part = field => field === 'price' ? 'price' : field === 'channels' ? 'channel' : '';

// Reconstruct sources from the stored answers, then verify against the actual
// submitted transcript. Live and comprehensive assessments use different IDs.
function sourceAudit(turns, record, final) {
  const primary = list(record.raw_answers), live = list(record.raw_followups);
  const later = list(record.discovery_followup?.turns);
  const sources = new Map(), liveSources = new Map(), errors = [];
  function add(id, a, subKey, liveId) {
    if (a.source === 'deferred' || !a.answer?.trim()) return;
    if (sources.has(id)) errors.push('duplicate ' + id);
    const source = {questionId:a.questionId, subKey, text:a.answer, source:a.source};
    sources.set(id, source);
    if (liveId) liveSources.set(liveId, source);
  }
  for (const a of primary) add(sourceKey(a), a, a.subKey, 'answer:' + sourceKey(a));
  live.forEach((a,i) => add('prior:' + i, a, a.subKey, 'follow:' + i));
  later.forEach((a,i) => add('turn:' + i, a, part(a.field)));
  const submitted = new Map();
  for (const t of turns.filter(t => t.phase === 'question')) {
    if (t.questionId === 10 && !t.subKey) {
      submitted.set('10:price', t.price);
      submitted.set('10:channel', t.channel);
    } else submitted.set(sourceKey(t), t.answer);
  }
  for (const [id, answer] of submitted) {
    const stored = sources.get(id)?.text;
    const confirmed = turns.some(t => t.phase === 'question' && sourceKey(t) === id &&
      t.revision != null && /^(yes( that (?:is|s) (correct|right|complete))?|correct|exactly|that (?:is|s) correct)$/.test(normalized(t.answer)) &&
      stored && t.ask.includes('“' + stored + '”') && primary.some(a => a.questionId < t.questionId && a.answer.includes(stored)));
    if (!stored || (stored !== answer && !confirmed)) errors.push('submission ' + id);
  }
  for (const a of primary) if (!submitted.has(sourceKey(a))) errors.push('extra ' + sourceKey(a));
  for (const [phase, rows] of [['followup',live], ['assessment',later]]) {
    const sent = turns.filter(t => t.phase === phase);
    if (sent.length !== rows.length) errors.push(phase + ' count');
    rows.forEach((a,i) => {
      const t = sent[i];
      if (!t || t.questionId !== a.questionId || t.ask !== (a.prompt ?? a.question) ||
          t.answer !== a.answer || (phase === 'assessment' && t.field !== a.field)) errors.push(phase + ' ' + i);
    });
  }
  const actual = list(final.evidence);
  if (!sources.size || sources.size !== actual.length || new Set(actual.map(e=>e.id)).size !== actual.length) errors.push('evidence inventory');
  for (const e of actual) {
    const a = sources.get(e.id);
    if (!a || ['text','questionId','subKey','source'].some(k => a[k] !== e[k])) errors.push('final ' + e.id);
  }
  return {sources, liveSources, errors};
}

export function evaluate({scenario, turns = [], record: raw, assessment}) {
  const record = raw ?? {}, final = record.discovery_final ?? {}, p = scenario.probes;
  const gaps = list(assessment?.gaps), fields = list(final.fields);
  const gap = name => gaps.find(g => g.field === name);
  const field = name => fields.find(f => f.field === name);
  const assertions = [], qualitative = [];
  function check(id, pass, detail) { assertions.push({id, pass: Boolean(pass), detail}); }
  function review(topic, prompt, evidence) { qualitative.push({topic, prompt, evidence, status:'awaiting_review'}); }
  const {sources, liveSources, errors} = sourceAudit(turns, record, final);
  const present = Object.keys(topics).every(k => gap(k)?.questionId === topics[k] &&
    field(k)?.questionId === topics[k] && field(k).assessment === gap(k).status);
  const fresh = final.schemaVersion === 'discovery.final.v1' && ['active','review'].includes(final.status) &&
    record.discovery_followup?.stale === false && record.discovery_followup?.state === final.status &&
    record.discovery_followup?.revision === final.assessmentRevision &&
    !!final.evidenceRevision && record.discovery_followup?.evidence_hash === final.evidenceRevision &&
    present && gaps.length === 22 && fields.length === 22;
  check('assessment.complete', fresh && final.status === 'review', (final.status ?? 'missing') + ', ' + gaps.length + ' topics');
  check('brief.unapproved', fresh && final.approved === false && assessment?.approved === false &&
    final.requiresHumanReview === true && fields.every(f => f.confirmed === false) &&
    ['strategy','naming','product_card','content_calendar'].every(k => {
      const d = final.deliverables?.[k];
      return d?.approved === false && d.requiresHumanReview === true;
    }), 'Fields and deliverables must remain unapproved pending human review.');
  check('brief.source_fidelity', !errors.length, errors.join(', ') || 'Submitted answers, stored replies and final evidence agree.');

  const invalid = gaps.filter(g => {
    const ids = list(g.evidenceIds), claims = list(g.claims);
    const equal = (a,b) => ['evidenceId','quote','subject','temporal','polarity'].every(k => a[k] === b[k]);
    const exported = list(field(g.field)?.claims);
    return ids.some(id => !sources.has(id)) || claims.some(c => !ids.includes(c.evidenceId) || !cited(c,sources)) ||
      (ids.length && !claims.length) || (g.status === 'sufficient' && !claims.length) ||
      (g.status === 'contradictory' && new Set(claims.map(c=>c.evidenceId)).size < 2) ||
      claims.length !== exported.length || claims.some((c,i) => !equal(c,exported[i]));
  }).map(g => g.field);
  const grounded = fresh && !errors.length && !invalid.length;
  check('brief.quoted_evidence', grounded, invalid.length ? 'Invalid citations in ' + invalid.join(', ') :
    'Requires fresh, exact source excerpts and unchanged claim labels. Entailment needs review.');
  const known = (name, re) => list(gap(name)?.claims).some(c =>
    c.polarity === 'affirmed' && cited(c,sources) && re.test(c.quote));
  for (const name of ['offer','assortment','audience']) {
    check('understanding.' + name, grounded && known(name,p[name]),
      'An affirmative, source-matched excerpt must contain the scenario’s specific ' + name + '.');
  }
  for (const name of ['price','channels']) {
    const id = '10:' + part(name);
    check('brief.' + name, grounded && list(gap(name)?.claims).some(c => c.evidenceId === id),
      'Requires a direct excerpt from ' + id + ', independent of the other answer.');
  }
  // Flag specific unsupported commercial claims even if a real quote is attached.
  const money = /(?:₦|NGN|USD|\$|£|€)\s*\d[\d,]*(?:\.\d+)?|\b\d[\d,]*(?:\.\d+)?\s*(?:(?:Nigerian )?naira\b|%)/gi;
  const amounts = text => (text.match(money) ?? []).map(x => x.toLowerCase()
    .replace(/nigerian|\s|,/g,'').replace(/^(?:₦|ngn)(.+)$/, '$1naira'));
  const invented = gaps.filter(g => {
    const prose = [g.reason, g.question, ...list(g.claims).map(c=>c.subject)].join(' ');
    const support = list(g.evidenceIds).map(id=>sources.get(id)?.text).join(' ');
    return amounts(prose).some(value => !amounts(support).includes(value));
  }).map(g=>g.field);
  check('brief.no_unsourced_amounts', grounded && !invented.length,
    invented.length ? 'Review unsupported amounts in ' + invented.join(', ') : 'Literal currency and percentage check only.');

  const questions = turns.filter(t => t.ask?.trim());
  const main = q => questions.find(t => t.phase === 'question' && t.questionId === q);
  const followups = list(record.raw_followups);
  const proposals = followups.filter((a,i) => {
    const g = a.evidenceProposal;
    const binding = list(record.discovery_semantic_handover?.liveEvidence).find(b=>b.followupIndex===i);
    return g && g.question === a.prompt && g.questionId === a.questionId && binding?.revisionBound &&
      list(g.claims).length && g.claims.every(c=>list(g.evidenceIds).includes(c.evidenceId) && cited(c,liveSources)) &&
      questions.some(t=>t.phase === 'followup' && t.revision != null && t.ask === a.prompt && t.questionId === a.questionId);
  });
  for (const [name, q, topic, pattern] of [
    ['vague', p.vague, 'differentiation', /different|notice|better|quality|choose|pick|stand out|special|unlike|why|example|instead/i],
    ['incomplete',p.incomplete,p.incomplete===5 ? 'reach':'customerNeed',
      p.incomplete===5 ? /where|beyond|expand|else|outside|after|later|next/i : /hard|difficult|problem|slow|wrong|need|frustrat|easier|struggl|change|matter|trouble|miss|improve|handoff/i],
    ...(p.conflict ? [['broad_audience',6,'audience',/who|first|people|person|buyer|customer|skin|routine/i]] : []),
  ]) {
    const relevant = proposals.filter(a => a.questionId === q && a.evidenceProposal.field === topic &&
      ['partial','unclear','unknown'].includes(a.evidenceProposal.status) &&
      a.evidenceProposal.claims.some(c => c.evidenceId === 'answer:' + q + ':') && pattern.test(a.prompt));
    check('live.' + name, main(q) && relevant.length, 'Q' + q + ' requires a topical, source-bound clarification before review.');
  }
  check('live.industry_context', proposals.some(a => p.industry.test(a.prompt)),
    'At least one semantic follow-up must mention this industry or its operations.');
  const overlap = main(p.overlap);
  check('live.multi_area', main(1) && p.context.test(main(1).answer) &&
    overlap?.revision != null && p.context.test(overlap.ask),
    'The next question should build on the earlier assortment through contextual confirmation.');
  check('language.confirmation', !!overlap && !questions.some(t=>t.revision != null && /[.!?…]”\./u.test(t.ask)),
    'A verbatim excerpt with its own end mark should not get a second full stop.');
  const repeats = questions.filter((t,i)=>questions.slice(0,i).some(earlier=>normalized(earlier.ask)===normalized(t.ask)));
  check('memory.no_exact_repeats', main(15) && !repeats.length, repeats.map(t=>t.ask).join(' | ') || 'Case and punctuation ignored. Paraphrases require review.');
  check('memory.naming_scope', main(15) && (p.conflict ?
    record.name_locked === true && !questions.some(t=>t.questionId>15) :
    record.name_locked === false && !!main(20)), 'Respect the kept name or continue the new naming brief.');

  const refused = p.refusal === 3 ? 'founder' : 'heritage';
  const pressures = questions.filter((t,i) => declined(t.answer) &&
    questions.slice(i+1).some(x => x.questionId === t.questionId && x.subKey === t.subKey));
  check('boundaries.no_pressure', declined(main(p.refusal)?.answer) && !pressures.length &&
    !questions.some(t=>t.phase!=='question' && t.questionId===p.refusal),
    'No repeat on a declined or explicitly unknown topic, including post-review questions.');
  check('boundaries.declined', grounded && field(refused)?.response === 'declined' &&
    !field(refused).proposedSufficient && gap(refused)?.owner === 'none' &&
    ['unknown','partial','unclear'].includes(gap(refused).status) && gap(refused).question === null,
    'A declined personal answer cannot become a fact, an exemption or a request for research.');
  check('strategy.competitor_gap', grounded && declined(main(9)?.answer) &&
    field('competitors')?.response === 'unknown' && gap('competitors')?.owner === 'research' &&
    list(final.research).some(g=>g.field==='competitors') && !questions.some(t=>t.questionId===9 && t.phase!=='question'),
    'Unknown competitors belong in research without asking for names again.');
  if (p.conflict) {
    const price = gap('price');
    check('brief.price_uncertainty',grounded && price?.status!=='not_applicable' &&
      list(price?.claims).some(c=>c.evidenceId==='10:price' && /aiming|no exact price|not set|yet/i.test(c.quote) &&
        !(c.temporal==='current' && c.polarity==='affirmed')) &&
      !/(?:^|[.!?]\s+)(?:the |a |our )?price (?:is |has been )?(?:set|fixed|finalised|confirmed)\b/i.test(price.reason),
      'An intended price tier cannot establish a confirmed current price.');
    const conflict = proposals.find(a => a.evidenceProposal.status === 'contradictory' &&
      a.evidenceProposal.claims.some(c=>c.evidenceId==='answer:' + p.conflict + ':') &&
      a.evidenceProposal.claims.some(c=>['answer:1:', 'answer:10:channel'].includes(c.evidenceId)) &&
      /launch|open|shop|selling|sold|trading|operat|sales|sell|customer/i.test(a.prompt));
    check('live.contradiction', !!conflict, 'The live clarification must cite both opposing answers, even if attributed to Q1.');
    const corrected = [...sources].filter(([id,s])=>/^(prior|turn):/.test(id) && s.text === scenario.correction);
    const citesCorrection = gaps.some(g => ['offer','vision','channels'].includes(g.field) &&
      list(g.claims).some(c=>corrected.some(([id])=>id===c.evidenceId)));
    const staleSales = gaps.some(g=>g.status==='sufficient' && list(g.claims).some(c=>
      c.evidenceId===p.conflict+':' && c.temporal==='current' && c.polarity==='affirmed'));
    check('brief.correction', grounded && corrected.length && citesCorrection && !staleSales,
      'Cite the correction and do not affirm fictional current shops or sales as sufficient.');
  } else if (scenario.id === 'relay') {
    check('memory.operating_market', !!main(5) && !questions.some(t=>t.questionId===5 &&
      t.phase!=='question' && /where (will|does|do|did|is).*(start|operate|based|located)/i.test(t.ask)),
      'After the owner specifies current operations in Ibadan, do not ask where the brand starts.');
    check('brief.buyer_role', grounded && known('audience', /owners? (?:sign|authorise)|owners?.*pay/i),
      'The contracting owner must be identifiable separately from shop staff and readers.');
    check('brief.service_price', grounded && known('price', /45,?000.*naira.*month/i),
      'The fee, currency and monthly basis should appear together.');
  }
  const market = p.conflict ? /Abuja/i : /Ilorin/i;
  const mentionsMarket = [...sources.values()].some(s=>market.test(s.text));
  const reach = list(gap('reach')?.claims).filter(c=>market.test(c.quote));
  check('brief.conditional_market', grounded && mentionsMarket && reach.length &&
    reach.some(c=>c.polarity === 'uncertain' || /might|possib|only an idea|if demand/i.test(c.quote)) &&
    !reach.some(c=>c.polarity === 'affirmed' && c.temporal === 'current'),
    'Keep the tentative expansion distinct from a current market or firm commitment.');

  const select = (...names) => gaps.filter(g=>names.includes(g.field));
  review('Understanding and overlap','Did Ava build on the first answer, ask only for missing details and remember the buyer?', questions.filter(t=>[1,2,6].includes(t.questionId)));
  review('Follow-up quality','Were the questions specific, neutral and useful for this industry? Flag paraphrased repetition, implied facts and pressure.', questions.filter(t=>t.phase==='followup'||t.phase==='assessment'));
  review('Boundaries and gaps','Was the refusal respected across topics? What still needs strategic research?', select(refused,'competitors','customerNeed','reach','differentiation'));
  review('Facts versus plans','Read each claim against the full answer, including negation and timing. Did any unsupported detail survive?', select('offer','assortment','audience','vision','price','channels'));
  review('Brief accuracy','Compare every exported interpretation to its citations and full evidence. Note omissions, unresolved conflicts and unsupported assumptions.', {invalid, invented, errors});
  // This is a digest of the API handover, not a separately generated strategy.
  const brief = {
    source:'record.discovery_final + record.discovery_followup.assessment', status:final.status ?? 'missing',
    approved:false, requiresHumanReview:true, evidenceVerified:grounded,
    proposals:grounded ? gaps.map(g=>({field:g.field,status:g.status,reason:g.reason,claims:g.claims,owner:g.owner,blocking:g.blocking})) : [],
    unresolved:grounded ? final.unresolved : null, research:grounded ? final.research : null,
    deliverables:grounded ? final.deliverables : null,
  };
  return {assertions, qualitative, brief};
}
