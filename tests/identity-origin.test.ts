import {runtimeAvaConsentScopes} from "../src/lib/ava-provider-consent";
import assert from "node:assert/strict";
import test from "node:test";
import { ensureState, setGrant } from "../src/lib/ava-store";
import { resetLocalDbForTests, sql } from "../src/lib/db";
import { assertSameOrigin, isSameOriginRequest, sha256 } from "../src/lib/http";
import { createLink, createSession } from "../src/lib/sessions";
import { handleStrategy } from "../src/lib/strategy-service";
import { fixture } from "./naming-fixtures";

const origin = "https://example.invalid";
const referer = origin + "/welcome?start=1";
const req = (headers:HeadersInit, body?:unknown) => new Request(origin+"/api/test", {
  headers, ...(body === undefined ? {} : {method:"POST",body:JSON.stringify(body)}),
});

test("strict same-origin routes accept legacy evidence only when Fetch Metadata is absent", () => {
  const allowed:HeadersInit[] = [{origin},{referer},{"sec-fetch-site":"same-origin"}];
  for (const headers of allowed) {
    assert.equal(isSameOriginRequest(req(headers)),true);
  }
  const denied:HeadersInit[] = [
    {}, {origin:"null",referer}, {origin:"",referer}, {origin:"https://sub.example.invalid",referer},
    {origin:origin+":8080"}, {origin:"http://example.invalid"}, {origin:referer},
    {referer:"https://example.invalid.other.invalid/"}, {referer:"https://name@example.invalid/"},
    ...["none","cross-site","same-site","","unexpected"].map(site=>({"sec-fetch-site":site,origin,referer})),
  ];
  for (const headers of denied) {
    assert.equal(isSameOriginRequest(req(headers)),false);
  }
  // General navigation routes still allow a direct visit.
  assert.equal(assertSameOrigin(req({"sec-fetch-site":"none"})),null);
});

test("legacy strategy reads and submissions still require a signed-in, consented project", async t => {
  assert.equal(process.env.NODE_ENV,"production");
  await resetLocalDbForTests();
  await sql("select 1");
  t.after(async()=>{await resetLocalDbForTests();});
  // Only the QA eligibility check sees these markers. The database is
  // already initialized in memory and research is disabled.
  const env = process.env;
  process.env = {...env, IMPRINT_AVA_QA:"1", IMPRINT_STRATEGY_ENABLED:"0",
    DATABASE_URL:"postgresql://imprint-qa-db/imprint_qa",DATABASE_URL_UNPOOLED:"postgresql://imprint-qa-db/imprint_qa"};
  t.after(()=>{process.env=env;});
  for (const k of ["GITHUB_ACTIONS","IMPRINT_AVA_CLIENT","IMPRINT_AVA_CLIENT_KEY","IMPRINT_OPENROUTER_API_KEY",
    "IMPRINT_ACCEPTANCE_SYNTHETIC"]) delete process.env[k];
  t.mock.method(globalThis,"fetch",async()=>{throw new Error("No network in a local strategy test");});
  const call = (request:Request)=>handleStrategy(request,()=>assert.fail("unexpected research"));
  assert.equal((await call(req({origin}))).status,401);
  const link = await createLink("E441 fictional coffee");
  const session = await createSession({
    name:"Fictional Coffee",email:"coffee@example.invalid",mode:"write",linkCode:link.code,
  });
  assert.ok(session);
  const [{id}] = await sql<{id:string}>("select id from sessions where resume_token_hash=$1",[sha256(session.token)]);
  const authorization = "Bearer "+session.token;
  await ensureState(id,fixture().memory);
  assert.notEqual((await call(req({referer,authorization}))).status,200);
  await sql("update sessions set semantic_consent=true,semantic_consent_revision=1 where id=$1",[id]);
  await setGrant(id,1,false,true,null,true,(await runtimeAvaConsentScopes()).providerScope);
  const response = await call(req({referer,authorization}));
  assert.equal(response.status,200);
  const view = await response.json();
  assert.equal(view.status,"ready");
  const skip = {action:"skip",interview:view.interview,revision:view.revision};
  const headers = {origin,authorization,"content-type":"application/json"};
  assert.equal((await call(req({...headers,"sec-fetch-site":"same-site"},skip))).status,403);
  // Old clients cannot skip the direction step, even with valid origin and consent.
  assert.equal((await call(req(headers,skip))).status,409);
  const answers = {action:"answers",interview:view.interview,revision:view.revision,
    answers:Object.fromEntries((view.questions??[]).map(({field}:{field:string})=>[field,"Fresh coffee for the morning commute"]))};
  assert.equal((await call(req({...headers,"sec-fetch-site":"same-site"},answers))).status,403);
  const options = await call(req(headers,answers));
  assert.equal(options.status,200);
  const choices = await options.json();
  assert.equal(choices.status,"review");
  assert.equal(choices.directions.length,3);
  const chosen = await call(req(headers,{action:"choose",index:1,interview:view.interview,revision:choices.revision}));
  assert.equal(chosen.status,200);
  const decision = await chosen.json();
  assert.equal(decision.status,"selected");
  assert.equal(decision.index,1);
});
