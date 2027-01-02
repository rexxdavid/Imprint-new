// CI-only real catch-all route, request parser, auth, persistence and semantic engine.
// A loopback HTTP adapter feeds Web Requests to the same handler as Next.js.
// No production credentials, client process, traffic to a provider, or deployment.
import {createServer} from 'node:http';
import {writeFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import pg from 'pg';
import {mockGateway} from './fake.mjs';
import {model,runSuite} from './suite.mjs';
const env = process.env;
assert.equal(env.GITHUB_ACTIONS,'true');
assert.equal(env.E440_FIXTURE,'1');
assert.equal(env.DATABASE_URL,'postgresql://ava:synthetic@127.0.0.1:5432/ava_qa');
assert.equal(env.DATABASE_URL_UNPOOLED,env.DATABASE_URL);
assert.ok(!env.IMPRINT_DATABASE_URL && !env.IMPRINT_DATABASE_URL_UNPOOLED && !env.IMPRINT_OPENROUTER_API_KEY);
const adminKey=randomBytes(32).toString('hex');
Object.assign(env,{
  IMPRINT_ADMIN_KEY:adminKey, IMPRINT_OPENROUTER_API_KEY:'e440-fixture-only',
  IMPRINT_OPENROUTER_RETENTION:'approved_safety_retention', IMPRINT_OPENROUTER_MODELS:model,
  IMPRINT_SEMANTIC_PROVIDER_CLEARED:'1', IMPRINT_REALTIME_SEMANTIC:'1', IMPRINT_REALTIME_LOCAL:'0',
  IMPRINT_ENABLE_CLIENT_AI:'1', IMPRINT_ENABLE_FOLLOWUP:'1', IMPRINT_REQUIRE_DATABASE:'1'
});
const fetcher=globalThis.fetch, mock=mockGateway();
const baseline = env.TEST_BUILD === 'baseline';
const negative = process.argv[2] === '--unavailable';
let attempts=0;
globalThis.fetch=async (...args)=>{
  ++attempts;
  if(negative) return Response.json({error:'synthetic offline'},{status:503});
  return mock.fetch(...args);
};
const routes=createRequire(import.meta.url)('../../app/api/[...path]/route.ts');
const server=createServer(async(req,res)=>{
  try {
    const chunks=[];
    for await (const chunk of req) chunks.push(chunk);
    const request=new Request('http://127.0.0.1:3000'+req.url,{
      method:req.method,headers:req.headers,body:chunks.length?Buffer.concat(chunks):undefined});
    const path=req.url.slice('/api/'.length).split('/');
    const result=await routes[req.method](request,{params:Promise.resolve({path})});
    res.writeHead(result.status,Object.fromEntries(result.headers));
    res.end(Buffer.from(await result.arrayBuffer()));
  } catch(error) {
    console.error('Fixture route error',error.name,error.code ?? '',error.stack?.split('\n').filter(x=>x.trim().startsWith('at ')).slice(0,3));
    res.writeHead(500);res.end();
  }
});
await new Promise((ok,no)=>server.once('error',no).listen(3000,'127.0.0.1',ok));
const db=new pg.Client({connectionString:env.DATABASE_URL,options:'-c default_transaction_read_only=on'});
try {
  await db.connect();
  const report=await runSuite({adminKey,fetcher,query:async(sql,args)=>(await db.query(sql,args)).rows,
    readBudget:async()=>({limit:5,limit_remaining:5,usage:0,limit_reset:null})});
  const serialized=JSON.stringify(report);
  assert.ok(!serialized.includes(adminKey) && !serialized.includes('e440-fixture-only') &&
    !/imprint_(admin|resume)=|Bearer |postgresql:\/\/|"(cookie|token|linkCode|authorization)":/i.test(serialized));
  const counts={live:mock.calls.filter(c=>c.kind==='live').length,assessment:mock.calls.filter(c=>c.kind==='assessment').length};
  report.ci={runnerSha:env.GITHUB_SHA,appSha:baseline ? report.release : env.GITHUB_SHA,negative, attempts, mockValidated:counts};
  writeFileSync(negative?'ava-unavailable.json':'ava-disposable.json',JSON.stringify(report,null,2)+'\n');
  console.log('E440 result',JSON.stringify({status:report.status,failure:report.failure,attempts,counts,
    control:report.control.completed,pair:report.paired?.pass,cases:report.cases.map(r=>({
      id:r.id,mode:r.mode,complete:r.completed,turns:r.turns.length,checked:r.assertions.length,
      groups:r.assessmentGroups?.length,last:r.requests.at(-1),failed:r.assertions.filter(a=>!a.pass).map(a=>a.id)}))}));
  assert.equal(report.control.completed,true);
  assert.equal(report.paidCalls,0);
  if(negative) {
    assert.equal(report.status,'blocked');
    assert.equal(report.failure,'three_consecutive_missing_semantic_decisions');
    assert.equal(attempts,3);
    assert.equal(report.cases[0].analysis.work.filter(w=>w.state==='unavailable').length,3);
  } else {
    if (baseline) {
      assert.equal(report.status,'failed');
      const failed=report.cases.flatMap(c=>c.assertions.filter(a=>!a.pass).map(a=>c.id+'/'+a.id));
      assert.deepEqual(failed,['morrow/language.confirmation','morrow/language.confirmation','relay/language.confirmation','relay/memory.operating_market']);
      console.log('E440 baseline',JSON.stringify(failed));
    } else assert.equal(report.status,'review_required');
    assert.equal(report.cases.length,3);
    assert.equal(attempts,mock.calls.length);
    assert.equal(counts.live,report.usage.liveAuthorizations);
    assert.equal(counts.assessment,24);
    assert.ok(!JSON.stringify(mock.calls).includes('RAW_ONLY_E440'));
    assert.ok(mock.calls.every(c=>c.model===model));
    assert.deepEqual(report.paired.differentAssessments,[]);
    for (const row of report.cases) {
      // Only fictional data from this CI-only gateway. No raw request bodies, session IDs or credentials.
      console.log('E440 evidence',JSON.stringify({id:row.id,mode:row.mode,latencyMs:row.turnLatencyMs,
        turns:row.turns.map(t=>[t.phase,t.questionId,t.ask,t.answer,t.ms,t.promptOrigin]),
        fields:row.final.fields.map(f=>[f.field,f.assessment]),approved:row.final.approved}));
      assert.ok(row.completed && row.assertions.length>=25 && row.qualitative.length);
      assert.equal(row.assessments[0].state,'active');
      assert.equal(row.assessments[1].state,'review');
      assert.equal(row.final.fields.length,22);
      assert.equal(row.final.approved,false);
      assert.ok(row.turns.some(t=>t.phase==='followup' && t.revision!==null));
    }
  }
} finally {
  await db.end();
  await globalThis.dbPool?.end();
  server.closeAllConnections();
  server.close();
}
