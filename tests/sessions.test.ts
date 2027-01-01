import {mockProviderSettings} from "./provider-fixture";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { adminSessionValid, loginAdmin, openAdminSession, signAdminSession } from "../src/lib/auth";

process.env.IMPRINT_ADMIN_KEY = randomBytes(16).toString("hex");
import { resetLocalDbForTests } from "../src/lib/db";
import { adminSession, createSession, deleteSession, getSession, latestExtraction, listSessions, saveAnswer, saveStatus } from "../src/lib/sessions";
import { sql } from "../src/lib/db";

test.beforeEach(async () => {
  await resetLocalDbForTests();
});

test("answers are saved and reloaded for the same session only", async () => {
  const created = await createSession({ name: "Ada", email: "ada@example.com", mode: "write" });
  if (!created) throw new Error("could not start");
  assert.ok(created.view);
  assert.equal(created.view?.phase, "status");
  const token = created.token;
  const status = await saveStatus(
    token,
    { assets: [{ key: "logo", exists: true, disposition: "keep" }] },
    true,
  );
  assert.equal(status?.phase, "question");
  assert.equal(status?.brandStatus.assets.find((asset) => asset.key === "logo")?.approved, true);
  assert.ok(status?.route.steps.some((step) => step.label === "Logo review"));
  assert.equal(status?.prompt?.questionId, 1);

  const saved = await saveAnswer(token, { text: "A small ceramic studio for everyday tables in Lagos, started at home.", source: "typed" });
  assert.equal(saved?.history[0]?.answer.includes("ceramic"), true);
  const again = await getSession(token);
  assert.equal(again?.history[0]?.answer.includes("ceramic"), true);
  assert.equal(again?.respondentName, "Ada");
  assert.equal("llmError" in (again ?? {}), false);

  const stranger = await getSession("not-a-real-token");
  assert.equal(stranger, null);
  const listed = await listSessions();
  assert.equal(listed.length, 1);
  assert.equal(listed[0]?.name, "Ada");
});

test("admin sign-in rejects a wrong key and accepts the configured one", async () => {
  const missingAddress = await loginAdmin("nope", { trusted: false, id: "none" });
  assert.equal(missingAddress.ok, false);
  if (!missingAddress.ok) assert.equal(missingAddress.status, 403);
  const bad = await loginAdmin("nope");
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.status, 401);
  const good = await loginAdmin(process.env.IMPRINT_ADMIN_KEY ?? "");
  assert.equal(good.ok, true);
  if (good.ok) {
    const signed = signAdminSession(good.token);
    assert.equal(openAdminSession(signed), good.token);
    assert.equal(openAdminSession(good.token), null);
    assert.equal(await adminSessionValid(good.token), true);
    assert.equal(await adminSessionValid("wrong"), false);
  }
  const savedKey = process.env.IMPRINT_ADMIN_KEY;
  process.env.IMPRINT_ADMIN_KEY = "too-short";
  const short = await loginAdmin("too-short");
  process.env.IMPRINT_ADMIN_KEY = savedKey;
  assert.equal(short.ok, false);
  if (!short.ok) assert.equal(short.status, 503);
  const created = await createSession({ name: "Nia", email: "", mode: "voice" });
  if (!created) throw new Error("could not start");
  await saveStatus(created.token, { startingFromScratch: true }, true);
  await saveAnswer(created.token, { text: "We are starting a calm tableware brand from scratch in Lagos.", source: "voice" });
  const detail = await adminSession(created.view!.id);
  assert.equal(detail?.record.schema, "imprint.discovery.v2");
  assert.equal((detail?.record.answers as { id: number }[]).length, 20);
  assert.equal(detail?.record.prototype, "V151");
  assert.equal((detail?.record.brand_status as { startingFromScratch: boolean }).startingFromScratch, true);
  const first = (detail?.record.answers as { id: number; answer: string; source: string }[]).find((item) => item.id === 1);
  assert.match(first?.answer ?? "", /tableware/);
  assert.equal(first?.source, "voice");
});

test("stored model fields cannot bypass explicit questions, and a session can be deleted", async () => {
  const created = await createSession({ name: "TEST - delete", email: "", mode: "write" });
  if (!created?.view) throw new Error("could not start");
  await saveStatus(created.token, { startingFromScratch: true }, true);
  await sql("update sessions set llm_coverage = $2::jsonb where id = $1", [
    created.view!.id,
    JSON.stringify({
      founder: { confidence: 0.95, value: "trained as a ceramicist", fromQuestion: 1 },
      audience: { confidence: 0.95, value: "neighbours in their thirties", fromQuestion: 1 },
      competitors: { confidence: 0.95, value: "Aesop", fromQuestion: 1 },
    }),
  ]);
  await saveAnswer(created.token, { text: "A small studio.", source: "typed" });
  const saved = await saveAnswer(created.token, { text: "Not sure yet", source: "typed" });
  assert.equal(saved?.prompt?.questionId, 3);
  const again = await getSession(created.token);
  assert.equal(again?.prompt?.questionId, 3);
  const diagnostic = await latestExtraction();
  assert.equal(diagnostic.sessionId, created.view!.id);
  assert.equal(await deleteSession(created.view!.id), true);
  assert.equal(await getSession(created.token), null);
  assert.equal((await listSessions()).some((session) => session.id === created.view!.id), false);
});

test("V151 preserves historical answers and exports unique session identifiers", async () => {
  const c = await createSession({name:"Synthetic fixture",email:"",mode:"write"});
  assert.ok(c?.view); const token=c!.token;
  await saveStatus(token,{startingFromScratch:true},true);
  await saveAnswer(token,{text:"An original answer for a fictional business.",source:"voice",rawTranscript:"An original spoken answer."});
  await saveAnswer(token,{replace:true,questionId:1,subKey:"",text:"A corrected fictional answer.",source:"typed"});
  const detail=await adminSession(c!.view!.id);
  assert.equal(detail?.record.client_id,c!.view!.id);
  const revisions=detail?.record.answer_revisions as {answer:string;raw_transcript:string}[];
  assert.match(revisions[0].answer,/original answer/);
  assert.equal(revisions[0].raw_transcript,"An original spoken answer.");
  assert.match(revisions.at(-1)!.answer,/corrected/);
});

test("completed review persists exact edited text and exports it without changing raw answers", async () => {
  const {getReview,saveReview,exportForToken} = await import("../src/lib/sessions");
  const c=await createSession({name:"Synthetic review fixture",email:"",mode:"write"});
  assert.ok(c?.view); const id=c.view.id, token=c.token;
  await saveStatus(token,{startingFromScratch:true},true);
  // Seed only a synthetic, completed discovery fixture in the isolated test database.
  for (let q=1;q<=20;q++) if(q!==10) await sql("insert into answers(id,session_id,question_id,sub_key,answer,source) values($1,$2,$3,$4,$5,$6)",[`${id}-${q}`,id,q,"",`This is a sufficiently detailed fictional answer for question ${q}.`,"typed"]);
  for(const [part,value] of [["price","Mid-range"],["channel","Website"]]) await sql("insert into answers(id,session_id,question_id,sub_key,answer,source) values($1,$2,$3,$4,$5,$6)",[id+"-10-"+part,id,10,part,value,"typed"]);
  await sql("update sessions set creative_freedom=$2,phase='review' where id=$1",[id,"Surprise me"]);
  const review=await getReview(token);assert.ok(review);
  const first=review.items[0];assert.ok(first);
  const corrected="Corrected wording for synthetic fixture.\nAge range 25–40.";
  const items=review.items.map(item=>item.key===first.key?{...item,reviewed:corrected,status:"confirmed" as const}:item);
  const saved=await saveReview(token,{evidenceHash:review.evidenceHash,items});assert.ok(saved);
  const reloaded=await getReview(token);assert.ok(reloaded);
  assert.equal(reloaded.items[0].reviewed,corrected);assert.equal(reloaded.items[0].original,first.original);assert.equal(reloaded.items[0].status,"confirmed");
  const exported=await exportForToken(token);assert.ok(exported);
  const draft=exported.record.review_draft as typeof reloaded;
  assert.equal(draft.items[0].reviewed,corrected);
  assert.equal((exported.record.raw_answers as {answer:string}[])[0].answer,first.original);
  assert.ok(exported.text.includes(corrected));assert.ok(exported.text.includes(first.original));
  assert.equal(await saveReview(token,{evidenceHash:"stale",items}),null);
  assert.equal(await saveReview(token,{evidenceHash:review.evidenceHash,items:items.slice(1)}),null);
  assert.equal((await getReview(token))?.items[0].reviewed,corrected);
});

test("live starts ignore old session quotas while bursts, single-use invitations and budget checks still apply", async () => {
  // Pin the database before simulating the live configuration. beforeEach refuses remote databases.
  await sql("insert into request_limits (bucket,hits,window_start) values ('session-create:test',20,now()),('session-create:global',20,now())");
  const start = { name: "", email: "", mode: "voice" as const, publicAva: true };
  const prior = process.env, fetchBefore = globalThis.fetch;
  const db = "postgresql://fake:synthetic@imprint-test-db:5432/imprint_test";
  const calls: string[] = [];
  try {
    globalThis.fetch = async input => {
      calls.push(String(input));
      return Response.json({ data: { limit:10, limit_reset:null, is_management_key:false, limit_remaining:10, usage:0 } });
    };
    process.env = {
      NODE_ENV:"production", DATABASE_URL:db, DATABASE_URL_UNPOOLED:db, IMPRINT_REQUIRE_DATABASE:"1",
      IMPRINT_ENABLE_CLIENT_AI:"1", IMPRINT_REALTIME_SEMANTIC:"1", IMPRINT_SEMANTIC_PROVIDER_CLEARED:"1",
      IMPRINT_OPENROUTER_RETENTION:"approved_safety_retention", IMPRINT_OPENROUTER_MODELS:"openai/gpt-6.2-sol",
      IMPRINT_ENABLE_FOLLOWUP:"0", IMPRINT_REALTIME_LOCAL:"0", IMPRINT_AVA_CLIENT:"1",
      IMPRINT_CLIENT_TESTING:"0", IMPRINT_AVA_CLIENT_CAP_USD:"10", IMPRINT_AVA_CLIENT_KEY:"sk-or-v1-"+"0".repeat(64),
    };
    await mockProviderSettings("openrouter");
    assert.equal(await createSession({...start,publicAva:false}),null);
    const first = await createSession(start);
    assert.ok(first?.view?.avaAvailable);
    assert.equal(first.view.semanticConsent,false);
    await sql("update request_limits set hits=20,window_start=now() where bucket='ava:start-burst:ip:test'");
    assert.equal(await createSession(start),null);
    assert.equal((await getSession(first.token))?.id,first.view.id);
    assert.ok((await createSession(start,"another"))?.view);
    assert.ok((await createSession(start,{trusted:false,id:"none"}))?.view);
    await sql("update request_limits set window_start=now()-interval '11 seconds' where bucket='ava:start-burst:ip:test'");
    const second = await createSession(start);
    assert.ok(second?.view);
    assert.notEqual(second.token,first.token);
    const code = "ava1"+"a".repeat(32);
    await sql("insert into links(id,code,label) values($1,$2,$3)",["test-entry",code,"Example interview"]);
    const invite = {...start,publicAva:false,linkCode:code};
    assert.ok((await createSession(invite))?.view);
    await assert.rejects(createSession(invite),/already been used/);
    assert.deepEqual(calls,Array(5).fill("https://openrouter.ai/api/v1/key"));
  } finally {
    globalThis.fetch=fetchBefore;
    process.env=prior;
    await resetLocalDbForTests();
  }
});
