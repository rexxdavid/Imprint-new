// node --import tsx --test tests/local-postgres.mjs exercises a durable PGlite database.
// For independent connections + the production CLI, set PG_BIN to the PostgreSQL
// bin directory. A native failure is never retried silently as an embedded test.
// Both modes create their own temporary cluster and refuse existing connection URLs.
import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {randomUUID} from "node:crypto";
import {copyFile, mkdir, mkdtemp, readdir, readFile, realpath, rm} from "node:fs/promises";
import {createRequire} from "node:module";
import {join} from "node:path";
import {test} from "node:test";
import {promisify} from "node:util";
import pg from "pg";

const require = createRequire(import.meta.url);
const {briefKey, commitBrief, readSharedBrief, BriefChanged} = require("../src/lib/shared-brief-store.ts");
const {digestOf} = require("../src/lib/identity-engine/digest.ts");
const {restoreDispatch, studioAllowance} = require("../src/lib/studio-live/allowance.ts");
const exec = promisify(execFile);
const app = join(import.meta.dirname, "..");

async function nativeServer(root, bin) {
  const data = join(root, "data");
  const log = join(root, "server.log");
  const env = {PATH: "/usr/bin:/bin", LC_ALL: "C", HOME: root, TMPDIR: root};
  const connectionString = "postgresql://imprint_test@localhost:5432/postgres?host=" + encodeURIComponent(root);
  const clients = new Set();
  let running = false;
  const pgTool = (tool, ...args) => exec(join(bin, tool), ["-D", data, ...args], {env});
  async function stop() {
    await Promise.all([...clients].map(client => client.end()));
    clients.clear();
    if (running) await pgTool("pg_ctl", "-m", "fast", "-w", "stop");
    running = false;
  }
  async function start() {
    await pgTool("pg_ctl", "-l", log, "-o",
      "-k " + root + " -c listen_addresses='' -c unix_socket_permissions=0700", "-w", "start")
      .catch(async error => {throw Error((await readFile(log, "utf8").catch(() => "")) + error.message);});
    running = true;
  }
  async function connect() {
    const client = new pg.Client({connectionString, ssl: false, connectionTimeoutMillis: 5000});
    assert.equal(client.host, root);
    await client.connect();
    clients.add(client);
    const sql = async (statement, values) => (await client.query(statement, values)).rows;
    const [server] = await sql("select current_setting('data_directory') as path, current_setting('listen_addresses') as hosts");
    assert.equal(server.hosts, "");
    assert.equal(await realpath(server.path), await realpath(data));
    return sql;
  }
  async function transaction(sql, work) {
    await sql("begin");
    try {
      const result = await work(sql);
      await sql("commit");
      return result;
    } catch (error) {
      await sql("rollback");
      throw error;
    }
  }
  // No environment from an existing project reaches initdb or the migration CLI.
  await pgTool("initdb", "-U", "imprint_test", "--no-locale", "-E", "UTF8", "--auth-host=reject", "--auth-local=trust");
  const migrate = async () => (await exec(process.execPath, [join(app, "scripts/migrate.mjs")], {
    cwd: root, env: {...env, DATABASE_URL: connectionString, DATABASE_URL_UNPOOLED: connectionString},
  })).stdout;
  return {start, stop, connect, transaction, migrate};
}

// Exercise the application's on-disk startup path in this test's private cwd.
// Each reset closes the WASM instance. No in-memory snapshots are replayed.
function localServer(root, t) {
  const cwd = process.cwd();
  const previous = process.env;
  process.chdir(root);
  process.env = {PATH: previous.PATH, HOME: root, TMPDIR: root, NODE_ENV: "development"};
  t.after(() => {process.chdir(cwd); process.env = previous;});
  const {sql, transaction, resetLocalDbForTests: stop} = require("../src/lib/db.ts");
  const start = () => sql("select 1");
  async function migrate() {
    await stop();
    await start();
  }
  return {start, stop, connect: () => sql, transaction: (_,work) => transaction(() => work(sql)), migrate};
}

const bin = process.env.PG_BIN;
const backend = bin ? "PostgreSQL" : "PGlite";
test(backend + " · legacy upgrade, idempotent writes and recovery from disk", async t => {
  for (const key of ["DATABASE_URL", "DATABASE_URL_UNPOOLED", "IMPRINT_DATABASE_URL", "IMPRINT_DATABASE_URL_UNPOOLED"]) {
    assert.ok(!process.env[key], "Run with all database URLs unset");
  }
  const root = await mkdtemp("/tmp/imprint-pg-");
  let server;
  t.after(async () => {
    await server?.stop();
    await rm(root, {recursive: true, force: true});
  });
  server = bin ? await nativeServer(root, bin) : localServer(root, t);
  const {start, stop, connect, transaction, migrate} = server;
  const migrationDir = join(root, "migrations");
  await mkdir(migrationDir);
  const files = (await readdir(join(app, "migrations"))).filter(name => name.endsWith(".sql")).sort();
  const upgrade = files.findIndex(name => name === "20261231_brief_versions.sql");
  assert.ok(upgrade > 0);
  const stage = names => Promise.all(names.map(name => copyFile(join(app, "migrations", name), join(migrationDir, name))));
  await stage(files.slice(0, upgrade));
  await start();
  if (bin) await migrate();
  const a = await connect();
  const b = await connect();
  t.diagnostic((await a("show server_version"))[0].server_version);
  assert.equal((await a("select name from schema_migrations")).length, upgrade);
  const id = "fictional-ileri";
  const brief = {version: 1, sessionId: id, revision: 4, epoch: 1, interview: 2,
    foundation: {evidence: ["Port Harcourt at launch", "Calabar later"], fields: [], refs: [], language: "", unanswered: []}};
  await a("insert into sessions(id,resume_token_hash,semantic_consent,semantic_consent_revision) values($1,'fixture',true,1)", [id]);
  await a("insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload) values ($1,$2,3,$3)", [id, briefKey, brief]);
  const pair = [id, digestOf("fictional identity")];
  const key = digestOf("boards:direction");
  await a("insert into imprint_studio_runs(session_id,identity_digest,public_topic,revision,expires_at) values($1,$2,'Test skincare',1,now()+interval '1 hour')", pair);
  await a("insert into imprint_studio_dispatch(session_id,identity_digest,revision,operation) values ($1,$2,1,$3)", [...pair, "pending:" + key + ":boards:direction"]);
  await stage(files.slice(upgrade));
  // Two server processes may launch on the same release. Only one may apply each file.
  if (bin) {
    const output = (await Promise.all([migrate(), migrate()])).join("");
    assert.equal(output.match(/migrate: applied/g)?.length, files.length - upgrade);
  } else {
    await migrate();
  }
  assert.ok(!(await migrate()));
  assert.deepEqual((await a("select name from schema_migrations order by name")).map(row => row.name), files);
  assert.deepEqual(await readSharedBrief(a, id), brief);
  assert.equal(await readSharedBrief(b, "another-founder"), undefined);
  const results = await Promise.allSettled([a,b].map(sql => commitBrief(sql, brief)));
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
  assert.ok(results.find(r => r.status === "rejected")?.reason instanceof BriefChanged);

  const sourceRevision = digestOf(brief);
  const study = {schema:"imprint-logo-study/1", id:"fictional-study", revision:1, clientStudy:true,
    source:{sourceRevision}, brief:{name:"Ìlérí"}};
  const insert = "insert into imprint_logo_studies(session_id,study_id,revision,source_revision,consent_revision,digest,payload) values($1,$2,1,$3,1,$4,$5)";
  const values = [id, study.id, sourceRevision, digestOf(study), study];
  await a(insert, values);
  await assert.rejects(b(insert, values), {code:"23505"});
  const restore = sql => restoreDispatch(sql, pair, 1, key, "invalid");
  // A pre-upgrade reservation with no known outcome must remain pending.
  assert.equal(await transaction(a, restore), false);
  await a("update imprint_studio_dispatch set received_at=now(),provider_cost_usd=0.02 where session_id=$1", [id]);
  await assert.rejects(transaction(a, async sql => {
    assert.equal(await restore(sql), true);
    throw Error("simulated worker interruption");
  }), /simulated worker interruption/);
  const credits = await Promise.all([a,b].map(sql => transaction(sql, restore)));
  assert.deepEqual(credits.sort(), [false, true]);
  await a("update imprint_studio_runs set remaining_calls=0,revision=2 where session_id=$1", [id]);
  const post = {actor:"fixture", body:{version:pair[1], revision:2, amount:4, requestId:randomUUID()}};
  const topup = sql => studioAllowance(sql, ...pair, post);
  const receipts = await Promise.all([a,b].map(sql => transaction(sql, topup)));
  assert.deepEqual(receipts[0], receipts[1]);
  assert.equal(receipts[0].balance, 4);

  await stop();
  await start();
  const fresh = await connect();
  assert.ok(!(await migrate()));
  assert.deepEqual(await readSharedBrief(fresh, id), {...brief, revision:5});
  assert.deepEqual((await fresh("select payload from discovery_assessment_groups where session_id=$1", [id]))[0].payload, brief);
  assert.deepEqual((await fresh("select revision from imprint_brief_versions where session_id=$1 order by revision", [id])).map(r => r.revision), [4,5]);
  const [saved] = await fresh("select payload,digest from imprint_logo_studies where session_id=$1", [id]);
  assert.deepEqual(saved.payload, study);
  assert.equal(digestOf(saved.payload), saved.digest);
  assert.deepEqual(await transaction(fresh, topup), receipts[0]);
  const {runs:[run]} = await studioAllowance(fresh, ...pair);
  assert.equal(run.balance, 4);
  assert.deepEqual(run.stages, [{stage:"boards:direction", attempts:1, unpriced:0, reportedUsd:"0.02"}]);
  assert.equal((await fresh("select * from imprint_studio_adjustments")).length, 2);
  await fresh("update sessions set semantic_consent=false where id=$1", [id]);
  await assert.rejects(commitBrief(fresh, {...brief, revision:5}), BriefChanged);
  await fresh("delete from sessions where id=$1", [id]);
  for (const table of ["imprint_brief_versions", "imprint_logo_studies", "imprint_studio_adjustments", "imprint_studio_dispatch"]) {
    assert.deepEqual(await fresh("select 1 from " + table), []);
  }
});
