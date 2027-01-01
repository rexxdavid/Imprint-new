import test from "node:test";
import assert from "node:assert/strict";
import {GET,POST} from "../app/api/admin/costs/route";
import {GET as paymentGET,POST as paymentPOST} from "../app/api/admin/studio-payment/route";
import {resetLocalDbForTests,sql} from "../src/lib/db";
import {loginAdmin,signAdminSession} from "../src/lib/auth";
import {withUsageContext,usageFetch} from "../src/lib/ai-usage";
const host="https://imprint.studio";
function req(path:string,method="GET",cookie="",body?:unknown,origin="same-origin"){return new Request(host+path,{method,headers:{cookie,"sec-fetch-site":origin,"content-type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});}
test("Cost metadata and editable prices are admin-only, audited, filterable and exportable",async()=>{
 await resetLocalDbForTests();process.env.IMPRINT_ADMIN_KEY="cost-report-local-test-key-long-enough";
 assert.equal((await GET(req("/api/admin/costs"))).status,401);assert.equal((await POST(req("/api/admin/costs","POST","",{}))).status,401);
 const login=await loginAdmin(process.env.IMPRINT_ADMIN_KEY);assert.ok(login.ok);if(!login.ok)return;
 const cookie="imprint_admin="+encodeURIComponent(signAdminSession(login.token));
 await sql("insert into sessions(id,resume_token_hash) values('cost-founder','cost-token')");
 await withUsageContext({sessionId:"cost-founder",runId:"cost-run",brandName:"Ìlérí",engine:"naming"},async()=>{
  await usageFetch({provider:"openai",model:"gpt-4.1",step:"critic"},async()=>Response.json({usage:{prompt_tokens:100,completion_tokens:40},text:"private content"}))("https://local.invalid");
 });
 const report=await (await GET(req("/api/admin/costs?brand=%C3%8Cl%C3%A9r%C3%AD&engine=naming","GET",cookie))).json();
 assert.equal(report.sessions.length,1);assert.equal(report.engines[0].key,"naming");assert.equal(report.estimate,true);assert.ok(!JSON.stringify(report).includes("private content"));
 const detail=await (await GET(req("/api/admin/costs?session=cost-founder","GET",cookie))).json();assert.equal(detail.events.length,1);assert.equal(detail.events[0].provider,"openai");
 const rate={provider:"firecrawl",model:"search",unit:"searchCredits",variant:"",per:1,usd:.005};
 assert.equal((await POST(req("/api/admin/costs","POST",cookie,rate,"cross-site"))).status,403);
 assert.equal((await POST(req("/api/admin/costs","POST",cookie,rate))).status,200);
 const audit=await sql<{actor:string}>("select actor from imprint_usage_price_audit");assert.equal(audit.length,1);assert.match(audit[0].actor,/admin-session:/);
 const csv=await GET(req("/api/admin/costs?format=csv","GET",cookie));assert.equal(csv.status,200);const csvText=await csv.text();assert.match(csvText,/inputTokens/);assert.doesNotMatch(csvText,/unpriced_calls/);assert.ok(Array.isArray(report.steps));
 const steps=await GET(req("/api/admin/costs?format=csv&view=steps","GET",cookie));assert.equal(steps.status,200);assert.match(await steps.text(),/unpriced_calls/);
 assert.equal((await paymentGET(req("/api/admin/studio-payment?session=cost-founder"))).status,401);
 assert.equal((await paymentPOST(req("/api/admin/studio-payment","POST",cookie,{sessionId:"cost-founder",reference:"paid-001",confirmed:true},"cross-site"))).status,403);
 assert.equal((await paymentPOST(req("/api/admin/studio-payment","POST",cookie,{sessionId:"cost-founder",reference:"paid-001",confirmed:true}))).status,200);
});
