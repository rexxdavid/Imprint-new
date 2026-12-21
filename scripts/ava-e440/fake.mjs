// CI transport double only. No network fallback, metrics, scoring or approvals.
// The real app still has to validate, persist and rehydrate these proposals.
const model = 'openai/gpt-6.2-sol';
const endpoint = 'https://openrouter.ai/api/v1/chat/completions';
function requireFixture(ok) {
  if (!ok) throw new Error('Unexpected provider request in the isolated Ava fixture');
}
function span(row, subject, quote = row.text, temporal = 'unspecified', polarity = 'affirmed') {
  return {evidenceId: row.id, quote, subject, temporal, polarity};
}

function live({currentId, evidence, nextQuestion}) {
  const current = evidence.find(e => e.id === currentId);
  requireFixture(current);
  const first = evidence.find(e => e.id === 'answer:1:');
  const skin = /skincare/i.test(first.text);
  if (currentId === first.id && nextQuestion?.questionId === 2) {
    const quote = first.text.match(/(?:Our whole range is|We handle) .+\.$/)?.[0];
    requireFixture(quote);
    return {gap:null, confirmation:{
      action:'confirm_covered', field:'assortment', questionId:2, subKey:'',
      claims:[span(first,'offer',quote)], question:'Is this the whole range?',
    }};
  }
  const probe = (field, question, status = 'partial', claims = [span(current, field)]) => ({
    gap: {field, question, status, claims, evidenceIds:claims.map(c => c.evidenceId)},
  });
  if (currentId === 'answer:5:' && skin) return probe('reach','Where might you sell your skincare beyond Lagos?');
  if (currentId === 'answer:6:' && skin) return probe('audience','Who needs a simpler skincare routine most?');
  if (currentId === 'answer:7:' && !skin) return probe('customerNeed','What goes wrong when a bookshop hands over a return?','unclear');
  if (currentId === 'answer:8:') return probe('differentiation', skin
    ? 'What would someone notice about your bottles that shows that quality?'
    : 'What would a bookshop notice that makes your pickup service better?');
  if (currentId === 'answer:14:' && skin) {
    return probe('offer','Are the three shops open today, or are they a future goal?','contradictory',[
      span(first,'sales',"We haven't sold anything yet.",'current','negated'),
      span(current,'sales',current.text,'current'),
    ]);
  }
  return {gap:null};
}

function group({topics, evidence}) {
  const skin = evidence.some(e => e.questionId === 1 && /skincare/i.test(e.text));
  const correction = evidence.find(e => e.text.startsWith('I misspoke.'));
  return {fields:Object.entries(topics).map(([field,questionId]) => {
    const part = field === 'price' ? 'price' : field === 'channels' ? 'channel' : '';
    const rows = evidence.filter(e => e.questionId === questionId && e.subKey === part);
    const row = field === 'vision' && correction ? correction :
      ['offer','location'].includes(field) ? rows[0] : rows.at(-1);
    const gap = {
      field, questionId, status:'sufficient', owner:'none', priority:3, blocking:false, question:null,
      reason:'Synthetic fixture excerpt for ' + field, evidenceIds:row ? [row.id] : [],
      claims:row ? [span(row,field)] : [],
    };
    if (!row) return {...gap,status:'not_applicable',reason:'No additional naming task in this fixture.'};
    if (field === 'competitors') return {...gap,status:'researchable',owner:'research',
      claims:[span(row,field,row.text,'unspecified','uncertain')],reason:'Competitors are unknown.'};
    if (/rather not share/i.test(row.text)) return {...gap,status:'unknown',
      claims:[span(row,field,row.text,'unspecified','negated')],reason:'Personal answer declined.'};
    if (field === 'reach') return {...gap,status:'partial',claims:[span(row,field,row.text,'planned','uncertain')],
      reason:'Expansion is only a possibility.'};
    if (field === 'price' && skin) return {...gap,status:'partial',
      claims:[span(row,field,row.text,'planned','uncertain')],reason:'Only the intended price tier is known.'};
    if (field === 'vision') gap.claims = [span(row,field,row.text,'planned')];
    if (field === 'values' && !rows.some(e => e.id.startsWith('turn:'))) {
      return {...gap,status:'partial',owner:'client',priority:1,reason:'Ask for one practical example.',
        question:skin ? 'Who checks skincare claims before the label is printed?' : 'How does a bookshop use the receipt if a return goes missing?'};
    }
    return gap;
  })};
}

export function mockGateway() {
  const calls = [];
  return {calls, async fetch(input, init) {
    const headers = new Headers(init?.headers);
    requireFixture(input === endpoint && init?.method === 'POST' &&
      headers.get('authorization') === 'Bearer e440-fixture-only' &&
      headers.get('content-type') === 'application/json');
    const {messages, model:requested, provider, temperature, max_tokens} = JSON.parse(init.body);
    requireFixture(requested === model && temperature === 0 && provider?.data_collection === 'deny' &&
      provider.zdr === false && provider.allow_fallbacks === false &&
      provider.only?.length === 1 && provider.only[0] === 'OpenAI' &&
      messages?.length === 2 && messages[0].role === 'system' && messages[1].role === 'user');
    const payload = JSON.parse(messages[1].content);
    const {topics, currentId, evidence} = payload;
    const kind = currentId ? 'live' : 'assessment';
    requireFixture(max_tokens === (currentId ? 512 : 3072) && Array.isArray(evidence) &&
      evidence.some(e => e.questionId === 1 && /^(Morrow Skin|Parcel Relay)\b/.test(e.text)) &&
      evidence.every(e => Object.keys(e).every(k => ['id','questionId','subKey','text','source'].includes(k)) &&
        !/@|Bearer |e440-fixture-only|\[email removed\]/i.test(e.text)));
    const proposal = currentId ? live(payload) : group(payload);
    calls.push({kind, model, topics, currentId, evidence});
    return Response.json({model, choices:[{finish_reason:'stop', message:{role:'assistant', content:JSON.stringify(proposal)}}]});
  }};
}
