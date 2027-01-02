import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {AdminTestingInsights,TestingFeedbackSummary} from "../components/AdminTestingInsights";
import {GET,POST} from "../app/api/[...path]/route";
import {loginAdmin,signAdminSession} from "../src/lib/auth";
import {initialMemory} from "../src/lib/ava-supervisor";
import {ensureState,setGrant} from "../src/lib/ava-store";
import {runtimeAvaConsentScopes} from "../src/lib/ava-provider-consent";
import {resetLocalDbForTests,sql,transaction} from "../src/lib/db";
import {createSession} from "../src/lib/sessions";
import {journal} from "../src/lib/journey-log";
import {clientTestingEnv} from "./helpers/client-testing";

test("Admin feedback counts current grants, latest versions and distinct interviews only",async t=>{
  await resetLocalDbForTests();
  const previous=process.env;
  const network=t.mock.method(globalThis,"fetch",async()=>{throw Error("No network in admin reports")});
  t.after(async()=>{process.env=previous;await resetLocalDbForTests();assert.equal(network.mock.callCount(),0)});
  process.env=clientTestingEnv({OPENAI_API_KEY:"fictional",IMPRINT_ADMIN_KEY:randomUUID()});
  const login=await loginAdmin(process.env.IMPRINT_ADMIN_KEY!);
  assert.ok(login.ok);
  const path=["admin","testing-insights"];
  const request=(authed=true,method="GET")=>(method==="GET"?GET:POST)(
    new Request("https://test.invalid/api/admin/testing-insights",{method,headers:{
      cookie:authed?"imprint_admin="+signAdminSession(login.token):"","sec-fetch-site":"same-origin"}}),
    {params:Promise.resolve({path})});
  assert.equal((await request(false)).status,401);
  assert.notEqual((await request(true,"POST")).status,200);
  const read=async()=>{
    const result=await request();
    assert.equal(result.status,200);
    assert.equal(result.headers.get("cache-control"),"no-store");
    const data=await result.json();
    assert.doesNotMatch(JSON.stringify(data),/private|example|proprietary|version|question|comment|query|token|sessionId/i);
    return data;
  };
  const grant=async(id:string,epoch:number)=>{
    await sql("update sessions set semantic_consent=true,semantic_consent_revision=$2 where id=$1",[id,epoch]);
    await setGrant(id,epoch,false,true,null,true,(await runtimeAvaConsentScopes()).providerScope);
  };
  const tester=async(name:string)=>{
    const s=await createSession({name,email:name+"@example.invalid",mode:"write",publicAva:true});
    assert.ok(s?.view);
    await ensureState(s.view.id,initialMemory());
    await grant(s.view.id,1);
    return s.view.id;
  };
  const rate=async(id:string,score:number,version="private-version",stage="logo",nonce?:string,item="private item")=>{
    assert.ok(await journal(id,{kind:"rating",revision:1,rating:{stage,item,version,score,comment:"private@example.invalid"}},nonce));
  };
  const search=async(id:string,result:string,engine="logo")=>{
    assert.ok(await journal(id,{kind:"research",engine,purpose:"private",query:"proprietary",result,sources:[]}));
  };
  const a=await tester("private-a"),b=await tester("private-b"),c=await tester("private-c");
  await transaction(async()=>{
    await rate(a,10,undefined,"logo","z");
    await rate(a,2,undefined,"logo","a");
  });
  await rate(a,4,"private-v2");
  await rate(a,6,undefined,"logo",undefined,"another private item");
  await rate(b,6);
  await search(a,"failed");await search(a,"failed");await search(b,"unavailable");
  await search(c,"completed");
  assert.deepEqual(await read(),{minimum:3,below:7,ratings:[],searches:[]});

  await rate(c,5);
  await search(c,"unavailable");
  for (const id of [a,b,c]) {
    await rate(id,7,undefined,"naming");
    await rate(id,10,undefined,"proprietary");
    await rate(id,11,undefined,"delivery");
    await search(id,"failed","private-engine");
  }
  // Session A averages (2 + 4 + 6) / 3. Each of A, B and C gets one vote.
  const report=await read();
  assert.deepEqual(report,{minimum:3,below:7,ratings:[
    {stage:"Logo",sessions:3,average:5,review:true},
    {stage:"Naming",sessions:3,average:7,review:false},
  ],searches:[{engine:"Logo",sessions:3}]});
  const closed=renderToStaticMarkup(createElement(AdminTestingInsights,{busy:false}));
  assert.match(closed,/Testing feedback by stage/);
  assert.doesNotMatch(closed,/Loading feedback|\/10|private/);
  const shown=renderToStaticMarkup(createElement(TestingFeedbackSummary,{report}));
  assert.equal(shown.match(/>Review</g)?.length,1);
  assert.match(shown,/5\.0\/10/);
  assert.match(shown,/Logo had a failed or unavailable search in 3 interviews/);
  await rate(c,9);
  assert.deepEqual((await read()).ratings[0],{stage:"Logo",sessions:3,average:6.3,review:false});
  await sql("update sessions set semantic_consent=false,semantic_consent_revision=2 where id=$1",[c]);
  assert.deepEqual(await read(),{minimum:3,below:7,ratings:[],searches:[]});
  await grant(c,3);
  assert.deepEqual(await read(),{minimum:3,below:7,ratings:[],searches:[]});
  await rate(c,8);
  assert.deepEqual((await read()).ratings,[{stage:"Logo",sessions:3,average:6,review:false}]);
  await sql("delete from sessions where id=$1",[c]);
  assert.deepEqual((await read()).ratings,[]);
});
