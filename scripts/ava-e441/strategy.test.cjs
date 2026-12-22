'use strict';
// No live credentials, connections, application, PostgreSQL or Docker.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const { runInNewContext } = require('node:vm');
const root = require('node:path').resolve(__dirname,'../..');
const source = stripTypeScriptTypes(execFileSync('bash',
  ['scripts/ava-e441/qa-strategy.sh','--test-source'],{cwd:root,encoding:'utf8'}));
const key='fictional-only-do-not-output-this-key';
const db='postgres://fictional:mock@imprint-qa-db:5432/imprint_qa';
const model='openai/gpt-6.2-sol';
const base='https://openrouter.ai/api/v1/';
const mock=readFileSync(__dirname+'/mock.cjs','utf8');
const upstream=runInNewContext(mock.slice(mock.indexOf('const visual ='))+'\nfetch;',{
  Response,URL,Buffer,appendFileSync(){},isDeepStrictEqual:require('node:util').isDeepStrictEqual,
  setTimeout:cb=>queueMicrotask(cb),
});
async function simulate(options={}) {
  let output='', posts=0, meters=0, catalogues=0;
  const env={
    NODE_ENV:'production', DATABASE_URL:db, DATABASE_URL_UNPOOLED:db, IMPRINT_REQUIRE_DATABASE:'1',
    IMPRINT_ENABLE_CLIENT_AI:'1', IMPRINT_REALTIME_SEMANTIC:'1', IMPRINT_SEMANTIC_PROVIDER_CLEARED:'1',
    IMPRINT_ENABLE_FOLLOWUP:'1',IMPRINT_OPENROUTER_MODELS:model,
    IMPRINT_OPENROUTER_RETENTION:'approved_safety_retention',IMPRINT_OPENROUTER_API_KEY:key,
    ...options.env,
  };
  const fakeProcess={env,argv:['node','-'],versions:{node:'22.20.0'},platform:'linux',cwd:()=>'/app',getuid:()=>1000,
    getBuiltinModule(name){assert.equal(name,'node:util');return require(name);},
    stdout:{write(line){output+=line;}},
  };
  const fetch=async(url,init)=>{
    assert.equal(init.redirect,'error');
    assert.equal(init.headers.Authorization||init.headers.authorization,'Bearer '+key);
    if (url===base+'key') {
      ++meters;
      const old=options.regress && (meters===4 || (options.regress==='always' && meters>4));
      const usage=old?0.99:options.stale?1:1+posts*(options.cost??.001);
      if (options.changed && meters===4) return Response.json({data:{limit:4,limit_reset:null,limit_remaining:4-usage,usage}});
      return Response.json({data:{limit:5,limit_reset:null,limit_remaining:5-usage,usage,...options.meter}});
    }
    if (url===base+'models/'+model+'/endpoints') {
      ++catalogues;
      return Response.json({data:{id:model,endpoints:options.endpoints??[{provider_name:'OpenAI',tag:'openai'}]}});
    }
    ++posts;
    assert.equal(url,base+'chat/completions');
    const body=JSON.parse(init.body);
    assert.equal(body.model,model);
    assert.deepEqual(body.provider.only,['OpenAI']);
    assert.equal(body.provider.allow_fallbacks,false);
    assert.equal(body.provider.data_collection,'deny');
    assert.ok(!init.body.includes(key) && !init.body.includes(db));
    if (posts===1) assert.ok(!init.body.includes('Parcel Relay') && !init.body.includes('Shift workers'));
    if (options.http) return new Response('PRIVATE '+key,{status:options.http});
    const payload=await (await upstream(url,init)).json();
    // A shop-count contradiction interrupts the fictional channel answer.
    // Our stored mock normally offers the same question verbatim. Model a
    // real clarification instead, without changing the shared HTTP mock.
    const {turns}=JSON.parse(body.messages[1].content);
    if (turns.some(t=>t.answer.startsWith('I misspoke.'))) {
      const choice=payload.choices[0].message;
      const proposed=JSON.parse(choice.content);
      for (const question of proposed.questions) {
        if (question.field==='channels')
          question.question='Where will someone buy the cleanser before any shops open?';
      }
      choice.content=JSON.stringify(proposed);
    }
    if ('provider' in options) payload.provider=options.provider;
    if ('cost' in options) payload.usage.cost=options.cost;
    if (options.invalid) payload.choices[0].message.content='PRIVATE '+key;
    if (options.rejected) payload.choices[0].message.content=JSON.stringify({
      updates:[{field:'brand',status:'confirmed',quote:'PRIVATE'}],
      questions:[{field:'audience',question:'PRIVATE'},{field:key,question:key}],strategy:[],
    });
    return Response.json(payload);
  };
  await runInNewContext(source+'\nrunStrategy('+!!options.both+','+!!options.catalogue+');',{
    process:fakeProcess,fetch,AbortSignal,Buffer,URL,setTimeout:cb=>queueMicrotask(cb),
  });
  assert.ok(!output.includes(key) && !output.includes(db) && !output.includes('PRIVATE'));
  const report=JSON.parse(output);
  assert.ok(posts<=report.limits.maxCalls);
  return {report,posts,meters,catalogues};
}

test('catalogue checks never submit interview content and an Azure-only listing stays blocked', async()=>{
  const success=await simulate({catalogue:true});
  assert.equal(success.report.status,'catalogue_only');
  assert.equal(success.posts,0);
  for (const endpoints of [[],[{provider_name:'Azure',tag:'azure'}],[{provider_name:'OpenAI',tag:'azure'}]]) {
    const result=await simulate({endpoints});
    assert.equal(result.posts,0);
    assert.equal(result.report.reason,'openai_route_unavailable');
  }
});
test('wrong QA binding, grants and credentials prevent even a catalogue request', async()=>{
  for (const env of [{IMPRINT_ENABLE_CLIENT_AI:'0'},{IMPRINT_SEMANTIC_PROVIDER_CLEARED:'0'},
    {IMPRINT_OPENROUTER_MODELS:'any'},{IMPRINT_OPENROUTER_RETENTION:'disabled'},
    {IMPRINT_AVA_QA:'1',DATABASE_URL:'postgres://client/client'},{IMPRINT_DATABASE_URL:'postgres://client/client'},
    {IMPRINT_OPENROUTER_API_KEY:''},{NODE_OPTIONS:'--require=fake'}]) {
    const r=await simulate({env});
    assert.equal(r.report.reason,'qa_only');
    assert.deepEqual([r.posts,r.meters,r.catalogues],[0,0,0]);
  }
});
test('actual supervisor and both fixed interview banks complete under simulated upstream transport',async()=>{
  const {report:r,posts}=await simulate({both:true});
  assert.equal(r.status,'review_required',JSON.stringify([r.reason,r.failures]));
  assert.equal(r.cases.length,2);
  assert.equal(r.attempts,posts);
  assert.equal(r.verified,posts);
  assert.equal(r.reportedUSD,posts/1000);
  for (const c of r.cases) {
    assert.ok(c.completed && !c.dna.approved && c.dna.proposals.length>0 && c.turns.length>3);
    assert.ok(c.assertions.length>10 && c.assertions.every(a=>a.pass));
    assert.equal(c.coverage.length,22);
    assert.ok(c.receipts.every(g=>g.upstream==='OpenAI' && g.costUSD>0));
  }
});
test('no retry on failed, mismatched, unsupported or ambiguously billed completions',async()=>{
  for (const opts of [{provider:'Azure'},{provider:undefined},{cost:0},{cost:.11},{http:404},{invalid:true}]) {
    const r=await simulate({...opts,both:true});
    assert.equal(r.posts,1);
    assert.equal(r.report.status,'blocked');
    assert.equal(r.report.cases.length,1);
    assert.ok(!r.report.cases[0].completed);
  }
});
test('hard limits on the QA key, aggregate spending and unauditable shared activity',async()=>{
  for(const meter of [{limit:10},{limit_reset:'daily'},{limit_remaining:.01},{usage:2},{disabled:true}]) {
    const r=await simulate({meter});
    assert.equal(r.posts,0);
  }
  const r=await simulate({cost:.1,both:true});
  assert.equal(r.report.reason,'budget_limit');
  assert.equal(r.posts,12);
  assert.equal(r.report.reportedUSD,1.2);
  assert.equal((await simulate({stale:true})).report.reason,'shared_key_usage_unconfirmed');
});

test('short scenario exercises ambiguity, boundaries and conflicting facts before ten answers',async()=>{
  const r=await simulate({both:true});
  const [skin,relay]=r.report.cases;
  for (const c of [skin,relay]) {
    const first=c.turns.slice(0,9);
    assert.ok(first.some(t=>t.answer==='I would rather not share.'));
    assert.ok(first.some(t=>t.assessment.some(a=>a.status==='partial')));
  }
  const issue=skin.turns.find(t=>t.answer.startsWith('We already run three shops'));
  assert.ok(issue.id<9 && skin.turns[issue.id].answer.startsWith('I misspoke.'));
});
test('rejected assessment retains only counts and recognized framework field names',async()=>{
  const {report,posts}=await simulate({rejected:true});
  assert.equal(posts,1);
  assert.equal(report.reason,'unsupported_evidence');
  assert.deepEqual(report.cases[0].receipts[0].rejectedDecision,{
    updates:{count:1,fields:['brand']},questions:{count:2,fields:['audience']},strategies:0,
  });
});

test('a stale meter can only trigger bounded billing reads, never a paid retry',async()=>{
  const reference=await simulate();
  const transient=await simulate({regress:true});
  assert.equal(transient.report.status,'review_required');
  assert.equal(transient.posts,reference.posts);
  assert.equal(transient.meters,reference.meters+1);
  assert.equal(transient.report.staleReads,1);
  const persistent=await simulate({regress:'always'});
  assert.equal(persistent.report.reason,'meter_regression');
  assert.equal(persistent.posts,2);
  assert.equal(persistent.meters,6);
  const changed=await simulate({changed:true});
  assert.equal(changed.report.reason,'unsafe_or_changed_meter');
  assert.equal(changed.posts,2);
  assert.equal(changed.meters,4);
});
