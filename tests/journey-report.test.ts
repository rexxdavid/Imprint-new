import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {resetLocalDbForTests,sql,transaction} from "../src/lib/db";
import {createSession} from "../src/lib/sessions";
import {ensureState,setGrant} from "../src/lib/ava-store";
import {sha256} from "../src/lib/http";
import {loginAdmin,signAdminSession} from "../src/lib/auth";
import {runtimeAvaConsentScopes} from "../src/lib/ava-provider-consent";
import {clientTestingEnv} from "./helpers/client-testing";
import {clientTesting} from "../src/lib/client-testing";
import {clientBudget} from "../src/lib/ava-gate";
import {fixture} from "./naming-fixtures";
import {withUsageContext,recordUsageStep} from "../src/lib/ai-usage";
import {journal} from "../src/lib/journey-log";
import {saveFoundation} from "../src/lib/shared-brief";
import {saveStrategy,strategyConfig} from "../src/lib/strategy-store";
import {GET} from "../app/api/[...path]/route";
import {mockProviderSettings} from "./provider-fixture";
import {firecrawlSearch} from "../src/lib/naming-engine/research";

test("Only a cleared public testing deployment gets self-service access by default",()=>{
  const profile=clientTestingEnv({IMPRINT_CLIENT_TESTING:undefined});
  assert.equal(clientTesting(profile),true);
  for(const override of [{IMPRINT_CLIENT_TESTING:"0"},{IMPRINT_CLIENT_TESTING:"true"},{IMPRINT_AVA_QA:"1"},
    {NODE_ENV:"development"},{DATABASE_URL:"postgresql://private.example.com/other"},{IMPRINT_AVA_CLIENT:undefined}])
    assert.equal(clientTesting({...profile,...override}),false);
});
test("Private Markdown traces a consented run from interview and search to chosen purpose, scores, cost and erasure",async t=>{
  const previous=process.env;
  await resetLocalDbForTests();
  const network=t.mock.method(globalThis,"fetch",async()=>{throw Error("No external calls")});
  t.after(async()=>{process.env=previous;await resetLocalDbForTests();assert.equal(network.mock.callCount(),0)});
  process.env=clientTestingEnv({IMPRINT_CLIENT_TESTING:undefined,OPENAI_API_KEY:"fixture",IMPRINT_ADMIN_KEY:randomUUID(),
    IMPRINT_AVA_CLIENT_KEY:"fixture",IMPRINT_OPENROUTER_RETENTION:"approved_safety_retention"});
  await mockProviderSettings("openrouter");
  assert.equal(await clientBudget(),true);
  await mockProviderSettings("openai",false);
  const s=await createSession({name:"Demo",email:"owner@example.invalid",mode:"write",publicAva:true});
  assert.ok(s?.view);
  const id=s.view.id;
  const {memory}=fixture();memory.range={heroes:["small sachet"],proposals:[]};
  await ensureState(id,memory);
  await sql("update sessions set semantic_consent=true,semantic_consent_revision=1 where id=$1",[id]);
  await setGrant(id,1,false,true,null,true,(await runtimeAvaConsentScopes()).providerScope);
  const [{revision}]=await sql<{revision:number}>("select (payload->>'revision')::int as revision from discovery_assessment_groups where session_id=$1 and group_no=1",[id]);
  assert.equal(strategyConfig(id)?.id,id);
  await transaction(async()=>{
    await saveFoundation(sql,id,memory,1,revision);
    await saveStrategy(id,{interview:revision,epoch:1,revision:1,status:"selected",index:0,scope:"skin care",
      plan:{questions:["What can someone use on a busy morning?"],fields:["need"],unknowns:["channels"]},
      findings:{summary:"Routine",sources:[{url:"https://example.org/mornings",title:"Short routines"}]},
      basis:[{option:1,note:1,source:1,reason:"The small sachet fits a busy morning."}],
      directions:[{title:"Quiet mornings",idea:"Everyday",example:"An example",difference:"distinct",
        vision:"A calmer start to each day.",mission:"We simplify a busy morning."}]});
  });
  await withUsageContext({sessionId:id,engine:"foundation",runId:"test-run"},async()=>{
    await recordUsageStep({step:"synthesis",model:"local",provider:"local"},async()=>1);
    const search=firecrawlSearch("fixture",async()=>Response.json({success:true,data:{web:[
      {title:"Retail reference",url:"https://example.org/research?utm_source=private",description:"A web result"}]}}));
    await search("body care retail",new AbortController().signal);
    await search("body care retail NGN 14500 to NGN 24000",new AbortController().signal);
  });
  // Reverse-sorted request IDs and one transaction exercise ordering even
  // when two saves share a database clock tick.
  await transaction(async()=>{
    for(const score of [4,8])await journal(id,{kind:"rating",revision,rating:{stage:"strategy",item:"Quiet mornings",version:"3.0",score,
    comment:"Keep it simple. ![bad](https://example.com/path?key=private) <script> password=secret"}},score===4?"z":"a");
  });
  const path=["admin","sessions",id,"journey"];
  const login=await loginAdmin(process.env.IMPRINT_ADMIN_KEY!);assert.ok(login.ok);
  const headers={cookie:"imprint_admin="+signAdminSession(login.token)};
  const get=(suffix="",auth=true)=>GET(new Request("https://test.invalid/api/"+path.join("/")+suffix,{headers:auth?headers:{}}),{params:Promise.resolve({path})});
  for(const query of ["","?format=md","?image=identity.test"])assert.equal((await get(query,false)).status,401);
  const response=await get();assert.equal(response.status,200);
  const r=await response.json();
  assert.equal(r.sections[1].lines.length,1);
  assert.match(r.sections[1].lines[0],/8\/10/);
  assert.ok(r.sections[2].lines.some((v:string)=>v.includes("4/10")));
  const download=await get("?format=md");
  assert.match(download.headers.get("content-disposition")!,/attachment;.*md/);
  assert.match(download.headers.get("cache-control")!,/no-store/);
  const md=await download.text();
  for(const text of ["Brand memory · current evidence","Brand memory · available to each engine",
    "What can someone use on a busy morning?","The small sachet fits a busy morning.","https://example.org/mornings"])
    assert.ok(md.includes(text),text);
  for(const word of ["Quiet mornings","A calmer start","We simplify","body care retail","Retail reference","synthesis","small sachet","8/10"])assert.ok(md.includes(word),word);
  for(const word of ["password=secret","key=private","utm_source=private","<script>","![bad]",s.token,login.token,"owner@example.invalid","NGN 14500","24000"])assert.ok(!md.includes(word),word);
  await sql("update sessions set semantic_consent=false where id=$1",[id]);
  assert.equal((await get()).status,403);
  await sql("delete from sessions where id=$1",[id]);
  assert.equal((await get("?format=md")).status,404);
});
