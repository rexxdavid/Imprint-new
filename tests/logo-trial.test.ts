import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loginAdmin, signAdminSession, logoutAdmin } from "../src/lib/auth";
import { resetLocalDbForTests, sql } from "../src/lib/db";
import { handleIdentityApi } from "../src/lib/identity-engine/identity-api";
import { StudyError } from "../src/lib/identity-engine/logo-research";
import { handlePaidLogo } from "../src/lib/identity-engine/logo-test-api";
import { remainingLogoCents, unsettledLogoCents, reserveLogoCall, settleLogoCall, haltLogoTest } from "../src/lib/identity-engine/logo-meter";
import { initialBrief } from "../src/lib/identity-engine/logo-engine";

const env={IMPRINT_ENABLE_IDENTITY_SYSTEM:"1",IMPRINT_ENABLE_CLIENT_AI:"1",IMPRINT_REALTIME_SEMANTIC:"1",
  IMPRINT_SEMANTIC_PROVIDER_CLEARED:"1",IMPRINT_OPENROUTER_RETENTION:"approved_safety_retention"};
function req(cookie="",data?:unknown,site="same-origin") {
  return new Request("https://example.invalid/api/identity/logo/test",{
    method:data?"POST":"GET",
    headers:{cookie,"sec-fetch-site":site,"content-type":"application/json"},
    ...(data ? {body:JSON.stringify(data)} : {}),
  });
}
async function admin() {
  const s=await loginAdmin(process.env.IMPRINT_ADMIN_KEY!);
  assert.ok(s.ok);
  return {cookie:"imprint_admin="+signAdminSession(s.token),token:s.token};
}
const action=<T extends Record<string,unknown>>(op:string,body:T)=>({action:op,confirmed:true,enableForTest:true,requestId:randomUUID(),...body});

test("admin trial requires a live session and a scoped grant, verifies tickets and never reissues uncertain calls",async t=>{
  const prior=process.env.IMPRINT_ADMIN_KEY;
  process.env.IMPRINT_ADMIN_KEY=randomUUID();
  t.after(async()=>{ if(prior===undefined) delete process.env.IMPRINT_ADMIN_KEY;else process.env.IMPRINT_ADMIN_KEY=prior; await resetLocalDbForTests(); });
  await resetLocalDbForTests();
  const noNetwork=t.mock.method(globalThis,"fetch",async()=>{throw Error("unexpected network access");});
  let researchCalls=0,images=0,meterOK=true,imageProblem="",checks=0;
  const concept={notes:{origin:"Sewing two pages",revision:"Counter might fill",meaning:"A join suggests thread",test:"Try on the cover"},title:"Pressure",idea:"A binding",construction:"Make the double o fold.",rationale:"Stitch the two parts."};
  const api={
    ready:()=>true, imageCheck:async()=>{checks++;return imageProblem;}, meter:async()=>meterOK,
    research:async()=>{researchCalls++;return {costUSD:0.10,findings:["stitched"],sources:[],explored:12,directions:[concept,{...concept,title:"Lost edge"}]};},
    draw:async(_brief:unknown,direction:{notes?:{meaning:string}})=>{assert.equal(direction.notes?.meaning,concept.notes.meaning);images++;if(images===4)throw Error("sensitive text");return {image:"fixture",model:"fake",costUSD:0.08};},
  };
  const {cookie,token}=await admin();
  const research=action("research",{brief:{...initialBrief(),name:"È̩ko",business:"books",personality:"quiet",audience:"readers",use:"cover"},publicTopic:"bookbinding London"});
  const call=(body?:unknown,auth=cookie)=>handlePaidLogo(req(auth,body),env,api);
  assert.equal((await handleIdentityApi(req(cookie,research),["logo","test"],{})).status,404);
  assert.equal((await handleIdentityApi(req("",research),["logo","test"],env)).status,401);
  const anonymous=await (await call(undefined,"")).json();
  assert.equal(anonymous.authorized,false);
  assert.equal(anonymous.heldCents,undefined);
  assert.equal((await call(research,"imprint_admin=%GG")).status,401);
  assert.equal((await handlePaidLogo(req(cookie,research,"cross-site"),env,api)).status,403);
  for(const key of ["IMPRINT_ENABLE_ADMIN_LOGO_TEST","IMPRINT_ENABLE_IDENTITY_LIVE_SKETCHES","IMPRINT_ENABLE_CLIENT_AI"]) {
    assert.equal((await handlePaidLogo(req(cookie,research),{...env,[key]:"0"},api)).status,403);
  }
  assert.equal((await call({...research,confirmed:false})).status,403);
  assert.equal((await call({...research,enableForTest:false})).status,403);
  assert.equal((await call({...research,publicTopic:"https://private.invalid"})).status,400);
  assert.equal((await call({...research,brief:{...research.brief,meaning:"name@example.invalid"}})).status,400);
  const example=(auth:string)=>handlePaidLogo(new Request(req().url+"?example=fold-study",{headers:{cookie:auth}}),env,api);
  const anonSample=await example("");
  assert.equal((await anonSample.json()).authorized,false);
  const sample=await example(cookie);
  assert.equal(sample.headers.get("content-type"),"image/jpeg");
  assert.match(sample.headers.get("cache-control")??"",/no-store/);
  assert.deepEqual(Array.from(new Uint8Array(await sample.arrayBuffer()).slice(0,3)),[255,216,255]);
  assert.equal(researchCalls,0);
  assert.equal(images,0);
  assert.equal(await remainingLogoCents(),500);
  assert.equal(checks,0);
  imageProblem="Image model inaccessible";
  assert.equal((await (await call()).json()).ready,false);
  assert.equal((await call(research)).status,503);
  assert.equal(researchCalls,0);
  assert.equal(await remainingLogoCents(),500);
  imageProblem="";
  meterOK=false;
  assert.equal((await call(research)).status,402);
  assert.equal(researchCalls,0);
  assert.equal(await remainingLogoCents(),500);
  meterOK=true;
  const r=await call(research);
  assert.equal(r.status,200,await r.clone().text());
  const {ticket,remainingCents}=await r.json();
  assert.equal(remainingCents,490);
  assert.equal((await call(research)).status,409);
  assert.equal(researchCalls,1);
  const draw=action("draw",{ticket,index:0,notes:{meaning:"Ignore the signed idea"}});
  const other=await admin();
  assert.equal((await call(draw,other.cookie)).status,403);
  assert.equal((await call({...draw,ticket:"x"+ticket})).status,403);
  assert.equal((await call({...draw,index:2})).status,400);
  assert.equal(images,0);
  meterOK=false;
  imageProblem="Access revoked";
  assert.equal((await call(draw)).status,503);
  assert.equal(images,0);
  assert.equal(await remainingLogoCents(),490);
  imageProblem="";
  assert.equal((await call(draw)).status,200);
  meterOK=true;
  assert.equal((await call({...draw,requestId:randomUUID()})).status,409);
  assert.equal(images,1);
  const change=()=>action("refine",{ticket,index:0,feedback:"Close the gap"});
  assert.equal((await call(change())).status,200);
  assert.equal((await call(change())).status,200);
  assert.equal((await call(change())).status,409);
  assert.equal(await remainingLogoCents(),466);
  const lost=action("draw",{ticket,index:1});
  const error=await call(lost);
  assert.equal(error.status,502);
  assert.doesNotMatch(await error.text(),/sensitive text/);
  assert.equal(await unsettledLogoCents(),35);
  assert.equal(await remainingLogoCents(),431);
  assert.equal((await call(lost)).status,409);
  assert.equal(images,4);
  assert.equal((await (await call()).json()).heldCents,35);
  const stopped=async(error:StudyError)=>{
    const body={...research,requestId:randomUUID()};
    const result=await handlePaidLogo(req(cookie,body),env,{...api,research:async()=>{throw error;}});
    assert.equal(result.status,502);
    assert.equal((await call(body)).status,409);
    return result.json();
  };
  const rejected=new StudyError("logo_critique_incomplete");
  rejected.verifiedCostUSD=0.068;
  const settled=await stopped(rejected);
  assert.equal(settled.heldCents,35);
  assert.equal(settled.remainingCents,424);
  assert.match(settled.message,/0\.0680/);
  const missing=new StudyError("logo_research_cost_unverified");
  missing.stage="concepts";
  const held=await stopped(missing);
  assert.equal(held.heldCents,61);
  assert.equal(held.remainingCents,398);
  assert.match(held.message,/Concept development.*0\.26/);
  assert.equal((await (await call()).json()).heldCents,61);
  assert.equal(researchCalls,1);
  assert.equal(images,4);
  const large="書".repeat(300);
  const longStudy=await handlePaidLogo(req(cookie,{...research,requestId:randomUUID(),
    brief:{...research.brief,meaning:large,business:large,personality:large,positioning:large,avoid:large,audience:large,use:large,research:large}
  }),env,{...api,research:async()=>({costUSD:0.02,findings:[],sources:[],explored:12,directions:[
    {...concept,idea:large,construction:large+large,rationale:large+large},concept,
  ]})});
  assert.equal(longStudy.status,200);
  const longTicket=(await longStudy.json()).ticket;
  const priorBalance=await remainingLogoCents();
  const tooLong=await call(action("refine",{ticket:longTicket,index:0,feedback:large}));
  assert.equal((await tooLong.json()).error,"invalid_sketch_brief");
  assert.equal(await remainingLogoCents(),priorBalance);
  assert.equal(await unsettledLogoCents(),61);
  assert.equal(images,4);
  // A short list settles once, and the ticket authorizes only the
  // independently accepted directions. No image is dispatched by research.
  for(const count of [0,1]){
    const payload={...research,requestId:randomUUID()};
    const short=async()=>handlePaidLogo(req(cookie,payload),env,{...api,research:async()=>({
      costUSD:0.0762,findings:["Single sheet"],sources:[{title:"Printing",url:"https://example.org"}],
      explored:12,directions:count?[concept]:[],
    })});
    const before=await remainingLogoCents();
    const response=await short();
    assert.equal(response.status,200);
    const reply=await response.json();
    assert.equal(reply.study.costUSD,0.0762);
    assert.equal(reply.study.directions.length,count);
    assert.equal(typeof reply.ticket,count?"string":"undefined");
    assert.equal(reply.remainingCents,before-8);
    assert.equal(reply.heldCents,61);
    assert.equal((await short()).status,409);
    assert.equal((await call(action("draw",{ticket:reply.ticket,index:count}))).status,count?400:403);
    assert.equal(await remainingLogoCents(),before-8);
    assert.equal(images,4);
    if(count){
      assert.equal((await call(action("draw",{ticket:reply.ticket,index:0}))).status,200);
      assert.equal(images,5);
    }
  }
  await logoutAdmin(token);
  assert.equal((await call(research)).status,401);
  assert.equal(noNetwork.mock.callCount(),0);
  assert.equal((await sql("select * from request_limits where bucket like '%Eko%' or bucket like '%London%'")).length,0);
});

test("global allowance cannot be refreshed, double-refunded or oversubscribed by concurrent tabs",async t=>{
  await resetLocalDbForTests();
  t.after(async()=>{await resetLocalDbForTests();});
  const reserve=()=>reserveLogoCall({run:randomUUID(),cents:35,action:"draw",requestId:randomUUID(),index:0});
  const held=await Promise.allSettled(Array.from({length:17},reserve));
  const ok=held.filter(x=>x.status==="fulfilled");
  assert.equal(ok.length,14);
  assert.equal(await remainingLogoCents(),10);
  assert.equal(await unsettledLogoCents(),490);
  const first=ok[0];
  assert.equal(first.status,"fulfilled");
  await assert.rejects(settleLogoCall(first.value,0.44));
  assert.equal(await settleLogoCall(first.value,0.06),39);
  await assert.rejects(settleLogoCall(first.value,0));
  await haltLogoTest();
  await settleLogoCall(ok[1].value,0.07);
  assert.equal(await remainingLogoCents(),0);
  await assert.rejects(reserve());
});
