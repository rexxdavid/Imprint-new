import test from "node:test";
import assert from "node:assert/strict";
import {hasConfirmedStudioPayment,confirmStudioPayment,readStudioPayment} from "../src/lib/studio-payment";
import {sql,resetLocalDbForTests} from "../src/lib/db";

test("Studio entitlement requires a server-confirmed payment, never a client flag or allowance",async()=>{
  const queries:string[]=[];
  const absent=async<T>(q:string)=>{queries.push(q);return [] as T[];};
  assert.equal(await hasConfirmedStudioPayment("founder",absent),false);
  assert.ok(queries.every(q=>q.includes("imprint_studio_payments")&&q.includes("confirmed")));
  const confirmed=async<T>()=>[{confirmed:true}] as T[];
  assert.equal(await hasConfirmedStudioPayment("founder",confirmed),true);
});
test("Only verified admin actors confirm payment; confirmation is idempotent, durable and audited",async()=>{
  await resetLocalDbForTests();
  // Match a minimal genuine session, with no interview contents.
  await sql("insert into links(id,code,label) values('pay-link','pay-test','Payment test')");
  await sql("insert into sessions(id,link_id,resume_token_hash,respondent_name) values('pay-session','pay-link','pay-hash','Test')");
  await assert.rejects(()=>confirmStudioPayment({sessionId:"pay-session",reference:"receipt-001"},"founder"),/payment_admin_required/);
  const actor="admin-session:"+"a".repeat(32);
  await confirmStudioPayment({sessionId:"pay-session",reference:"receipt-001"},actor);
  assert.equal(await hasConfirmedStudioPayment("pay-session"),true);
  await confirmStudioPayment({sessionId:"pay-session",reference:"receipt-001"},actor);
  const row=await readStudioPayment("pay-session");assert.equal(row?.status,"confirmed");assert.equal(row?.confirmedBy,actor);
  assert.ok(row?.confirmedAt);
  assert.equal((await sql("select id from imprint_studio_payment_audit where session_id='pay-session'")).length,1);
});
