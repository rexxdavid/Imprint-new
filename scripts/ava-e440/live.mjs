// Stdin entrypoint of host.py ONLY. No configurable target and no prompt or respondent inputs.
import pg from 'pg';
import { runSuite, model } from './suite.mjs';

const env = process.env;
const blocked = failure => ({schema:'imprint.ava.qa.v1',status:'blocked',cases:[],failure});
const finish = report => process.stdout.write(JSON.stringify(report), () => process.exit(0));
const deadline = setTimeout(()=>finish(blocked('wall_clock_limit')),35*60_000);
let db;
async function main() {
  // The bootstrap binds execution to the independently inspected QA container.
  if (typeof e440Lock === 'undefined' || !e440Lock.listening || process.getuid()===0 ||
      env.IMPRINT_OPENROUTER_MODELS !== model || env.IMPRINT_OPENROUTER_RETENTION!=='approved_safety_retention' ||
      !env.IMPRINT_OPENROUTER_API_KEY?.trim() || !env.IMPRINT_ADMIN_KEY?.trim() ||
      ['IMPRINT_ENABLE_CLIENT_AI','IMPRINT_REALTIME_SEMANTIC','IMPRINT_SEMANTIC_PROVIDER_CLEARED','IMPRINT_ENABLE_FOLLOWUP']
        .some(k=>env[k]!=='1') || env.IMPRINT_REALTIME_LOCAL==='1') return blocked('qa_guard');
  const u = new URL(env.DATABASE_URL);
  if (u.hostname!=='imprint-qa-db' || u.pathname!=='/imprint_qa' || u.search || u.hash) return blocked('database_guard');
  db = new pg.Client({connectionString:env.DATABASE_URL,connectionTimeoutMillis:6000,query_timeout:8000,
    options:'-c default_transaction_read_only=on -c statement_timeout=5000'});
  await db.connect();
  const {rows:[r]} = await db.query("select current_database() as db, current_setting('transaction_read_only') as ro");
  if (r.db!=='imprint_qa' || r.ro!=='on') return blocked('database_guard');
  return runSuite({live:true,fetcher:fetch,adminKey:env.IMPRINT_ADMIN_KEY.trim(),
    query:async (sql,args)=>(await db.query(sql,args)).rows,
    async readBudget() {
      const response = await fetch('https://openrouter.ai/api/v1/key',{
        headers:{Authorization:'Bearer '+env.IMPRINT_OPENROUTER_API_KEY.trim()},
        redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12_000)});
      if (!response.ok) return {httpStatus:response.status};
      const data = (await response.json().catch(() => null))?.data;
      if (!data) return null;
      const {limit,limit_remaining,usage,limit_reset}=data;
      return {limit,limit_remaining,usage,limit_reset};
    }});
}
process.on('uncaughtException',()=>finish(blocked('runtime_error')));
process.on('unhandledRejection',()=>finish(blocked('runtime_error')));
const result = await main().catch(()=>blocked('database_or_runtime_failure'));
if (db) await db.end().catch(()=>{});
clearTimeout(deadline);
finish(result);
